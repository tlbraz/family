import { Hono } from 'hono';
import { asc, eq, sql } from 'drizzle-orm';
import { payeeKey } from '../shared/bills';
import type { AppConfig, Health, MoneyBudget, TrackedBill } from '../shared/types';
import type { Db } from './db';
import { AiError, draftEvent, aiEnabled, type ImageInput } from './lib/ai';
import { type AuthEnv, loadMember, requireParent } from './lib/auth';
import { todayDigest, tomorrowDigest, weekDigest } from './lib/digest';
import { googleEnabled, googleStatus, saveGoogleKey, syncRound } from './lib/google';
import { paperlessEnabled } from './lib/paperless';
import { cleanHoldings, lastValuations, loadHoldings, revalueNow, saveHoldings } from './lib/valuations';
import { budgetsFor, editTransaction, splitTransaction, type SplitPart, linkTransfer, moneyEnabled, moneySnapshot, refreshMoney, ReviewError, reviewTransaction, summarise } from './lib/money';
import { addTelegramChat, removeTelegramChat, sendTelegram, telegramStatus } from './lib/telegram';
import { authRoutes } from './routes/auth';
import { type EventHooks, eventRoutes } from './routes/events';
import { memberRoutes, toMember } from './routes/members';
import { groceryRoutes } from './routes/groceries';
import { noteRoutes } from './routes/notes';
import { docRoutes } from './routes/docs';
import { hookRoutes, watchRoutes } from './routes/watch';
import { shareRoutes } from './routes/share';
import { taskRoutes } from './routes/tasks';
import { bpRoutes } from './routes/bp';
import { fitnessRoutes } from './routes/fitness';
import { workoutRoutes } from './routes/workouts';
import { hcRoutes } from './routes/hc';
import { billOverrides, saveBillOverrides } from './lib/alerts';
import { accountIbans, cleanIban, saveIban } from './lib/ibans';
import { bpSettingsOf } from './lib/bp';
import { upcomingRoutes } from './routes/upcoming';
import { members, settings } from './schema';
import { cleanNotes, monthNotes, saveMonthNotes } from './lib/monthNotes';
import pkg from '../package.json';

export interface AppHooks extends EventHooks {
  membersChanged: () => void;
}

const noop: AppHooks = { changed: () => {}, removed: () => {}, membersChanged: () => {} };
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export function createApp(db: Db, hooks: AppHooks = noop) {
  const api = new Hono<AuthEnv>();

  api.get('/health', async (c) => {
    let dbUp = true;
    try {
      await db.execute(sql`select 1`);
    } catch {
      dbUp = false;
    }
    const body: Health = {
      ok: dbUp,
      version: pkg.version,
      commit: (process.env.SOURCE_COMMIT || 'dev').slice(0, 7),
      db: dbUp ? 'up' : 'down',
    };
    return c.json(body, dbUp ? 200 : 503);
  });

  api.use('*', loadMember(db));

  api.get('/config', async (c) => {
    const me = c.get('me');
    const body: AppConfig = {
      me: me ? toMember(me) : null,
      meTracksBp: me?.role === 'parent' && !!(await bpSettingsOf(db, me.id)),
      features: { ai: aiEnabled(), google: googleEnabled(), telegram: !!process.env.TELEGRAM_BOT_TOKEN, money: moneyEnabled() && me?.role === 'parent', docs: paperlessEnabled() && me?.role === 'parent', watch: me?.role === 'parent', health: me?.role === 'parent' },
    };
    return c.json(body);
  });

  api.route('/auth', authRoutes(db));
  api.route('/members', memberRoutes(db, hooks.membersChanged));
  api.route('/notes', noteRoutes(db));
  api.route('/docs', docRoutes());
  api.route('/watch', watchRoutes());
  api.route('/hooks', hookRoutes(db));
  api.route('/groceries', groceryRoutes(db));
  api.route('/share', shareRoutes());
  api.route('/tasks', taskRoutes(db));
  api.route('/bp', bpRoutes(db));
  api.route('/fitness', fitnessRoutes(db));
  api.route('/workouts', workoutRoutes(db));
  api.route('/hc', hcRoutes(db));
  api.route('/upcoming', upcomingRoutes(db));
  api.route('/', eventRoutes(db, hooks));

  // Photo or sentence → a draft event for the form (nothing is saved here).
  api.post('/ai/event', requireParent, async (c) => {
    if (!aiEnabled()) return c.json({ error: 'Reading photos is not set up yet' }, 503);
    const body = await c.req.json().catch(() => ({}));
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
    let image: ImageInput | undefined;
    if (body.image) {
      if (!IMAGE_TYPES.includes(body.image.mediaType) || typeof body.image.data !== 'string') {
        return c.json({ error: 'Use a JPEG, PNG or WebP photo' }, 400);
      }
      if (body.image.data.length > 7_000_000) return c.json({ error: 'That photo is too large (max 5 MB)' }, 400);
      image = body.image;
    }
    if (!text && !image) return c.json({ error: 'Type something or add a photo' }, 400);
    const family = await db.select().from(members).orderBy(asc(members.sort));
    try {
      return c.json(await draftEvent({ text: text || undefined, image }, family));
    } catch (e) {
      if (!(e instanceof AiError)) console.error('ai draft:', (e as Error).message);
      return c.json({ error: e instanceof AiError ? e.message : 'Reading that failed. Try again in a moment.' }, 502);
    }
  });

  api.get('/google', requireParent, async (c) => c.json(await googleStatus(db)));

  // A parent pastes the service account key once; it is checked with Google and kept in the database.
  api.post('/google', requireParent, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    if (typeof body.key !== 'string' || body.key.length > 10_000) return c.json({ error: 'Paste the whole key file (JSON)' }, 400);
    try {
      await saveGoogleKey(db, body.key);
    } catch (e) {
      const msg = (e as Error).message;
      return c.json({ error: msg.includes('JSON') ? 'That is not valid JSON — paste the whole file' : `Google did not accept that key: ${msg}` }, 400);
    }
    await syncRound(db);
    return c.json(await googleStatus(db));
  });

  // The Money tab: a summary of Actual Budget, for parents only (the company budget only for its viewers).
  api.get('/money', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    const budgets = budgetsFor(c.get('me')!.name);
    const budget = (c.req.query('budget') ?? 'family') as MoneyBudget;
    if (!budgets.includes(budget)) return c.json({ error: 'Not available' }, 403);
    const now = new Date();
    const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? c.req.query('month')! : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    try {
      const summary = summarise(await moneySnapshot(budget), budget, budgets, month, now, budget === 'family' ? await billOverrides(db) : undefined, await notTransfers(budget));
      const ibans = await accountIbans(db);
      const notes = await monthNotes(db, budget);
      const noteMonths = Object.fromEntries(Object.entries(notes).map(([m, list]) => [m, list.map((n) => n.emoji)]));
      return c.json({ ...summary, notes: notes[month] ?? [], noteMonths, accounts: summary.accounts.map((a) => ({ ...a, iban: ibans[`${budget}:${a.name}`] ?? null })) });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 503);
    }
  });
  // What happened in a month (notes written on the Money tab): the whole month's list replaces what was there.
  api.put('/money/notes', requireParent, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { budget?: unknown; month?: unknown; notes?: unknown };
    const budget = (typeof body.budget === 'string' ? body.budget : 'family') as MoneyBudget;
    if (!budgetsFor(c.get('me')!.name).includes(budget)) return c.json({ error: 'Not available' }, 403);
    if (typeof body.month !== 'string' || !/^\d{4}-\d{2}$/.test(body.month)) return c.json({ error: 'Pick a month' }, 400);
    try {
      const notes = cleanNotes(body.notes);
      await saveMonthNotes(db, budget, body.month, notes);
      return c.json({ notes });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });
  // An account's IBAN, to copy from the Money tab (empty removes it).
  api.put('/money/iban', requireParent, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { budget?: unknown; account?: unknown; iban?: unknown };
    const budget = typeof body.budget === 'string' ? (body.budget as MoneyBudget) : 'family';
    if (!budgetsFor(c.get('me')!.name).includes(budget)) return c.json({ error: 'Not available' }, 403);
    if (typeof body.account !== 'string' || !body.account || typeof body.iban !== 'string') return c.json({ error: 'Pick an account' }, 400);
    const iban = body.iban.trim() ? cleanIban(body.iban) : null;
    if (body.iban.trim() && !iban) return c.json({ error: "That IBAN doesn't look right: check the digits" }, 400);
    await saveIban(db, budget, body.account, iban);
    return c.json({ ok: true, iban });
  });
  // Done reviewing a #review transaction: optionally a new category, and the tag comes out of the notes.
  api.post('/money/review', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { budget?: string; id?: unknown; category?: unknown };
    const budget = (body.budget ?? 'family') as MoneyBudget;
    if (!budgetsFor(c.get('me')!.name).includes(budget)) return c.json({ error: 'Not available' }, 403);
    if (typeof body.id !== 'string' || (body.category !== undefined && typeof body.category !== 'string')) {
      return c.json({ error: 'Pick a transaction' }, 400);
    }
    try {
      await reviewTransaction(budget, body.id, body.category as string | undefined);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof ReviewError ? 400 : 503);
    }
  });
  // Change any transaction from the app: its category and/or the #review tag.
  api.post('/money/edit', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { budget?: string; id?: unknown; category?: unknown; review?: unknown; note?: unknown; noteRule?: unknown };
    const budget = (body.budget ?? 'family') as MoneyBudget;
    if (!budgetsFor(c.get('me')!.name).includes(budget)) return c.json({ error: 'Not available' }, 403);
    const bad = typeof body.id !== 'string' || (body.category !== undefined && typeof body.category !== 'string') || (body.review !== undefined && typeof body.review !== 'boolean') || (body.note !== undefined && typeof body.note !== 'string') || (body.noteRule !== undefined && typeof body.noteRule !== 'boolean');
    if (bad) return c.json({ error: 'Pick a transaction' }, 400);
    try {
      await editTransaction(budget, body.id as string, { category: body.category as string | undefined, review: body.review as boolean | undefined, note: body.note as string | undefined, noteRule: body.noteRule as boolean | undefined });
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof ReviewError ? 400 : 503);
    }
  });
  // Split one transaction in two parts, each with its own category and description.
  api.post('/money/split', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { budget?: string; id?: unknown; parts?: unknown };
    const budget = (body.budget ?? 'family') as MoneyBudget;
    if (!budgetsFor(c.get('me')!.name).includes(budget)) return c.json({ error: 'Not available' }, 403);
    const parts = Array.isArray(body.parts) ? (body.parts as Record<string, unknown>[]) : [];
    const ok = typeof body.id === 'string' && parts.length >= 2 && parts.length <= 10 && parts.every((p) => p && typeof p.amount === 'number' && typeof p.category === 'string' && (p.note === undefined || typeof p.note === 'string'));
    if (!ok) return c.json({ error: 'Give each part (2 to 10) an amount and a category' }, 400);
    try {
      await splitTransaction(budget, body.id as string, parts.map((p) => ({ amount: p.amount as number, category: p.category as string, note: (p.note as string | undefined) ?? '' })) as SplitPart[]);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof ReviewError ? 400 : 503);
    }
  });
  // Money that moved between our own accounts: link the two sides as a transfer in Actual, or say it isn't one.
  const notTransfersKey = (budget: MoneyBudget) => `transfers:not:${budget}`;
  async function notTransfers(budget: MoneyBudget): Promise<string[]> {
    const [row] = await db.select().from(settings).where(eq(settings.key, notTransfersKey(budget)));
    return row ? (JSON.parse(row.value) as string[]) : [];
  }
  api.post('/money/transfer', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { budget?: string; out?: unknown; in?: unknown; action?: unknown };
    const budget = (body.budget ?? 'family') as MoneyBudget;
    if (!budgetsFor(c.get('me')!.name).includes(budget)) return c.json({ error: 'Not available' }, 403);
    if (typeof body.out !== 'string' || typeof body.in !== 'string' || (body.action !== 'link' && body.action !== 'ignore')) return c.json({ error: 'Pick a transfer' }, 400);
    if (body.action === 'ignore') {
      const value = JSON.stringify([...(await notTransfers(budget)), `${body.out}:${body.in}`].slice(-200));
      await db.insert(settings).values({ key: notTransfersKey(budget), value }).onConflictDoUpdate({ target: settings.key, set: { value } });
      return c.json({ ok: true });
    }
    try {
      await linkTransfer(budget, body.out, body.in);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof ReviewError ? 400 : 503);
    }
  });
  // What the investment accounts hold, for the daily values (edited on the Money tab).
  api.get('/money/holdings', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    const snap = await moneySnapshot('family').catch(() => null);
    const accounts = (snap?.accounts ?? []).filter((a) => a.offBudget).map((a) => a.name);
    return c.json({ holdings: await loadHoldings(db), last: await lastValuations(db), accounts });
  });
  api.put('/money/holdings', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    let holdings;
    try {
      holdings = cleanHoldings(((await c.req.json().catch(() => ({}))) as { holdings?: unknown }).holdings);
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
    await saveHoldings(db, holdings);
    await revalueNow(db).catch((e: Error) => console.error('valuation:', e.message));
    return c.json({ holdings, last: await lastValuations(db), accounts: [] });
  });
  // "Not a bill" / "Track as a bill" (family budget), and a fixed expense set by hand: its name, about how much,
  // how often and around which day. Changes what the Bills card and the alerts consider.
  api.post('/money/bills', requireParent, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { action?: unknown; key?: unknown; payee?: unknown; name?: unknown; label?: unknown; expected?: unknown; cadence?: unknown; day?: unknown };
    const actions = ['ignore', 'unignore', 'track', 'untrack'];
    // A bill is picked by its key, or (from a transaction) by its payee.
    const payee = typeof body.payee === 'string' ? body.payee.trim().slice(0, 120) : '';
    const key = typeof body.key === 'string' ? body.key : payee ? payeeKey(payee) : '';
    if (typeof body.action !== 'string' || !actions.includes(body.action) || !key || key.length > 80) {
      return c.json({ error: payee ? "That payee has no name to follow; rename it in Actual" : 'Pick a bill' }, 400);
    }
    // What was set for a fixed expense: each part optional (the old "Track" sends none), checked when sent.
    const set: Omit<TrackedBill, 'key' | 'name'> = {};
    if (body.label !== undefined && body.label !== null) {
      if (typeof body.label !== 'string' || body.label.trim().length > 80) return c.json({ error: 'The name can be up to 80 characters' }, 400);
      if (body.label.trim()) set.label = body.label.trim();
    }
    if (body.expected !== undefined && body.expected !== null) {
      if (typeof body.expected !== 'number' || !Number.isInteger(body.expected) || body.expected <= 0 || body.expected > 10_000_000) return c.json({ error: 'Give the expected amount, more than €0' }, 400);
      set.expected = body.expected;
    }
    if (body.cadence !== undefined && body.cadence !== null) {
      if (body.cadence !== 'monthly' && body.cadence !== 'yearly') return c.json({ error: 'Every month or every year?' }, 400);
      set.cadence = body.cadence;
    }
    if (body.day !== undefined && body.day !== null) {
      if (typeof body.day !== 'number' || !Number.isInteger(body.day) || body.day < 1 || body.day > 31) return c.json({ error: 'The day is between 1 and 31' }, 400);
      set.day = body.day;
    }
    const o = await billOverrides(db);
    const before = o.tracked.find((x) => x.key === key);
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : payee.slice(0, 80) || before?.name || key;
    const without = <T extends { key: string }>(list: T[]) => list.filter((x) => x.key !== key);
    if (body.action === 'ignore') await saveBillOverrides(db, { ignored: [...without(o.ignored), { key, name }], tracked: without(o.tracked) });
    if (body.action === 'unignore') await saveBillOverrides(db, { ...o, ignored: without(o.ignored) });
    if (body.action === 'track') await saveBillOverrides(db, { ignored: without(o.ignored), tracked: [...without(o.tracked), { key, name, ...set }] });
    if (body.action === 'untrack') await saveBillOverrides(db, { ...o, tracked: without(o.tracked) });
    return c.json({ ok: true });
  });
  api.post('/money/refresh', requireParent, async (c) => {
    if (!moneyEnabled()) return c.json({ error: 'Actual Budget is not set up on the server' }, 404);
    await refreshMoney();
    return c.json({ ok: true });
  });

  // Send the Telegram digests now (for testing): ?kind=today|tomorrow|week
  api.post('/digest', requireParent, async (c) => {
    const kind = c.req.query('kind');
    const msg = kind === 'week' ? await weekDigest(db) : kind === 'today' ? await todayDigest(db) : await tomorrowDigest(db);
    if (!msg) return c.json({ sent: false, reason: `Nothing on ${kind === 'today' ? 'today' : 'tomorrow'}` });
    return c.json({ sent: await sendTelegram(msg) });
  });

  // Who gets the Telegram messages. Someone opens the bot and taps Start, then a parent adds them here.
  api.get('/telegram', requireParent, async (c) => {
    if (!process.env.TELEGRAM_BOT_TOKEN) return c.json({ error: 'Telegram is not set up on the server' }, 400);
    return c.json(await telegramStatus());
  });
  api.post('/telegram/chats', requireParent, async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const id = String(body.id ?? '').trim();
    const name = String(body.name ?? '').trim().slice(0, 60);
    if (!/^-?\d{1,20}$/.test(id) || !name) return c.json({ error: 'Pick someone from the list' }, 400);
    await addTelegramChat(db, { id, name });
    const sent = await sendTelegram(`👋 Hi ${name.replace(/[<>&]/g, '')}! You'll now get the family calendar messages here.`, id);
    return c.json({ ...(await telegramStatus()), sent });
  });
  api.delete('/telegram/chats/:id', requireParent, async (c) => {
    await removeTelegramChat(db, c.req.param('id'));
    return c.json(await telegramStatus());
  });

  return new Hono().route('/api', api);
}

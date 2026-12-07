import { and, asc, desc, eq, gte, inArray, like, lt } from 'drizzle-orm';
import { minutesOf, parseHealthText, type FitnessDay, type Supplement, type SupplementInput } from '../../shared/fitness';
import type { Db } from '../db';
import { bpReadings, bpSettings, fitnessSettings, settings, supplementDoses, supplements, waterLogs, weights } from '../schema';
import { esc, sendTelegramButtons, type Incoming, type Tap, type TapAnswer } from './telegram';
import { addDays, dateKey, parseDateKey } from './time';

// The Health tab, step 1: weight, water and supplements per adult. Logging from Telegram ("82.4", "água 500") and
// a private reminder at each supplement time with a "Taken" button.

type Source = 'app' | 'telegram';
const LATE_MINUTES = 20; // a reminder goes out within this long of its time, never as a burst after downtime

export async function fitnessSettingsOf(db: Db, memberId: number) {
  const [row] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.memberId, memberId));
  return row ?? null;
}

const toSupplement = (s: typeof supplements.$inferSelect): Supplement => ({ id: s.id, name: s.name, dose: s.dose, times: [...s.times].sort(), note: s.note });

export async function activeSupplements(db: Db, memberId: number) {
  const rows = await db.select().from(supplements).where(and(eq(supplements.memberId, memberId), eq(supplements.active, true))).orderBy(asc(supplements.id));
  return rows.map(toSupplement);
}

/** Everything for one day (YYYY-MM-DD): water, the weight trend, the supplements and which were taken. */
export async function fitnessDay(db: Db, memberId: number, day: string): Promise<FitnessDay> {
  const s = await fitnessSettingsOf(db, memberId);
  const from = parseDateKey(day);
  const to = addDays(from, 1);
  const [water, weightRows, plan] = await Promise.all([
    db.select().from(waterLogs).where(and(eq(waterLogs.memberId, memberId), gte(waterLogs.at, from), lt(waterLogs.at, to))).orderBy(asc(waterLogs.at)),
    db.select().from(weights).where(and(eq(weights.memberId, memberId), gte(weights.at, addDays(to, -120)), lt(weights.at, to))).orderBy(asc(weights.at)),
    activeSupplements(db, memberId),
  ]);
  const doses = plan.length
    ? await db.select().from(supplementDoses).where(and(inArray(supplementDoses.supplementId, plan.map((p) => p.id)), eq(supplementDoses.day, day)))
    : [];
  return {
    enabled: !!s,
    telegramId: s?.telegramId ?? null,
    waterTargetMl: s?.waterTargetMl ?? 2500,
    heightCm: s?.heightCm ?? null,
    sex: s?.sex ?? null,
    day,
    water: water.map((w) => ({ id: w.id, at: w.at.toISOString(), ml: w.ml })),
    weights: weightRows.map((w) => ({ id: w.id, at: w.at.toISOString(), kg: w.grams / 1000 })),
    supplements: plan.map((p) => ({
      ...p,
      taken: Object.fromEntries(p.times.map((t) => [t, doses.find((d) => d.supplementId === p.id && d.time === t)?.takenAt.toISOString() ?? null])),
    })),
  };
}

export async function setFitnessSettings(db: Db, memberId: number, change: { enabled: boolean; telegramId?: string | null; waterTargetMl?: number; heightCm?: number | null; sex?: 'm' | 'f' | null }) {
  // Turning it off keeps everything; it comes back if it's turned on again.
  if (!change.enabled) return void (await db.delete(fitnessSettings).where(eq(fitnessSettings.memberId, memberId)));
  const { enabled: _on, ...rest } = change;
  const set = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  await db.insert(fitnessSettings).values({ memberId, ...set }).onConflictDoUpdate({ target: fitnessSettings.memberId, set: Object.keys(set).length ? set : { memberId } });
}

export const addWater = (db: Db, memberId: number, ml: number, at: Date, source: Source = 'app') => db.insert(waterLogs).values({ memberId, ml, at, source }).returning();
export const addWeight = (db: Db, memberId: number, kg: number, at: Date, source: Source = 'app') => db.insert(weights).values({ memberId, grams: Math.round(kg * 1000), at, source }).returning();

export async function saveSupplement(db: Db, memberId: number, input: SupplementInput, id?: number) {
  const values = { name: input.name, dose: input.dose, times: [...new Set(input.times)].sort(), note: input.note };
  if (id === undefined) return (await db.insert(supplements).values({ memberId, ...values }).returning())[0]!;
  return (await db.update(supplements).set(values).where(and(eq(supplements.id, id), eq(supplements.memberId, memberId))).returning())[0] ?? null;
}

/** Stops a supplement: off the plan and no more reminders, its history kept. */
export const stopSupplement = (db: Db, memberId: number, id: number) =>
  db.update(supplements).set({ active: false }).where(and(eq(supplements.id, id), eq(supplements.memberId, memberId)));

/** Ticks (or unticks) supplements for a day and time. Only this person's. */
export async function markTaken(db: Db, memberId: number, ids: number[], day: string, time: string, taken: boolean, source: Source = 'app') {
  const mine = (await activeSupplements(db, memberId)).filter((s) => ids.includes(s.id) && s.times.includes(time)).map((s) => s.id);
  if (!mine.length) return 0;
  if (taken) await db.insert(supplementDoses).values(mine.map((supplementId) => ({ supplementId, day, time, source }))).onConflictDoNothing();
  else await db.delete(supplementDoses).where(and(inArray(supplementDoses.supplementId, mine), eq(supplementDoses.day, day), eq(supplementDoses.time, time)));
  return mine.length;
}

const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const litres = (ml: number) => `${(ml / 1000).toLocaleString('en-GB', { maximumFractionDigits: 2 })} L`;

/**
 * A private message from someone who linked their Telegram on the Health tab: "82.4" is a weight, "água 500" water,
 * "undo" removes the last of those from the past hour (unless a blood pressure reading came after it: that one's
 * for the blood pressure log). Null = not for us.
 */
export async function fitnessFromTelegram(db: Db, m: Incoming): Promise<string | null> {
  const [who] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.telegramId, m.chatId));
  if (!who) return null;
  const parsed = parseHealthText(m.text);
  if (!parsed) return null;
  if (parsed.kind === 'weight') {
    await addWeight(db, who.memberId, parsed.kg, m.at, 'telegram');
    return `⚖️ ${parsed.kg.toLocaleString('en-GB')} kg at ${hhmm(m.at)}\nSend <i>undo</i> to remove it.`;
  }
  if (parsed.kind === 'water') {
    await addWater(db, who.memberId, parsed.ml, m.at, 'telegram');
    const day = await fitnessDay(db, who.memberId, dateKey(m.at));
    const total = day.water.reduce((s, w) => s + w.ml, 0);
    return `💧 +${parsed.ml} ml · ${litres(total)} of ${litres(day.waterTargetMl)} today${total >= day.waterTargetMl ? ' ✓' : ''}`;
  }
  const hourAgo = new Date(m.at.getTime() - 60 * 60_000);
  const [w] = await db.select().from(waterLogs).where(and(eq(waterLogs.memberId, who.memberId), gte(waterLogs.createdAt, hourAgo))).orderBy(desc(waterLogs.createdAt)).limit(1);
  const [k] = await db.select().from(weights).where(and(eq(weights.memberId, who.memberId), gte(weights.createdAt, hourAgo))).orderBy(desc(weights.createdAt)).limit(1);
  const last = [w && { kind: 'water' as const, row: w }, k && { kind: 'weight' as const, row: k }].filter((x) => !!x).sort((a, b) => b.row.createdAt.getTime() - a.row.createdAt.getTime())[0];
  const [bpLinked] = await db.select().from(bpSettings).where(eq(bpSettings.telegramId, m.chatId));
  if (bpLinked) {
    const [bp] = await db.select().from(bpReadings).where(eq(bpReadings.memberId, bpLinked.memberId)).orderBy(desc(bpReadings.createdAt)).limit(1);
    if (bp && (!last || bp.createdAt > last.row.createdAt)) return null; // the blood pressure log undoes its own
  }
  if (!last) return 'Nothing to undo (only the last hour’s weight or water can be undone here).';
  if (last.kind === 'water') {
    await db.delete(waterLogs).where(eq(waterLogs.id, last.row.id));
    return `Removed ${last.row.ml} ml of water from ${hhmm(last.row.at)}.`;
  }
  await db.delete(weights).where(eq(weights.id, last.row.id));
  return `Removed ${(last.row.grams / 1000).toLocaleString('en-GB')} kg from ${hhmm(last.row.at)}.`;
}

/** For someone linked on the Health tab whose message nothing understood. */
export async function fitnessHelp(db: Db, m: Incoming): Promise<string | null> {
  const [who] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.telegramId, m.chatId));
  if (!who || m.text.trim() === '/start') return null;
  return 'Send your weight like <b>82.4</b>, water like <b>água 500</b> (just <b>água</b> is a glass, 250 ml). Send <i>undo</i> to remove the last one.';
}

/** Supplement times due now (within LATE_MINUTES of the time), as "HH:MM". */
export function dueTimes(plan: Supplement[], now: Date): string[] {
  const minute = now.getHours() * 60 + now.getMinutes();
  const times = new Set(plan.flatMap((s) => s.times));
  return [...times].filter((t) => {
    const at = minutesOf(t);
    return at !== null && minute >= at && minute - at < LATE_MINUTES;
  }).sort();
}

export function reminderText(time: string, due: Supplement[]): string {
  return [`💊 <b>${time}</b>`, ...due.map((s) => `• ${esc(s.name)}${s.dose ? ` — ${esc(s.dose)}` : ''}${s.note ? ` <i>(${esc(s.note)})</i>` : ''}`)].join('\n');
}

/** Called every minute: each linked person gets one private message per supplement time, with a "Taken" button. */
export async function runSupplementReminders(db: Db, now = new Date()) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const day = dateKey(now);
  for (const who of await db.select().from(fitnessSettings)) {
    if (!who.telegramId) continue;
    const plan = await activeSupplements(db, who.memberId);
    for (const time of dueTimes(plan, now)) {
      const key = `sup:${who.memberId}:${day}:${time}`;
      const [sent] = await db.select().from(settings).where(eq(settings.key, key));
      if (sent) continue;
      const fit = await fitnessDay(db, who.memberId, day);
      const due = fit.supplements.filter((s) => s.times.includes(time) && !s.taken[time]);
      // Nothing left to take (ticked in the app already): remember it as done, no message.
      if (due.length && !(await sendTelegramButtons(reminderText(time, due), who.telegramId, [[{ text: '✓ Taken', data: `sup:${who.memberId}:${day}:${time}` }]]))) continue;
      await db.insert(settings).values({ key, value: now.toISOString() }).onConflictDoNothing();
    }
  }
  if (now.getHours() === 4 && now.getMinutes() === 0) {
    await db.delete(settings).where(and(like(settings.key, 'sup:%'), lt(settings.value, addDays(now, -30).toISOString())));
  }
}

/** "✓ Taken" under a reminder: ticks that time's supplements for that day, and the message says so. */
export async function supplementTap(db: Db, t: Tap): Promise<TapAnswer> {
  const m = t.data.match(/^sup:(\d+):(\d{4}-\d{2}-\d{2}):(\d{2}:\d{2})$/);
  if (!m) return null;
  const memberId = Number(m[1]);
  const [who] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.memberId, memberId));
  if (who?.telegramId !== t.chatId) return { toast: 'This reminder isn’t yours' };
  const [, , day, time] = m as unknown as [string, string, string, string];
  const plan = (await activeSupplements(db, memberId)).filter((s) => s.times.includes(time));
  await markTaken(db, memberId, plan.map((s) => s.id), day, time, true, 'telegram');
  return { toast: 'Saved ✓', edit: `${reminderText(time, plan)}\n✓ Taken at ${hhmm(t.at)}` };
}

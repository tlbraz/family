import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { KG, ML, normaliseTime } from '../../shared/fitness';
import type { Db } from '../db';
import { type AuthEnv, requireParent } from '../lib/auth';
import { addWater, addWeight, fitnessDay, fitnessSettingsOf, markTaken, saveSupplement, setFitnessSettings, stopSupplement } from '../lib/fitness';
import { monthProgress } from '../lib/progress';
import { dateKey } from '../lib/time';
import { members, waterLogs, weights } from '../schema';
import { problem } from './validation';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const at = z.string().datetime({ offset: true }).optional();
const SettingsSchema = z.object({
  enabled: z.boolean(),
  telegramId: z.string().trim().max(40).nullable().optional(),
  waterTargetMl: z.number().int().min(500).max(6000).optional(),
});
const WaterSchema = z.object({ ml: z.number().int().min(ML.min).max(ML.max), at });
const WeightSchema = z.object({ kg: z.number().min(KG.min).max(KG.max), at });
const SupplementSchema = z.object({
  name: z.string().trim().min(1).max(60),
  dose: z.string().trim().max(60).nullable().transform((s) => s || null),
  times: z.array(z.string()).min(1).max(6).transform((ts, ctx) => {
    const out = ts.map(normaliseTime);
    if (out.some((t) => t === null)) ctx.addIssue({ code: 'custom', message: 'Times look like 08:30' });
    return out.filter((t): t is string => !!t);
  }),
  note: z.string().trim().max(80).nullable().transform((s) => s || null),
});
const TakenSchema = z.object({ day, time: z.string().regex(/^\d{2}:\d{2}$/), taken: z.boolean(), ids: z.array(z.number().int()).min(1).max(30) });

/** The Health tab, under /api/fitness/:memberId. Health data: every route is for signed-in parents only. */
export function fitnessRoutes(db: Db) {
  const r = new Hono<AuthEnv>();
  r.use('*', requireParent);

  const adult = async (id: number) => {
    if (!Number.isInteger(id)) return null;
    const [m] = await db.select().from(members).where(eq(members.id, id));
    return m?.role === 'parent' ? m : null;
  };
  const today = () => dateKey(new Date());

  // ?day=YYYY-MM-DD (default today)
  r.get('/:id', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    const d = day.safeParse(c.req.query('day'));
    return c.json(await fitnessDay(db, m.id, d.success ? d.data : today()));
  });

  // The progress calendar: ?month=YYYY-MM (default this month).
  r.get('/:id/progress', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(c.req.query('month') ?? '') ? c.req.query('month')! : today().slice(0, 7);
    return c.json(await monthProgress(db, m.id, month, today()));
  });

  r.put('/:id/settings', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    const parsed = SettingsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await setFitnessSettings(db, m.id, parsed.data);
    return c.json(await fitnessDay(db, m.id, today()));
  });

  // Everything below needs the Health tab turned on for them.
  const on = async (id: number) => {
    const m = await adult(id);
    return m && (await fitnessSettingsOf(db, m.id)) ? m : null;
  };

  r.post('/:id/water', async (c) => {
    const m = await on(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Health is not turned on for them' }, 404);
    const parsed = WaterSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await addWater(db, m.id, parsed.data.ml, parsed.data.at ? new Date(parsed.data.at) : new Date());
    return c.json(await fitnessDay(db, m.id, today()), 201);
  });

  r.post('/:id/weight', async (c) => {
    const m = await on(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Health is not turned on for them' }, 404);
    const parsed = WeightSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await addWeight(db, m.id, parsed.data.kg, parsed.data.at ? new Date(parsed.data.at) : new Date());
    return c.json(await fitnessDay(db, m.id, today()), 201);
  });

  r.delete('/:id/:kind{water|weight}/:entry', async (c) => {
    const id = Number(c.req.param('id'));
    const entry = Number(c.req.param('entry'));
    if (!Number.isInteger(id) || !Number.isInteger(entry)) return c.json({ error: 'Bad id' }, 400);
    if (c.req.param('kind') === 'water') await db.delete(waterLogs).where(and(eq(waterLogs.id, entry), eq(waterLogs.memberId, id)));
    else await db.delete(weights).where(and(eq(weights.id, entry), eq(weights.memberId, id)));
    return c.body(null, 204);
  });

  r.post('/:id/supplements', async (c) => {
    const m = await on(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Health is not turned on for them' }, 404);
    const parsed = SupplementSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await saveSupplement(db, m.id, parsed.data);
    return c.json(await fitnessDay(db, m.id, today()), 201);
  });

  r.put('/:id/supplements/:sid', async (c) => {
    const m = await on(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Health is not turned on for them' }, 404);
    const parsed = SupplementSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    if (!(await saveSupplement(db, m.id, parsed.data, Number(c.req.param('sid'))))) return c.json({ error: 'Not found' }, 404);
    return c.json(await fitnessDay(db, m.id, today()));
  });

  r.delete('/:id/supplements/:sid', async (c) => {
    const m = await on(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Health is not turned on for them' }, 404);
    await stopSupplement(db, m.id, Number(c.req.param('sid')));
    return c.json(await fitnessDay(db, m.id, today()));
  });

  r.post('/:id/taken', async (c) => {
    const m = await on(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Health is not turned on for them' }, 404);
    const parsed = TakenSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await markTaken(db, m.id, parsed.data.ids, parsed.data.day, parsed.data.time, parsed.data.taken);
    return c.json(await fitnessDay(db, m.id, parsed.data.day));
  });

  return r;
}

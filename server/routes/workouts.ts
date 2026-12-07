import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { programWorkout } from '../../shared/liift';
import type { Db } from '../db';
import { aiEnabled, type ImageInput } from '../lib/ai';
import { ArrError, playerSessions, playOn } from '../lib/arr';
import { type AuthEnv, requireParent } from '../lib/auth';
import { dateKey } from '../lib/time';
import { addWorkoutLog, deleteWorkoutLog, listWorkoutLogs, updateWorkoutLog, workoutPhoto } from '../lib/workout-logs';
import { finishWorkout, findVideo, pickWorkout, planOf, saveSets, startPlan, stopPlan, workoutState } from '../lib/workouts';
import { members } from '../schema';
import { problem } from './validation';

const Slot = z.object({ week: z.number().int().min(1).max(8), day: z.number().int().min(1).max(5) });
const PlanSchema = z.object({ start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() }); // null = stop
const SetsSchema = Slot.extend({ sets: z.record(z.string().max(60), z.array(z.number().min(0).max(200).nullable()).max(3)) });
const FinishSchema = Slot.extend({ how: z.enum(['done', 'skipped', 'undo']) });
const PlaySchema = Slot.extend({ session: z.string().min(1).max(100) });
const UploadSchema = z.object({ image: z.object({ mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.string().min(100).max(7_000_000) }) });
const LogSchema = z.object({
  score: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Workouts on the Health tab, under /api/workouts/:memberId. Parents only (health data). */
export function workoutRoutes(db: Db) {
  const r = new Hono<AuthEnv>();
  r.use('*', requireParent);

  const adult = async (id: number) => {
    if (!Number.isInteger(id)) return null;
    const [m] = await db.select().from(members).where(eq(members.id, id));
    return m?.role === 'parent' ? m : null;
  };
  const today = () => dateKey(new Date());
  const withPlan = async (id: number) => {
    const m = await adult(id);
    return m && (await planOf(db, m.id)) ? m : null;
  };

  r.get('/:id', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    return m ? c.json(await workoutState(db, m.id, today())) : c.json({ error: 'Not found' }, 404);
  });

  // Start LIIFT MORE (from workout 1), or stop following it (start: null; what was logged is kept).
  r.put('/:id/plan', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    const parsed = PlanSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    if (parsed.data.start) await startPlan(db, m.id, parsed.data.start);
    else await stopPlan(db, m.id);
    return c.json(await workoutState(db, m.id, today()));
  });

  // Make any workout the one up next.
  r.post('/:id/pick', async (c) => {
    const m = await withPlan(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'No program started' }, 404);
    const parsed = Slot.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await pickWorkout(db, m.id, parsed.data.week, parsed.data.day);
    return c.json(await workoutState(db, m.id, today()));
  });

  r.put('/:id/sets', async (c) => {
    const m = await withPlan(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'No program started' }, 404);
    const parsed = SetsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await saveSets(db, m.id, programWorkout(parsed.data.week, parsed.data.day)!, parsed.data.sets, today());
    return c.json(await workoutState(db, m.id, today()));
  });

  r.post('/:id/finish', async (c) => {
    const m = await withPlan(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'No program started' }, 404);
    const parsed = FinishSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await finishWorkout(db, m.id, programWorkout(parsed.data.week, parsed.data.day)!, parsed.data.how, today());
    return c.json(await workoutState(db, m.id, today()));
  });

  // Play the workout's video on a Jellyfin player (the TV, while Jellyfin is open on it).
  r.post('/:id/play', async (c) => {
    const m = await withPlan(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'No program started' }, 404);
    const parsed = PlaySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    const video = await findVideo(programWorkout(parsed.data.week, parsed.data.day)!).catch(() => null);
    if (!video) return c.json({ error: 'That video isn’t in the Workouts library yet' }, 404);
    try {
      await playOn(parsed.data.session, { Id: video.id, Name: '', Type: 'Video' });
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, e instanceof ArrError ? 400 : 503);
    }
  });

  // Workouts logged from a photo of the plan (uploading one marks the day's workout).
  r.get('/:id/logs', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    return m ? c.json(await listWorkoutLogs(db, m.id, today())) : c.json({ error: 'Not found' }, 404);
  });

  r.post('/:id/logs', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    const parsed = UploadSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Add a JPEG, PNG or WebP photo (max 5 MB)' }, 400);
    const image = parsed.data.image as ImageInput;
    const { problem: reading } = aiEnabled() ? await addWorkoutLog(db, m.id, image, today()) : await addWorkoutLog(db, m.id, image, today(), () => Promise.reject(new Error('Reading photos is not set up')));
    return c.json({ ...(await listWorkoutLogs(db, m.id, today())), problem: reading }, 201);
  });

  r.patch('/:id/logs/:log', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    const parsed = LogSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: problem(parsed.error) }, 400);
    await updateWorkoutLog(db, m.id, Number(c.req.param('log')), { ...parsed.data, ...(parsed.data.score !== undefined ? { score: parsed.data.score || null } : {}) });
    return c.json(await listWorkoutLogs(db, m.id, today()));
  });

  r.delete('/:id/logs/:log', async (c) => {
    const m = await adult(Number(c.req.param('id')));
    if (!m) return c.json({ error: 'Not found' }, 404);
    await deleteWorkoutLog(db, m.id, Number(c.req.param('log')));
    return c.json(await listWorkoutLogs(db, m.id, today()));
  });

  r.get('/:id/logs/:log/photo', async (c) => {
    const p = await workoutPhoto(db, Number(c.req.param('id')), Number(c.req.param('log')));
    if (!p) return c.body(null, 404);
    return new Response(p.data, { headers: { 'content-type': p.mime, 'cache-control': 'private, max-age=86400' } });
  });

  // The players to offer (same list as the Watch tab).
  r.get('/:id/players', async (c) => c.json((await playerSessions().catch(() => [])).map(({ id, name }) => ({ id, name }))));

  return r;
}

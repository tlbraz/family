import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { nextWorkout, PROGRAM, programWorkout, videoWorkout, type ProgramWorkout, type WorkoutState } from '../../shared/liift';
import type { Db } from '../db';
import { liftSets, workoutPlans, workouts } from '../schema';
import { jellyfinEnabled, jellyfinFetch, jellyfinLink } from './arr';
import { watchForWorkout } from './hc';

// Workouts on the Health tab (for now: LIIFT MORE). The program is a sequence: the plan points at the workout up
// next and moves on when one is done or skipped, whatever the date; any workout can be picked as the next one.

const PROGRAM_ID = 'liift-more';
type Kg = number | null;
export type { WorkoutState };

export async function planOf(db: Db, memberId: number) {
  const [p] = await db.select().from(workoutPlans).where(eq(workoutPlans.memberId, memberId));
  return p ?? null;
}

const rowsOf = (db: Db, memberId: number) => db.select().from(workouts).where(and(eq(workouts.memberId, memberId), eq(workouts.program, PROGRAM_ID)));

// The Workouts library on Jellyfin, by path, for a few minutes.
let videos: { at: number; items: { id: string; week: number; day: number }[] } | null = null;
export async function findVideo(w: ProgramWorkout): Promise<{ id: string; url: string } | null> {
  if (!jellyfinEnabled()) return null;
  if (!videos || Date.now() - videos.at > 10 * 60_000) {
    const folders = await jellyfinFetch<{ Name: string; ItemId: string }[]>('/Library/VirtualFolders');
    const lib = folders.find((f) => f.Name === 'Workouts');
    const items = lib ? (await jellyfinFetch<{ Items: { Id: string; Path?: string }[] }>(`/Items?ParentId=${lib.ItemId}&Recursive=true&IncludeItemTypes=Video,Movie,Episode&Fields=Path`)).Items : [];
    videos = { at: Date.now(), items: items.flatMap((i) => { const slot = i.Path ? videoWorkout(i.Path) : null; return slot ? [{ id: i.Id, ...slot }] : []; }) };
  }
  const hit = videos.items.find((i) => i.week === w.week && i.day === w.day);
  return hit ? { id: hit.id, url: jellyfinLink(hit.id) } : null;
}
export const forgetVideos = () => void (videos = null);

const toKg = (sets: { set: number; grams: number }[]) => {
  const out: Kg[] = [null, null, null];
  for (const s of sets) if (s.set >= 1 && s.set <= 3) out[s.set - 1] = s.grams / 1000;
  return out;
};

export async function workoutState(db: Db, memberId: number, today: string): Promise<WorkoutState> {
  const plan = await planOf(db, memberId);
  if (!plan) return { plan: null, current: null, doneToday: [], program: [], finished: false };
  const rows = await rowsOf(db, memberId);
  const rowAt = (w: { week: number; day: number }) => rows.find((r) => r.week === w.week && r.dayOfWeek === w.day);
  const finished = (w: ProgramWorkout) => !!(rowAt(w)?.doneAt || rowAt(w)?.skipped);
  const allFinished = PROGRAM.every(finished);
  const w = allFinished ? null : programWorkout(plan.week, plan.day);

  let current: WorkoutState['current'] = null;
  if (w) {
    const row = rowAt(w);
    const keys = w.exercises.map((e) => e.key);
    const mine = row ? await db.select().from(liftSets).where(eq(liftSets.workoutId, row.id)) : [];
    // The previous time each exercise was done: the most recent other workout with weights for it.
    const before = keys.length
      ? await db
          .select({ exercise: liftSets.exercise, set: liftSets.set, grams: liftSets.grams, workoutId: liftSets.workoutId, day: workouts.day })
          .from(liftSets)
          .innerJoin(workouts, eq(liftSets.workoutId, workouts.id))
          .where(and(eq(workouts.memberId, memberId), inArray(liftSets.exercise, keys), ...(row ? [ne(workouts.id, row.id)] : [])))
          .orderBy(desc(workouts.day), desc(workouts.id))
      : [];
    const last: Record<string, { day: string; kg: Kg[] }> = {};
    for (const k of keys) {
      const hits = before.filter((b) => b.exercise === k);
      if (!hits.length) continue;
      const id = hits[0]!.workoutId;
      last[k] = { day: hits[0]!.day, kg: toKg(hits.filter((h) => h.workoutId === id)) };
    }
    current = {
      ...w,
      video: await findVideo(w).catch(() => null),
      sets: Object.fromEntries(keys.filter((k) => mine.some((s) => s.exercise === k)).map((k) => [k, toKg(mine.filter((s) => s.exercise === k))])),
      last,
      doneAt: row?.doneAt?.toISOString() ?? null,
    };
  }
  return {
    plan: { program: plan.program, start: plan.start },
    current,
    doneToday: await Promise.all(rows.filter((r) => r.day === today && r.doneAt).map(async (r) => {
      const p = programWorkout(r.week, r.dayOfWeek)!;
      return { week: p.week, day: p.day, title: p.title, hiit: p.hiit, watch: await watchForWorkout(db, memberId, { doneAt: r.doneAt, day: r.day }).catch(() => null) };
    })),
    program: PROGRAM.map((p) => {
      const r = rowAt(p);
      return { week: p.week, day: p.day, title: p.title, hiit: p.hiit, done: r?.doneAt ? r.day : null, skipped: !!r?.skipped && !r.doneAt, current: !!w && p.week === w.week && p.day === w.day };
    }),
    finished: allFinished,
  };
}

export async function startPlan(db: Db, memberId: number, start: string) {
  await db.insert(workoutPlans).values({ memberId, program: PROGRAM_ID, start }).onConflictDoUpdate({ target: workoutPlans.memberId, set: { start, week: 1, day: 1 } });
}

/** Stops following the program; what was logged is kept and comes back if it's started again. */
export const stopPlan = (db: Db, memberId: number) => db.delete(workoutPlans).where(eq(workoutPlans.memberId, memberId));

/** Makes any workout the one up next. */
export const pickWorkout = (db: Db, memberId: number, week: number, day: number) =>
  db.update(workoutPlans).set({ week, day }).where(eq(workoutPlans.memberId, memberId));

/** The row for a program workout, created when first needed (dated today). */
async function rowFor(db: Db, memberId: number, w: ProgramWorkout, today: string) {
  const [row] = await db
    .insert(workouts)
    .values({ memberId, program: PROGRAM_ID, week: w.week, dayOfWeek: w.day, title: `${w.title}${w.hiit ? ' (LIFT/HIIT)' : ''}`, day: today })
    .onConflictDoUpdate({ target: [workouts.memberId, workouts.program, workouts.week, workouts.dayOfWeek], set: { day: today } })
    .returning();
  return row!;
}

/** Weights for some exercises of a workout (kg per set; null clears a set). */
export async function saveSets(db: Db, memberId: number, w: ProgramWorkout, sets: Record<string, Kg[]>, today: string) {
  const known = new Set(w.exercises.map((e) => e.key));
  const row = await rowFor(db, memberId, w, today);
  for (const [exercise, kgs] of Object.entries(sets)) {
    if (!known.has(exercise)) continue;
    await db.delete(liftSets).where(and(eq(liftSets.workoutId, row.id), eq(liftSets.exercise, exercise)));
    const values = kgs.slice(0, 3).map((kg, i) => (kg === null ? null : { workoutId: row.id, exercise, set: i + 1, grams: Math.round(kg * 1000) })).filter((v) => v !== null);
    if (values.length) await db.insert(liftSets).values(values);
  }
}

/**
 * Done (or skipped) a workout: the plan moves on to the next one not done or skipped. Undoing it makes it the one up
 * next again.
 */
export async function finishWorkout(db: Db, memberId: number, w: ProgramWorkout, how: 'done' | 'skipped' | 'undo', today: string) {
  const row = await rowFor(db, memberId, w, today);
  await db.update(workouts).set({ doneAt: how === 'done' ? new Date() : null, skipped: how === 'skipped' }).where(eq(workouts.id, row.id));
  if (how === 'undo') return pickWorkout(db, memberId, w.week, w.day);
  const rows = await rowsOf(db, memberId);
  const next = nextWorkout(w.week, w.day, (p) => rows.some((r) => r.week === p.week && r.dayOfWeek === p.day && (r.doneAt || r.skipped)));
  if (next) await pickWorkout(db, memberId, next.week, next.day);
}

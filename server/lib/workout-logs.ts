import { and, desc, eq, isNotNull } from 'drizzle-orm';
import type { WorkoutLog, WorkoutLogs } from '../../shared/fitness';
import type { Db } from '../db';
import { fitnessSettings, settings, workoutLogs, workouts } from '../schema';
import { readWorkout, type ImageInput } from './ai';
import { watchForWorkout } from './hc';
import { sendTelegram } from './telegram';
import { addDays, dateKey, parseDateKey } from './time';

// Workouts logged from a photo of the plan (Catarina's CrossFit: the coach posts it, the times vary). Uploading it marks
// the day's workout; Claude reads the plan off the picture when it can. And a nudge on Telegram after a few days with
// no workout at all (photo or program).

const toLog = (r: typeof workoutLogs.$inferSelect): WorkoutLog => ({
  id: r.id, day: r.day, title: r.title, planDate: r.planDate, sections: r.sections, score: r.score, notes: r.notes, hasPhoto: !!r.photo,
});

/** The last day someone worked out: a photo logged, or a program workout done. */
export async function lastWorkoutDay(db: Db, memberId: number): Promise<string | null> {
  const [log] = await db.select({ day: workoutLogs.day }).from(workoutLogs).where(eq(workoutLogs.memberId, memberId)).orderBy(desc(workoutLogs.day)).limit(1);
  const [done] = await db.select({ day: workouts.day }).from(workouts).where(and(eq(workouts.memberId, memberId), isNotNull(workouts.doneAt))).orderBy(desc(workouts.day)).limit(1);
  return [log?.day, done?.day].filter((d): d is string => !!d).sort().at(-1) ?? null;
}

export async function listWorkoutLogs(db: Db, memberId: number, today: string): Promise<WorkoutLogs> {
  const rows = await db.select().from(workoutLogs).where(eq(workoutLogs.memberId, memberId)).orderBy(desc(workoutLogs.day), desc(workoutLogs.id)).limit(30);
  const t = parseDateKey(today);
  const monday = dateKey(addDays(t, -((t.getDay() + 6) % 7)));
  const done = await db.select({ day: workouts.day }).from(workouts).where(and(eq(workouts.memberId, memberId), isNotNull(workouts.doneAt)));
  const days = new Set([...rows.map((r) => r.day), ...done.map((d) => d.day)].filter((d) => d >= monday && d <= today));
  const logs = await Promise.all(rows.map(async (r, i) => ({ ...toLog(r), watch: i < 10 ? await watchForWorkout(db, memberId, { day: r.day }).catch(() => null) : null })));
  return { logs, lastWorkout: await lastWorkoutDay(db, memberId), thisWeek: days.size };
}

/**
 * Saves a workout from a photo of the plan, dated `day` (it's done once it's uploaded), then lets Claude read it.
 * Gives back the log and, when the reading failed, why (the workout is saved either way).
 */
export async function addWorkoutLog(db: Db, memberId: number, image: ImageInput, day: string, read = readWorkout): Promise<{ log: WorkoutLog; problem: string | null }> {
  const [row] = await db.insert(workoutLogs).values({ memberId, day, title: 'Workout', mime: image.mediaType, photo: image.data }).returning();
  try {
    const r = await read(image);
    const planDate = /^\d{4}-\d{2}-\d{2}$/.test(r.date ?? '') ? r.date! : null;
    // The date on the plan is the day it was done (it lines up with the watch), when it's a recent one.
    const done = planDate && planDate <= day && planDate >= dateKey(addDays(parseDateKey(day), -14)) ? planDate : day;
    const [updated] = await db
      .update(workoutLogs)
      .set({ day: done, title: r.title.slice(0, 120) || 'Workout', planDate, sections: r.sections.slice(0, 12).map((s) => ({ name: s.name.slice(0, 80), lines: s.lines.slice(0, 30).map((l) => l.slice(0, 200)) })) })
      .where(eq(workoutLogs.id, row!.id))
      .returning();
    return { log: toLog(updated!), problem: null };
  } catch (e) {
    return { log: toLog(row!), problem: (e as Error).message };
  }
}

export async function updateWorkoutLog(db: Db, memberId: number, id: number, change: { score?: string | null; notes?: string | null; day?: string }) {
  await db.update(workoutLogs).set(change).where(and(eq(workoutLogs.id, id), eq(workoutLogs.memberId, memberId)));
}

export const deleteWorkoutLog = (db: Db, memberId: number, id: number) => db.delete(workoutLogs).where(and(eq(workoutLogs.id, id), eq(workoutLogs.memberId, memberId)));

export async function workoutPhoto(db: Db, memberId: number, id: number) {
  const [row] = await db.select({ mime: workoutLogs.mime, photo: workoutLogs.photo }).from(workoutLogs).where(and(eq(workoutLogs.id, id), eq(workoutLogs.memberId, memberId)));
  return row?.photo ? { mime: row.mime ?? 'image/jpeg', data: Buffer.from(row.photo, 'base64') } : null;
}

// ---- Nudges --------------------------------------------------------------------------------------------------------

export const NUDGE_AFTER_DAYS = 3; // days without any workout before a nudge
const NUDGE_EVERY_DAYS = 2; // then at most every other day
const NUDGE_AT = '19:00';

const NUDGES = [
  (n: number) => `🏋️ ${n} days without a workout. The box misses you! Upload the plan when you're done 💪`,
  (n: number) => `👀 ${n} days off… one session today and you're back on track.`,
  (n: number) => `💪 Your muscles called: they're bored. ${n} days since the last workout.`,
  (n: number) => `🔥 ${n} days of rest is plenty. Today's a good day to move!`,
];

/** The nudge for someone whose last workout was `last` (null: never), or null when no nudge is due today. */
export function nudgeFor(last: string | null, today: string, lastNudge: string | null): string | null {
  if (!last) return null; // not started yet: nothing to nudge about
  const days = Math.round((parseDateKey(today).getTime() - parseDateKey(last).getTime()) / 86_400_000);
  if (days < NUDGE_AFTER_DAYS) return null;
  if (lastNudge && lastNudge > last && Math.round((parseDateKey(today).getTime() - parseDateKey(lastNudge).getTime()) / 86_400_000) < NUDGE_EVERY_DAYS) return null;
  return NUDGES[days % NUDGES.length]!(days);
}

/** Called every minute: at 19:00, a private nudge to whoever has gone a few days without working out. */
export async function runWorkoutNudges(db: Db, now = new Date()) {
  if (!process.env.TELEGRAM_BOT_TOKEN) return;
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (hhmm !== NUDGE_AT) return;
  const today = dateKey(now);
  for (const who of await db.select().from(fitnessSettings)) {
    if (!who.telegramId) continue;
    const key = `nudge:${who.memberId}`;
    const [prev] = await db.select().from(settings).where(eq(settings.key, key));
    const text = nudgeFor(await lastWorkoutDay(db, who.memberId), today, prev?.value ?? null);
    if (text && (await sendTelegram(text, who.telegramId))) {
      await db.insert(settings).values({ key, value: today }).onConflictDoUpdate({ target: settings.key, set: { value: today } });
    }
  }
}

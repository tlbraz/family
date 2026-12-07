import { and, eq, gte, isNotNull, lt } from 'drizzle-orm';
import { dayStatus, type ProgressDay, type ProgressMonth } from '../../shared/fitness';
import type { Db } from '../db';
import { fitnessSettings, supplementDoses, supplements, waterLogs, workoutLogs, workouts } from '../schema';
import { addDays, dateKey, parseDateKey } from './time';

// The progress calendar on the Health tab: each day coloured by the daily goals met (water target, all supplements),
// workout days marked, and the streak of days with every goal met.

export async function monthProgress(db: Db, memberId: number, month: string, today: string): Promise<ProgressMonth> {
  const [s] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.memberId, memberId));
  const target = s?.waterTargetMl ?? 2500;
  const startedOn = s ? dateKey(s.createdAt) : today;
  const first = parseDateKey(`${month}-01`);
  const next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
  // Reach back far enough for the streak (it may run into the month before).
  const from = addDays(first, -60);

  const [water, plan, doseRows, done, logs] = await Promise.all([
    db.select({ at: waterLogs.at, ml: waterLogs.ml }).from(waterLogs).where(and(eq(waterLogs.memberId, memberId), gte(waterLogs.at, from), lt(waterLogs.at, next))),
    db.select().from(supplements).where(eq(supplements.memberId, memberId)),
    db
      .select({ day: supplementDoses.day, supplementId: supplementDoses.supplementId })
      .from(supplementDoses)
      .innerJoin(supplements, eq(supplementDoses.supplementId, supplements.id))
      .where(and(eq(supplements.memberId, memberId), gte(supplementDoses.day, dateKey(from)), lt(supplementDoses.day, dateKey(next)))),
    db.select({ day: workouts.day, title: workouts.title }).from(workouts).where(and(eq(workouts.memberId, memberId), isNotNull(workouts.doneAt), gte(workouts.day, dateKey(from)), lt(workouts.day, dateKey(next)))),
    db.select({ day: workoutLogs.day, title: workoutLogs.title }).from(workoutLogs).where(and(eq(workoutLogs.memberId, memberId), gte(workoutLogs.day, dateKey(from)), lt(workoutLogs.day, dateKey(next)))),
  ]);

  const waterBy = new Map<string, number>();
  for (const w of water) waterBy.set(dateKey(w.at), (waterBy.get(dateKey(w.at)) ?? 0) + w.ml);
  const active = plan.filter((p) => p.active);
  const activeIds = new Set(active.map((p) => p.id));
  const workoutBy = new Map<string, string>();
  for (const w of [...done, ...logs]) workoutBy.set(w.day, workoutBy.has(w.day) ? `${workoutBy.get(w.day)} + ${w.title}` : w.title);

  const dayOf = (d: string): ProgressDay => {
    // Planned: the supplements on the plan now that were already on it that day (a new one doesn't spoil the past).
    const planned = active.filter((p) => dateKey(p.createdAt) <= d).reduce((n, p) => n + p.times.length, 0);
    const taken = Math.min(planned, doseRows.filter((r) => r.day === d && activeIds.has(r.supplementId)).length);
    const base = { day: d, water: waterBy.get(d) ?? 0, supplements: { taken, planned }, workout: workoutBy.get(d) ?? null };
    const status = d > today ? 'future' : d < startedOn ? 'off' : dayStatus(base, target) === 'all' ? 'all' : d === today ? 'today' : dayStatus(base, target);
    return { ...base, status };
  };

  const days: ProgressDay[] = [];
  for (let d = first; d < next; d = addDays(d, 1)) days.push(dayOf(dateKey(d)));

  // The streak: back from today (or yesterday, while today isn't done yet) over days with every goal met.
  let streak = 0;
  let d = parseDateKey(today);
  if (dayOf(today).status !== 'all') d = addDays(d, -1);
  while (d >= from && dateKey(d) >= startedOn && dayOf(dateKey(d)).status === 'all') {
    streak++;
    d = addDays(d, -1);
  }
  return { month, waterTargetMl: target, days, streak, workouts: days.filter((x) => x.workout).length };
}

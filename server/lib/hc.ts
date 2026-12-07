import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { BodyStats, HcStatus, WatchDay, WorkoutWatch } from '../../shared/fitness';
import type { Db } from '../db';
import { fitnessSettings, healthRecords, weights } from '../schema';
import { addDays, parseDateKey } from './time';

// Health Connect on the phones (Pixel Watch via Fitbit, the Renpho scale) → the "HC Webhook" app → POST /api/hc with
// the person's key in X-Family-Key. Every record is stored once, keyed by Health Connect's own id (an edit or a resend
// replaces it; the app's `deleted` list removes). The app only pushes the last 48 h, so history comes in once through
// its local server on the home Wi-Fi (importFromPhone).

export const HC_HEADER = 'x-family-key';
export const BMR_KCAL_PER_WATT = 86_400 / 4_184; // Health Connect gives BMR in watts

type Rec = Record<string, unknown> & { metadata?: { id?: string; data_origin?: string } };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const when = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);

// The types kept, and how to read their main number. (Raw heart rate samples are left out: thousands a day.)
const TYPES: Record<string, (r: Rec) => number | null> = {
  steps: (r) => num(r.count),
  active_calories: (r) => num(r.calories),
  // total_calories left out: the watch writes one per minute (43,000 a month) and nothing here uses it.
  distance: (r) => num(r.meters),
  weight: (r) => num(r.kilograms),
  body_fat: (r) => num(r.percentage),
  lean_body_mass: (r) => num(r.kilograms),
  bone_mass: (r) => num(r.kilograms),
  basal_metabolic_rate: (r) => num(r.watts),
  height: (r) => num(r.meters),
  resting_heart_rate: (r) => num(r.bpm),
  heart_rate_variability: (r) => num(r.rmssd_millis) ?? num(r.avg),
  oxygen_saturation: (r) => num(r.percentage) ?? num(r.avg),
  vo2_max: (r) => num(r.ml_per_kg_per_min),
  sleep: (r) => num(r.duration_seconds),
  exercise: (r) => num(r.duration_seconds),
};

/** Start and end of a record: start_time/end_time, or time; sleep has session_end_time and a duration. */
export function span(type: string, r: Rec): { start: Date; end: Date | null } | null {
  if (type === 'sleep') {
    const end = when(r.session_end_time) ?? when(r.end_time);
    const stages = Array.isArray(r.stages) ? (r.stages as Rec[]) : [];
    const start = when(r.start_time) ?? when(stages[0]?.start_time) ?? (end && num(r.duration_seconds) ? new Date(end.getTime() - num(r.duration_seconds)! * 1000) : null);
    return start ? { start, end } : null;
  }
  const start = when(r.start_time) ?? when(r.time);
  return start ? { start, end: when(r.end_time) } : null;
}

/** Stores one payload from the app (or from its local server). Gives back how many records were kept / removed. */
export async function ingestHc(db: Db, memberId: number, payload: Record<string, unknown>) {
  let stored = 0;
  let removed = 0;
  for (const [type, read] of Object.entries(TYPES)) {
    const list = payload[type];
    if (!Array.isArray(list)) continue;
    const rows = [];
    for (const r of list as Rec[]) {
      const s = span(type, r);
      if (!s) continue;
      const hcId = r.metadata?.id ? String(r.metadata.id) : `${type}@${s.start.toISOString()}`;
      const { metadata: _m, ...rest } = r;
      rows.push({ memberId, type, hcId, start: s.start, end: s.end, value: read(r), data: type === 'sleep' || type === 'exercise' ? rest : null, source: r.metadata?.data_origin ? String(r.metadata.data_origin) : null });
    }
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      await db
        .insert(healthRecords)
        .values(chunk)
        .onConflictDoUpdate({
          target: [healthRecords.memberId, healthRecords.type, healthRecords.hcId],
          set: { start: sql`excluded.start`, end: sql`excluded."end"`, value: sql`excluded.value`, data: sql`excluded.data`, source: sql`excluded.source`, updatedAt: new Date() },
        });
      stored += chunk.length;
    }
  }
  if (Array.isArray(payload.deleted)) {
    for (const d of payload.deleted as { type?: string; id?: string }[]) {
      if (!d?.type || !d.id) continue;
      const res = await db.delete(healthRecords).where(and(eq(healthRecords.memberId, memberId), eq(healthRecords.type, d.type), eq(healthRecords.hcId, String(d.id)))).returning({ id: healthRecords.id });
      removed += res.length;
    }
  }
  return { stored, removed };
}

export async function memberForKey(db: Db, key: string | undefined) {
  if (!key || key.length < 20) return null;
  const [s] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.hcKey, key));
  return s?.memberId ?? null;
}

export async function newHcKey(db: Db, memberId: number) {
  const key = randomBytes(24).toString('base64url');
  await db.update(fitnessSettings).set({ hcKey: key }).where(eq(fitnessSettings.memberId, memberId));
  return key;
}

export async function hcStatus(db: Db, memberId: number, publicUrl: string): Promise<HcStatus> {
  const [s] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.memberId, memberId));
  const [stats] = await db
    .select({ n: sql<number>`count(*)::int`, last: sql<Date | null>`max(${healthRecords.updatedAt})` })
    .from(healthRecords)
    .where(eq(healthRecords.memberId, memberId));
  return { url: `${publicUrl.replace(/\/+$/, '')}/api/hc`, header: 'X-Family-Key', key: s?.hcKey ?? null, lastSync: stats?.last ? new Date(stats.last).toISOString() : null, records: stats?.n ?? 0 };
}

/**
 * History the app won't push (it only sends the last 48 h): read once from its local server on the home Wi-Fi,
 * http://<phone>:8787/?days=N, and stored like a push. Only private addresses (the phone on the LAN).
 */
export async function importFromPhone(db: Db, memberId: number, address: string, days: number, get: typeof fetch = fetch) {
  const host = address.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const m = host.match(/^((?:10|127)\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})(?::(\d{2,5}))?$/);
  if (!m) throw new Error('Use the phone’s address on the home Wi-Fi, like 192.168.1.50:8787');
  const res = await get(`http://${m[1]}:${m[2] ?? '8787'}/?days=${Math.max(1, Math.min(365, Math.round(days)))}`, { signal: AbortSignal.timeout(120_000) }).catch((e: Error) => {
    throw new Error(`Couldn't reach the phone (${(e as Error & { cause?: { code?: string } }).cause?.code ?? e.message}). Is the app's local server on, and the phone on the home Wi-Fi?`);
  });
  if (!res.ok) throw new Error(`The phone answered ${res.status}`);
  return ingestHc(db, memberId, (await res.json()) as Record<string, unknown>);
}

// ---- What the tab shows --------------------------------------------------------------------------------------------

const records = (db: Db, memberId: number, types: string[], from: Date, to: Date) =>
  db.select().from(healthRecords).where(and(eq(healthRecords.memberId, memberId), inArray(healthRecords.type, types), gte(healthRecords.start, from), lt(healthRecords.start, to))).orderBy(healthRecords.start);

/** Totals that several apps may each write (phone and watch both count steps): the biggest source's total. */
function bySource(rows: { source: string | null; value: number | null }[]) {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(r.source ?? '', (totals.get(r.source ?? '') ?? 0) + (r.value ?? 0));
  return totals.size ? Math.max(...totals.values()) : null;
}

/** The latest weigh-in with what the scale measured at the same time, and the weight over 120 days. */
export async function bodyStats(db: Db, memberId: number, now = new Date()): Promise<BodyStats | null> {
  const [s] = await db.select().from(fitnessSettings).where(eq(fitnessSettings.memberId, memberId));
  // The last 120 days, reaching further back for the latest weigh-in when it's older (the scale stopped syncing…).
  const [lastScale] = await db.select({ start: healthRecords.start }).from(healthRecords).where(and(eq(healthRecords.memberId, memberId), eq(healthRecords.type, 'weight'))).orderBy(desc(healthRecords.start)).limit(1);
  const [lastTyped] = await db.select({ at: weights.at }).from(weights).where(eq(weights.memberId, memberId)).orderBy(desc(weights.at)).limit(1);
  const latest = Math.max(lastScale?.start.getTime() ?? 0, lastTyped?.at.getTime() ?? 0);
  const since = new Date(Math.min(addDays(now, -120).getTime(), latest ? latest - 86_400_000 : Infinity));
  const rows = await records(db, memberId, ['weight', 'body_fat', 'lean_body_mass', 'bone_mass', 'basal_metabolic_rate'], since, addDays(now, 1));
  const typed = await db.select().from(weights).where(and(eq(weights.memberId, memberId), gte(weights.at, since)));
  const points = [
    ...rows.filter((r) => r.type === 'weight' && r.value).map((r) => ({ at: r.start, kg: r.value! })),
    ...typed.map((w) => ({ at: w.at, kg: w.grams / 1000 })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  if (!points.length) return null;
  const last = points.at(-1)!;
  const near = (type: string) => rows.filter((r) => r.type === type && r.value !== null && Math.abs(r.start.getTime() - last.at.getTime()) < 15 * 60_000).at(-1)?.value ?? null;
  const fatNear = (at: Date) => rows.find((r) => r.type === 'body_fat' && Math.abs(r.start.getTime() - at.getTime()) < 15 * 60_000)?.value ?? null;
  const [h] = await db.select().from(healthRecords).where(and(eq(healthRecords.memberId, memberId), eq(healthRecords.type, 'height'))).orderBy(desc(healthRecords.start)).limit(1);
  const heightCm = s?.heightCm ?? (h?.value ? Math.round(h.value * 100) : null);
  const fat = near('body_fat');
  const month = points.filter((p) => Math.abs(last.at.getTime() - p.at.getTime() - 30 * 86_400_000) < 7 * 86_400_000);
  const then = month.length ? month.reduce((a, p) => a + p.kg, 0) / month.length : null;
  const bmr = near('basal_metabolic_rate');
  const round1 = (n: number) => Math.round(n * 10) / 10;
  return {
    at: last.at.toISOString(),
    weightKg: round1(last.kg),
    bmi: heightCm ? round1(last.kg / (heightCm / 100) ** 2) : null,
    bodyFatPct: fat !== null ? round1(fat) : null,
    fatKg: fat !== null ? round1((last.kg * fat) / 100) : null,
    leanKg: near('lean_body_mass') !== null ? round1(near('lean_body_mass')!) : null,
    boneKg: near('bone_mass') !== null ? round1(near('bone_mass')!) : null,
    bmrKcal: bmr !== null ? Math.round(bmr * BMR_KCAL_PER_WATT) : null,
    change30: then !== null ? round1(last.kg - then) : null,
    heightCm,
    sex: s?.sex ?? null,
    history: points.map((p) => ({ at: p.at.toISOString(), kg: round1(p.kg), fat: fatNear(p.at) })),
  };
}

/**
 * A sleep stage as Health Connect writes it: a number (SleepSessionRecord: 1 awake, 2 sleeping, 3 out of bed, 4 light,
 * 5 deep, 6 REM, 7 awake in bed) or, from other apps, a name.
 */
export function sleepStage(stage: unknown): 'deep' | 'rem' | 'light' | 'awake' | null {
  const s = String(stage ?? '').toLowerCase();
  if (s === '5' || s.includes('deep')) return 'deep';
  if (s === '6' || s.includes('rem')) return 'rem';
  if (s === '4' || s === '2' || s.includes('light') || s === 'sleeping') return 'light';
  if (s === '1' || s === '3' || s === '7' || s.includes('awake') || s.includes('out_of_bed')) return 'awake';
  return null;
}

/** The night's sleep: the longest session ending between `from` (noon the day before) and `to` (that evening). */
export const nightOf = <T extends { end: Date | null; value: number | null }>(sleeps: T[], from: Date, to: Date) =>
  sleeps.filter((r) => r.end && r.end >= from && r.end < to).sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];

/** Steps, active calories and the night's sleep for a day (YYYY-MM-DD), resting heart rate and HRV (latest). */
export async function watchDay(db: Db, memberId: number, day: string): Promise<WatchDay> {
  const from = parseDateKey(day);
  const to = addDays(from, 1);
  const [counts, sleeps, latest, [stats]] = await Promise.all([
    records(db, memberId, ['steps', 'active_calories'], from, to),
    records(db, memberId, ['sleep'], addDays(from, -1), to),
    db.select().from(healthRecords).where(and(eq(healthRecords.memberId, memberId), inArray(healthRecords.type, ['resting_heart_rate', 'heart_rate_variability']), lt(healthRecords.start, to), gte(healthRecords.start, addDays(from, -3)))).orderBy(desc(healthRecords.start)),
    db.select({ last: sql<Date | null>`max(${healthRecords.updatedAt})` }).from(healthRecords).where(eq(healthRecords.memberId, memberId)),
  ]);
  // The night that ended that day: the longest sleep session ending between noon the day before and that evening.
  const noonBefore = new Date(from.getTime() - 12 * 3_600_000);
  const evening = new Date(from.getTime() + 18 * 3_600_000);
  const night = nightOf(sleeps, noonBefore, evening);
  let sleep: WatchDay['sleep'] = null;
  if (night?.value) {
    const stages = (Array.isArray(night.data?.stages) ? night.data!.stages : []) as { stage?: unknown; duration_seconds?: number }[];
    const mins = (kind: string) => Math.round(stages.filter((s) => sleepStage(s.stage) === kind).reduce((a, s) => a + (s.duration_seconds ?? 0), 0) / 60);
    sleep = { minutes: Math.round(night.value / 60), deep: mins('deep'), rem: mins('rem'), light: mins('light'), awake: mins('awake'), end: night.end!.toISOString() };
  }
  return {
    steps: bySource(counts.filter((r) => r.type === 'steps')),
    activeKcal: bySource(counts.filter((r) => r.type === 'active_calories')) !== null ? Math.round(bySource(counts.filter((r) => r.type === 'active_calories'))!) : null,
    sleep,
    restingHr: latest.find((r) => r.type === 'resting_heart_rate')?.value ?? null,
    hrv: latest.find((r) => r.type === 'heart_rate_variability')?.value !== undefined ? Math.round(latest.find((r) => r.type === 'heart_rate_variability')!.value!) : null,
    lastSync: stats?.last ? new Date(stats.last).toISOString() : null,
  };
}

/**
 * What the watch recorded for a workout: the exercise session closest to when "Done" was pressed (it ended within two
 * hours before, or half an hour after), or, with only a day (a photo of the plan), that day's longest session.
 */
export async function watchForWorkout(db: Db, memberId: number, at: { doneAt?: Date | null; day: string }): Promise<WorkoutWatch | null> {
  const from = at.doneAt ? new Date(at.doneAt.getTime() - 5 * 3_600_000) : parseDateKey(at.day);
  const to = at.doneAt ? new Date(at.doneAt.getTime() + 30 * 60_000) : addDays(parseDateKey(at.day), 1);
  const sessions = (await records(db, memberId, ['exercise'], from, to)).filter((r) => r.value && r.value >= 600);
  const pick = at.doneAt
    ? sessions
        .filter((r) => r.end && r.end.getTime() >= at.doneAt!.getTime() - 2 * 3_600_000 && r.end.getTime() <= at.doneAt!.getTime() + 30 * 60_000)
        .sort((a, b) => Math.abs(a.end!.getTime() - at.doneAt!.getTime()) - Math.abs(b.end!.getTime() - at.doneAt!.getTime()))[0]
    : sessions.sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
  if (!pick) return null;
  const kcalRows = pick.end ? await records(db, memberId, ['active_calories'], pick.start, pick.end) : [];
  const kcal = bySource(kcalRows);
  return {
    minutes: Math.round(pick.value! / 60),
    avgHr: num(pick.data?.avg_heart_rate_bpm),
    maxHr: num(pick.data?.max_heart_rate_bpm),
    kcal: kcal !== null ? Math.round(kcal) : null,
  };
}


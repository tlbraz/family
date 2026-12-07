// The Health tab, step 1: weight, water and supplements, per adult (only ever served to signed-in parents).

export interface WeightEntry {
  id: number;
  at: string; // ISO
  kg: number;
}

export interface WaterEntry {
  id: number;
  at: string; // ISO
  ml: number;
}

export interface Supplement {
  id: number;
  name: string;
  dose: string | null; // as on the label: "5 g", "1 capsule"
  times: string[]; // "08:30", sorted
  note: string | null; // "with food"
}

export interface SupplementDay extends Supplement {
  taken: Record<string, string | null>; // time → when it was ticked (ISO), or null
}

export interface FitnessDay {
  enabled: boolean;
  telegramId: string | null; // their private chat with the bot: reminders and logging by message
  waterTargetMl: number;
  heightCm: number | null;
  sex: 'm' | 'f' | null; // for the body-fat ranges
  day: string; // YYYY-MM-DD
  water: WaterEntry[]; // that day, oldest first
  weights: WeightEntry[]; // the last 120 days, oldest first
  supplements: SupplementDay[];
}

export interface SupplementInput {
  name: string;
  dose: string | null;
  times: string[];
  note: string | null;
}

export const KG = { min: 30, max: 250 };
export const ML = { min: 50, max: 3000 };
export const GLASS_ML = 250;

const num = (s: string) => Number(s.replace(',', '.'));

/**
 * What someone sent the bot, if it's for the Health tab:
 * weight — "82.4", "82,4 kg", "peso 82.4"; water — "água", "água 500", "500 ml", "0,5 l", "agua 1.5l"; "undo".
 * Null when it's something else (e.g. a blood pressure reading).
 */
export function parseHealthText(text: string): { kind: 'weight'; kg: number } | { kind: 'water'; ml: number } | { kind: 'undo' } | null {
  const t = text.trim().toLowerCase();
  if (/^(undo|desfazer|apagar)$/.test(t)) return { kind: 'undo' };

  const water = t.match(/^(?:💧|[aá]gua|water)\s*(?:(\d+(?:[.,]\d+)?)\s*(ml|l|lt|litros?)?)?$/) ?? t.match(/^(\d+(?:[.,]\d+)?)\s*(ml|l|lt|litros?)$/);
  if (water) {
    const n = water[1] ? num(water[1]) : GLASS_ML;
    const unit = water[2] ?? (n <= 5 ? 'l' : 'ml');
    const ml = Math.round(unit === 'ml' ? n : n * 1000);
    return ml >= ML.min && ml <= ML.max ? { kind: 'water', ml } : null;
  }

  const weight = t.match(/^(?:peso|weight)?\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:kg|kgs|quilos?)?$/);
  if (weight) {
    const kg = num(weight[1]!);
    return kg >= KG.min && kg <= KG.max ? { kind: 'weight', kg: Math.round(kg * 10) / 10 } : null;
  }
  return null;
}

/** "08:30" → minutes after midnight; null when it isn't a time. */
export function minutesOf(time: string): number | null {
  const m = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** "8h30", "8:30", "21" → "08:30", "21:00"; null when it isn't a time. */
export function normaliseTime(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})(?:[:h.](\d{2}))?h?$/i);
  if (!m) return null;
  const t = `${m[1]!.padStart(2, '0')}:${m[2] ?? '00'}`;
  return minutesOf(t) === null ? null : t;
}

/** A workout logged from a photo of the plan (e.g. the CrossFit coach's): uploading it marks the day's workout. */
export interface WorkoutLog {
  id: number;
  day: string; // YYYY-MM-DD, the day it was done (uploaded)
  title: string;
  planDate: string | null; // the date written on the plan
  sections: { name: string; lines: string[] }[];
  score: string | null;
  notes: string | null;
  hasPhoto: boolean;
  watch?: WorkoutWatch | null; // what the watch recorded that day
}

export interface WorkoutLogs {
  logs: WorkoutLog[]; // newest first
  lastWorkout: string | null; // the last day with any workout (photo or program)
  thisWeek: number; // workout days since Monday
}

/** One day on the progress calendar. */
export interface ProgressDay {
  day: string; // YYYY-MM-DD
  water: number; // ml drunk
  supplements: { taken: number; planned: number };
  workout: string | null; // what was done, if anything
  // all: every daily goal met (water target, all supplements) · some · missed · today (still going) · future · off (before Health was on)
  status: 'all' | 'some' | 'missed' | 'today' | 'future' | 'off';
}

export interface ProgressMonth {
  month: string; // YYYY-MM
  waterTargetMl: number;
  days: ProgressDay[];
  streak: number; // days in a row with every daily goal met, up to today (today counts once it's met)
  workouts: number; // workout days that month
}

/** How a day went: every daily goal met (water, and supplements when any are planned), some, or none. */
export function dayStatus(d: Pick<ProgressDay, 'water' | 'supplements'>, target: number): 'all' | 'some' | 'missed' {
  const goals = [d.water >= target, ...(d.supplements.planned ? [d.supplements.taken >= d.supplements.planned] : [])];
  const met = goals.filter(Boolean).length;
  return met === goals.length ? 'all' : met ? 'some' : 'missed';
}

/** The latest weigh-in from the scale (Health Connect), Renpho style, and the weight over time. */
export interface BodyStats {
  at: string; // the weigh-in
  weightKg: number;
  bmi: number | null;
  bodyFatPct: number | null;
  fatKg: number | null;
  leanKg: number | null;
  boneKg: number | null;
  bmrKcal: number | null;
  change30: number | null; // kg against about 30 days before
  heightCm: number | null;
  sex: 'm' | 'f' | null;
  history: { at: string; kg: number; fat: number | null }[]; // the last 120 days, oldest first
}

/** A day from the watch (Health Connect). */
export interface WatchDay {
  steps: number | null;
  activeKcal: number | null;
  sleep: { minutes: number; deep: number; rem: number; light: number; awake: number; end: string } | null; // the night that ended that day
  restingHr: number | null;
  hrv: number | null;
  lastSync: string | null; // the last time the phone sent anything
}

/** What the watch recorded during a workout. */
export interface WorkoutWatch {
  minutes: number;
  avgHr: number | null;
  maxHr: number | null;
  kcal: number | null;
}

/** Phone sync (Health Connect → HC Webhook app → /api/hc). */
export interface HcStatus {
  url: string;
  header: string;
  key: string | null;
  lastSync: string | null;
  records: number;
}

/** BMI category, and the body-fat range (ACE) for men or women. */
export function bmiClass(bmi: number): 'low' | 'ok' | 'high' | 'very high' {
  return bmi < 18.5 ? 'low' : bmi < 25 ? 'ok' : bmi < 30 ? 'high' : 'very high';
}
export function fatClass(pct: number, sex: 'm' | 'f'): 'low' | 'athletic' | 'fit' | 'average' | 'high' {
  const [a, b, c, d] = sex === 'm' ? [6, 14, 18, 25] : [14, 21, 25, 32];
  return pct < a ? 'low' : pct < b ? 'athletic' : pct < c ? 'fit' : pct < d ? 'average' : 'high';
}

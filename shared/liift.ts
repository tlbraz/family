// LIIFT MORE (Beachbody): the 8-week calendar and the weight tracker, from the program's own PDFs
// (workout calendar 04/2022, tracker with sets 09/2022). The tracker greys out each exercise in the weeks it isn't
// done; those weeks were read from the PDF's cells, not typed by hand.

export type MuscleGroup = 'chest' | 'back' | 'shoulders' | 'biceps' | 'triceps' | 'quads' | 'hams' | 'calves';
export const GROUP_NAMES: Record<MuscleGroup, string> = {
  chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', quads: 'Quads', hams: 'Hamstrings & glutes', calves: 'Calves',
};

export interface Exercise {
  key: string; // stable id, e.g. "flat-bench-press"
  name: string;
  group: MuscleGroup;
  weeks: number[]; // the weeks it is done in (1–8)
}

const ALL = [1, 2, 3, 4, 5, 6, 7, 8];
const ODD = [1, 3, 5, 7];
const EVEN = [2, 4, 6, 8];
const ex = (name: string, group: MuscleGroup, weeks: number[]): Exercise => ({
  key: name.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  name,
  group,
  weeks,
});

export const EXERCISES: Exercise[] = [
  ex('Flat Bench Press', 'chest', ODD),
  ex('Flat Bench Fly', 'chest', EVEN),
  ex('Flat Bench Rotating Press', 'chest', EVEN),
  ex('Flat Bench Neutral Press', 'chest', ODD),
  ex('Incline Bench Press', 'chest', ODD),
  ex('Incline Bench Fly', 'chest', ODD),
  ex('Incline Bench Rotating Press', 'chest', EVEN),
  ex('Incline Bench Neutral Press', 'chest', EVEN),
  ex('Bent Over Row', 'back', ALL),
  ex('Flat Bench Single Row (R&L)', 'back', ODD),
  ex('Incline Bench Supinated Single Row (R&L)', 'back', EVEN),
  ex('Reverse Fly (seated or standing)', 'back', ODD),
  ex('Wide Raise (seated or standing)', 'back', EVEN),
  ex('Flat Bench Pullover', 'back', ALL),
  ex('Seated Overhead Press', 'shoulders', ALL),
  ex('Seated Arm Opener', 'shoulders', ALL),
  ex('Seated Lateral Raise', 'shoulders', ALL),
  ex('Standing High Row', 'shoulders', ALL),
  ex('Standing Upright Row', 'shoulders', ALL),
  ex('Seated Front Raise', 'shoulders', ALL),
  ex('Seated Reverse Raise', 'shoulders', ALL),
  ex('Seated Trap Rotation', 'shoulders', [1, 3, 5, 6, 7, 8]),
  ex('Standing Trap Opener', 'shoulders', [2, 4, 5, 7]),
  ex('Supine Curl (seated or standing)', 'biceps', ALL),
  ex('Hammer Curl (seated or standing)', 'biceps', ALL),
  ex('Wide Curl (seated or standing)', 'biceps', ALL),
  ex('Seated Iso Curl (R&L)', 'biceps', ODD),
  ex('Standing Rotating Curl', 'biceps', EVEN),
  ex('Skull Crusher', 'triceps', ALL),
  ex('Iso-Crusher (R&L) (flat or incline)', 'triceps', ALL),
  ex('Triceps Press', 'triceps', ALL),
  ex('Kickback (seated or standing)', 'triceps', ALL),
  ex('Hanging Squat', 'quads', ALL),
  ex('Front Loaded Narrow Squat', 'quads', ALL),
  ex('Benched Step Up (R&L)', 'quads', [2, 4, 6, 7, 8]),
  ex('Static Lunge (R&L)', 'quads', ALL),
  ex('Side Lunge (R&L)', 'quads', ODD),
  ex('Bulgarian Split Squat (R&L)', 'quads', [5, 6, 8]),
  ex('Stiff-Legged Deadlift', 'hams', ALL),
  ex('Wide Leg Deadlift', 'hams', ALL),
  ex('Single-Leg Deadlift (R&L)', 'hams', ALL),
  ex('Sumo Squat', 'hams', ALL),
  ex('Alt Stepping Front Lunge', 'hams', ALL),
  ex('Bridge (feet on bench)', 'hams', [1, 2, 3, 4, 6, 7, 8]),
  ex('Benched Hip Thruster (back on bench)', 'hams', ALL),
  ex('Frog Bridge', 'hams', [1, 2, 3, 4, 5, 7, 8]),
  ex('Calf Raise', 'calves', ALL),
  ex('Pigeon Calf Raise', 'calves', ALL),
  ex('Duck Calf Raise', 'calves', ALL),
  ex('Single-Leg Calf Raise (R&L)', 'calves', [1, 2, 3, 4]),
];

const LEGS: MuscleGroup[] = ['quads', 'hams', 'calves'];
// The five workouts of a week, by phase (weeks 1–4, 5–8). Days 6 and 7 are rest.
const PHASES: { title: string; groups: MuscleGroup[] }[][] = [
  [
    { title: 'Chest & Biceps', groups: ['chest', 'biceps'] },
    { title: 'Quads & Calves', groups: ['quads', 'calves'] },
    { title: 'Back & Triceps', groups: ['back', 'triceps'] },
    { title: 'Hamstrings & Glutes', groups: ['hams'] },
    { title: 'Shoulders', groups: ['shoulders'] },
  ],
  [
    { title: 'Legs', groups: LEGS },
    { title: 'Chest & Back', groups: ['chest', 'back'] },
    { title: 'Shoulders', groups: ['shoulders'] },
    { title: 'More Legs', groups: LEGS },
    { title: 'Arms', groups: ['biceps', 'triceps'] },
  ],
];

export const WEEKS = 8;
export const DAYS = 5; // workouts per program week (the calendar's days 6 and 7 are rest)

// The program is a sequence of 40 workouts, not dates: skip a day and it waits, train every day and it moves on.
export interface ProgramWorkout {
  week: number; // 1–8
  day: number; // 1–5
  phase: 1 | 2;
  title: string; // "Chest & Biceps"
  hiit: boolean; // LIFT/HIIT rather than LIFT
  groups: MuscleGroup[];
  exercises: Exercise[]; // the ones done that week, for those muscle groups
}

/** Workout `day` (1–5) of `week` (1–8); null outside the program. */
export function programWorkout(week: number, day: number): ProgramWorkout | null {
  if (!Number.isInteger(week) || !Number.isInteger(day) || week < 1 || week > WEEKS || day < 1 || day > DAYS) return null;
  const phase = week <= 4 ? 1 : 2;
  const w = PHASES[phase - 1]![day - 1]!;
  return {
    week, day, phase, title: w.title,
    hiit: (week + day) % 2 === 1, // the calendar alternates: week 1 day 1 is LIFT, day 2 LIFT/HIIT, week 2 the other way round
    groups: w.groups,
    exercises: EXERCISES.filter((e) => w.groups.includes(e.group) && e.weeks.includes(week)),
  };
}

/** All 40, in order. */
export const PROGRAM: ProgramWorkout[] = Array.from({ length: WEEKS * DAYS }, (_, i) => programWorkout(Math.floor(i / DAYS) + 1, (i % DAYS) + 1)!);

/** The first workout after (week, day) that isn't done or skipped, wrapping round; null when all 40 are. */
export function nextWorkout(week: number, day: number, finished: (w: ProgramWorkout) => boolean): ProgramWorkout | null {
  const at = PROGRAM.findIndex((w) => w.week === week && w.day === day);
  for (let i = 1; i <= PROGRAM.length; i++) {
    const w = PROGRAM[(at + i) % PROGRAM.length]!;
    if (!finished(w)) return w;
  }
  return null;
}

/**
 * Which program workout a video in the Workouts library is, from its path: ".../LIIFT MORE/Phase 1 (Week 1)/Week 1 Day 1 -
 * Chest & Biceps - LIFT.mkv" → week 1, day 1. Null for anything else (the Bonus "LIIFT Express" videos, other programs).
 */
export function videoWorkout(path: string): { week: number; day: number } | null {
  const p = path.replace(/\\/g, '/').toLowerCase();
  if (!p.includes('liift more/') || p.includes('/bonus/')) return null;
  const m = p.split('/').pop()!.match(/week\s*(\d+)\s*day\s*(\d+)/);
  return m ? { week: Number(m[1]), day: Number(m[2]) } : null;
}

/** The Health tab's workout card: the program, where they are in it, and the workout up next with its weights. */
export interface WorkoutState {
  plan: { program: string; start: string } | null;
  current: (ProgramWorkout & {
    video: { id: string; url: string } | null;
    sets: Record<string, (number | null)[]>; // exercise → kg per set (this time)
    last: Record<string, { day: string; kg: (number | null)[] }>; // exercise → the previous time it was done
    doneAt: string | null;
  }) | null;
  doneToday: { week: number; day: number; title: string; hiit: boolean; watch?: import('./fitness').WorkoutWatch | null }[];
  program: { week: number; day: number; title: string; hiit: boolean; done: string | null; skipped: boolean; current: boolean }[];
  finished: boolean; // all 40 done or skipped
}

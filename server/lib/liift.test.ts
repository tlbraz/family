import { describe, expect, it } from 'vitest';
import { EXERCISES, nextWorkout, PROGRAM, programWorkout, videoWorkout } from '../../shared/liift';

describe('LIIFT MORE program', () => {
  it('has 40 workouts and 50 exercises with distinct keys', () => {
    expect(PROGRAM).toHaveLength(40);
    expect(EXERCISES).toHaveLength(50);
    expect(new Set(EXERCISES.map((e) => e.key)).size).toBe(50);
  });

  it('follows the calendar: LIFT and LIFT/HIIT alternate by day and by week, phase 2 from week 5', () => {
    const w = (week: number, day: number) => programWorkout(week, day)!;
    expect([1, 2, 3, 4, 5].map((d) => w(1, d).hiit)).toEqual([false, true, false, true, false]);
    expect([1, 2, 3, 4, 5].map((d) => w(2, d).hiit)).toEqual([true, false, true, false, true]);
    expect(w(1, 1).title).toBe('Chest & Biceps');
    expect(w(5, 1).title).toBe('Legs');
    expect(w(8, 5)).toMatchObject({ title: 'Arms', hiit: true, phase: 2 });
    expect(programWorkout(9, 1)).toBeNull();
    expect(programWorkout(1, 6)).toBeNull(); // days 6 and 7 are rest, not workouts
  });

  it('lists only the exercises the tracker has for that week', () => {
    const day1 = programWorkout(1, 1)!.exercises.map((e) => e.name);
    expect(day1).toContain('Flat Bench Press');
    expect(day1).not.toContain('Flat Bench Fly'); // greyed out in week 1
    expect(day1).toContain('Seated Iso Curl (R&L)');
    expect(programWorkout(2, 1)!.exercises.map((e) => e.name)).toContain('Flat Bench Fly');
    expect(programWorkout(5, 1)!.exercises.map((e) => e.name)).toContain('Bulgarian Split Squat (R&L)');
    expect(programWorkout(5, 1)!.exercises.map((e) => e.name)).not.toContain('Single-Leg Calf Raise (R&L)');
  });

  it('goes on from where you are, past what is done or skipped, wrapping round', () => {
    const finished = new Set(['1-2', '1-3']);
    const isDone = (w: { week: number; day: number }) => finished.has(`${w.week}-${w.day}`);
    expect(nextWorkout(1, 1, isDone)).toMatchObject({ week: 1, day: 4 });
    expect(nextWorkout(1, 5, isDone)).toMatchObject({ week: 2, day: 1 });
    expect(nextWorkout(8, 5, isDone)).toMatchObject({ week: 1, day: 1 });
    expect(nextWorkout(1, 1, () => true)).toBeNull();
  });

  it('finds which workout a video is from its file name', () => {
    expect(videoWorkout('/media/fitness/LIIFT MORE/Phase 1 (Week 1)/Week 1 Day 1 - Chest & Biceps - LIFT.mkv')).toEqual({ week: 1, day: 1 });
    expect(videoWorkout('/media/fitness/LIIFT MORE/Phase 1 (Week 2)/Week 2 Day 1  - Chest & Biceps - LIFT-HIIT.mkv')).toEqual({ week: 2, day: 1 });
    expect(videoWorkout('/media/fitness/LIIFT MORE/Bonus/LIIFT Express - Core.mkv')).toBeNull();
    expect(videoWorkout('/media/fitness/Other/Week 1 Day 1.mkv')).toBeNull();
  });
});

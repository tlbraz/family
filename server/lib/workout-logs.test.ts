import { describe, expect, it } from 'vitest';
import { nudgeFor } from './workout-logs';

describe('workout nudges', () => {
  it('wait until 3 days without a workout, and never nudge someone who has not started', () => {
    expect(nudgeFor(null, '2026-12-10', null)).toBeNull();
    expect(nudgeFor('2026-12-08', '2026-12-10', null)).toBeNull(); // 2 days
    expect(nudgeFor('2026-12-07', '2026-12-10', null)).toMatch(/3 days/);
  });

  it('come at most every other day, and start over after a new workout', () => {
    expect(nudgeFor('2026-12-01', '2026-12-10', '2026-12-09')).toBeNull(); // nudged yesterday
    expect(nudgeFor('2026-12-01', '2026-12-11', '2026-12-09')).toMatch(/10 days/);
    expect(nudgeFor('2026-12-07', '2026-12-10', '2026-12-05')).toMatch(/3 days/); // the old nudge was before the last workout
  });
});

import { describe, expect, it } from 'vitest';
import { bmiClass, fatClass } from '../../shared/fitness';
import { importFromPhone, nightOf, sleepStage, span } from './hc';

describe('Health Connect records', () => {
  it('reads when a record started and ended (sleep from its end and length)', () => {
    expect(span('steps', { count: 10, start_time: '2026-12-07T08:00:00Z', end_time: '2026-12-07T08:15:00Z' })).toEqual({ start: new Date('2026-12-07T08:00:00Z'), end: new Date('2026-12-07T08:15:00Z') });
    expect(span('weight', { kilograms: 80, time: '2026-12-07T07:30:00+00:00' })).toEqual({ start: new Date('2026-12-07T07:30:00Z'), end: null });
    expect(span('sleep', { session_end_time: '2026-12-07T07:00:00Z', duration_seconds: 8 * 3600 })).toEqual({ start: new Date('2026-12-06T23:00:00Z'), end: new Date('2026-12-07T07:00:00Z') });
    expect(span('weight', { kilograms: 80 })).toBeNull();
  });

  it("picks the night that ended that morning, the longest one", () => {
    const n = (end: string, hours: number) => ({ end: new Date(end), value: hours * 3600 });
    const from = new Date('2026-12-06T12:00:00Z'), to = new Date('2026-12-07T18:00:00Z');
    expect(nightOf([n('2026-12-07T07:00:00Z', 7), n('2026-12-07T14:00:00Z', 0.5), n('2026-12-06T07:00:00Z', 8)], from, to)?.value).toBe(7 * 3600);
  });

  it('reads sleep stages as numbers (Health Connect) or names', () => {
    expect(['5', '6', '4', '2', '1', '3', '7', '0'].map(sleepStage)).toEqual(['deep', 'rem', 'light', 'light', 'awake', 'awake', 'awake', null]);
    expect(sleepStage('REM')).toBe('rem');
    expect(sleepStage('awake_in_bed')).toBe('awake');
  });

  it('names BMI and body-fat ranges like the scale', () => {
    expect(bmiClass(22.4)).toBe('ok');
    expect(bmiClass(27)).toBe('high');
    expect(fatClass(16, 'm')).toBe('fit');
    expect(fatClass(16, 'f')).toBe('athletic');
    expect(fatClass(33, 'f')).toBe('high');
  });

  it('imports history only from a phone on the home network', async () => {
    const seen: string[] = [];
    const fake = (async (url: string) => { seen.push(url); throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); }) as unknown as typeof fetch;
    await expect(importFromPhone({} as never, 1, 'example.com:8787', 30, fake)).rejects.toThrow('home Wi-Fi');
    await expect(importFromPhone({} as never, 1, '8.8.8.8', 30, fake)).rejects.toThrow('home Wi-Fi');
    await expect(importFromPhone({} as never, 1, '192.168.1.50', 30, fake)).rejects.toThrow('ECONNREFUSED');
    expect(seen).toEqual(['http://192.168.1.50:8787/?days=30']);
  });
});

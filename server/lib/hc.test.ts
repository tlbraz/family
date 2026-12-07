import { describe, expect, it } from 'vitest';
import { bmiClass, fatClass } from '../../shared/fitness';
import { importFromPhone, span } from './hc';

describe('Health Connect records', () => {
  it('reads when a record started and ended (sleep from its end and length)', () => {
    expect(span('steps', { count: 10, start_time: '2026-12-07T08:00:00Z', end_time: '2026-12-07T08:15:00Z' })).toEqual({ start: new Date('2026-12-07T08:00:00Z'), end: new Date('2026-12-07T08:15:00Z') });
    expect(span('weight', { kilograms: 80, time: '2026-12-07T07:30:00+00:00' })).toEqual({ start: new Date('2026-12-07T07:30:00Z'), end: null });
    expect(span('sleep', { session_end_time: '2026-12-07T07:00:00Z', duration_seconds: 8 * 3600 })).toEqual({ start: new Date('2026-12-06T23:00:00Z'), end: new Date('2026-12-07T07:00:00Z') });
    expect(span('weight', { kilograms: 80 })).toBeNull();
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

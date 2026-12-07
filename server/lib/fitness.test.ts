import { describe, expect, it } from 'vitest';
import { dayStatus, normaliseTime, parseHealthText } from '../../shared/fitness';
import { dueTimes, reminderText } from './fitness';

describe('health messages to the bot', () => {
  it('reads a weight', () => {
    expect(parseHealthText('82.4')).toEqual({ kind: 'weight', kg: 82.4 });
    expect(parseHealthText('82,4 kg')).toEqual({ kind: 'weight', kg: 82.4 });
    expect(parseHealthText('Peso 79')).toEqual({ kind: 'weight', kg: 79 });
    expect(parseHealthText('weight 101.25')).toEqual({ kind: 'weight', kg: 101.3 });
    expect(parseHealthText('12')).toBeNull(); // too light: not a weight
  });

  it('reads water, a glass when no amount is given', () => {
    expect(parseHealthText('água')).toEqual({ kind: 'water', ml: 250 });
    expect(parseHealthText('Agua 500')).toEqual({ kind: 'water', ml: 500 });
    expect(parseHealthText('água 0,5 l')).toEqual({ kind: 'water', ml: 500 });
    expect(parseHealthText('water 1.5')).toEqual({ kind: 'water', ml: 1500 });
    expect(parseHealthText('750 ml')).toEqual({ kind: 'water', ml: 750 });
    expect(parseHealthText('1,5l')).toEqual({ kind: 'water', ml: 1500 });
    expect(parseHealthText('💧')).toEqual({ kind: 'water', ml: 250 });
    expect(parseHealthText('água 9000')).toBeNull();
  });

  it('leaves blood pressure readings and other text alone', () => {
    expect(parseHealthText('128/82 after training')).toBeNull();
    expect(parseHealthText('olá')).toBeNull();
    expect(parseHealthText('undo')).toEqual({ kind: 'undo' });
  });

  it('understands times the way people type them', () => {
    expect(normaliseTime('8:30')).toBe('08:30');
    expect(normaliseTime('21h')).toBe('21:00');
    expect(normaliseTime('8h30')).toBe('08:30');
    expect(normaliseTime('25:00')).toBeNull();
  });
});

describe('supplement reminders', () => {
  const plan = [
    { id: 1, name: 'Creatine', dose: '5 g', times: ['08:30'], note: null },
    { id: 2, name: 'Vitamin D', dose: '2000 UI', times: ['08:30'], note: 'with food' },
    { id: 3, name: 'Magnesium', dose: null, times: ['21:30'], note: null },
  ];
  const at = (h: number, m: number) => new Date(2026, 11, 7, h, m);

  it('are due from their time, for a few minutes only (no burst after downtime)', () => {
    expect(dueTimes(plan, at(8, 29))).toEqual([]);
    expect(dueTimes(plan, at(8, 30))).toEqual(['08:30']);
    expect(dueTimes(plan, at(8, 49))).toEqual(['08:30']);
    expect(dueTimes(plan, at(8, 50))).toEqual([]);
    expect(dueTimes(plan, at(21, 31))).toEqual(['21:30']);
  });

  it('list what to take at that time', () => {
    expect(reminderText('08:30', plan.slice(0, 2))).toBe('💊 <b>08:30</b>\n• Creatine — 5 g\n• Vitamin D — 2000 UI <i>(with food)</i>');
  });
});

describe('progress calendar', () => {
  const d = (water: number, taken: number, planned: number) => ({ water, supplements: { taken, planned } });
  it('colours a day by the daily goals met: water target and all supplements', () => {
    expect(dayStatus(d(2600, 5, 5), 2500)).toBe('all');
    expect(dayStatus(d(2600, 3, 5), 2500)).toBe('some');
    expect(dayStatus(d(1000, 5, 5), 2500)).toBe('some');
    expect(dayStatus(d(1000, 0, 5), 2500)).toBe('missed');
  });
  it('only counts water when nothing is planned', () => {
    expect(dayStatus(d(2500, 0, 0), 2500)).toBe('all');
    expect(dayStatus(d(0, 0, 0), 2500)).toBe('missed');
  });
});

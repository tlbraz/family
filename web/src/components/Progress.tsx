import { useEffect, useState } from 'react';
import type { ProgressDay, ProgressMonth } from '../../../shared/fitness';
import { api } from '../api';
import { dateKey } from '../dates';
import { Icon } from './Icon';

// The progress calendar: each day coloured by the daily goals met (water target, all supplements), a dumbbell on
// workout days, the streak on top. Tap a day for what happened.

const STATUS: Record<ProgressDay['status'], string> = {
  all: 'Every goal met', some: 'Some goals met', missed: 'No goal met', today: 'Today, still going', future: '', off: 'Before Health was on',
};
const monthName = (m: string) => new Date(`${m}-01T12:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const shift = (m: string, n: number) => {
  const d = new Date(`${m}-01T12:00`);
  d.setMonth(d.getMonth() + n);
  return dateKey(d).slice(0, 7);
};
const litres = (ml: number) => `${(ml / 1000).toLocaleString('en-GB', { maximumFractionDigits: 2 })} L`;

export function ProgressCalendar({ memberId, refreshKey }: { memberId: number; refreshKey: unknown }) {
  const thisMonth = dateKey(new Date()).slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState<ProgressMonth | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.progress(memberId, month).then(setData).catch((e: Error) => setError(e.message));
  }, [memberId, month, refreshKey]);

  const lead = data ? (new Date(`${data.days[0]!.day}T12:00`).getDay() + 6) % 7 : 0; // Monday first
  const day = data?.days.find((d) => d.day === picked) ?? null;

  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="calendar" size={18} /> Progress</span>
        {data && <span className="fit-num small">{data.streak > 0 ? `🔥 ${data.streak}-day streak` : 'No streak yet'}</span>}
      </div>
      <div className="pg-month">
        <button className="round ghost" aria-label="Previous month" onClick={() => { setMonth(shift(month, -1)); setPicked(null); }}><Icon name="left" size={18} /></button>
        <b>{monthName(month)}</b>
        <button className="round ghost" aria-label="Next month" disabled={month >= thisMonth} onClick={() => { setMonth(shift(month, 1)); setPicked(null); }}><Icon name="right" size={18} /></button>
      </div>
      {error && <p className="error small">{error}</p>}
      {data && (
        <>
          <div className="pg-grid" role="grid" aria-label={`Progress, ${monthName(month)}`}>
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="pg-dow">{d}</span>)}
            {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
            {data.days.map((d) => (
              <button key={d.day} className={`pg-day ${d.status} ${picked === d.day ? 'picked' : ''}`} disabled={d.status === 'future'}
                title={STATUS[d.status]} aria-label={`${d.day}: ${STATUS[d.status]}${d.workout ? ', workout' : ''}`} onClick={() => setPicked(picked === d.day ? null : d.day)}>
                <span>{Number(d.day.slice(8))}</span>
                {d.workout && <Icon name="dumbbell" size={11} stroke={2.5} />}
              </button>
            ))}
          </div>
          <div className="pg-legend small muted">
            <span><i className="all" /> all goals</span><span><i className="some" /> some</span><span><i className="missed" /> none</span>
            <span><Icon name="dumbbell" size={11} /> workout</span>
            <span>{data.workouts} workout day{data.workouts === 1 ? '' : 's'}</span>
          </div>
          {day && (
            <div className="pg-detail small">
              <b>{new Date(`${day.day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</b>
              <span>💧 {litres(day.water)} of {litres(data.waterTargetMl)}{day.water >= data.waterTargetMl ? ' ✓' : ''}</span>
              {day.supplements.planned > 0 && <span>💊 {day.supplements.taken} of {day.supplements.planned} taken{day.supplements.taken >= day.supplements.planned ? ' ✓' : ''}</span>}
              <span>🏋️ {day.workout ?? 'no workout'}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

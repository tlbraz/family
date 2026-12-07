import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { GLASS_ML, KG, normaliseTime, type FitnessDay, type SupplementDay, type SupplementInput, type WeightEntry } from '../../../shared/fitness';
import type { Member } from '../../../shared/types';
import { api, type TelegramStatus } from '../api';
import { dateKey, timeOf } from '../dates';
import { Icon } from './Icon';
import { WorkoutCard } from './Workout';
import './Health.css';

// The Health tab, step 1: today's water, supplements and weight, per adult; the plan and Telegram underneath.
// Parents only (health data), each adult picked at the top.

const litres = (ml: number) => `${(ml / 1000).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} L`;
const kg = (n: number) => `${n.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
const ago = (iso: string) => {
  const days = Math.round((new Date(dateKey(new Date())).getTime() - new Date(iso.slice(0, 10)).getTime()) / 86_400_000);
  return days <= 0 ? `today ${timeOf(iso)}` : days === 1 ? 'yesterday' : `${days} days ago`;
};

export function HealthView({ members, me, telegramOn }: { members: Member[]; me: Member; telegramOn: boolean }) {
  const adults = members.filter((m) => m.role === 'parent');
  const [who, setWho] = useState(me.id);
  const [day, setDay] = useState<FitnessDay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workoutsKey, setWorkoutsKey] = useState(0);
  const person = adults.find((m) => m.id === who) ?? me;

  const load = useCallback(() => {
    setError(null);
    api.fitness(who).then(setDay).catch((e: Error) => setError(e.message));
  }, [who]);
  useEffect(() => {
    setDay(null);
    load();
  }, [load]);
  // Back to the app after a while (or another day): read again, the reminders may have been ticked on Telegram.
  useEffect(() => {
    const on = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [load]);

  const act = (p: Promise<FitnessDay | void>) => p.then((d) => (d ? setDay(d) : load())).catch((e: Error) => setError(e.message));

  return (
    <div className="fit-view">
      <header className="cal-head">
        <div className="cal-title">
          <span className="eyebrow">Only parents see this</span>
          <h1>Health</h1>
        </div>
      </header>
      {adults.length > 1 && (
        <div className="segmented fit-who" role="group" aria-label="Whose">
          {adults.map((m) => (
            <button key={m.id} className={who === m.id ? 'on' : ''} aria-pressed={who === m.id} onClick={() => setWho(m.id)}>{m.name}</button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {day && !day.enabled && (
        <section className="card fit-off">
          <span className="fit-title"><Icon name="heart" size={18} /> Health for {person.name}</span>
          <span className="muted small">Water, weight and supplements, with reminders on Telegram. Workouts and the watch come next.</span>
          <button className="chip dark" onClick={() => act(api.fitnessSettings(who, { enabled: true }))}>Start</button>
        </section>
      )}
      {day?.enabled && (
        <>
          <WorkoutCard memberId={who} refreshKey={workoutsKey} />
          <WaterCard day={day} onAdd={(ml) => act(api.addWater(who, ml))} onRemove={(id) => act(api.deleteFitnessEntry(who, 'water', id))} />
          <SupplementsCard day={day} onTick={(s, time, taken) => act(api.markTaken(who, { day: day.day, time, taken, ids: [s.id] }))} />
          <WeightCard weights={day.weights} onAdd={(n) => act(api.addWeight(who, n))} onRemove={(id) => act(api.deleteFitnessEntry(who, 'weight', id))} />
          <PlanCard day={day} memberId={who} telegramOn={telegramOn} onChange={act} onWorkouts={() => setWorkoutsKey((k) => k + 1)} />
        </>
      )}
    </div>
  );
}

function WaterCard({ day, onAdd, onRemove }: { day: FitnessDay; onAdd: (ml: number) => void; onRemove: (id: number) => void }) {
  const [other, setOther] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const total = day.water.reduce((s, w) => s + w.ml, 0);
  const pct = Math.min(100, (total / day.waterTargetMl) * 100);
  const done = total >= day.waterTargetMl;
  function addOther(e: FormEvent) {
    e.preventDefault();
    const n = Number((other ?? '').replace(',', '.'));
    if (n > 0) onAdd(Math.round(n <= 5 ? n * 1000 : n));
    setOther(null);
  }
  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="drop" size={18} /> Water</span>
        <span className={`fit-num ${done ? 'fit-done' : ''}`}>{litres(total)} <span className="muted">of {litres(day.waterTargetMl)}</span>{done && ' ✓'}</span>
      </div>
      <div className="fit-bar" role="img" aria-label={`${litres(total)} of ${litres(day.waterTargetMl)}`}><span style={{ width: `${pct}%` }} /></div>
      <div className="fit-actions">
        <button className="chip" onClick={() => onAdd(GLASS_ML)}>+ 250 ml</button>
        <button className="chip" onClick={() => onAdd(500)}>+ 500 ml</button>
        {other === null ? (
          <button className="chip" onClick={() => setOther('')}>Other…</button>
        ) : (
          <form onSubmit={addOther} className="fit-other">
            <input value={other} onChange={(e) => setOther(e.target.value)} inputMode="decimal" autoFocus placeholder="ml" aria-label="How much (ml)" onBlur={() => !other && setOther(null)} />
            <button className="chip dark" type="submit">Add</button>
          </form>
        )}
      </div>
      {day.water.length > 0 && (
        <>
          <button className="link small" onClick={() => setShowList(!showList)}>{showList ? 'Hide' : `${day.water.length} today`}</button>
          {showList && (
            <ul className="fit-list">
              {[...day.water].reverse().map((w) => (
                <li key={w.id}>
                  <span>{w.ml} ml</span>
                  <span className="muted small">{timeOf(w.at)}</span>
                  <button className="x" aria-label={`Remove ${w.ml} ml`} onClick={() => onRemove(w.id)}>×</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function SupplementsCard({ day, onTick }: { day: FitnessDay; onTick: (s: SupplementDay, time: string, taken: boolean) => void }) {
  const times = [...new Set(day.supplements.flatMap((s) => s.times))].sort();
  const now = timeOf(new Date().toISOString());
  const left = day.supplements.reduce((n, s) => n + s.times.filter((t) => !s.taken[t]).length, 0);
  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="pill" size={18} /> Supplements</span>
        {day.supplements.length > 0 && <span className={`fit-num ${left ? '' : 'fit-done'}`}>{left ? `${left} to take` : 'All taken ✓'}</span>}
      </div>
      {!day.supplements.length && <p className="muted small">Nothing planned yet: add them under Plan, below.</p>}
      {times.map((t) => (
        <div key={t} className={`fit-slot ${t <= now ? 'due' : ''}`}>
          <span className="fit-time">{t}</span>
          <ul className="fit-pills">
            {day.supplements.filter((s) => s.times.includes(t)).map((s) => {
              const taken = !!s.taken[t];
              return (
                <li key={s.id}>
                  <button className={`fit-pill ${taken ? 'on' : ''}`} aria-pressed={taken} onClick={() => onTick(s, t, !taken)}>
                    <span className="fit-check">{taken && <Icon name="check" size={14} stroke={3} />}</span>
                    <span className="fit-pill-text">
                      <b>{s.name}</b>
                      {(s.dose || s.note) && <span className="muted small">{[s.dose, s.note].filter(Boolean).join(' · ')}</span>}
                    </span>
                    {taken && <span className="muted small">{timeOf(s.taken[t]!)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The weight line: every weigh-in of the last 120 days, the 7-day average drawn over it. */
function WeightChart({ weights }: { weights: WeightEntry[] }) {
  if (weights.length < 2) return null;
  const w = 320, h = 90, pad = 6;
  const t0 = new Date(weights[0]!.at).getTime();
  const t1 = Math.max(new Date(weights.at(-1)!.at).getTime(), t0 + 86_400_000);
  const values = weights.map((p) => p.kg);
  const lo = Math.min(...values) - 0.5, hi = Math.max(...values) + 0.5;
  const x = (iso: string) => pad + ((new Date(iso).getTime() - t0) / (t1 - t0)) * (w - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2);
  const avg = weights.map((p) => {
    const since = new Date(p.at).getTime() - 7 * 86_400_000;
    const win = weights.filter((q) => new Date(q.at).getTime() > since && q.at <= p.at);
    return `${x(p.at).toFixed(1)},${y(win.reduce((s, q) => s + q.kg, 0) / win.length).toFixed(1)}`;
  });
  return (
    <svg className="fit-chart" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Weight over time">
      {weights.map((p) => <circle key={p.id} cx={x(p.at)} cy={y(p.kg)} r={2.2} />)}
      <polyline points={avg.join(' ')} />
    </svg>
  );
}

function WeightCard({ weights, onAdd, onRemove }: { weights: WeightEntry[]; onAdd: (kg: number) => void; onRemove: (id: number) => void }) {
  const [value, setValue] = useState('');
  const [showList, setShowList] = useState(false);
  const last = weights.at(-1) ?? null;
  const week = weights.filter((p) => Date.now() - new Date(p.at).getTime() < 7 * 86_400_000);
  const avg = week.length ? week.reduce((s, p) => s + p.kg, 0) / week.length : null;
  const month = weights.filter((p) => Date.now() - new Date(p.at).getTime() >= 28 * 86_400_000 && Date.now() - new Date(p.at).getTime() < 35 * 86_400_000);
  const then = month.length ? month.reduce((s, p) => s + p.kg, 0) / month.length : null;
  const n = Number(value.replace(',', '.'));
  const ok = n >= KG.min && n <= KG.max;
  function save(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    onAdd(Math.round(n * 10) / 10);
    setValue('');
  }
  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="chart" size={18} /> Weight</span>
        {last && <span className="fit-num">{kg(last.kg)} <span className="muted small">{ago(last.at)}</span></span>}
      </div>
      {avg !== null && (
        <p className="small fit-sub">
          7-day average <b>{kg(avg)}</b>
          {then !== null && <span className="muted"> · {avg - then >= 0 ? '+' : '−'}{Math.abs(avg - then).toLocaleString('en-GB', { maximumFractionDigits: 1 })} kg in 4 weeks</span>}
        </p>
      )}
      <WeightChart weights={weights} />
      <form className="fit-other" onSubmit={save}>
        <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder="82.4" aria-label="Weight (kg)" />
        <span className="muted">kg</span>
        <button className="chip dark" type="submit" disabled={!ok}>Save</button>
      </form>
      {weights.length > 0 && (
        <>
          <button className="link small" onClick={() => setShowList(!showList)}>{showList ? 'Hide' : 'All weigh-ins'}</button>
          {showList && (
            <ul className="fit-list">
              {[...weights].reverse().slice(0, 30).map((p) => (
                <li key={p.id}>
                  <span>{kg(p.kg)}</span>
                  <span className="muted small">{new Date(p.at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · {timeOf(p.at)}</span>
                  <button className="x" aria-label={`Remove ${kg(p.kg)}`} onClick={() => onRemove(p.id)}>×</button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

const blank: SupplementInput = { name: '', dose: '', times: ['08:30'], note: '' };

function SupplementForm({ initial, onSave, onCancel }: { initial: SupplementInput; onSave: (s: SupplementInput) => Promise<void>; onCancel: () => void }) {
  const [s, setS] = useState({ ...initial, times: initial.times.join(', '), dose: initial.dose ?? '', note: initial.note ?? '' });
  const [error, setError] = useState<string | null>(null);
  const times = s.times.split(/[,\s]+/).filter(Boolean).map(normaliseTime);
  const ok = s.name.trim() && times.length > 0 && times.every(Boolean);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!ok) return setError('A name and at least one time like 08:30');
    await onSave({ name: s.name.trim(), dose: s.dose.trim() || null, times: times as string[], note: s.note.trim() || null }).catch((err: Error) => setError(err.message));
  }
  return (
    <form className="fit-form" onSubmit={save}>
      <div className="when">
        <label><span>Name</span><input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} maxLength={60} placeholder="Creatine" autoFocus /></label>
        <label><span>Dose</span><input value={s.dose} onChange={(e) => setS({ ...s, dose: e.target.value })} maxLength={60} placeholder="5 g" /></label>
      </div>
      <div className="when">
        <label><span>Times</span><input value={s.times} onChange={(e) => setS({ ...s, times: e.target.value })} placeholder="08:30, 21:00" aria-invalid={!times.every(Boolean)} /></label>
        <label><span>Note</span><input value={s.note} onChange={(e) => setS({ ...s, note: e.target.value })} maxLength={80} placeholder="with food" /></label>
      </div>
      {error && <p className="error small">{error}</p>}
      <div className="review-actions">
        <button type="button" className="chip" onClick={onCancel}>Cancel</button>
        <button type="submit" className="primary" disabled={!ok}>Save</button>
      </div>
    </form>
  );
}

/** Start or stop following LIIFT MORE (from workout 1; what was logged is kept). */
function ProgramToggle({ memberId, onChanged }: { memberId: number; onChanged: () => void }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.workouts(memberId).then((s) => setOn(!!s.plan)).catch(() => setOn(null)), [memberId]);
  if (on === null) return null;
  const set = (start: string | null) =>
    api.workoutPlan(memberId, start).then((s) => { setOn(!!s.plan); onChanged(); }).catch((e: Error) => setError(e.message));
  return (
    <div className="fit-program">
      <span><b>LIIFT MORE</b> <span className="muted small">{on ? '· following it' : '· 8 weeks, 40 workouts, at your own pace'}</span></span>
      {on ? (
        <button className="danger-link small" onClick={() => confirm('Stop following LIIFT MORE? What you logged is kept.') && set(null)}>Stop</button>
      ) : (
        <button className="chip" onClick={() => set(dateKey(new Date()))}>Start</button>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  );
}

function PlanCard({ day, memberId, telegramOn, onChange, onWorkouts }: { day: FitnessDay; memberId: number; telegramOn: boolean; onChange: (p: Promise<FitnessDay | void>) => void; onWorkouts: () => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [target, setTarget] = useState(String(day.waterTargetMl / 1000));
  const [telegram, setTelegram] = useState<TelegramStatus | null>(null);
  useEffect(() => setTarget(String(day.waterTargetMl / 1000)), [day.waterTargetMl]);
  useEffect(() => {
    if (open && telegramOn) api.telegram().then(setTelegram).catch(() => {});
  }, [open, telegramOn]);
  const chats = telegram ? [...telegram.recipients, ...telegram.waiting] : [];
  const saveTarget = () => {
    const l = Number(target.replace(',', '.'));
    if (l >= 0.5 && l <= 6 && Math.round(l * 1000) !== day.waterTargetMl) onChange(api.fitnessSettings(memberId, { enabled: true, waterTargetMl: Math.round(l * 1000) }));
  };
  const save = (input: SupplementInput, id?: number) =>
    api.saveSupplement(memberId, input, id).then((d) => {
      setEditing(null);
      onChange(Promise.resolve(d));
    });

  return (
    <section className="card fit-card">
      <button className="fit-head fit-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fit-title"><Icon name="edit" size={18} /> Plan & settings</span>
        <Icon name={open ? 'up' : 'down'} size={16} />
      </button>
      {open && (
        <div className="fit-plan">
          <h3 className="sheet-sub">Workouts</h3>
          <ProgramToggle memberId={memberId} onChanged={onWorkouts} />

          <h3 className="sheet-sub">Supplements</h3>
          <ul className="fit-list">
            {day.supplements.map((s) =>
              editing === s.id ? (
                <li key={s.id} className="fit-editing"><SupplementForm initial={s} onSave={(input) => save(input, s.id)} onCancel={() => setEditing(null)} /></li>
              ) : (
                <li key={s.id}>
                  <span><b>{s.name}</b>{s.dose && <span className="muted"> · {s.dose}</span>}</span>
                  <span className="muted small">{s.times.join(', ')}{s.note ? ` · ${s.note}` : ''}</span>
                  <button className="link small" onClick={() => setEditing(s.id)}>Edit</button>
                  <button className="x" aria-label={`Stop ${s.name}`} onClick={() => confirm(`Stop ${s.name}? It leaves the plan and the reminders; what was taken is kept.`) && onChange(api.stopSupplement(memberId, s.id))}>×</button>
                </li>
              ),
            )}
          </ul>
          {editing === 'new' ? (
            <SupplementForm initial={blank} onSave={(input) => save(input)} onCancel={() => setEditing(null)} />
          ) : (
            <button className="chip" onClick={() => setEditing('new')}><Icon name="plus" size={16} /> Supplement</button>
          )}

          <h3 className="sheet-sub">Water</h3>
          <label className="stacked">
            <span>Daily target (litres)</span>
            <input value={target} onChange={(e) => setTarget(e.target.value)} onBlur={saveTarget} inputMode="decimal" />
          </label>

          {telegramOn && (
            <>
              <h3 className="sheet-sub">Telegram</h3>
              <label className="stacked">
                <span>Reminders and logging</span>
                <select value={day.telegramId ?? ''} onChange={(e) => onChange(api.fitnessSettings(memberId, { enabled: true, telegramId: e.target.value || null }))}>
                  <option value="">Off</option>
                  {chats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <span className="muted small">
                  {day.telegramId
                    ? <>A private message at each supplement time with a <b>Taken</b> button. Send the bot{telegram?.bot ? <> (@{telegram.bot})</> : null} <b>82.4</b> for your weight or <b>água 500</b> for water; <i>undo</i> takes it back.</>
                    : <>Pick your own chat with the bot. Not listed? Open the bot in Telegram and tap Start first.</>}
                </span>
              </label>
            </>
          )}
          <button className="danger-link small" onClick={() => confirm('Turn Health off for this person? Everything is kept and comes back if it’s turned on again.') && onChange(api.fitnessSettings(memberId, { enabled: false }))}>
            Turn off
          </button>
        </div>
      )}
    </section>
  );
}

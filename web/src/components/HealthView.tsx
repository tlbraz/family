import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { GLASS_ML, normaliseTime, type FitnessDay, type SupplementDay, type SupplementInput, type WorkoutLogs } from '../../../shared/fitness';
import type { WorkoutState } from '../../../shared/liift';
import type { Member } from '../../../shared/types';
import { api, type TelegramStatus } from '../api';
import { dateKey, timeOf } from '../dates';
import { BodyCard, PhoneSync, WatchCard } from './Body';
import { Icon } from './Icon';
import { ProgressCalendar } from './Progress';
import { Sheet } from './Sheet';
import { WorkoutCard } from './Workout';
import { WorkoutLogsCard } from './WorkoutLogs';
import './Health.css';

// The Health tab: today at a glance (three rings: water, supplements, workout), the Workout button (LIIFT MORE or a
// photo of what you did), water, supplements, the progress calendar, and the plan underneath. Your own only.

const litres = (ml: number) => `${(ml / 1000).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} L`;
const greeting = (name: string) => {
  const h = new Date().getHours();
  return `${h < 12 ? 'Good morning' : h < 19 ? 'Good afternoon' : 'Good evening'}, ${name.split(' ')[0]}`;
};

/** The signed-in parent's own health: everyone sees only their own. */
export function HealthView({ me, telegramOn }: { me: Member; telegramOn: boolean }) {
  const who = me.id;
  const [day, setDay] = useState<FitnessDay | null>(null);
  const [logs, setLogs] = useState<WorkoutLogs | null>(null);
  const [program, setProgram] = useState<WorkoutState | null>(null);
  const [streak, setStreak] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [workoutsKey, setWorkoutsKey] = useState(0);
  const [workoutOpen, setWorkoutOpen] = useState(false);

  const load = useCallback(() => {
    setError(null);
    api.fitness(who).then(setDay).catch((e: Error) => setError(e.message));
  }, [who]);
  useEffect(() => {
    setDay(null);
    load();
  }, [load]);
  useEffect(() => {
    api.workoutLogs(who).then(setLogs).catch(() => {});
    api.workouts(who).then(setProgram).catch(() => {});
  }, [who, workoutsKey]);
  useEffect(() => {
    if (day?.enabled) api.progress(who, day.day.slice(0, 7)).then((p) => setStreak(p.streak)).catch(() => {});
  }, [who, day, workoutsKey]);
  // Back to the app after a while (or another day): read again, the reminders may have been ticked on Telegram.
  useEffect(() => {
    const on = () => {
      if (document.visibilityState !== 'visible') return;
      load();
      setWorkoutsKey((k) => k + 1);
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [load]);

  const act = (p: Promise<FitnessDay | void>) => p.then((d) => (d ? setDay(d) : load())).catch((e: Error) => setError(e.message));
  const workedOut = !!day && logs?.lastWorkout === day.day;
  const next = program?.current ? `${program.current.title} (${program.current.hiit ? 'LIFT/HIIT' : 'LIFT'})` : null;

  return (
    <div className="fit-view">
      <header className="cal-head">
        <div className="cal-title">
          <span className="eyebrow">{greeting(me.name)}</span>
          <h1>Health</h1>
        </div>
      </header>
      {error && <p className="error">{error}</p>}
      {day && !day.enabled && (
        <section className="card fit-off">
          <span className="fit-title"><Icon name="heart" size={18} /> Health for {me.name}</span>
          <span className="muted small">Water, supplements and workouts, with reminders on Telegram.</span>
          <button className="chip dark" onClick={() => act(api.fitnessSettings(who, { enabled: true }))}>Start</button>
        </section>
      )}
      {day?.enabled && (
        <>
          <TodayRings day={day} workedOut={workedOut} streak={streak} />
          <button className="fit-workout-btn" onClick={() => setWorkoutOpen(true)}>
            <span className="fit-workout-icon"><Icon name="dumbbell" size={24} stroke={2.4} /></span>
            <span className="fit-workout-text">
              <b>Workout</b>
              <span>{workedOut ? 'Done today ✓ · add another?' : next ? `Up next: ${next}` : 'Add a photo of what you did'}</span>
            </span>
            <Icon name="right" size={18} />
          </button>
          <WaterCard day={day} onAdd={(ml) => act(api.addWater(who, ml))} onRemove={(id) => act(api.deleteFitnessEntry(who, 'water', id))} />
          <SupplementsCard day={day} onTick={(s, time, taken) => act(api.markTaken(who, { day: day.day, time, taken, ids: [s.id] }))} />
          <WatchCard memberId={who} day={day.day} refreshKey={workoutsKey} />
          <BodyCard memberId={who} refreshKey={workoutsKey} />
          <ProgressCalendar memberId={who} refreshKey={`${day.water.length}-${JSON.stringify(day.supplements.map((s) => s.taken))}-${workoutsKey}`} />
          <PlanCard day={day} memberId={who} telegramOn={telegramOn} onChange={act} onWorkouts={() => setWorkoutsKey((k) => k + 1)} />
        </>
      )}
      {workoutOpen && (
        <Sheet title="Workout" onClose={() => { setWorkoutOpen(false); setWorkoutsKey((k) => k + 1); }}>
          <div className="wo-sheet">
            <WorkoutCard memberId={who} refreshKey={workoutsKey} />
            <WorkoutLogsCard memberId={who} refreshKey={workoutsKey} />
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Today at a glance: three rings (water, supplements, workout) round the streak. */
function TodayRings({ day, workedOut, streak }: { day: FitnessDay; workedOut: boolean; streak: number }) {
  const water = day.water.reduce((s, w) => s + w.ml, 0);
  const planned = day.supplements.reduce((n, s) => n + s.times.length, 0);
  const taken = day.supplements.reduce((n, s) => n + s.times.filter((t) => s.taken[t]).length, 0);
  const rings = [
    { key: 'water', pct: water / day.waterTargetMl, r: 54 },
    ...(planned ? [{ key: 'pills', pct: taken / planned, r: 41 }] : []),
    { key: 'work', pct: workedOut ? 1 : 0, r: planned ? 28 : 41 },
  ];
  const goals = [water >= day.waterTargetMl, ...(planned ? [taken >= planned] : [])];
  const left = goals.filter((g) => !g).length;
  const cheer = left === 0 ? (workedOut ? 'Perfect day 🎉' : 'Daily goals done ✓') : left === goals.length ? 'Let’s get going 💪' : 'Almost there ✨';
  return (
    <section className="card fit-today">
      <svg className="fit-rings" viewBox="0 0 132 132" role="img" aria-label={`${litres(water)} of water, ${taken} of ${planned} supplements, workout ${workedOut ? 'done' : 'not yet'}`}>
        {rings.map((g) => {
          const c = 2 * Math.PI * g.r;
          return (
            <g key={g.key} className={`ring ${g.key}`}>
              <circle cx="66" cy="66" r={g.r} className="track" />
              <circle cx="66" cy="66" r={g.r} className="fill" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, g.pct))} transform="rotate(-90 66 66)" />
            </g>
          );
        })}
        <text x="66" y={streak ? 63 : 71} textAnchor="middle" className="fit-rings-center">{streak ? '🔥' : left === 0 ? '⭐' : '💧'}</text>
        {streak > 0 && <text x="66" y="82" textAnchor="middle" className="fit-rings-streak">{streak} day{streak === 1 ? '' : 's'}</text>}
      </svg>
      <div className="fit-today-text">
        <b className="fit-cheer">{cheer}</b>
        <span className="fit-leg water"><i /> Water <b>{litres(water)}</b> <span className="muted">/ {litres(day.waterTargetMl)}</span></span>
        {planned > 0 && <span className="fit-leg pills"><i /> Supplements <b>{taken}</b> <span className="muted">/ {planned}</span></span>}
        <span className="fit-leg work"><i /> Workout <b>{workedOut ? 'done ✓' : 'not yet'}</b></span>
      </div>
    </section>
  );
}

/** A glass that fills up, and a tap per glass or bottle. */
function WaterCard({ day, onAdd, onRemove }: { day: FitnessDay; onAdd: (ml: number) => void; onRemove: (id: number) => void }) {
  const [other, setOther] = useState<string | null>(null);
  const [showList, setShowList] = useState(false);
  const total = day.water.reduce((s, w) => s + w.ml, 0);
  const pct = Math.min(1, total / day.waterTargetMl);
  const done = total >= day.waterTargetMl;
  const glasses = Math.max(0, Math.ceil((day.waterTargetMl - total) / GLASS_ML));
  function addOther(e: FormEvent) {
    e.preventDefault();
    const n = Number((other ?? '').replace(',', '.'));
    if (n > 0) onAdd(Math.round(n <= 5 ? n * 1000 : n));
    setOther(null);
  }
  const level = 112 - pct * 96; // the water line inside the glass (y from 16 to 112)
  return (
    <section className={`card fit-card fit-water ${done ? 'full' : ''}`}>
      <svg className="fit-glass" viewBox="0 0 80 120" aria-hidden>
        <defs>
          <clipPath id="fit-glass-clip"><path d="M10 10 L70 10 L63 114 Q62 118 58 118 L22 118 Q18 118 17 114 Z" /></clipPath>
        </defs>
        <g clipPath="url(#fit-glass-clip)">
          <rect x="0" y="0" width="80" height="120" className="fit-glass-bg" />
          <g className="fit-wave" style={{ transform: `translateY(${level}px)` }}>
            <path d="M-80 4 Q-60 -4 -40 4 T0 4 T40 4 T80 4 T120 4 T160 4 V140 H-80 Z" />
          </g>
        </g>
        <path d="M10 10 L70 10 L63 114 Q62 118 58 118 L22 118 Q18 118 17 114 Z" className="fit-glass-edge" />
      </svg>
      <div className="fit-water-main">
        <span className="fit-title"><Icon name="drop" size={18} /> Water</span>
        <span className="fit-big">{litres(total)} <span className="muted">of {litres(day.waterTargetMl)}</span></span>
        <span className="muted small">{done ? 'Target reached, well done 🎉' : `${glasses} glass${glasses === 1 ? '' : 'es'} to go`}</span>
        <div className="fit-actions">
          <button className="chip fit-add" onClick={() => onAdd(GLASS_ML)}>🥛 +250</button>
          <button className="chip fit-add" onClick={() => onAdd(500)}>🍶 +500</button>
          {other === null ? (
            <button className="chip" onClick={() => setOther('')}>…</button>
          ) : (
            <form onSubmit={addOther} className="fit-other">
              <input value={other} onChange={(e) => setOther(e.target.value)} inputMode="decimal" autoFocus placeholder="ml" aria-label="How much (ml)" onBlur={() => !other && setOther(null)} />
              <button className="chip dark" type="submit">Add</button>
            </form>
          )}
        </div>
        {day.water.length > 0 && <button className="link small" onClick={() => setShowList(!showList)}>{showList ? 'Hide' : `${day.water.length} today`}</button>}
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
      </div>
    </section>
  );
}

// A colour per supplement, from its name, so each pill keeps its own.
const PILL_COLOURS = ['#e8794a', '#8b5cf6', '#2f9e8f', '#d6457a', '#3b82c4', '#c99a1c', '#5c9c3c'];
const pillColour = (name: string) => PILL_COLOURS[[...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % PILL_COLOURS.length];
const slotIcon = (t: string) => (t < '11:00' ? '☀️' : t < '17:00' ? '🌤️' : '🌙');

function SupplementsCard({ day, onTick }: { day: FitnessDay; onTick: (s: SupplementDay, time: string, taken: boolean) => void }) {
  const times = [...new Set(day.supplements.flatMap((s) => s.times))].sort();
  const now = timeOf(new Date().toISOString());
  const left = day.supplements.reduce((n, s) => n + s.times.filter((t) => !s.taken[t]).length, 0);
  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="pill" size={18} /> Supplements</span>
        {day.supplements.length > 0 && <span className={`fit-num ${left ? '' : 'fit-done'}`}>{left ? `${left} to take` : 'All taken 🎉'}</span>}
      </div>
      {!day.supplements.length && <p className="muted small">Nothing planned yet: add them under Plan, below.</p>}
      {times.map((t) => (
        <div key={t} className={`fit-slot ${t <= now ? 'due' : ''}`}>
          <span className="fit-time">{slotIcon(t)} {t}</span>
          <div className="fit-caps">
            {day.supplements.filter((s) => s.times.includes(t)).map((s) => {
              const taken = !!s.taken[t];
              return (
                <button key={s.id} className={`fit-cap ${taken ? 'on' : ''}`} style={{ '--c': pillColour(s.name) } as CSSProperties} aria-pressed={taken}
                  title={[s.dose, s.note, taken ? `taken ${timeOf(s.taken[t]!)}` : ''].filter(Boolean).join(' · ')} onClick={() => onTick(s, t, !taken)}>
                  <span className="fit-cap-dot">{taken && <Icon name="check" size={12} stroke={3.2} />}</span>
                  <span>{s.name}{s.dose && <small> {s.dose}</small>}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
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

          <h3 className="sheet-sub">Watch & scale (Health Connect)</h3>
          <PhoneSync memberId={memberId} onImported={onWorkouts} />
          <div className="when">
            <label>
              <span>Height (cm, for the BMI)</span>
              <input defaultValue={day.heightCm ?? ''} inputMode="numeric" placeholder="178" onBlur={(e) => {
                const cm = Number(e.target.value) || null;
                if (cm !== day.heightCm && (cm === null || (cm >= 100 && cm <= 230))) onChange(api.fitnessSettings(memberId, { enabled: true, heightCm: cm }));
              }} />
            </label>
            <label>
              <span>Body-fat ranges for</span>
              <select value={day.sex ?? ''} onChange={(e) => onChange(api.fitnessSettings(memberId, { enabled: true, sex: (e.target.value || null) as 'm' | 'f' | null }))}>
                <option value="">—</option>
                <option value="m">Men</option>
                <option value="f">Women</option>
              </select>
            </label>
          </div>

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

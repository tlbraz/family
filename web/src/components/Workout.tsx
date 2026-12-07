import { useCallback, useEffect, useState } from 'react';
import { GROUP_NAMES, type MuscleGroup, type WorkoutState } from '../../../shared/liift';
import { api } from '../api';
import { watchLine } from './Body';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import './Workout.css';

// LIIFT MORE on the Health tab: the workout up next (whatever the date: skip a day and it waits, train every day and
// it moves on), its video, the weight per set with last time's next to it, Done / Skip / pick another.

type Current = NonNullable<WorkoutState['current']>;
const kind = (hiit: boolean) => (hiit ? 'LIFT/HIIT' : 'LIFT');
const short = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

export function WorkoutCard({ memberId, refreshKey }: { memberId: number; refreshKey: number }) {
  const [state, setState] = useState<WorkoutState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.workouts(memberId).then(setState).catch((e: Error) => setError(e.message)), [memberId]);
  useEffect(() => {
    setState(null);
    void load();
  }, [load, refreshKey]);

  const act = async (p: Promise<WorkoutState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await p);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!state?.plan) return error ? <p className="error">{error}</p> : null;
  const c = state.current;
  const n = c ? state.program.findIndex((p) => p.week === c.week && p.day === c.day) + 1 : 0;
  const done = state.program.filter((p) => p.done).length;

  return (
    <section className="card fit-card wo">
      {state.doneToday.map((d) => (
        <p key={`${d.week}-${d.day}`} className="wo-today small">
          <Icon name="check" size={16} stroke={3} /> Done today: <b>{d.title}</b> ({kind(d.hiit)}){d.watch && <span className="muted"> · ⌚ {watchLine(d.watch)}</span>}
          <button className="link small" disabled={busy} onClick={() => act(api.finishWorkout(memberId, d.week, d.day, 'undo'))}>Undo</button>
        </p>
      ))}
      {state.finished && <p className="wo-finished"><b>LIIFT MORE complete 🎉</b> All 40 workouts done or skipped. Pick one to do it again.</p>}
      {c && (
        <>
          <div className="fit-head">
            <span className="eyebrow">LIIFT MORE · Week {c.week} · Workout {n} of 40</span>
            <span className="muted small">{done} done</span>
          </div>
          <h2 className="wo-title">
            {c.title} <span className={`wo-kind ${c.hiit ? 'hiit' : ''}`}>{kind(c.hiit)}</span>
          </h2>
          <VideoButtons memberId={memberId} c={c} />
          <Exercises key={`${c.week}-${c.day}`} memberId={memberId} c={c} onSaved={setState} onError={setError} />
        </>
      )}
      {error && <p className="error small">{error}</p>}
      <div className="review-actions wo-actions">
        <button className="chip" disabled={busy} onClick={() => setPicking(true)}>Pick another</button>
        {c && <button className="chip" disabled={busy} onClick={() => act(api.finishWorkout(memberId, c.week, c.day, 'skipped'))}>Skip</button>}
        {c && <button className="primary" disabled={busy} onClick={() => act(api.finishWorkout(memberId, c.week, c.day, 'done'))}>Done ✓</button>}
      </div>
      {picking && (
        <ProgramSheet state={state} onClose={() => setPicking(false)} onPick={(week, day) => { setPicking(false); void act(api.pickWorkout(memberId, week, day)); }} />
      )}
    </section>
  );
}

function VideoButtons({ memberId, c }: { memberId: number; c: Current }) {
  const [players, setPlayers] = useState<{ id: string; name: string }[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!c.video) return <p className="muted small">The video isn’t in the Workouts library yet.</p>;
  async function tv() {
    setMsg(null);
    const list = await api.workoutPlayers(memberId).catch(() => []);
    if (!list.length) return setMsg('Open Jellyfin on the TV first, then try again.');
    if (list.length === 1) return play(list[0]!.id);
    setPlayers(list);
  }
  async function play(session: string) {
    setPlayers(null);
    await api.playWorkout(memberId, c.week, c.day, session).then(() => setMsg('Playing ✓')).catch((e: Error) => setMsg(e.message));
  }
  return (
    <div className="wo-video">
      <a className="chip dark" href={c.video.url} target="_blank" rel="noreferrer"><Icon name="play" size={16} /> Play</a>
      <button className="chip" onClick={() => void tv()}><Icon name="tv" size={16} /> On the TV</button>
      {players?.map((p) => <button key={p.id} className="chip" onClick={() => void play(p.id)}>{p.name}</button>)}
      {msg && <span className="muted small">{msg}</span>}
    </div>
  );
}

/** Kg per set for each exercise, grouped by muscle; saved when a field is left. Last time's weights as placeholders. */
function Exercises({ memberId, c, onSaved, onError }: { memberId: number; c: Current; onSaved: (s: WorkoutState) => void; onError: (e: string) => void }) {
  const [values, setValues] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(c.exercises.map((e) => [e.key, [0, 1, 2].map((i) => (c.sets[e.key]?.[i] ?? '') + '')])),
  );
  const groups = [...new Set(c.exercises.map((e) => e.group))] as MuscleGroup[];
  const set = (key: string, i: number, v: string) => setValues((old) => ({ ...old, [key]: old[key]!.map((x, j) => (j === i ? v.replace(/[^\d.,]/g, '').slice(0, 5) : x)) }));
  async function save(key: string) {
    const kg = values[key]!.map(num);
    const before = [0, 1, 2].map((i) => c.sets[key]?.[i] ?? null);
    if (kg.some((k) => k !== null && (Number.isNaN(k) || k > 200))) return onError('Weights are in kg, up to 200');
    if (kg.every((k, i) => k === before[i])) return;
    await api.saveSets(memberId, c.week, c.day, { [key]: kg }).then(onSaved).catch((e: Error) => onError(e.message));
  }
  return (
    <div className="wo-exercises">
      {groups.map((g) => (
        <div key={g} className="wo-group">
          <h3 className="sheet-sub">{GROUP_NAMES[g]}</h3>
          {c.exercises.filter((e) => e.group === g).map((e) => {
            const last = c.last[e.key];
            return (
              <div key={e.key} className="wo-row">
                <span className="wo-name">
                  {e.name}
                  {last && <span className="muted small">last {last.kg.map((k) => k ?? '–').join(' · ')} kg · {short(last.day)}</span>}
                </span>
                <span className="wo-sets">
                  {[0, 1, 2].map((i) => (
                    <input key={i} value={values[e.key]![i]} inputMode="decimal" aria-label={`${e.name}, set ${i + 1} (kg)`}
                      placeholder={last?.kg[i] != null ? String(last.kg[i]) : '–'}
                      onChange={(ev) => set(e.key, i, ev.target.value)} onBlur={() => void save(e.key)} />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The 40 workouts, 8 weeks × 5: what's done (and when), skipped, and up next. Tap one to make it the next. */
function ProgramSheet({ state, onClose, onPick }: { state: WorkoutState; onClose: () => void; onPick: (week: number, day: number) => void }) {
  return (
    <Sheet title="LIIFT MORE" onClose={onClose}>
      <p className="muted small">Tap a workout to do it next. Done ones can be done again.</p>
      <div className="wo-grid">
        {Array.from({ length: 8 }, (_, w) => (
          <div key={w} className="wo-week">
            <span className="wo-week-n">W{w + 1}</span>
            {state.program.filter((p) => p.week === w + 1).map((p) => (
              <button key={p.day} className={`wo-cell ${p.done ? 'done' : ''} ${p.skipped ? 'skipped' : ''} ${p.current ? 'current' : ''} ${p.hiit ? 'hiit' : ''}`}
                onClick={() => onPick(p.week, p.day)} title={`${p.title} (${kind(p.hiit)})`}>
                <span className="wo-cell-title">{p.title}</span>
                <span className="wo-cell-status">{p.done ? `✓ ${short(p.done)}` : p.skipped ? 'skipped' : p.current ? 'next' : kind(p.hiit)}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </Sheet>
  );
}

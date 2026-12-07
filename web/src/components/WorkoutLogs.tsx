import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkoutLog, WorkoutLogs } from '../../../shared/fitness';
import { api } from '../api';
import { dateKey } from '../dates';
import { watchLine } from './Body';
import { photoToBase64 } from './EventSheet';
import { Icon } from './Icon';
import './Workout.css';

// Workouts logged from a photo of the plan (Catarina's CrossFit: the coach posts it in the chat). Uploading the photo
// marks the day's workout; the plan is read off the picture when it can be. The score can be added after.

const dayLabel = (d: string) => {
  const today = dateKey(new Date());
  const yest = dateKey(new Date(Date.now() - 86_400_000));
  return d === today ? 'Today' : d === yest ? 'Yesterday' : new Date(`${d}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
};
const since = (d: string) => Math.round((new Date(`${dateKey(new Date())}T12:00`).getTime() - new Date(`${d}T12:00`).getTime()) / 86_400_000);

export function WorkoutLogsCard({ memberId, refreshKey }: { memberId: number; refreshKey: number }) {
  const [data, setData] = useState<WorkoutLogs | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(() => api.workoutLogs(memberId).then(setData).catch((e: Error) => setError(e.message)), [memberId]);
  useEffect(() => void load(), [load, refreshKey]);

  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await api.addWorkoutLog(memberId, await photoToBase64(f));
      setData(res);
      setOpen(res.logs[0]?.id ?? null);
      setNote(res.problem ? `Saved ✓ (couldn’t read the plan: ${res.problem})` : 'Saved ✓');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  }

  const act = (p: Promise<WorkoutLogs>) => p.then(setData).catch((e: Error) => setError(e.message));
  const last = data?.lastWorkout ?? null;
  const gap = last ? since(last) : null;

  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="camera" size={18} /> From a photo</span>
        {data && (
          <span className="fit-num small">
            {data.thisWeek} this week
            {gap !== null && <span className={`muted ${gap >= 3 ? 'wl-late' : ''}`}> · last {gap === 0 ? 'today' : gap === 1 ? 'yesterday' : `${gap} days ago`}</span>}
          </span>
        )}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
      <button className="chip dark wl-add" disabled={busy} onClick={() => file.current?.click()}>
        <Icon name="camera" size={16} /> {busy ? 'Saving and reading…' : 'Add a workout you did (photo of the plan)'}
      </button>
      {note && <p className="small muted">{note}</p>}
      {error && <p className="error small">{error}</p>}
      {data && data.logs.length > 0 && (
        <ul className="wl-list">
          {data.logs.slice(0, 10).map((l) => (
            <LogRow key={l.id} memberId={memberId} log={l} open={open === l.id} onToggle={() => setOpen(open === l.id ? null : l.id)}
              onScore={(score) => act(api.updateWorkoutLog(memberId, l.id, { score }))}
              onDelete={() => confirm(`Delete the workout of ${dayLabel(l.day)}?`) && act(api.deleteWorkoutLog(memberId, l.id))} />
          ))}
        </ul>
      )}
    </section>
  );
}

function LogRow({ memberId, log, open, onToggle, onScore, onDelete }: { memberId: number; log: WorkoutLog; open: boolean; onToggle: () => void; onScore: (s: string | null) => void; onDelete: () => void }) {
  const [score, setScore] = useState(log.score ?? '');
  useEffect(() => setScore(log.score ?? ''), [log.score]);
  return (
    <li className={open ? 'open' : ''}>
      <button className="wl-row" aria-expanded={open} onClick={onToggle}>
        <span className="wl-day">{dayLabel(log.day)}</span>
        <span className="wl-title">
          {log.title}{log.score && <span className="muted small"> · {log.score}</span>}
          {log.watch && <span className="wl-watch small">⌚ {watchLine(log.watch)}</span>}
        </span>
        <Icon name={open ? 'up' : 'down'} size={14} />
      </button>
      {open && (
        <div className="wl-body">
          {log.sections.map((s, i) => (
            <div key={i} className="wl-section">
              <b className="small">{s.name}</b>
              {s.lines.map((line, j) => <span key={j} className="small">{line}</span>)}
            </div>
          ))}
          <div className="wl-tools">
            <label className="stacked wl-score">
              <span>Score</span>
              <input value={score} onChange={(e) => setScore(e.target.value)} onBlur={() => score.trim() !== (log.score ?? '') && onScore(score.trim() || null)} maxLength={80} placeholder="e.g. 142 reps" />
            </label>
            {log.hasPhoto && <a className="chip" href={api.workoutPhotoUrl(memberId, log.id)} target="_blank" rel="noreferrer"><Icon name="eye" size={16} /> Photo</a>}
            <button className="x" aria-label="Delete this workout" onClick={onDelete}>×</button>
          </div>
        </div>
      )}
    </li>
  );
}

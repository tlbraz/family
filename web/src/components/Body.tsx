import { useEffect, useState } from 'react';
import { bmiClass, fatClass, type BodyStats, type HcStatus, type WatchDay, type WorkoutWatch } from '../../../shared/fitness';
import { api } from '../api';
import { timeOf } from '../dates';
import { Icon } from './Icon';

// From the phones (Health Connect): the scale's latest weigh-in, Renpho style, the watch's day, and the sync settings.

const kg = (n: number) => `${n.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`;
const ago = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? `today ${timeOf(iso)}` : days === 1 ? 'yesterday' : days < 60 ? `${days} days ago` : `${Math.round(days / 30.4)} months ago`;
};
const hm = (mins: number) => `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`;

/** "48 min · ♥ 131 · 412 kcal" — what the watch recorded for a workout. */
export const watchLine = (w: WorkoutWatch | null | undefined) =>
  w ? [`${w.minutes} min`, w.avgHr ? `♥ ${Math.round(w.avgHr)}` : '', w.kcal ? `${w.kcal} kcal` : ''].filter(Boolean).join(' · ') : '';

/** The weight line, with body fat under it when the scale measured it. */
function BodyChart({ history }: { history: BodyStats['history'] }) {
  if (history.length < 2) return null;
  const w = 320, h = 80, pad = 6;
  const t0 = new Date(history[0]!.at).getTime();
  const t1 = Math.max(new Date(history.at(-1)!.at).getTime(), t0 + 86_400_000);
  const kgs = history.map((p) => p.kg);
  const lo = Math.min(...kgs) - 0.5, hi = Math.max(...kgs) + 0.5;
  const x = (iso: string) => pad + ((new Date(iso).getTime() - t0) / (t1 - t0)) * (w - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2);
  return (
    <svg className="fit-chart body" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Weight over the last months">
      <polyline points={history.map((p) => `${x(p.at).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ')} />
      {history.map((p, i) => <circle key={i} cx={x(p.at)} cy={y(p.kg)} r={2} />)}
    </svg>
  );
}

const CLASS_LABEL: Record<string, string> = { low: 'Low', ok: 'Normal', high: 'High', 'very high': 'Very high', athletic: 'Athletic', fit: 'Fit', average: 'Average' };
const CLASS_TONE: Record<string, string> = { low: 'warn', ok: 'good', high: 'warn', 'very high': 'bad', athletic: 'good', fit: 'good', average: 'okay' };

/** The scale's latest weigh-in: weight, and each measure in a tile with its range, like the Renpho app. */
export function BodyCard({ memberId, refreshKey }: { memberId: number; refreshKey: unknown }) {
  const [b, setB] = useState<BodyStats | null>(null);
  useEffect(() => void api.body(memberId).then(setB).catch(() => setB(null)), [memberId, refreshKey]);
  if (!b) return null;
  const tiles: { label: string; value: string; unit: string; cls?: string }[] = [
    ...(b.bmi !== null ? [{ label: 'BMI', value: kg(b.bmi), unit: '', cls: bmiClass(b.bmi) }] : []),
    ...(b.bodyFatPct !== null ? [{ label: 'Body fat', value: kg(b.bodyFatPct), unit: '%', cls: b.sex ? fatClass(b.bodyFatPct, b.sex) : undefined }] : []),
    ...(b.fatKg !== null ? [{ label: 'Fat mass', value: kg(b.fatKg), unit: 'kg' }] : []),
    ...(b.leanKg !== null ? [{ label: 'Lean mass', value: kg(b.leanKg), unit: 'kg' }] : []),
    ...(b.boneKg !== null ? [{ label: 'Bone mass', value: kg(b.boneKg), unit: 'kg' }] : []),
    ...(b.bmrKcal !== null ? [{ label: 'BMR', value: String(b.bmrKcal), unit: 'kcal' }] : []),
  ];
  return (
    <section className="card fit-card fit-body">
      <div className="fit-head">
        <span className="fit-title"><Icon name="chart" size={18} /> Body</span>
        <span className="muted small">{ago(b.at)}</span>
      </div>
      <div className="fit-weight">
        <span className="fit-big">{kg(b.weightKg)} <span className="muted">kg</span></span>
        {b.change30 !== null && (
          <span className={`fit-delta ${b.change30 < 0 ? 'down' : b.change30 > 0 ? 'up' : ''}`}>{b.change30 > 0 ? '▲' : b.change30 < 0 ? '▼' : '='} {kg(Math.abs(b.change30))} kg in 30 days</span>
        )}
      </div>
      <BodyChart history={b.history} />
      {tiles.length > 0 && (
        <div className="fit-tiles">
          {tiles.map((t) => (
            <div key={t.label} className="fit-tile">
              <span className="muted small">{t.label}</span>
              <b>{t.value}<small> {t.unit}</small></b>
              {t.cls && <span className={`fit-tag ${CLASS_TONE[t.cls]}`}>{CLASS_LABEL[t.cls]}</span>}
            </div>
          ))}
        </div>
      )}
      {Date.now() - new Date(b.at).getTime() > 14 * 86_400_000 && (
        <p className="small fit-stale">No weigh-in from the scale since {new Date(b.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}: check that Renpho still writes to Health Connect.</p>
      )}
      {b.bmi === null && <p className="muted small">Add your height under Plan & settings for the BMI.</p>}
    </section>
  );
}

/** Today from the watch: steps, the night's sleep, resting heart rate, HRV. */
export function WatchCard({ memberId, day, refreshKey }: { memberId: number; day: string; refreshKey: unknown }) {
  const [w, setW] = useState<WatchDay | null>(null);
  useEffect(() => void api.watchDay(memberId, day).then(setW).catch(() => setW(null)), [memberId, day, refreshKey]);
  if (!w?.lastSync) return null;
  const s = w.sleep;
  return (
    <section className="card fit-card">
      <div className="fit-head">
        <span className="fit-title"><Icon name="heart" size={18} /> From the watch</span>
        <span className="muted small">synced {ago(w.lastSync)}</span>
      </div>
      <div className="fit-tiles">
        <div className="fit-tile"><span className="muted small">👣 Steps</span><b>{w.steps !== null ? Math.round(w.steps).toLocaleString('en-GB') : '–'}</b></div>
        <div className="fit-tile"><span className="muted small">🔥 Active</span><b>{w.activeKcal ?? '–'}<small> kcal</small></b></div>
        <div className="fit-tile"><span className="muted small">❤️ Resting</span><b>{w.restingHr !== null ? Math.round(w.restingHr) : '–'}<small> bpm</small></b></div>
        <div className="fit-tile"><span className="muted small">〰️ HRV</span><b>{w.hrv ?? '–'}<small> ms</small></b></div>
      </div>
      {s && (
        <div className="fit-sleep">
          <span className="small"><b>😴 {hm(s.minutes)}</b> <span className="muted">of sleep</span></span>
          {s.deep + s.rem + s.light + s.awake > 0 && (
            <div className="fit-sleep-bar" role="img" aria-label={`Deep ${s.deep} min, REM ${s.rem} min, light ${s.light} min, awake ${s.awake} min`}>
              {(['deep', 'rem', 'light', 'awake'] as const).map((k) => <span key={k} className={k} style={{ flex: s[k] || 0 }} />)}
            </div>
          )}
          {s.deep + s.rem + s.light + s.awake > 0 && (
            <span className="muted small">deep {hm(s.deep)} · REM {hm(s.rem)} · light {hm(s.light)} · awake {s.awake} min</span>
          )}
        </div>
      )}
    </section>
  );
}

/** Plan & settings: how the phone sends Health Connect data here, and the one-off import of what's already there. */
export function PhoneSync({ memberId, onImported }: { memberId: number; onImported: () => void }) {
  const [s, setS] = useState<HcStatus | null>(null);
  const [address, setAddress] = useState('');
  const [days, setDays] = useState('90');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => void api.hcStatus(memberId).then(setS).catch(() => {}), [memberId]);
  if (!s) return null;
  const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => setMsg('Copied ✓')).catch(() => setMsg(text));
  async function importNow() {
    setBusy(true);
    setMsg('Reading the phone… this can take a minute');
    try {
      const r = await api.hcImport(memberId, address, Number(days) || 90);
      setS(r.status);
      setMsg(`Imported ✓ ${r.stored.toLocaleString('en-GB')} records`);
      onImported();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fit-sync">
      <span className="muted small">
        {s.lastSync ? <>Last sync {ago(s.lastSync)} · {s.records.toLocaleString('en-GB')} records</> : 'Nothing received yet.'} In the <b>HC Webhook</b> app (Play Store): add a webhook with this address and header, pick the data (steps, sleep, exercise, resting heart rate, HRV, weight, body fat, lean and bone mass, BMR, height) and a sync every 30–60 min.
      </span>
      <div className="fit-copy"><span className="muted small">Address</span><code>{s.url}</code><button className="chip" onClick={() => void copy(s.url)}>Copy</button></div>
      {s.key ? (
        <div className="fit-copy"><span className="muted small">Header</span><code>{s.header}: {s.key.slice(0, 6)}…</code><button className="chip" onClick={() => void copy(s.key!)}>Copy key</button></div>
      ) : null}
      <button className="chip" onClick={() => confirm(s.key ? 'Make a new key? The phone must be given the new one.' : 'Make a key for your phone?') && api.newHcKey(memberId).then(setS)}>
        {s.key ? 'New key' : 'Make a key'}
      </button>
      <h4 className="small">History already on the phone</h4>
      <span className="muted small">The app only sends the last 2 days. For older data: in HC Webhook turn on the <b>local server</b>, then type the phone’s address on the home Wi-Fi (shown in the app).</span>
      <div className="fit-other">
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.50:8787" aria-label="Phone address" style={{ width: 170 }} />
        <input value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" aria-label="Days" style={{ width: 56 }} />
        <span className="muted small">days</span>
        <button className="chip dark" disabled={busy || !address.trim()} onClick={() => void importNow()}>{busy ? 'Importing…' : 'Import'}</button>
      </div>
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}

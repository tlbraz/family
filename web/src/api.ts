import type { GroceryList, AppConfig, CalendarEvent, EventDraft, EventInput, Health, Member, MemberDocument, MemberInput, MoneyBudget, MoneyHolding, MoneyHoldings, MoneySummary, MonthNote, TrackedBill, DocsMeta, DocsPage, PaperlessDetail, Occurrence, SearchResults, Task, TaskInput, WatchDetail, WatchGenre, WatchEpisode, WatchHealth, WatchSeasons, WatchKind, WatchList, WatchPage, WatchSection, WatchSession } from '../../shared/types';

export interface GoogleStatus {
  connected: boolean;
  serviceEmail: string | null;
  calendarId: string | null;
  sharedWith: string[];
  lastSync: string | null;
  lastError: string | null;
}

import type { BpInput, BpLog, BpReading } from '../../shared/bp';
import type { BodyStats, FitnessDay, HcStatus, ProgressMonth, SupplementInput, WatchDay, WorkoutLogs } from '../../shared/fitness';
import type { WorkoutState } from '../../shared/liift';

export interface TelegramStatus {
  bot: string | null;
  recipients: { id: string; name: string; fixed: boolean }[];
  waiting: { id: string; name: string }[];
  sent?: boolean;
}

/** The server is restarting (a new version going live): the proxy answers with plain text, not the app. */
export class DeployingError extends Error {}
export const DEPLOYING_EVENT = 'family:deploying';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  if (res.status >= 502 && res.status <= 504 && !(res.headers.get('content-type') ?? '').includes('json')) {
    window.dispatchEvent(new Event(DEPLOYING_EVENT));
    throw new DeployingError('The app is updating, back in a moment');
  }
  // A failure is an error, never data, except /health: its 503 ("db down") is still a health report.
  if (!res.ok && !(path === '/health' && res.status === 503)) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Something went wrong (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  health: () => request<Health>('/health'),
  config: () => request<AppConfig>('/config'),
  login: (memberId: number, password: string) => request('/auth/login', json('POST', { memberId, password })),
  logout: () => request('/auth/logout', json('POST')),

  members: () => request<Member[]>('/members'),
  addMember: (m: MemberInput) => request<Member>('/members', json('POST', m)),
  updateMember: (id: number, m: MemberInput) => request<Member>(`/members/${id}`, json('PATCH', m)),
  setPhoto: (id: number, photo: string) => request<Member>(`/members/${id}/photo`, json('PUT', { photo })),
  removePhoto: (id: number) => request<Member>(`/members/${id}/photo`, json('DELETE')),
  documents: (id: number) => request<MemberDocument[]>(`/members/${id}/documents`),
  saveDocuments: (id: number, docs: MemberDocument[]) => request<MemberDocument[]>(`/members/${id}/documents`, json('PUT', docs)),
  deleteMember: (id: number) => request<void>(`/members/${id}`, json('DELETE')),

  calendar: (from: string, to: string) => request<Occurrence[]>(`/calendar?from=${from}&to=${to}`),
  search: (q: string) => request<SearchResults>(`/search?q=${encodeURIComponent(q)}`),
  event: (id: string) => request<CalendarEvent>(`/events/${id}`),
  createEvent: (e: EventInput) => request<CalendarEvent>('/events', json('POST', e)),
  updateEvent: (id: string, e: EventInput) => request<CalendarEvent>(`/events/${id}`, json('PATCH', e)),
  deleteEvent: (id: string, occurrence?: string) =>
    request<void>(`/events/${id}${occurrence ? `?occurrence=${encodeURIComponent(occurrence)}` : ''}`, json('DELETE')),
  toggleBring: (id: string, index: number) => request<{ bring: CalendarEvent['bring'] }>(`/events/${id}/bring/${index}`, json('POST')),
  draft: (text: string, image?: { mediaType: string; data: string }) => request<EventDraft>('/ai/event', json('POST', { text, image })),

  googleStatus: () => request<GoogleStatus>('/google'),
  connectGoogle: (key: string) => request<GoogleStatus>('/google', json('POST', { key })),

  tasks: (from: string, to: string) => request<Task[]>(`/tasks?from=${from}&to=${to}`),
  addTask: (t: TaskInput) => request<Task>('/tasks', json('POST', t)),
  updateTask: (id: number, t: TaskInput) => request<Task>(`/tasks/${id}`, json('PATCH', t)),
  toggleTask: (id: number) => request<Task>(`/tasks/${id}/done`, json('POST')),
  deleteTask: (id: number) => request<void>(`/tasks/${id}`, json('DELETE')),

  bp: (memberId: number) => request<BpLog>(`/bp/${memberId}`),
  bpSettings: (memberId: number, s: { tracking: boolean; telegramId: string | null }) => request<BpLog>(`/bp/${memberId}/settings`, json('PUT', s)),
  addBp: (memberId: number, r: BpInput) => request<BpReading>(`/bp/${memberId}`, json('POST', r)),
  deleteBp: (memberId: number, id: number) => request<void>(`/bp/${memberId}/readings/${id}`, json('DELETE')),
  bpReportUrl: (memberId: number, from: string, to: string) => `/api/bp/${memberId}/report?from=${from}&to=${to}`,
  fitness: (memberId: number, day?: string) => request<FitnessDay>(`/fitness/${memberId}${day ? `?day=${day}` : ''}`),
  body: (memberId: number) => request<BodyStats | null>(`/fitness/${memberId}/body`),
  watchDay: (memberId: number, day?: string) => request<WatchDay>(`/fitness/${memberId}/watch${day ? `?day=${day}` : ''}`),
  hcStatus: (memberId: number) => request<HcStatus>(`/fitness/${memberId}/hc`),
  newHcKey: (memberId: number) => request<HcStatus>(`/fitness/${memberId}/hc/key`, json('POST')),
  hcImport: (memberId: number, address: string, days: number) => request<{ stored: number; removed: number; status: HcStatus }>(`/fitness/${memberId}/hc/import`, json('POST', { address, days })),
  fitnessSettings: (memberId: number, s: { enabled: boolean; telegramId?: string | null; waterTargetMl?: number; heightCm?: number | null; sex?: 'm' | 'f' | null }) => request<FitnessDay>(`/fitness/${memberId}/settings`, json('PUT', s)),
  addWater: (memberId: number, ml: number) => request<FitnessDay>(`/fitness/${memberId}/water`, json('POST', { ml })),
  addWeight: (memberId: number, kg: number, at?: string) => request<FitnessDay>(`/fitness/${memberId}/weight`, json('POST', { kg, at })),
  deleteFitnessEntry: (memberId: number, kind: 'water' | 'weight', id: number) => request<void>(`/fitness/${memberId}/${kind}/${id}`, json('DELETE')),
  saveSupplement: (memberId: number, input: SupplementInput, id?: number) =>
    request<FitnessDay>(`/fitness/${memberId}/supplements${id ? `/${id}` : ''}`, json(id ? 'PUT' : 'POST', input)),
  stopSupplement: (memberId: number, id: number) => request<FitnessDay>(`/fitness/${memberId}/supplements/${id}`, json('DELETE')),
  workouts: (memberId: number) => request<WorkoutState>(`/workouts/${memberId}`),
  workoutPlan: (memberId: number, start: string | null) => request<WorkoutState>(`/workouts/${memberId}/plan`, json('PUT', { start })),
  pickWorkout: (memberId: number, week: number, day: number) => request<WorkoutState>(`/workouts/${memberId}/pick`, json('POST', { week, day })),
  saveSets: (memberId: number, week: number, day: number, sets: Record<string, (number | null)[]>) => request<WorkoutState>(`/workouts/${memberId}/sets`, json('PUT', { week, day, sets })),
  finishWorkout: (memberId: number, week: number, day: number, how: 'done' | 'skipped' | 'undo') => request<WorkoutState>(`/workouts/${memberId}/finish`, json('POST', { week, day, how })),
  progress: (memberId: number, month: string) => request<ProgressMonth>(`/fitness/${memberId}/progress?month=${month}`),
  workoutLogs: (memberId: number) => request<WorkoutLogs>(`/workouts/${memberId}/logs`),
  addWorkoutLog: (memberId: number, image: { mediaType: string; data: string }) => request<WorkoutLogs & { problem: string | null }>(`/workouts/${memberId}/logs`, json('POST', { image })),
  updateWorkoutLog: (memberId: number, id: number, change: { score?: string | null; notes?: string | null }) => request<WorkoutLogs>(`/workouts/${memberId}/logs/${id}`, json('PATCH', change)),
  deleteWorkoutLog: (memberId: number, id: number) => request<WorkoutLogs>(`/workouts/${memberId}/logs/${id}`, json('DELETE')),
  workoutPhotoUrl: (memberId: number, id: number) => `/api/workouts/${memberId}/logs/${id}/photo`,
  workoutPlayers: (memberId: number) => request<{ id: string; name: string }[]>(`/workouts/${memberId}/players`),
  playWorkout: (memberId: number, week: number, day: number, session: string) => request<{ ok: true }>(`/workouts/${memberId}/play`, json('POST', { week, day, session })),
  markTaken: (memberId: number, t: { day: string; time: string; taken: boolean; ids: number[] }) => request<FitnessDay>(`/fitness/${memberId}/taken`, json('POST', t)),

  telegram: () => request<TelegramStatus>('/telegram'),
  addTelegram: (id: string, name: string) => request<TelegramStatus>('/telegram/chats', json('POST', { id, name })),
  removeTelegram: (id: string) => request<TelegramStatus>(`/telegram/chats/${encodeURIComponent(id)}`, json('DELETE')),

  groceries: () => request<GroceryList>('/groceries'),
  addGroceries: (text: string) => request<GroceryList>('/groceries', json('POST', { text })),
  toggleGrocery: (id: number) => request<GroceryList>(`/groceries/${id}/toggle`, json('POST')),
  moveGrocery: (id: number, section: string) => request<GroceryList>(`/groceries/${id}`, json('PATCH', { section })),
  deleteGrocery: (id: number) => request<GroceryList>(`/groceries/${id}`, json('DELETE')),
  clearGroceries: () => request<GroceryList>('/groceries/clear', json('POST')),

  money: (budget: MoneyBudget, month: string | null) => request<MoneySummary>(`/money?budget=${budget}${month ? `&month=${month}` : ''}`),
  holdings: () => request<MoneyHoldings>('/money/holdings'),
  saveIban: (budget: MoneyBudget, account: string, iban: string) => request<{ ok: true; iban: string | null }>('/money/iban', json('PUT', { budget, account, iban })),
  saveHoldings: (holdings: MoneyHolding[]) => request<MoneyHoldings>('/money/holdings', json('PUT', { holdings })),
  billAction: (action: 'ignore' | 'unignore' | 'track' | 'untrack', key: string, name: string) => request<{ ok: true }>('/money/bills', json('POST', { action, key, name })),
  // A fixed expense: by its key (a bill or candidate) or by the payee of a transaction (the server finds the key).
  saveFixedBill: (bill: { key?: string; payee?: string; name?: string } & Required<Pick<TrackedBill, 'label' | 'expected' | 'cadence' | 'day'>>) =>
    request<{ ok: true }>('/money/bills', json('POST', { action: 'track', ...bill })),
  refreshMoney: () => request<{ ok: true }>('/money/refresh', json('POST')),
  transferMoney: (budget: MoneyBudget, out: string, into: string, action: 'link' | 'ignore') => request<{ ok: true }>('/money/transfer', json('POST', { budget, out, in: into, action })),
  docsMeta: () => request<DocsMeta>('/docs/meta'),
  docs: (q: { q?: string; inbox?: boolean; tag?: number; correspondent?: number; type?: number; page?: number; sort?: 'date' | 'date-asc' }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '' && v !== false) p.set(k, v === true ? '1' : String(v));
    return request<DocsPage>(`/docs?${p}`);
  },
  doc: (id: number) => request<PaperlessDetail>(`/docs/${id}`),
  rejectDoc: (id: number) => request<void>(`/docs/${id}`, json('DELETE')),
  saveDoc: (id: number, change: { tags?: number[]; approve?: boolean; created?: string; amount?: number }) =>
    request<PaperlessDetail>(`/docs/${id}`, json('PATCH', change)),
  watchHealth: () => request<WatchHealth>('/watch/health'),
  watchGenres: (kind: WatchKind) => request<WatchGenre[]>(`/watch/genres?kind=${kind}`),
  watchSearch: (q: string, page: number) => request<WatchPage>(`/watch/search?q=${encodeURIComponent(q)}&page=${page}`),
  releases: (kind: WatchKind, section: WatchSection, page: number, genre?: number) =>
    request<WatchPage>(`/watch/releases?kind=${kind}&section=${section}&page=${page}${genre ? `&genre=${genre}` : ''}`),
  watchTitle: (kind: WatchKind, id: number) => request<WatchDetail>(`/watch/title/${kind}/${id}`),
  getTitle: (kind: WatchKind, id: number, search: boolean, monitor?: 'all' | 'latestSeason' | 'future') =>
    request<WatchDetail>(`/watch/title/${kind}/${id}`, json('POST', { search, monitor })),
  deleteTitle: (kind: WatchKind, id: number) => request<WatchDetail>(`/watch/title/${kind}/${id}`, json('DELETE')),
  players: () => request<WatchSession[]>('/watch/players'),
  playTitle: (kind: WatchKind, id: number, session: string) => request<{ ok: true }>(`/watch/title/${kind}/${id}/play`, json('POST', { session })),
  watchList: () => request<WatchList>('/watch/list'),
  seasons: (id: number) => request<WatchSeasons>(`/watch/title/tv/${id}/seasons`),
  seasonEpisodes: (id: number, season: number) => request<WatchEpisode[]>(`/watch/title/tv/${id}/seasons/${season}`),
  wantEpisodes: (id: number, season: number, episode: number | null, want: boolean) =>
    request<WatchSeasons & { episodes: WatchEpisode[] }>(`/watch/title/tv/${id}/seasons/${season}`, json('POST', { episode, want })),
  deleteEpisode: (id: number, season: number, episode: number) =>
    request<WatchSeasons & { episodes: WatchEpisode[] }>(`/watch/title/tv/${id}/seasons/${season}/${episode}`, json('DELETE')),
  playEpisode: (id: number, season: number, episode: number, session: string) =>
    request<{ ok: true }>(`/watch/title/tv/${id}/seasons/${season}/${episode}/play`, json('POST', { session })),
  splitMoney: (budget: MoneyBudget, id: string, parts: { amount: number; category: string; note: string }[]) => request<{ ok: true }>('/money/split', json('POST', { budget, id, parts })),
  saveMonthNotes: (budget: MoneyBudget, month: string, notes: MonthNote[]) => request<{ notes: MonthNote[] }>('/money/notes', json('PUT', { budget, month, notes })),
  editMoney: (budget: MoneyBudget, id: string, change: { category?: string; review?: boolean; note?: string; noteRule?: boolean }) => request<{ ok: true }>('/money/edit', json('POST', { budget, id, ...change })),

};

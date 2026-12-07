// Types shared by the API and the web app.

export interface Health {
  ok: boolean;
  version: string;
  commit: string;
  db: 'up' | 'down';
}

export interface Note {
  id: number;
  text: string;
  author: string | null;
  createdAt: string;
}

export type Role = 'parent' | 'kid';

export interface Member {
  id: number;
  name: string;
  role: Role;
  color: string;
  birthday: string | null; // YYYY-MM-DD
  googleEmail: string | null;
  hasPassword: boolean;
  photo: string | null; // URL of the profile picture
}

export type MemberInput = Omit<Member, 'id' | 'hasPassword' | 'photo'>;

/** Personal documents (parents only). `expires` marks the ones that run out and need renewing. */
export const DOCUMENT_KINDS = {
  cc: { label: 'Cartão de Cidadão', expires: true },
  nif: { label: 'NIF', expires: false },
  niss: { label: 'Segurança Social (NISS)', expires: false },
  sns: { label: 'Nº de utente (SNS)', expires: false },
  passport: { label: 'Passaporte', expires: true },
  driving: { label: 'Carta de condução', expires: true },
  cesd: { label: 'Cartão Europeu de Seguro de Doença', expires: true },
  insurance: { label: 'Seguro de saúde', expires: true },
  other: { label: 'Other', expires: true },
} as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;

export interface MemberDocument {
  kind: DocumentKind;
  label: string | null; // the name, for kind "other"
  number: string;
  expires: string | null; // YYYY-MM-DD
  link: string | null; // e.g. the scan in Paperless
  note: string | null;
}

export const EVENT_TYPES = ['medical', 'sports', 'school', 'party', 'family', 'work', 'holiday', 'other'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface BringItem {
  text: string;
  done: boolean;
}

/** Repeat rule kept deliberately small; stored as an iCal RRULE. */
export interface Repeat {
  freq: 'weekly' | 'monthly' | 'yearly';
  interval: number; // every N weeks/months/years
  weekdays?: number[]; // 0 = Monday … 6 = Sunday (weekly only)
  until?: string | null; // YYYY-MM-DD, inclusive
}

/** An event as stored (the series, for repeating events). */
export interface CalendarEvent {
  id: string;
  title: string;
  type: EventType;
  allDay: boolean;
  start: string; // ISO; all-day events start at local midnight
  end: string; // ISO; exclusive
  location: string | null;
  notes: string | null;
  participants: number[];
  bring: BringItem[];
  reminders: number[]; // minutes before the start (negative = after, e.g. -480 = 08:00 on an all-day event)
  repeat: Repeat | null;
  source: 'app' | 'google';
}

export type EventInput = Omit<CalendarEvent, 'id' | 'source'>;

/** One thing on the calendar on a given day: an event occurrence, birthday, holiday or school break. */
export interface Occurrence {
  key: string; // unique per occurrence
  eventId: string | null; // null for generated items (birthdays, holidays)
  kind: 'event' | 'birthday' | 'holiday' | 'school';
  title: string;
  type: EventType | 'birthday';
  allDay: boolean;
  start: string;
  end: string;
  location: string | null;
  participants: number[];
  bring: BringItem[];
  reminders: number[]; // minutes before the start (negative = after, e.g. -480 = 08:00 on an all-day event)
  repeats: boolean;
}

/** Events matching a search; a repeating event shows up once, at its next (or last) date. */
export interface SearchResults {
  upcoming: Occurrence[];
  past: Occurrence[];
}

/** A small to-do with a due date ("pay €10 for the trip by Friday"). */
export interface Task {
  id: number;
  title: string;
  due: string; // YYYY-MM-DD
  memberId: number | null; // who it's for; null = the family
  done: boolean;
  doneAt: string | null; // ISO
}

export type TaskInput = Pick<Task, 'title' | 'due' | 'memberId'>;

export interface AppConfig {
  me: Member | null;
  meTracksBp: boolean; // show the quick "log blood pressure" button
  features: { ai: boolean; google: boolean; telegram: boolean; money?: boolean; docs?: boolean; watch?: boolean; health?: boolean };
}

/** What Claude reads out of a photo or a sentence; the user confirms it in the event form. */
export interface EventDraft {
  title: string;
  type: EventType;
  date: string; // YYYY-MM-DD
  allDay: boolean;
  startTime: string | null; // HH:MM
  endTime: string | null;
  location: string | null;
  participants: string[]; // member names
  bring: string[];
  notes: string | null;
}

export interface GroceryItem {
  id: number;
  text: string;
  section: string; // "Fruit & veg", "Dairy & eggs", … in shop order
  done: boolean;
}

export interface GroceryList {
  items: GroceryItem[];
  sections: string[]; // walking order through the shop
  suggestions: string[]; // bought often, not on the list now
}

/** The Money tab (parents only), read from Actual Budget. Amounts are in cents; spending is positive. */
export type MoneyBudget = 'family' | 'company';

export interface MoneyCategory {
  id: string;
  name: string;
  amount: number;
}

export interface MoneyGroup extends MoneyCategory {
  categories: MoneyCategory[];
}

export interface MoneyTransaction {
  date: string; // YYYY-MM-DD
  payee: string;
  account: string;
  groupId: string;
  category: string;
  amount: number;
  // What's needed to change it from the app.
  id?: string;
  categoryId?: string | null;
  fixable?: boolean; // false for splits and transfers: their category is changed in Actual
  splitOf?: string | null; // a part of this split: its category and note change through the split, and it can be split further
  splitFrom?: string | null; // for a part: the bank's line it was split from
  splitTotal?: number | null; // for a part: the whole payment, same sign as amount
  review?: boolean; // tagged #review
  note?: string | null; // the description (Actual's note, without the #review tag)
}

/** A payment that repeats (found in Actual, or marked by hand), and how it stands in the month shown. Cents. */
export interface Bill {
  key: string; // the payee, normalised
  name: string;
  cadence: 'monthly' | 'yearly';
  varying: boolean; // the amount changes every time (electricity, water): no price-change flags
  tracked: boolean; // marked as a bill by hand
  day: number; // the day of the month it usually comes
  expected: number | null; // the amount set by hand (a fixed expense whose amount can vary), or null
  status: 'paid' | 'due' | 'missing';
  date: string; // when it was paid, or when it's expected (YYYY-MM-DD)
  amount: number; // what was paid, or what's expected
  change: { from: number; to: number } | null; // the price moved since last time
  history: { date: string; amount: number }[]; // recent charges, newest first
  category: string | null; // the category of its most recent charge with one (Actual's name), or null
  group: { id: string; name: string } | null; // that category's group, as in the rest of the Money tab
}

export interface MoneyBills {
  bills: Bill[]; // due first, then missing, then paid
  paid: number; // how many are paid this month
  remaining: number; // cents still to come this month
  candidates: { key: string; name: string; count: number; last: { date: string; amount: number } }[]; // payees to track by hand
  ignored: { key: string; name: string }[];
  tracked: TrackedBill[]; // marked by hand, with what was set for them (to edit them)
}

/** A payee marked as a bill by hand ("fixed expense"). Older entries have only key and name. Cents. */
export interface TrackedBill {
  key: string; // the payee, normalised
  name: string; // the payee as written
  label?: string; // the name to show instead
  expected?: number; // about how much it is: any amount near the usual day counts as paid
  cadence?: 'monthly' | 'yearly';
  day?: number; // 1–31: around which day of the month it comes
}

/** Something that happened in a month, to make sense of its spending ("🦶 Foot fracture"). Amount in cents. */
export interface MonthNote {
  id: string;
  emoji: string;
  title: string;
  text: string | null;
  amount: number | null;
}

/** A category that spent clearly more than usual this month (cents; usual = average of earlier full months). */
export interface MoneyUnusual {
  categoryId: string;
  name: string;
  groupId: string;
  amount: number;
  usual: number;
}

export interface MoneySummary {
  budget: MoneyBudget;
  budgets: MoneyBudget[]; // the ones this person may open
  month: string; // YYYY-MM
  months: string[]; // months with data, oldest first
  today: number | null; // day of the month when it's the current month
  daysInMonth: number;
  spent: number;
  income: { total: number; sources: { name: string; amount: number }[]; transactions: MoneyTransaction[] }; // money in this month
  usual: number | null; // what's usually spent by this point of the month (null until there's enough history)
  unusual: MoneyUnusual[]; // categories well above their usual month, biggest jump first
  notes: MonthNote[]; // what happened this month (written in the app)
  noteMonths: Record<string, string[]>; // month → the emojis of its notes, to mark months that have some
  groups: MoneyGroup[];
  groupOrder: string[]; // every expense group in Actual's order, so a group keeps its colour from month to month
  transactions: MoneyTransaction[];
  accounts: { name: string; balance: number; offBudget: boolean; iban?: string | null }[]; // iban: typed in the app, to copy
  fetchedAt: string;
  bankSyncedAt: string | null; // when the banks were last synced into Actual
  link: string | null; // where to open Actual
  review: MoneyTransaction[]; // tagged #review in Actual, any month: still to be checked
  pickable: { id: string; name: string; categories: { id: string; name: string }[] }[]; // for the category picker
  worth: MoneyWorth | null; // net worth over the last year
  // Paid for someone else and to come back (categories in "A receber", or named "Reembolso…"); not spending.
  owed: {
    total: number; // still to come back (cents; below zero if more came back than was paid)
    open: MoneyTransaction[]; // the expenses not paid back yet (amount = what's left), newest first
    recent: MoneyTransaction[]; // the latest payments and money back, newest first (money back < 0)
  } | null;
  // Put into savings and investments this month (categories in a "Poupança e investimentos" group); not spending.
  saved: {
    total: number; // cents put aside (below zero if more came out of them)
    transactions: MoneyTransaction[]; // newest first
  } | null;
  // Someone else's money passing through (categories in "A entregar"); neither income nor spending.
  held: {
    total: number; // still to hand over (cents; below zero if more was handed over than came in)
    recent: MoneyTransaction[]; // the latest money in and hand-overs, newest first (money in < 0)
  } | null;
  bills: MoneyBills | null; // family budget only
  // Fixed expenses (the month's bills) against the rest of the spending. Family budget only. Cents.
  fixed: {
    paid: number; // bills paid for this month
    toCome: number; // bills still due or missing, at their expected amount
    variable: number; // the month's spending without the bills paid in it
  } | null;
  // Looks like money moved between our own accounts (−X in one, +X in another) without Actual linking it.
  transfers: { key: string; out: MoneyTransaction; in: MoneyTransaction }[];
}

/** Net worth day by day (cents): budget accounts (cash) and savings & investments. Debts are left out. */
export interface MoneyWorth {
  points: { date: string; cash: number; saved: number }[]; // one per day, oldest first, up to today
  debtsLeftOut: string[]; // e.g. the mortgage
}

/** What an off-budget investment account holds, valued daily (Money tab → Holdings). */
export interface MoneyHolding {
  account: string; // as named in Actual
  items: { id: string; units: number }[]; // ISIN or Yahoo symbol
  cash: number; // euros
}

export interface MoneyHoldings {
  holdings: MoneyHolding[];
  last: Record<string, { date: string; note: string }>; // when each account was last valued
  accounts: string[]; // off-budget accounts in Actual, to pick names from
}

/** A document in Paperless (Docs tab). */
export interface PaperlessDoc {
  id: number;
  title: string;
  correspondent: string | null;
  correspondentId: number | null;
  type: string | null; // document type
  typeId: number | null;
  tags: string[]; // other than the inbox tag
  tagIds: number[]; // all of them, inbox included
  inbox: boolean; // still to approve
  created: string; // YYYY-MM-DD, the document's own date
  added: string; // when it came into Paperless (ISO)
  pages: number | null;
  asn: number | null; // archive serial number
  fields: { name: string; value: string }[]; // custom fields, as text
  note: string | null; // the latest note
  url: string; // to open it in Paperless
  snippet: { text: string; hit: boolean }[] | null; // where a search matched
}

/** One document with its text, notes and what Paperless suggests for filing it. */
export interface PaperlessDetail extends PaperlessDoc {
  content: string; // the start of its text (OCR)
  mime: string | null;
  filename: string | null;
  notes: { note: string; created: string }[];
  amount: number | null; // the Amount field, in euros (none when the QR code wasn't read)
  dateMissing: boolean; // tagged "Date missing": the date is only a placeholder
  suggestions: { correspondents: DocsName[]; types: DocsName[]; tags: DocsName[]; dates: string[] };
}

export interface DocsName {
  id: number;
  name: string;
}

export interface DocsTag extends DocsName {
  parent: number | null;
}

export interface DocsMeta {
  tags: DocsTag[];
  correspondents: DocsName[];
  types: DocsName[];
  inboxTag: number | null;
  expenseTag: number | null; // company expenses: this tag or one under it
  url: string; // Paperless in the browser
}

export interface DocsPage {
  count: number;
  next: boolean; // more pages after this one
  documents: PaperlessDoc[];
}

// ---- Entertainment tab (TMDB + Radarr/Sonarr + Jellyfin) ---------------------------------------

export type WatchKind = 'movie' | 'tv';
export type WatchSection = 'out' | 'soon' | 'popular';

/** Where a title stands with us: on Jellyfin, downloading, waiting to come out, or not wanted. */
export interface WatchStatus {
  state: 'library' | 'downloading' | 'wanted' | 'none';
  arrId: number | null; // the movie in Radarr / the series in Sonarr (null = not added)
  text: string; // "In library", "Downloading 43 % · ETA 21:30", "Wanted — out on 14 Nov", "Not in the library"
  progress?: number; // 0..1 while downloading
  file?: WatchFile;
}

/** The file behind a status: size and specs once it's in the library; size, speed and release while downloading. */
export interface WatchFile {
  size: number; // bytes (a series: all its episodes on disk)
  left?: number; // bytes still to download
  speed?: number; // bytes per second, from the download's ETA
  release?: string | null; // what's downloading / the file's name
  specs: string[]; // ["WEB-DL", "4K", "HEVC 10-bit", "Dolby Vision + HDR10", "DD+ 5.1 Atmos"]
  mbps?: number | null; // average bitrate: size over running time
  episodes?: number; // a series: episodes on disk
}

/** A poster in the releases grid. */
export interface WatchCard {
  kind: WatchKind;
  id: number; // TMDB id
  title: string;
  year: number | null;
  poster: string | null; // image.tmdb.org w342
  rating: number | null; // TMDB vote average, 0..10
  date: string | null; // the digital release (movies) or the season's / latest episode's air date (TV), YYYY-MM-DD
  dateLabel: string | null; // e.g. "S2" for a season premiere
  genres: number[];
  status: WatchStatus | null; // null when Radarr/Sonarr aren't set up
}

export interface WatchPage {
  items: WatchCard[];
  next: boolean;
}

export interface WatchGenre {
  id: number;
  name: string;
}

/** Everything the detail sheet shows. */
export interface WatchDetail {
  kind: WatchKind;
  id: number;
  title: string;
  year: number | null;
  poster: string | null;
  backdrop: string | null; // w780
  runtime: number | null; // minutes (movies)
  seasons: number | null; // TV
  genres: string[];
  overview: string;
  cast: { name: string; character: string; photo: string | null }[];
  rating: number | null;
  votes: number;
  ratings: { source: 'IMDb' | 'Rotten Tomatoes' | 'Metacritic'; value: string }[]; // from OMDb, when set up
  imdbId: string | null;
  imdbUrl: string | null;
  digital: string | null; // movies: digital release date
  digitalRegion: string | null; // "US", or another country when the US has none
  airs: { date: string; label: string } | null; // TV: next episode/season, or the latest one
  released: boolean; // out digitally (movies) / has aired (TV)
  trailer: string | null; // YouTube key
  status: WatchStatus | null;
  jellyfin: { id: string; url: string } | null; // when it's on Jellyfin
  can: { arr: boolean; jellyfin: boolean };
}

/** One episode, as the Episodes list shows it. `id` is Sonarr's (null while the series isn't in Sonarr). */
export interface WatchEpisode {
  id: number | null;
  season: number;
  number: number;
  title: string;
  airDate: string | null; // YYYY-MM-DD
  aired: boolean;
  overview: string;
  runtime: number | null; // minutes
  state: WatchStatus['state'];
  text: string; // "In library", "Downloading 43 % · ETA 21:30", "Looking for a copy", "Wanted", ""
  progress?: number;
  size?: number; // bytes on disk
  specs?: string[];
}

export interface WatchSeason {
  number: number; // 0 = specials
  name: string;
  airDate: string | null;
  total: number;
  have: number; // episodes on disk (0 while the series isn't in Sonarr)
  missing: number; // aired, not on disk and not wanted yet: what "Get season" would add
  wanted: boolean; // every episode is wanted (or there's one still to come): "Stop wanting" applies
}

export interface WatchSeasons {
  arrId: number | null; // the series in Sonarr
  seasons: WatchSeason[]; // specials last
}

/** A row in "My list". */
export interface WatchListItem {
  kind: WatchKind;
  id: number | null; // TMDB id (null when Sonarr/Radarr doesn't know it: the row can't open details)
  title: string;
  year: number | null;
  poster: string | null;
  sub: string; // "Downloading 43 % · ETA 21:30", "Out on 14 Nov", "S02E05 · added 3 Oct"
  progress?: number;
  at: string | null; // ISO, for sorting
}

export interface WatchList {
  downloading: WatchListItem[];
  wanted: WatchListItem[];
  recent: WatchListItem[];
}

/** Problems first; `ok` names what answered, for the "all good" detail. */
export interface WatchHealth {
  problems: string[];
  ok: string[];
}

export interface WatchSession {
  id: string;
  name: string; // "LG webOS TV (Jellyfin for webOS)"
}

import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import type { BringItem, DocumentKind, EventType, Role } from '../shared/types';

// Fridge notes: short messages for the whole family.
export const notes = pgTable('notes', {
  id: serial('id').primaryKey(),
  text: text('text').notNull(),
  author: text('author'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const members = pgTable('members', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role').$type<Role>().notNull(),
  color: text('color').notNull(),
  birthday: date('birthday'),
  googleEmail: text('google_email'),
  passwordHash: text('password_hash'),
  sort: integer('sort').notNull().default(0),
  photoAt: timestamp('photo_at', { withTimezone: true }), // when the photo last changed; null = no photo
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// ID numbers and documents. Kept out of the members table because members are readable by anyone;
// these are only ever served to signed-in parents.
export const memberDocuments = pgTable(
  'member_documents',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<DocumentKind>().notNull(),
    label: text('label'),
    number: text('number').notNull().default(''),
    expires: date('expires'),
    link: text('link'),
    note: text('note'),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [index('member_documents_member_idx').on(t.memberId)],
);

// Profile pictures, kept apart so the member rows loaded on every request stay small.
export const memberPhotos = pgTable('member_photos', {
  memberId: integer('member_id')
    .primaryKey()
    .references(() => members.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  data: text('data').notNull(), // base64
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  memberId: integer('member_id')
    .notNull()
    .references(() => members.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const events = pgTable(
  'events',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    type: text('type').$type<EventType>().notNull(),
    allDay: boolean('all_day').notNull().default(false),
    startAt: timestamp('start_at', { withTimezone: true }).notNull(),
    endAt: timestamp('end_at', { withTimezone: true }).notNull(),
    location: text('location'),
    notes: text('notes'),
    bring: jsonb('bring').$type<BringItem[]>().notNull().default([]),
    reminders: jsonb('reminders').$type<number[]>().notNull().default([]), // minutes before start → Telegram
    rrule: text('rrule'), // e.g. FREQ=WEEKLY;BYDAY=SA — null = one-off
    exdates: jsonb('exdates').$type<string[]>().notNull().default([]), // ISO starts of skipped occurrences
    source: text('source').$type<'app' | 'google'>().notNull().default('app'),
    googleId: text('google_id'),
    googleSyncedAt: timestamp('google_synced_at', { withTimezone: true }),
    createdBy: integer('created_by').references(() => members.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('events_start_idx').on(t.startAt), index('events_google_idx').on(t.googleId)],
);

export const eventParticipants = pgTable(
  'event_participants',
  {
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.eventId, t.memberId] })],
);

// Small key/value store: Google sync token, calendar id, last digest sent, …
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// School to-dos: "sign the permission slip by Friday". Shown on the due day and in the evening message.
export const tasks = pgTable(
  'tasks',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    due: date('due').notNull(), // YYYY-MM-DD
    memberId: integer('member_id').references(() => members.id, { onDelete: 'set null' }), // who it's for; null = the family
    done: boolean('done').notNull().default(false),
    doneAt: timestamp('done_at', { withTimezone: true }), // when it was ticked; the calendar hides it the day after
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('tasks_due_idx').on(t.due)],
);

// Grocery list. Ticked items stay (greyed) until "Clear ticked"; cleared rows are kept so the
// app can suggest things the family buys often.
export const groceries = pgTable(
  'groceries',
  {
    id: serial('id').primaryKey(),
    text: text('text').notNull(),
    section: text('section').notNull(), // supermarket section, guessed from the words
    done: boolean('done').notNull().default(false),
    clearedAt: timestamp('cleared_at', { withTimezone: true }), // null = on the list
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('groceries_cleared_idx').on(t.clearedAt)],
);

// Blood pressure log, for the adults who turn it on (only ever served to signed-in parents).
// A settings row means "this person tracks blood pressure"; telegram_id lets them log by messaging the bot.
export const bpSettings = pgTable('bp_settings', {
  memberId: integer('member_id')
    .primaryKey()
    .references(() => members.id, { onDelete: 'cascade' }),
  telegramId: text('telegram_id'), // their private chat with the bot
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bpReadings = pgTable(
  'bp_readings',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    at: timestamp('at', { withTimezone: true }).notNull(),
    systolic: integer('systolic').notNull(),
    diastolic: integer('diastolic').notNull(),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    note: text('note'),
    source: text('source').$type<'app' | 'telegram'>().notNull().default('app'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('bp_readings_member_at_idx').on(t.memberId, t.at)],
);

// Health tab (weight, water, supplements), for the adults who turn it on (only ever served to signed-in parents).
// A settings row means "this person uses it"; telegram_id is their private chat with the bot (reminders, logging).
export const fitnessSettings = pgTable('fitness_settings', {
  memberId: integer('member_id')
    .primaryKey()
    .references(() => members.id, { onDelete: 'cascade' }),
  telegramId: text('telegram_id'),
  waterTargetMl: integer('water_target_ml').notNull().default(2500),
  hcKey: text('hc_key').unique(), // the phone's key for /api/hc (Health Connect sync)
  heightCm: integer('height_cm'), // for BMI when the scale doesn't send a height
  sex: text('sex').$type<'m' | 'f'>(), // body-fat ranges
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const weights = pgTable(
  'weights',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    at: timestamp('at', { withTimezone: true }).notNull(),
    grams: integer('grams').notNull(),
    source: text('source').$type<'app' | 'telegram' | 'watch'>().notNull().default('app'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('weights_member_at_idx').on(t.memberId, t.at)],
);

export const waterLogs = pgTable(
  'water_logs',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    at: timestamp('at', { withTimezone: true }).notNull(),
    ml: integer('ml').notNull(),
    source: text('source').$type<'app' | 'telegram' | 'watch'>().notNull().default('app'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('water_logs_member_at_idx').on(t.memberId, t.at)],
);

// The plan: what to take and when ("08:30"). Stopping one keeps its history (active = false).
export const supplements = pgTable('supplements', {
  id: serial('id').primaryKey(),
  memberId: integer('member_id')
    .notNull()
    .references(() => members.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  dose: text('dose'),
  times: jsonb('times').$type<string[]>().notNull().default([]),
  note: text('note'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// One row per dose taken: supplement × day × planned time.
export const supplementDoses = pgTable(
  'supplement_doses',
  {
    supplementId: integer('supplement_id')
      .notNull()
      .references(() => supplements.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    time: text('time').notNull(),
    takenAt: timestamp('taken_at', { withTimezone: true }).defaultNow().notNull(),
    source: text('source').$type<'app' | 'telegram'>().notNull().default('app'),
  },
  (t) => [primaryKey({ columns: [t.supplementId, t.day, t.time] })],
);

// Workouts (Health tab). A plan is a program someone follows (for now: LIIFT MORE) and where they are in it: the
// workout up next (week, day). It moves on when one is done or skipped, and can be set to any of them.
export const workoutPlans = pgTable('workout_plans', {
  memberId: integer('member_id')
    .primaryKey()
    .references(() => members.id, { onDelete: 'cascade' }),
  program: text('program').$type<'liift-more'>().notNull(),
  start: date('start').notNull(),
  week: integer('week').notNull().default(1),
  day: integer('day').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// One row per program workout someone did, skipped or logged weights for; `day` is the date they did it.
export const workouts = pgTable(
  'workouts',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    program: text('program').notNull(), // 'liift-more'
    week: integer('week').notNull(),
    dayOfWeek: integer('day_of_week').notNull(),
    title: text('title').notNull(),
    day: date('day').notNull(),
    doneAt: timestamp('done_at', { withTimezone: true }),
    skipped: boolean('skipped').notNull().default(false),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('workouts_member_program_slot_idx').on(t.memberId, t.program, t.week, t.dayOfWeek), index('workouts_member_day_idx').on(t.memberId, t.day)],
);

// The weight lifted per exercise and set (the program's tracker).
export const liftSets = pgTable(
  'lift_sets',
  {
    workoutId: integer('workout_id')
      .notNull()
      .references(() => workouts.id, { onDelete: 'cascade' }),
    exercise: text('exercise').notNull(),
    set: integer('set').notNull(),
    grams: integer('grams').notNull(),
  },
  (t) => [primaryKey({ columns: [t.workoutId, t.exercise, t.set] })],
);

// Workouts logged from a photo (Catarina's CrossFit plan from the coach): uploading it marks that day's workout;
// what Claude reads off the picture (title, sections) fills in the details when it can.
export const workoutLogs = pgTable(
  'workout_logs',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    title: text('title').notNull(),
    planDate: date('plan_date'), // the date written on the plan, if any
    sections: jsonb('sections').$type<{ name: string; lines: string[] }[]>().notNull().default([]),
    score: text('score'),
    notes: text('notes'),
    mime: text('mime'),
    photo: text('photo'), // base64
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('workout_logs_member_day_idx').on(t.memberId, t.day)],
);

// What the phones send from Health Connect (Pixel Watch via Fitbit, Renpho scale…): one row per record, keyed by
// Health Connect's own id so a resend or an edit replaces it. value is the main number (see server/lib/hc.ts).
export const healthRecords = pgTable(
  'health_records',
  {
    id: serial('id').primaryKey(),
    memberId: integer('member_id')
      .notNull()
      .references(() => members.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    hcId: text('hc_id').notNull(),
    start: timestamp('start', { withTimezone: true }).notNull(),
    end: timestamp('end', { withTimezone: true }),
    value: doublePrecision('value'),
    data: jsonb('data').$type<Record<string, unknown>>(),
    source: text('source'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('health_records_member_type_id_idx').on(t.memberId, t.type, t.hcId), index('health_records_member_type_start_idx').on(t.memberId, t.type, t.start)],
);

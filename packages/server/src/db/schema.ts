import { sql } from 'drizzle-orm';
import { bigint, bigserial, customType, pgTable, serial, integer, text, timestamp, real, boolean, jsonb, index, primaryKey, uniqueIndex, check } from 'drizzle-orm/pg-core';
import type { BjRound, Parts } from '@enterprise/shared';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  token: text('token').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: ts('expires_at').notNull(),
});

export const companies = pgTable(
  'companies',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    seed: integer('seed').notNull(),
    credits: integer('credits').notNull(),
    rating: text('rating').notNull().$type<'A' | 'B' | 'C' | 'D'>(),
    /** dissolved = closed voluntarily by the founder. */
    status: text('status').notNull().$type<'active' | 'bankrupt' | 'dissolved'>().default('active'),
    foundedAt: ts('founded_at').notNull(),
    lastBilledAt: ts('last_billed_at').notNull(),
    insolventSince: ts('insolvent_since'),
    endedAt: ts('ended_at'),
    peakNetWorth: integer('peak_net_worth').notNull().default(0),
    shipCounter: integer('ship_counter').notNull().default(0),
    outpostCounter: integer('outpost_counter').notNull().default(0),
  },
  (t) => [index('companies_user_idx').on(t.userId, t.status)],
);

export const systems = pgTable('systems', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  seed: integer('seed').notNull(),
  name: text('name').notNull(),
});

export const worlds = pgTable('worlds', {
  id: serial('id').primaryKey(),
  systemId: integer('system_id').notNull().references(() => systems.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  type: text('type').notNull(),
  distance: real('distance').notNull(),
  hazard: integer('hazard').notNull(),
});

export const deposits = pgTable('deposits', {
  id: serial('id').primaryKey(),
  worldId: integer('world_id').notNull().references(() => worlds.id, { onDelete: 'cascade' }),
  idx: integer('idx').notNull(),
  resource: text('resource').notNull(),
  /** Hidden from the client. Surveys only reveal estimates. */
  trueRichness: real('true_richness').notNull(),
  claimedBy: integer('claimed_by').references(() => companies.id, { onDelete: 'set null' }),
});

export const surveyReports = pgTable('survey_reports', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  worldId: integer('world_id').notNull().references(() => worlds.id, { onDelete: 'cascade' }),
  estimates: jsonb('estimates').notNull().$type<{ depositId: number; idx: number; resource: string; estimate: number }[]>(),
  margin: real('margin').notNull(),
  createdAt: ts('created_at').notNull(),
});

export const outposts = pgTable('outposts', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  depositId: integer('deposit_id').notNull().references(() => deposits.id, { onDelete: 'cascade' }),
  handle: text('handle').notNull(),
  status: text('status').notNull().$type<'building' | 'active'>(),
  level: integer('level').notNull().default(1),
  condition: real('condition').notNull().default(100),
  storage: real('storage').notNull().default(0),
  capacity: integer('capacity').notNull(),
  lastExtractAt: ts('last_extract_at'),
});

export const ships = pgTable('ships', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  handle: text('handle').notNull(),
  class: text('class').notNull().$type<'hauler' | 'probe'>(),
  capacity: integer('capacity').notNull(),
  condition: real('condition').notNull().default(100),
  status: text('status').notNull().$type<'idle' | 'busy'>().default('idle'),
  location: text('location').notNull(),
  /** Mixed cargo from multi-stop hauls: commodity -> units. */
  cargo: jsonb('cargo').notNull().$type<Record<string, number>>().default({}),
  /** Per-part condition, read through readParts() (missing parts count as new). `condition` mirrors their overall. */
  parts: jsonb('parts').notNull().$type<Parts>().default({}),
});

/** Trips waiting for a hauler, run FIFO (by id) once the ship is free. */
export const haulQueue = pgTable(
  'haul_queue',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    shipId: integer('ship_id').notNull().references(() => ships.id, { onDelete: 'cascade' }),
    /** Outpost handles, visited in order. */
    stops: jsonb('stops').notNull().$type<string[]>(),
    station: text('station').notNull(),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('haul_queue_ship_idx').on(t.shipId, t.id)],
);

export const jobs = pgTable(
  'jobs',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    type: text('type').notNull().$type<'survey' | 'build' | 'haul' | 'service'>(),
    actor: text('actor').notNull(),
    startAt: ts('start_at').notNull(),
    endAt: ts('end_at').notNull(),
    cost: integer('cost').notNull().default(0),
    params: jsonb('params').notNull().$type<Record<string, unknown>>(),
    status: text('status').notNull().$type<'running' | 'done' | 'failed'>().default('running'),
    seed: integer('seed').notNull(),
    result: jsonb('result'),
  },
  (t) => [index('jobs_due_idx').on(t.status, t.endAt)],
);

export const stations = pgTable('stations', {
  id: serial('id').primaryKey(),
  systemId: integer('system_id').notNull().references(() => systems.id, { onDelete: 'cascade' }),
  handle: text('handle').notNull(),
  name: text('name').notNull(),
  distance: real('distance').notNull(),
});

export const priceEntries = pgTable(
  'price_entries',
  {
    stationId: integer('station_id').notNull().references(() => stations.id, { onDelete: 'cascade' }),
    commodity: text('commodity').notNull(),
    basePrice: integer('base_price').notNull(),
    dailyCap: integer('daily_cap').notNull(),
  },
  (t) => [primaryKey({ columns: [t.stationId, t.commodity] })],
);

export const priceEvents = pgTable('price_events', {
  id: serial('id').primaryKey(),
  stationId: integer('station_id').notNull().references(() => stations.id, { onDelete: 'cascade' }),
  commodity: text('commodity').notNull(),
  multiplier: real('multiplier').notNull(),
  title: text('title').notNull(),
  startAt: ts('start_at').notNull(),
  endAt: ts('end_at').notNull(),
});

export const inventory = pgTable(
  'inventory',
  {
    companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    stationId: integer('station_id').notNull().references(() => stations.id, { onDelete: 'cascade' }),
    commodity: text('commodity').notNull(),
    qty: integer('qty').notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.stationId, t.commodity] })],
);

export const sales = pgTable(
  'sales',
  {
    companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    stationId: integer('station_id').notNull().references(() => stations.id, { onDelete: 'cascade' }),
    commodity: text('commodity').notNull(),
    dayIndex: integer('day_index').notNull(),
    qty: integer('qty').notNull(),
  },
  (t) => [primaryKey({ columns: [t.companyId, t.stationId, t.commodity, t.dayIndex] })],
);

export const ledger = pgTable(
  'ledger',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    at: ts('at').notNull(),
  },
  (t) => [index('ledger_company_idx').on(t.companyId, t.at)],
);

export const loans = pgTable('loans', {
  id: serial('id').primaryKey(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  principal: integer('principal').notNull(),
  dailyRate: real('daily_rate').notNull(),
  status: text('status').notNull().$type<'open' | 'repaid'>().default('open'),
  takenAt: ts('taken_at').notNull(),
});

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().$type<'info' | 'success' | 'warning' | 'danger' | 'memo'>(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    read: boolean('read').notNull().default(false),
    at: ts('at').notNull(),
  },
  (t) => [index('messages_company_idx').on(t.companyId, t.at)],
);

export const companyHistory = pgTable('company_history', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  companyName: text('company_name').notNull(),
  foundedAt: ts('founded_at').notNull(),
  endedAt: ts('ended_at').notNull(),
  peakNetWorth: integer('peak_net_worth').notNull(),
  cause: text('cause').notNull(),
});


/** Dev-tunable global settings shared by API and worker (e.g. time_scale). */
export const devSettings = pgTable('dev_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

/** Lines saved with "save <name> ..." and expanded wherever the name appears. */
export const userVars = pgTable(
  'user_vars',
  {
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    value: text('value').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.name] })],
);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** COS-9 desktop state per user: icons, bar, windows, theme, scale (validated JSON). */
export const osState = pgTable('os_state', {
  userId: integer('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  state: jsonb('state').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** One uploaded wallpaper per user, type-sniffed and size-capped on upload. */
export const osWallpapers = pgTable('os_wallpapers', {
  userId: integer('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  mime: text('mime').notNull(),
  data: bytea('data').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

/** Personal CosmoCoin account, one per user. Amounts in CC minor units. Change it only through wallet/ledger.ts. */
export const walletAccounts = pgTable(
  'wallet_accounts',
  {
    userId: integer('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    number: text('number').notNull().unique(),
    balance: bigint('balance', { mode: 'number' }).notNull().default(0),
    openedAt: ts('opened_at').notNull(),
  },
  (t) => [check('wallet_balance_not_negative', sql`${t.balance} >= 0`)],
);

/** Append-only statement lines. ref makes a posting idempotent per user (null = always post). */
export const walletEntries = pgTable(
  'wallet_entries',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: integer('user_id').notNull().references(() => walletAccounts.userId, { onDelete: 'cascade' }),
    amount: bigint('amount', { mode: 'number' }).notNull(),
    balanceAfter: bigint('balance_after', { mode: 'number' }).notNull(),
    kind: text('kind').notNull(),
    memo: text('memo').notNull().default(''),
    ref: text('ref'),
    at: ts('at').notNull(),
  },
  (t) => [index('wallet_entries_user_idx').on(t.userId, t.id), uniqueIndex('wallet_entries_ref_idx').on(t.userId, t.ref)],
);

/** Sticky notes on the COS-9 desktop. */
export const notes = pgTable(
  'notes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    text: text('text').notNull().default(''),
    x: integer('x').notNull(),
    y: integer('y').notNull(),
    color: text('color').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [index('notes_user_idx').on(t.userId)],
);

/** Customs items a user has bought (see shared/src/customs.ts). price is what was paid, in CC minor units. */
export const ownedItems = pgTable(
  'owned_items',
  {
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    itemId: text('item_id').notNull(),
    price: bigint('price', { mode: 'number' }).notNull(),
    boughtAt: ts('bought_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.itemId] })],
);

/**
 * Nebula Blackjack per user: the shoe (cards left, next first) and the current
 * or last round, both hidden from the browser except through the public view.
 */
export const blackjackTables = pgTable('blackjack_tables', {
  userId: integer('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  shoe: jsonb('shoe').$type<number[]>().notNull(),
  round: jsonb('round').$type<BjRound | null>(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

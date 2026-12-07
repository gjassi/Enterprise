import type { Commodity, CreditRating, ShipClass, WorldType } from './balance.js';
import type { PartId } from './ships.js';

/** The snapshot the API sends to the portal. The client renders only this. */
export interface GameState {
  serverNow: number;
  timeScale: number;
  user: { email: string };
  company: CompanyView | null;
  history: HistoryView[];
  /** Names saved with "save", in creation order. */
  vars: { name: string; value: string }[];
  /** True when dev-only controls (time multiplier) may be used. */
  devTools: boolean;
}

export interface CompanyView {
  id: number;
  name: string;
  credits: number;
  debt: number;
  rating: CreditRating;
  creditLimit: number;
  netWorth: number;
  foundedAt: number;
  insolventSince: number | null;
  insolvencyDeadline: number | null;
  systemName: string;
  worlds: WorldView[];
  stations: StationView[];
  outposts: OutpostView[];
  ships: ShipView[];
  jobs: JobView[];
  loans: { id: number; principal: number; dailyRate: number }[];
  ledger: { amount: number; reason: string; at: number }[];
  messages: MessageView[];
  dailyCosts: { wages: number; upkeep: number; interest: number; total: number };
  nextBillingAt: number;
}

export interface WorldView {
  name: string;
  type: WorldType;
  distance: number;
  /** Hidden until surveyed. */
  hazard: number | null;
  surveyed: boolean;
  deposits: DepositView[];
}

export interface DepositView {
  handle: string;
  idx: number;
  resource: Commodity | null;
  estimate: number | null;
  margin: number | null;
  claimed: boolean;
  outpost: string | null;
}

export interface StationView {
  handle: string;
  name: string;
  distance: number;
  prices: { commodity: Commodity; price: number; basePrice: number; capRemaining: number; event: string | null }[];
  inventory: { commodity: Commodity; qty: number }[];
}

export interface OutpostView {
  handle: string;
  deposit: string;
  resource: Commodity;
  status: 'building' | 'active';
  storage: number;
  capacity: number;
  yieldPerDay: number;
  condition: number;
}

export interface ShipView {
  handle: string;
  class: ShipClass;
  className: string;
  capacity: number;
  condition: number;
  status: 'idle' | 'busy';
  location: string;
  /** Empty when the hold is empty. Multi-stop hauls can mix commodities. */
  cargo: { commodity: Commodity; qty: number }[];
  /** Per-part condition (see ships.ts); empty for classes without parts. `condition` is their weighted overall. */
  parts: { id: PartId; c: number; max: number }[];
}

export interface JobView {
  id: number;
  type: string;
  actor: string;
  summary: string;
  startAt: number;
  endAt: number;
}

export interface MessageView {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'danger' | 'memo';
  subject: string;
  body: string;
  read: boolean;
  at: number;
}

export interface HistoryView {
  companyName: string;
  foundedAt: number;
  endedAt: number;
  peakNetWorth: number;
  cause: string;
}

export interface CommandResult {
  ok: boolean;
  output: string[];
  /** A yes/no question for the console. Answering y runs `yes`; n (or any other command) drops it. */
  prompt?: { question: string; yes: string };
}

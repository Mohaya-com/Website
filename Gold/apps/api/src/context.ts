import type { Vapid } from './services/push';
import type { DataMode } from '@meyar/core';
import type { Clock } from './clock';
import type { AppConfig } from './config';
import type { Db } from './db';
import type { Env } from './env';
import type { MarketStore } from './market/store';

export interface Ctx {
  cfg: AppConfig;
  env: Env;
  clock: Clock;
  store: MarketStore;
  db: Db;
  mode: DataMode;
  /** مفاتيح Web Push، أو null إن لم تتوفر (انظر resolveVapid). */
  vapid: Vapid | null;
}

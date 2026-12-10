/** جداول PostgreSQL: الأجهزة، الأسعار المسجلة، السلاسل، التنبيهات، التذكيرات، الإشعارات، الإشارات والمحفظة. */
import { bigserial, boolean, doublePrecision, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

/** جهاز مجهول الهوية (لا حسابات). */
export const devices = pgTable('devices', {
  id: text('id').primaryKey(),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
});

/** أسعار فورية مسجلة من المصدر اللحظي، لبناء رسوم الساعة واليوم. */
export const priceTicks = pgTable(
  'price_ticks',
  {
    metal: text('metal').notNull(),
    at: ts('at').notNull(),
    price: doublePrecision('price').notNull(),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.metal, t.at] })],
);

/** شموع يومية (المعادن والأسهم والمؤشرات). */
export const dailyBars = pgTable(
  'daily_bars',
  {
    symbol: text('symbol').notNull(),
    date: text('date').notNull(),
    open: doublePrecision('open'),
    high: doublePrecision('high').notNull(),
    low: doublePrecision('low').notNull(),
    close: doublePrecision('close').notNull(),
    volume: doublePrecision('volume'),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.symbol, t.date] })],
);

/** سلاسل زمنية يومية: الفائدة، الدولار، النفط، العوائد، GVZ، مراكز المضاربين. */
export const seriesPoints = pgTable(
  'series_points',
  {
    seriesId: text('series_id').notNull(),
    date: text('date').notNull(),
    value: doublePrecision('value').notNull(),
    source: text('source').notNull(),
  },
  (t) => [primaryKey({ columns: [t.seriesId, t.date] })],
);

/** تنبيهات الأسعار. */
export const alerts = pgTable(
  'alerts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceId: text('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    metal: text('metal').notNull(),
    direction: text('direction').notNull(),
    target: doublePrecision('target').notNull(),
    note: text('note'),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: ts('created_at').notNull().defaultNow(),
    triggeredAt: ts('triggered_at'),
    triggeredPrice: doublePrecision('triggered_price'),
    lastPrice: doublePrecision('last_price'),
  },
  (t) => [index('alerts_device_idx').on(t.deviceId)],
);

/** تفضيلات تنبيهات الأحداث (قبل الحدث، عند الصدور، الحركة الحادة...). */
export const alertPrefs = pgTable(
  'alert_prefs',
  {
    deviceId: text('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    enabled: boolean('enabled').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.key] })],
);

/** "ذكّرني قبل الحدث". */
export const eventReminders = pgTable(
  'event_reminders',
  {
    deviceId: text('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    eventTitle: text('event_title').notNull(),
    startsAt: ts('starts_at').notNull(),
    remindAt: ts('remind_at').notNull(),
    sentAt: ts('sent_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.eventId] })],
);

/** اشتراكات Web Push لكل جهاز (قد يكون للجهاز أكثر من متصفح). */
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    endpoint: text('endpoint').primaryKey(),
    deviceId: text('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [index('push_device_idx').on(t.deviceId)],
);

/** صندوق الإشعارات داخل التطبيق (يعمل حتى دون إذن الإشعارات). */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** ترتيب الإنشاء (يفصل بين إشعارات الوقت نفسه). */
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    deviceId: text('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    dedupeKey: text('dedupe_key'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    url: text('url'),
    createdAt: ts('created_at').notNull().defaultNow(),
    readAt: ts('read_at'),
  },
  // المفتاح فريد لكل جهاز: يمنع تكرار الإشعار حتى لو تزامن مصدران (التذكير وتنبيه الأحداث العام).
  (t) => [index('notifications_device_idx').on(t.deviceId, t.createdAt), uniqueIndex('notifications_dedupe_uq').on(t.dedupeKey, t.deviceId)],
);

/** الإشارات الآلية وسجلها (live) ونتائج الاختبار الرجعي (backtest). */
export const signals = pgTable(
  'signals',
  {
    id: text('id').primaryKey(),
    asset: text('asset').notNull(),
    side: text('side').notNull(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    issuedAt: ts('issued_at').notNull(),
    price: doublePrecision('price').notNull(),
    stop: doublePrecision('stop').notNull(),
    target: doublePrecision('target').notNull(),
    score: doublePrecision('score').notNull(),
    regime: text('regime').notNull(),
    source: text('source').notNull(),
    exitAt: ts('exit_at'),
    exitPrice: doublePrecision('exit_price'),
    returnPct: doublePrecision('return_pct'),
    exitReason: text('exit_reason'),
  },
  (t) => [index('signals_issued_idx').on(t.issuedAt)],
);

/** مقتنيات المحفظة لكل جهاز (حقيقية أو تجريبية). */
export const holdings = pgTable(
  'holdings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deviceId: text('device_id').notNull().references(() => devices.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    category: text('category').notNull(),
    asset: jsonb('asset').notNull(),
    qty: doublePrecision('qty').notNull(),
    qtyLabel: text('qty_label').notNull(),
    cost: doublePrecision('cost').notNull(),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [index('holdings_device_idx').on(t.deviceId, t.mode)],
);

/** إعدادات يولّدها الخادم مرة ويحفظها، مثل مفاتيح VAPID حين لا تُضبط في البيئة. */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

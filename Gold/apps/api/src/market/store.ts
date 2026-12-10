/** مخزن اللقطة الحالية مع بث الأسعار اللحظية للمشتركين (SSE والتنبيهات). */
import { EventEmitter } from 'node:events';
import type { Metal } from '@meyar/core';
import type { MarketSnapshot, Tick } from './types';

export interface TickEvent {
  metal: Metal;
  price: number;
  at: number;
  prevPrice: number | null;
  prevClose: number | null;
}

export class MarketStore {
  private snap: MarketSnapshot;
  private readonly bus = new EventEmitter();
  /** يزيد مع كل تحديث كي تُعاد حسابات الشاشات فقط عند تغير البيانات. */
  version = 0;

  constructor(initial: MarketSnapshot) {
    this.snap = initial;
    this.bus.setMaxListeners(1000);
  }

  get(): MarketSnapshot {
    return this.snap;
  }

  update(fn: (s: MarketSnapshot) => void): void {
    fn(this.snap);
    this.version++;
    this.bus.emit('update');
  }

  /** يضيف سعراً لحظياً ويقص السجل القديم (أقدم من keepMs). prevClose من المصدر إن توفر، وإلا يبقى السابق. */
  pushTick(metal: Metal, price: number, at: number, source: string, keepMs = 30 * 3600_000, prevClose?: number | null): TickEvent {
    const s = this.snap;
    const prev = s.spot[metal];
    const pc = prevClose !== undefined && prevClose !== null ? prevClose : prev?.prevClose ?? null;
    const ticks: Tick[] = s.ticks[metal];
    const last = ticks[ticks.length - 1];
    if (!last || at > last.at) ticks.push({ at, price });
    else if (at === last.at) last.price = price;
    const cutoff = at - keepMs;
    while (ticks.length && ticks[0]!.at < cutoff) ticks.shift();
    s.spot[metal] = { price, at, prevClose: pc, source };
    this.version++;
    const ev: TickEvent = { metal, price, at, prevPrice: prev?.price ?? null, prevClose: pc };
    this.bus.emit('tick', ev);
    return ev;
  }

  onTick(cb: (e: TickEvent) => void): () => void {
    this.bus.on('tick', cb);
    return () => this.bus.off('tick', cb);
  }

  onUpdate(cb: () => void): () => void {
    this.bus.on('update', cb);
    return () => this.bus.off('update', cb);
  }
}

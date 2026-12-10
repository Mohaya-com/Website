/** عوامل الذهب التي يزنها نموذج التنبؤ، مبنية من البيانات (الفائدة، الدولار، العائد الحقيقي، حركة الذهب، الأحداث). */
import type { DriverSignal, HorizonKey } from './forecast';
import { fmtTime, monthName, zonedParts, fmtNum } from './format';
import type { DatedValue } from './stats';

type HorizonWeights = Record<HorizonKey, number>;

export interface DriverParams {
  fedMove: { weight: number; lookbackDays: number; horizon: HorizonWeights };
  fedPath: { weight: number; horizon: HorizonWeights };
  dollar: { weight: number; lookbackMonths: number; minSamples: number; highPct: number; lowPct: number; horizon: HorizonWeights };
  realYield: { weight: number; lookbackDays: number; thresholdPts: number; horizon: HorizonWeights };
  monthMove: { weight: number; thresholdPct: number; horizon: HorizonWeights };
  event: { weight: number; withinHours: number; horizon: HorizonWeights };
  maxShown: number;
}

export interface FedTargetPoint {
  date: string;
  lower: number;
  upper: number;
}

export interface GoldDriverInput {
  now: Date;
  fedTarget: FedTargetPoint[];
  fedProjection: { year: number; median: number } | null;
  dollar: DatedValue[];
  realYield: DatedValue[] | null;
  goldDaily: DatedValue[];
  nextEvent: { short: string; startsAt: string } | null;
}

export const rateRange = (lo: number, hi: number) => `${lo.toFixed(2)}–${hi.toFixed(2)}%`;

const DAY = 86400000;

/** آخر تغيير في نطاق الفائدة المستهدف. */
export function lastFedChange(series: FedTargetPoint[]): { date: string; from: FedTargetPoint; to: FedTargetPoint } | null {
  for (let i = series.length - 1; i > 0; i--) {
    const a = series[i - 1]!;
    const b = series[i]!;
    if (Math.abs(b.upper - a.upper) > 1e-9) return { date: b.date, from: a, to: b };
  }
  return null;
}

/** "رفعتين إضافيتين" / "3 رفعات إضافية" / "خفضين"... */
export function moveCountPhrase(n: number, hike: boolean): string {
  if (hike) return n === 1 ? 'لرفعة إضافية واحدة' : n === 2 ? 'لرفعتين إضافيتين' : `لـ${n} رفعات إضافية`;
  return n === 1 ? 'لخفض واحد' : n === 2 ? 'لخفضين' : `لـ${n} تخفيضات`;
}

/** اتجاه الفيدرالي من آخر تغيير للفائدة؛ إن مضى عليه أكثر من maxAgeDays يُعدّ مثبّتاً. */
export function fedStance(series: FedTargetPoint[], now: Date, maxAgeDays: number): 'hiking' | 'cutting' | 'holding' {
  const ch = lastFedChange(series);
  if (!ch) return 'holding';
  const age = (now.getTime() - Date.parse(ch.date)) / DAY;
  if (age > maxAgeDays) return 'holding';
  return ch.to.upper > ch.from.upper ? 'hiking' : 'cutting';
}

export function buildGoldDrivers(input: GoldDriverInput, p: DriverParams): DriverSignal[] {
  const out: DriverSignal[] = [];
  const now = input.now.getTime();

  // 1) آخر قرار للفائدة
  const cur = input.fedTarget[input.fedTarget.length - 1];
  const ch = lastFedChange(input.fedTarget);
  if (cur) {
    const recent = ch && (now - Date.parse(ch.date)) / DAY <= p.fedMove.lookbackDays;
    if (recent && ch) {
      const hike = ch.to.upper > ch.from.upper;
      out.push({
        id: 'fedMove',
        title: `${hike ? 'رفع' : 'خفض'} الفائدة إلى ${rateRange(cur.lower, cur.upper)}`,
        dir: hike ? -1 : 1,
        weight: p.fedMove.weight,
        why: hike
          ? 'الذهب لا يدرّ عائداً، فارتفاع الفائدة يرفع كلفة الاحتفاظ به مقارنة بالودائع والسندات.'
          : 'خفض الفائدة يقلل كلفة الاحتفاظ بالذهب مقارنة بالودائع والسندات.',
        horizon: p.fedMove.horizon,
      });
    } else {
      out.push({
        id: 'fedMove',
        title: `الفائدة ثابتة عند ${rateRange(cur.lower, cur.upper)}`,
        dir: 0,
        weight: Math.round(p.fedMove.weight * 0.5),
        why: 'استقرار الفائدة يجعل أثرها على الذهب محدوداً في المدى القريب.',
        horizon: p.fedMove.horizon,
      });
    }
  }

  // 2) المسار المتوقع للفائدة (توقعات أعضاء الفيدرالي)
  if (cur && input.fedProjection) {
    const mid = (cur.lower + cur.upper) / 2;
    const diff = input.fedProjection.median - mid;
    const n = Math.round(Math.abs(diff) / 0.25);
    if (n >= 1) {
      const hike = diff > 0;
      out.push({
        id: 'fedPath',
        title: `إشارة ${moveCountPhrase(n, hike)} في ${input.fedProjection.year}`,
        dir: hike ? -1 : 1,
        weight: p.fedPath.weight,
        why: hike
          ? 'توقع فائدة أعلى لفترة أطول يُبقي الضغط على المعادن التي لا تدرّ عائداً.'
          : 'توقع خفض الفائدة يقلل كلفة الاحتفاظ بالمعادن ويدعمها.',
        horizon: p.fedPath.horizon,
      });
    }
  }

  // 3) الدولار
  const dollar = input.dollar.slice(-(p.dollar.lookbackMonths * 21));
  if (dollar.length > p.dollar.minSamples) {
    const last = dollar[dollar.length - 1]!.value;
    const values = dollar.map((d) => d.value);
    const rank = values.filter((v) => v < last).length / values.length;
    const monthsSince = (cmp: (v: number) => boolean) => {
      for (let i = values.length - 2; i >= 0; i--) if (cmp(values[i]!)) return Math.floor((values.length - 1 - i) / 21);
      return p.dollar.lookbackMonths;
    };
    const why = {
      up: 'الدولار القوي يرفع سعر الذهب على حاملي العملات الأخرى فيضعف الطلب.',
      down: 'الدولار الأضعف يجعل الذهب أرخص لحاملي العملات الأخرى فيدعم الطلب.',
    };
    if (rank >= p.dollar.highPct) {
      const m = Math.max(1, monthsSince((v) => v > last));
      out.push({ id: 'dollar', title: `الدولار قرب أعلى مستوى في ${m} شهراً`, dir: -1, weight: p.dollar.weight, why: why.up, horizon: p.dollar.horizon });
    } else if (rank <= p.dollar.lowPct) {
      const m = Math.max(1, monthsSince((v) => v < last));
      out.push({ id: 'dollar', title: `الدولار قرب أدنى مستوى في ${m} شهراً`, dir: 1, weight: p.dollar.weight, why: why.down, horizon: p.dollar.horizon });
    } else {
      const ref = values[Math.max(0, values.length - 22)]!;
      const chg = ((last - ref) / ref) * 100;
      if (Math.abs(chg) >= 1) {
        out.push({
          id: 'dollar',
          title: `الدولار ${chg > 0 ? 'يرتفع' : 'يتراجع'} ${fmtNum(Math.abs(chg), 1)}% خلال شهر`,
          dir: chg > 0 ? -1 : 1,
          weight: Math.round(p.dollar.weight * 0.7),
          why: chg > 0 ? why.up : why.down,
          horizon: p.dollar.horizon,
        });
      }
    }
  }

  // 4) العائد الحقيقي على السندات الأمريكية 10 سنوات
  if (input.realYield && input.realYield.length > p.realYield.lookbackDays) {
    const ry = input.realYield;
    const last = ry[ry.length - 1]!.value;
    const ref = ry[ry.length - 1 - p.realYield.lookbackDays]!.value;
    const d = last - ref;
    if (Math.abs(d) >= p.realYield.thresholdPts) {
      out.push({
        id: 'realYield',
        title: `العائد الحقيقي ${d > 0 ? 'يرتفع' : 'يتراجع'} إلى ${last.toFixed(2)}%`,
        dir: d > 0 ? -1 : 1,
        weight: p.realYield.weight,
        why:
          d > 0
            ? 'ارتفاع العائد الحقيقي على السندات يجعلها بديلاً أكثر جاذبية من الذهب.'
            : 'تراجع العائد الحقيقي يقلل كلفة الفرصة البديلة للاحتفاظ بالذهب.',
        horizon: p.realYield.horizon,
      });
    }
  }

  // 5) حركة الذهب في الشهر الماضي (ارتداد بعد هبوط حاد أو جني أرباح بعد صعود حاد)
  const nowParts = zonedParts(input.now);
  const prevMonth = nowParts.month === 1 ? 12 : nowParts.month - 1;
  const prevYear = nowParts.month === 1 ? nowParts.year - 1 : nowParts.year;
  const key = `${prevYear}-${String(prevMonth).padStart(2, '0')}`;
  const inPrev = input.goldDaily.filter((d) => d.date.startsWith(key));
  const before = input.goldDaily.filter((d) => d.date < key + '-01');
  if (inPrev.length >= 5) {
    const start = before.length ? before[before.length - 1]!.value : inPrev[0]!.value;
    const end = inPrev[inPrev.length - 1]!.value;
    const chg = ((end - start) / start) * 100;
    if (Math.abs(chg) >= p.monthMove.thresholdPct) {
      const down = chg < 0;
      out.push({
        id: 'monthMove',
        title: `${down ? 'تراجع' : 'صعود'} الذهب ${fmtNum(Math.abs(chg), 1)}% خلال ${monthName(prevMonth - 1)}`,
        dir: down ? 1 : -1,
        weight: p.monthMove.weight,
        why: down ? 'الهبوط السابق جعل الأسعار أكثر جاذبية لمن يشتري عند الانخفاض.' : 'الصعود السريع يرفع احتمال جني الأرباح.',
        horizon: p.monthMove.horizon,
      });
    }
  }

  // 6) حدث قريب عالي التأثير: غير محسوم
  if (input.nextEvent) {
    const t = Date.parse(input.nextEvent.startsAt);
    const hours = (t - now) / 3600000;
    if (hours > 0 && hours <= p.event.withinHours) {
      const sameDay = zonedParts(t).day === nowParts.day;
      out.push({
        id: 'event',
        title: `${input.nextEvent.short} ${sameDay ? 'اليوم' : 'غداً'} ${fmtTime(t)}`,
        dir: 0,
        weight: p.event.weight,
        why: 'نتيجة مفاجئة قد تقلب الإشارة خلال ساعات في أي اتجاه.',
        horizon: p.event.horizon,
      });
    }
  }

  return out.sort((a, b) => b.weight - a.weight);
}

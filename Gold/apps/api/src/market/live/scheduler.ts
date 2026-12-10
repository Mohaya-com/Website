/** جدولة الجلب الدوري: كل مهمة بفاصلها من config/app.json → refresh، دون تشغيل مهمتين متماثلتين معاً. */
import type { Ctx } from '../../context';
import { httpFetcher, type Fetcher } from './fetch';
import { JOBS, runJob, type JobDef } from './jobs';

export interface SchedulerLog {
  info: (msg: string) => void;
  warn: (msg: string) => void;
}

export interface Scheduler {
  /** يكتمل بعد أول تشغيل لكل المهام. */
  ready: Promise<void>;
  stop: () => void;
}

export function startScheduler(ctx: Ctx, opts: { fetcher?: Fetcher; log?: SchedulerLog; jobs?: JobDef[] } = {}): Scheduler {
  const f = opts.fetcher ?? httpFetcher(ctx.cfg.app.providers.userAgent, ctx.env.FETCH_TIMEOUT_MS);
  const log = opts.log ?? { info: () => {}, warn: () => {} };
  const jobs = opts.jobs ?? JOBS;
  const running = new Map<string, Promise<void>>();
  const timers: ReturnType<typeof setInterval>[] = [];
  let stopped = false;

  const exec = (job: JobDef): Promise<void> => {
    const cur = running.get(job.key);
    if (cur || stopped) return cur ?? Promise.resolve();
    const p = runJob(ctx, f, job).then((r) => {
      running.delete(job.key);
      if (!r.ok) log.warn(`تعذّر تحديث ${job.key}: ${r.error}`);
    });
    running.set(job.key, p);
    return p;
  };

  // أول تشغيل: المهام المستقلة معاً، والتابعة (مثل الشموع اليومية التي تحتاج السعر الفوري) بعد ما تعتمد عليه.
  const first = new Map<string, Promise<void>>();
  for (const j of jobs.filter((x) => !x.after?.length)) first.set(j.key, exec(j));
  const dependents = jobs.filter((x) => x.after?.length).map((j) => Promise.all(j.after!.map((k) => first.get(k))).then(() => exec(j)));
  const ready = Promise.all([...first.values(), ...dependents]).then(() => {
    const down = Object.values(ctx.store.get().sources).filter((s) => !s.ok);
    log.info(down.length ? `اكتمل الجلب الأول مع تعطل: ${down.map((s) => s.key).join('، ')}` : 'اكتمل الجلب الأول من كل المصادر');
  });

  for (const job of jobs) timers.push(setInterval(() => void exec(job), job.everyMs(ctx)));
  return {
    ready,
    stop() {
      stopped = true;
      for (const t of timers) clearInterval(t);
    },
  };
}

/**
 * الشريط الجانبي لشاشات الحاسوب (من 1024 بكسل): الأقسام الخمسة نفسها في الشريط السفلي للجوال،
 * ومعها الأدوات التي يصل إليها الجوال من الشاشة الرئيسية. يُخفى على الشاشات الأضيق.
 */
import { Link, useLocation } from 'react-router';
import type { ComponentType } from 'react';
import { activeTab, TABS } from './BottomNav';
import { IconBell, IconCalendar, IconForecast, IconRecord, Logo } from './icons';

const TOOLS: { to: string; label: string; Icon: ComponentType<{ size?: number }> }[] = [
  { to: '/forecast', label: 'التنبؤ والإشارة', Icon: IconForecast },
  { to: '/events', label: 'الأحداث الاقتصادية', Icon: IconCalendar },
  { to: '/alerts', label: 'التنبيهات', Icon: IconBell },
  { to: '/track-record', label: 'سجل الأداء', Icon: IconRecord },
];

const item = (on: boolean) =>
  `flex h-11 items-center gap-3 rounded-xl px-3 text-sm ${on ? 'bg-gold/12 font-bold text-gold hover:text-gold' : 'font-medium text-ink-2 hover:bg-ink/5 hover:text-ink'}`;

export function Sidebar() {
  const { pathname } = useLocation();
  const clean = pathname.replace(/\/+$/, '') || '/';
  const tool = TOOLS.find((t) => t.to === clean)?.to;
  const tab = tool ? null : activeTab(pathname);
  return (
    <aside data-testid="sidebar" className="scroll hidden w-[224px] shrink-0 flex-col overflow-y-auto border-l border-gold/12 bg-nav px-4 pt-7 pb-6 lg:flex xl:w-[248px] 2xl:w-[272px]">
      <Link to="/" className="flex items-center gap-2.5 px-2" aria-label="معيار، الأسعار">
        <Logo />
        <span>
          <span className="block font-kufi text-2xl leading-none font-semibold text-gold">معيار</span>
          <span className="mt-1.5 block text-[11px] text-muted">الذهب والفضة والأسهم</span>
        </span>
      </Link>

      <nav aria-label="التنقل الرئيسي" className="mt-8 flex flex-col gap-1">
        {TABS.map(({ to, label, Icon }) => (
          <Link key={to} to={to} aria-current={to === tab ? 'page' : undefined} className={item(to === tab)}>
            <Icon size={20} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      <h2 className="mt-8 mb-0 px-3 text-[11px] font-semibold text-faint">أدوات</h2>
      <nav aria-label="أدوات" className="mt-2 flex flex-col gap-1">
        {TOOLS.map(({ to, label, Icon }) => (
          <Link key={to} to={to} aria-current={to === tool ? 'page' : undefined} className={item(to === tool)}>
            <Icon size={20} />
            <span>{label}</span>
          </Link>
        ))}
      </nav>

      <p className="mt-auto mb-0 rounded-xl border border-gold/12 bg-card px-3 py-2.5 text-[11px] leading-[1.7] text-faint">
        كل الإشارات تحليل آلي لأغراض المعلومات فقط، وليست توصية بالشراء أو البيع.
      </p>
    </aside>
  );
}

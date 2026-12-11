import { Link, useLocation } from 'react-router';
import type { ComponentType } from 'react';
import { IconAsk, IconPrices, IconStocks, IconTarget, IconWallet } from './icons';

type Tab = { to: string; label: string; Icon: ComponentType<{ size?: number }>; match: string[] };

/** الأقسام الخمسة. الشاشات الفرعية تُضيء القسم الأب كما في التصميم. */
export const TABS: Tab[] = [
  { to: '/', label: 'الأسعار', Icon: IconPrices, match: ['/', '/forecast', '/alerts', '/track-record'] },
  { to: '/stocks', label: 'الأسهم', Icon: IconStocks, match: ['/stocks'] },
  { to: '/opportunities', label: 'الفرص', Icon: IconTarget, match: ['/opportunities', '/events'] },
  { to: '/portfolio', label: 'المحفظة', Icon: IconWallet, match: ['/portfolio'] },
  { to: '/assistant', label: 'اسأل معيار', Icon: IconAsk, match: ['/assistant'] },
];

export function activeTab(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  return TABS.find((t) => t.match.includes(clean))?.to ?? '/';
}

export function BottomNav() {
  const { pathname } = useLocation();
  const current = activeTab(pathname);
  return (
    <nav
      data-testid="bottom-nav"
      aria-label="التنقل الرئيسي"
      className="flex shrink-0 justify-around border-t border-gold/12 bg-nav px-1.5 pt-2 pb-[max(22px,env(safe-area-inset-bottom))] lg:hidden"
    >
      {TABS.map(({ to, label, Icon }) => {
        const on = to === current;
        return (
          <Link
            key={to}
            to={to}
            aria-current={on ? 'page' : undefined}
            className={`flex min-h-[50px] min-w-[62px] flex-col items-center justify-center gap-1 text-[11px] ${
              on ? 'font-bold text-gold hover:text-gold' : 'font-medium text-faint hover:text-ink-2'
            }`}
          >
            <Icon size={22} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

import type { CSSProperties, ReactNode } from 'react';

/** أيقونات التصميم كما هي (مسارات SVG من ملفات project/*.dc.html). كلها زخرفية: aria-hidden. */
type IconProps = {
  size?: number;
  stroke?: string;
  strokeWidth?: number;
  style?: CSSProperties;
  className?: string;
};

function Svg({ size = 22, stroke = 'currentColor', strokeWidth = 1.7, style, className, children, fill = 'none' }: IconProps & { children: ReactNode; fill?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
      className={className}
    >
      {children}
    </svg>
  );
}

export const IconPrices = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 17l5-5 4 3 8-8" />
    <path d="M15 7h5v5" />
  </Svg>
);
export const IconStocks = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 3.5v17M17 3.5v17" />
    <rect x="4.5" y="8" width="5" height="7.5" rx="1.2" />
    <rect x="14.5" y="6" width="5" height="9" rx="1.2" />
  </Svg>
);
export const IconTarget = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1.2" fill={p.stroke ?? 'currentColor'} />
  </Svg>
);
export const IconWallet = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3" y="6" width="18" height="13.5" rx="3" />
    <path d="M3 10.5h18M7 6V4.5h10V6" />
    <circle cx="16.5" cy="15" r="1.2" fill={p.stroke ?? 'currentColor'} />
  </Svg>
);
export const IconAsk = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 5.5h16v10.5H10l-6 4.5z" />
    <path d="M12 8.2l.9 1.9 1.9.9-1.9.9-.9 1.9-.9-1.9-1.9-.9 1.9-.9z" fill={p.stroke ?? 'currentColor'} />
  </Svg>
);
export const IconBell = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" />
    <path d="M10 20a2 2 0 0 0 4 0" />
  </Svg>
);
/** سهم "رجوع" (يشير لليمين في الواجهة العربية). */
export const IconBack = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 6l6 6-6 6" />
  </Svg>
);
/** سهم "التالي" (يشير لليسار). */
export const IconNext = (p: IconProps) => (
  <Svg {...p}>
    <path d="M14 6l-6 6 6 6" />
  </Svg>
);
export const IconChevronDown = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 9l6 6 6-6" />
  </Svg>
);
export const IconClock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);
export const IconArrowUp = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </Svg>
);
export const IconCheck = (p: IconProps) => (
  <Svg {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
export const IconClose = (p: IconProps) => (
  <Svg {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const IconWarning = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 4l9 16H3z" />
    <path d="M12 10v4M12 17h.01" />
  </Svg>
);
export const IconWave = (p: IconProps) => (
  <Svg {...p}>
    <path d="M2 12c2.5-5 5-5 7.5 0s5 5 7.5 0 3-4 5-2" />
  </Svg>
);
export const IconBank = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 9.5 12 4l9 5.5" />
    <path d="M5.5 10.5v7M10 10.5v7M14 10.5v7M18.5 10.5v7" />
    <path d="M3 20h18" />
  </Svg>
);
export const IconForecast = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3 18c4-1 5-8 9-8" />
    <path d="M12 10c3 0 5-3 9-5" strokeDasharray="2 2.6" />
    <circle cx="12" cy="10" r="1.6" fill={p.stroke ?? 'currentColor'} />
  </Svg>
);
export const IconRecord = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 5h16M4 12h16M4 19h10" />
    <path d="M17 17l2 2 3-4" />
  </Svg>
);
export const IconCalendar = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="5" width="17" height="15" rx="3" />
    <path d="M8 3v4M16 3v4M3.5 10h17" />
  </Svg>
);
export const IconCoin = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7v10M9.5 9.5c0-1 1-1.5 2.5-1.5s2.5.7 2.5 1.8c0 2.7-5 1.5-5 4.2 0 1 1 1.8 2.5 1.8s2.5-.6 2.5-1.6" />
  </Svg>
);
export const IconPeople = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="9" cy="8" r="3" />
    <circle cx="17" cy="9" r="2.4" />
    <path d="M3.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5M14.5 14.6c2.5-.3 4.8 1.4 5.5 4.4" />
  </Svg>
);
export const IconLink = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Svg>
);
export const IconPlus = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const IconSend = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 12l16-8-6 16-2.5-6.5z" />
  </Svg>
);
export const IconTrash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" />
  </Svg>
);
export const IconTrophy = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 4h8v4a4 4 0 0 1-8 0zM6 5H4v2a3 3 0 0 0 3 3M18 5h2v2a3 3 0 0 1-3 3M12 12v4M8.5 20h7M10 16h4v4h-4z" />
  </Svg>
);
export const IconGauge = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 12l6-4" />
  </Svg>
);
/** أيقونة بمسار حر (للتنبيهات التي تأتي مساراتها من البيانات). */
export const IconPath = ({ d, ...p }: IconProps & { d: string }) => (
  <Svg {...p}>
    <path d={d} />
  </Svg>
);

/** شعار معيار. */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <rect x="0.5" y="0.5" width="33" height="33" rx="11" fill="#15120C" stroke="rgba(226,190,106,.3)" />
      <path d="M11 13h12l4 7H7z" fill="none" stroke="#E2BE6A" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M7 20h20l-1.6 3.4H8.6z" fill="#E2BE6A" />
    </svg>
  );
}

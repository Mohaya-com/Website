import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { BottomNav } from './BottomNav';
import { NotificationToast } from './NotificationToast';
import { startLive } from '../state/live';

/**
 * إطار الشاشة: 390×844 كما في التصميم على الشاشات الكبيرة، ويملأ الشاشة على الجوال.
 * العنصر الجذري موضعي (relative) لأن لوحات التفاصيل تغطي الإطار كاملاً بما فيه الشريط السفلي.
 */
export function Frame() {
  useEffect(() => startLive(), []);
  return (
    <div className="flex min-h-dvh items-center justify-center sm:p-6">
      <div
        dir="rtl"
        data-testid="frame"
        className="relative flex h-dvh w-full flex-col overflow-hidden bg-bg font-sans text-ink sm:h-[844px] sm:w-[390px] sm:rounded-[40px] sm:shadow-[0_0_0_1px_rgba(226,190,106,.14),0_30px_80px_rgba(0,0,0,.6)]"
      >
        <NotificationToast />
        <div className="flex min-h-0 flex-1 flex-col">
          <Outlet />
        </div>
        <BottomNav />
      </div>
    </div>
  );
}

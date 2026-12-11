import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { BottomNav } from './BottomNav';
import { NotificationToast } from './NotificationToast';
import { startLive } from '../state/live';

/**
 * إطار الشاشة: 390×844 كما في التصميم على شاشات الحاسوب، ويملأ الشاشة على أجهزة اللمس
 * (جوال، جهاز قابل للطي، جهاز لوحي) حتى عرض 840، ثم يتوسط على الأجهزة الأعرض.
 * الحواف الآمنة (env) تُبعد المحتوى عن شريط الحالة والجزيرة الديناميكية حين يُفتح من الشاشة الرئيسية.
 * العنصر الجذري موضعي (relative) لأن لوحات التفاصيل تغطي الإطار كاملاً بما فيه الشريط السفلي.
 */
export function Frame() {
  useEffect(() => startLive(), []);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg desktop:bg-transparent desktop:p-6">
      <div
        dir="rtl"
        data-testid="frame"
        className="relative flex h-dvh w-full max-w-[840px] flex-col overflow-hidden bg-bg pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] font-sans text-ink desktop:h-[844px] desktop:p-0 desktop:w-[390px] desktop:rounded-[40px] desktop:shadow-[0_0_0_1px_rgba(226,190,106,.14),0_30px_80px_rgba(0,0,0,.6)]"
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

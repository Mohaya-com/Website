import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { BottomNav } from './BottomNav';
import { NotificationToast } from './NotificationToast';
import { Sidebar } from './Sidebar';
import { startLive } from '../state/live';

/**
 * إطار التطبيق:
 * - أقل من 1024: عمود الجوال كما في التصميم بشريط سفلي، يملأ الشاشة حتى عرض 840 ثم يتوسط.
 * - من 1024 (الحاسوب والأجهزة اللوحية الكبيرة): شريط جانبي، والمحتوى بعرض أقصى يتوسط النافذة.
 * الحواف الآمنة (env) تُبعد المحتوى عن شريط الحالة والجزيرة الديناميكية حين يُفتح من الشاشة الرئيسية.
 * العنصر الجذري موضعي (relative) لأن لوحات التفاصيل تغطي التطبيق كاملاً بما فيه الشريطان.
 */
export function Frame() {
  useEffect(() => startLive(), []);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg">
      <div
        dir="rtl"
        data-testid="frame"
        className="relative flex h-dvh w-full max-w-[840px] flex-col overflow-hidden bg-bg pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] font-sans text-ink lg:max-w-none lg:flex-row"
      >
        <NotificationToast />
        <Sidebar />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Outlet />
        </div>
        <BottomNav />
      </div>
    </div>
  );
}

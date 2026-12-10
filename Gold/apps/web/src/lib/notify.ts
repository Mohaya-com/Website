/** طلب إذن الإشعارات من المتصفح عند أول تفعيل لتذكير أو تنبيه (لا يُطلب تلقائياً عند فتح التطبيق). */
export type NotifyPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export function notifyPermission(): NotifyPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function askNotifyPermission(): Promise<NotifyPermission> {
  const p = notifyPermission();
  if (p !== 'default') return p;
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

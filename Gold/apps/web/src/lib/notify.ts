/**
 * إذن الإشعارات واشتراك Web Push. الإذن يُطلب عند أول تفعيل لتذكير أو تنبيه (لا يُطلب تلقائياً عند فتح التطبيق).
 * إن لم يدعم المتصفح Push أو لم تُضبط مفاتيح الخادم تبقى الإشعارات داخل التطبيق وعبر البث المفتوح.
 */
import { api } from './api';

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

/** يسجّل عامل الخدمة (للإشعارات فقط). */
export function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('/sw.js').catch(() => {});
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** يشترك في Push بعد منح الإذن ويرسل الاشتراك للخادم. يعيد true إن نجح. */
export async function enablePush(serverKey: string | null): Promise<boolean> {
  if (!serverKey || notifyPermission() !== 'granted' || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(serverKey) });
    const j = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    if (!j.endpoint || !j.keys?.p256dh || !j.keys.auth) return false;
    await api('/api/push/subscribe', { method: 'POST', json: { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } } });
    return true;
  } catch {
    return false;
  }
}

/**
 * إشعار النظام والصفحة في الخلفية: عبر عامل الخدمة إن وُجد (مطلوب في متصفحات الجوال)، وإلا Notification مباشرة.
 * الوسم هو معرّف الإشعار نفسه، فلا يتكرر مع إشعار Push.
 */
export async function showSystemNotification(n: { id: string; title: string; body: string; url: string | null }, open: (url: string) => void): Promise<void> {
  const opts: NotificationOptions = { body: n.body, tag: n.id, lang: 'ar', dir: 'rtl', icon: '/icon.svg', data: { url: n.url ?? '/' } };
  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) {
      await reg.showNotification(n.title, opts);
      return;
    }
    const sys = new Notification(n.title, opts);
    sys.onclick = () => {
      window.focus();
      if (n.url) open(n.url);
      sys.close();
    };
  } catch {
    /* المتصفح رفض العرض: يبقى الإشعار داخل التطبيق */
  }
}

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { open } from './helpers';

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8799}`;
const items = (page: Page) => page.getByRole('list', { name: 'آخر الإشعارات' }).getByRole('listitem');

/** جهاز معروف المعرّف كي نرسل له إشعارات قبل فتح الصفحة. */
async function asDevice(page: Page, id: string) {
  await page.addInitScript((d) => localStorage.setItem('meyar.device', d), id);
}

async function notify(request: APIRequestContext, device: string, n: number) {
  for (let i = 1; i <= n; i++) {
    const r = await request.post(`${API}/api/dev/notify`, { data: { device, kind: 'price', title: `إشعار ${i}`, body: `نص ${i}`, url: '/forecast' } });
    expect(r.status()).toBe(201);
  }
}

test.describe('صندوق الإشعارات', () => {
  test('مخفي حين لا توجد إشعارات، وعامل الخدمة مسجّل لإشعارات Push', async ({ page }) => {
    const errors = await open(page, '/alerts');
    await expect(page.getByRole('heading', { name: 'تنبيه سعري جديد' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'آخر الإشعارات' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL ?? null)).toMatch(/\/sw\.js$/);
    expect(errors).toEqual([]);
  });

  test('إشعار الصدور يصل مباشرة، ويظهر في الصندوق، ويُصفّر جرس الرئيسية بعد قراءته', async ({ page, request }) => {
    const device = 'e2e-inbox-release-01';
    await asDevice(page, device);
    const errors = await open(page, '/');
    const bell = page.getByRole('link', { name: /^التنبيهات/ });
    await expect(bell).toHaveAttribute('aria-label', 'التنبيهات');
    // الجهاز سُجّل نشطاً عند فتح البث؛ نشغّل دورة الموزّع له وحده
    await expect.poll(async () => (await (await request.post(`${API}/api/dev/dispatch`, { data: { device } })).json()).sent, { timeout: 5000 }).toBe(1);
    const toast = page.getByRole('status').filter({ hasText: 'الفيدرالي رفع الفائدة إلى 4.00–4.25%' });
    await expect(toast).toContainText('الذهب هبط 1.6% خلال دقائق من القرار');
    await expect(bell).toHaveAttribute('aria-label', 'التنبيهات، 1 غير مقروءة');

    await bell.click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(page.getByRole('heading', { name: 'آخر الإشعارات' })).toBeVisible();
    await expect(items(page)).toHaveCount(1);
    await expect(items(page).first()).toHaveAttribute('data-fresh', 'true');
    await expect(items(page).first()).toContainText('جديد: الفيدرالي رفع الفائدة إلى 4.00–4.25%');
    await expect(items(page).first()).toContainText(/\d{1,2} \S+ · \d{2}:\d{2}/);
    // لا يوجد زر "عرض الكل" لإشعار واحد
    await expect(page.getByRole('button', { name: /عرض الكل/ })).toHaveCount(0);

    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(bell).toHaveAttribute('aria-label', 'التنبيهات');
    // وبعد إعادة التحميل يبقى مقروءاً
    await page.reload();
    await expect(bell).toHaveAttribute('aria-label', 'التنبيهات');
    // تكرار الدورة لا يعيد الإشعار
    expect((await (await request.post(`${API}/api/dev/dispatch`, { data: { device } })).json()).sent).toBe(0);
    expect(errors).toEqual([]);
  });

  test('عرض الكل وعرض أقل، والضغط على الإشعار يفتح شاشته', async ({ page, request }) => {
    const device = 'e2e-inbox-many-0001';
    await notify(request, device, 5);
    await asDevice(page, device);
    await open(page, '/');
    await expect(page.getByRole('link', { name: 'التنبيهات، 5 غير مقروءة' })).toBeVisible();
    await page.goto('/alerts');
    await expect(items(page)).toHaveCount(3);
    await expect(items(page).first()).toContainText('إشعار 5');
    const more = page.getByRole('button', { name: 'عرض الكل (5)' });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.click();
    await expect(items(page)).toHaveCount(5);
    const less = page.getByRole('button', { name: 'عرض أقل' });
    await expect(less).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-fresh]')).toHaveCount(5);
    await less.focus();
    await page.keyboard.press('Enter');
    await expect(items(page)).toHaveCount(3);
    await items(page).first().getByRole('link').click();
    await expect(page).toHaveURL(/\/forecast$/);
    // العودة: كلها مقروءة الآن فلا تمييز
    await page.goto('/alerts');
    await expect(items(page)).toHaveCount(3);
    await expect(page.locator('[data-fresh]')).toHaveCount(0);
  });

  test('إشعار جديد أثناء فتح شاشة التنبيهات يظهر في الصندوق فوراً', async ({ page, request }) => {
    const device = 'e2e-inbox-live-00001';
    await notify(request, device, 1);
    await asDevice(page, device);
    // ننتظر اتصال البث قبل الإرسال
    const stream = page.waitForResponse((r) => r.url().includes('/api/stream'));
    await open(page, '/alerts');
    await stream;
    await expect(items(page)).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'تنبيه سعري جديد' })).toBeVisible();
    await request.post(`${API}/api/dev/notify`, { data: { device, kind: 'release', title: 'إشعار مباشر', body: 'نص', url: null } });
    await expect(items(page)).toHaveCount(2);
    await expect(items(page).first()).toContainText('إشعار مباشر');
  });
});

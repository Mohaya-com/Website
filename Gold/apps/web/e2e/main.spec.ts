import { expect, test } from '@playwright/test';
import { expectPressed, open } from './helpers';

test.describe('الشاشة الرئيسية', () => {
  test('السعر والتاريخ والمصدر والبطاقة', async ({ page }) => {
    const errors = await open(page, '/');
    await expect(page.getByText('الخميس 10 ديسمبر · 00:00 الرياض')).toBeVisible();
    await expect(page.getByText('عينة توضيحية').first()).toBeVisible();
    await expect(page.getByLabel('السعر 3,724.00 دولار للأونصة')).toBeVisible();
    await expect(page.getByText(/المصدر: .* · آخر تحديث 00:00/)).toBeVisible();
    await expect(page.getByRole('link', { name: /الفيدرالي رفع الفائدة إلى/ })).toBeVisible();
    await expect(page.getByText('82.6')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('تبديل المعدن يغيّر السعر والجدول', async ({ page }) => {
    await open(page, '/');
    await expectPressed(page, 'المعدن', 'ذهب');
    await expect(page.getByText('ذهب عيار 21')).toBeVisible();
    await page.getByRole('group', { name: 'المعدن' }).getByRole('button', { name: 'فضة' }).click();
    await expectPressed(page, 'المعدن', 'فضة');
    await expect(page.getByLabel('السعر 45.06 دولار للأونصة')).toBeVisible();
    await expect(page.getByText('فضة إسترليني 925')).toBeVisible();
    await expect(page.getByText('سبيكة 1 كغ')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'أسعار الفضة اليوم' })).toBeVisible();
    // يُحفظ الاختيار بعد إعادة التحميل
    await page.reload();
    await expectPressed(page, 'المعدن', 'فضة');
  });

  test('كل الفترات الزمنية تعيد رسم المنحنى وتغير الوصف', async ({ page }) => {
    await open(page, '/');
    const labels: Record<string, string> = { ساعة: 'آخر ساعة', يوم: 'آخر 24 ساعة', أسبوع: 'آخر 7 أيام', شهر: 'آخر 30 يوماً', سنة: 'آخر 12 شهراً' };
    const chart = page.getByRole('img', { name: /الرسم البياني للسعر/ });
    for (const [btn, label] of Object.entries(labels)) {
      await page.getByRole('group', { name: 'الفترة الزمنية' }).getByRole('button', { name: btn, exact: true }).click();
      await expectPressed(page, 'الفترة الزمنية', btn);
      await expect(chart).toHaveAttribute('aria-label', new RegExp(label));
    }
    // مؤشر قرار الفيدرالي يظهر في رسم اليوم
    await page.getByRole('group', { name: 'الفترة الزمنية' }).getByRole('button', { name: 'يوم', exact: true }).click();
    await expect(page.getByText('قرار الفيدرالي', { exact: true })).toBeVisible();
  });

  test('تبديل العملة', async ({ page }) => {
    await open(page, '/');
    await expectPressed(page, 'العملة', 'ريال');
    await expect(page.getByText('448.98 ر.س')).toBeVisible();
    await page.getByRole('group', { name: 'العملة' }).getByRole('button', { name: 'دولار' }).click();
    await expectPressed(page, 'العملة', 'دولار');
    await expect(page.getByText('$119.73')).toBeVisible();
  });

  test('الروابط: التنبيهات، الأحداث، التنبؤ، مناطق الدخول، سجل الأداء', async ({ page }) => {
    for (const [name, url] of [
      ['التنبيهات', '/alerts'],
      ['الفيدرالي رفع الفائدة', '/events'],
      ['التنبؤ والإشارة', '/forecast'],
      ['مناطق الدخول', '/opportunities'],
      ['سجل الأداء', '/track-record'],
    ] as const) {
      await open(page, '/');
      await page.getByRole('link', { name: new RegExp(name) }).first().click();
      await expect(page).toHaveURL(new RegExp(url + '$'));
    }
  });

  test('الشريط السفلي ينتقل بين الأقسام ويضيء القسم الحالي', async ({ page }) => {
    await open(page, '/');
    const nav = page.getByRole('navigation', { name: 'التنقل الرئيسي' });
    await expect(nav.getByRole('link', { name: 'الأسعار' })).toHaveAttribute('aria-current', 'page');
    for (const [name, url] of [['الأسهم', '/stocks'], ['الفرص', '/opportunities'], ['المحفظة', '/portfolio'], ['اسأل معيار', '/assistant'], ['الأسعار', '/']] as const) {
      await nav.getByRole('link', { name }).click();
      await expect(page).toHaveURL(new RegExp(url + '$'));
      await expect(nav.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
    }
  });
});

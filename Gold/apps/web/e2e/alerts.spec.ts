import { expect, test, type Page } from '@playwright/test';
import { expectPressed, open } from './helpers';

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8799}`;
const subtitle = (page: Page) => page.locator('header p');
const rows = (page: Page) => page.getByRole('list', { name: 'تنبيهات الأسعار' }).getByRole('listitem');

async function addAlert(page: Page, metal: 'ذهب' | 'فضة', dir: 'فوق' | 'تحت', target: string) {
  await page.getByRole('group', { name: 'المعدن' }).getByRole('button', { name: metal }).click();
  await page.getByRole('group', { name: 'الاتجاه' }).getByRole('button', { name: dir }).click();
  await page.getByLabel('السعر المستهدف · دولار للأونصة').fill(target);
  await page.getByRole('button', { name: 'إضافة' }).click();
}

test.describe('التنبيهات', () => {
  test('العرض الافتراضي: العدد والأسعار الحية والحالة الفارغة', async ({ page }) => {
    const errors = await open(page, '/alerts');
    await expect(page.getByRole('heading', { name: 'التنبيهات', level: 1 })).toBeVisible();
    await expect(subtitle(page)).toHaveText('6 تنبيهات نشطة · الذهب الآن $3,724 · الفضة $45.06');
    await expect(page.getByText('لا توجد تنبيهات سعرية · أضف أول تنبيه من الأعلى')).toBeVisible();
    const prefs = page.getByRole('list', { name: 'تنبيهات الأحداث' }).getByRole('switch');
    await expect(prefs).toHaveCount(8);
    await expect(page.getByRole('switch', { name: 'قبل الحدث بساعة' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: 'ملخص صباحي' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByText('عند تغيّر يتجاوز 1% خلال ساعة')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('أزرار المعدن والاتجاه والأهداف السريعة', async ({ page }) => {
    await open(page, '/alerts');
    const input = page.getByLabel('السعر المستهدف · دولار للأونصة');
    await expectPressed(page, 'المعدن', 'ذهب');
    await expectPressed(page, 'الاتجاه', 'فوق');
    await expect(input).toHaveAttribute('placeholder', '3,724');
    const quick = page.getByRole('group', { name: 'أهداف سريعة' });
    await quick.getByRole('button', { name: 'هدف أقل بـ 2% من السعر الحالي' }).click();
    await expect(input).toHaveValue('3650');
    await expectPressed(page, 'الاتجاه', 'تحت');
    await quick.getByRole('button', { name: 'هدف أقل بـ 1% من السعر الحالي' }).click();
    await expect(input).toHaveValue('3687');
    await quick.getByRole('button', { name: 'هدف أعلى بـ 1% من السعر الحالي' }).click();
    await expect(input).toHaveValue('3761');
    await expectPressed(page, 'الاتجاه', 'فوق');
    await quick.getByRole('button', { name: 'هدف أعلى بـ 2% من السعر الحالي' }).click();
    await expect(input).toHaveValue('3798');
    await page.getByRole('group', { name: 'المعدن' }).getByRole('button', { name: 'فضة' }).click();
    await expectPressed(page, 'المعدن', 'فضة');
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('placeholder', '45.06');
    await quick.getByRole('button', { name: 'هدف أعلى بـ 2% من السعر الحالي' }).click();
    await expect(input).toHaveValue('45.96');
    await page.getByRole('group', { name: 'الاتجاه' }).getByRole('button', { name: 'تحت' }).click();
    await expectPressed(page, 'الاتجاه', 'تحت');
  });

  test('الإضافة والتحقق والإيقاف والحذف', async ({ page }) => {
    await open(page, '/alerts');
    await page.getByRole('button', { name: 'إضافة' }).click();
    await expect(page.getByRole('alert')).toHaveText('أدخل سعراً صحيحاً بالدولار');
    await addAlert(page, 'ذهب', 'فوق', '3600');
    await expect(page.getByRole('alert')).toContainText('اختر «تحت»');
    await addAlert(page, 'ذهب', 'فوق', '3800');
    await expect(page.getByRole('status').filter({ hasText: 'تمت إضافة التنبيه' })).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first()).toContainText('الذهب فوق $3,800');
    await expect(rows(page).first().getByTestId('alert-sub')).toHaveText('يبعد +2.0% عن السعر الحالي');
    await expect(subtitle(page)).toContainText('7 تنبيهات نشطة');
    // لوحة المفاتيح: Enter يرسل النموذج
    await page.getByRole('group', { name: 'المعدن' }).getByRole('button', { name: 'فضة' }).click();
    await page.getByRole('group', { name: 'الاتجاه' }).getByRole('button', { name: 'تحت' }).click();
    await page.getByLabel('السعر المستهدف · دولار للأونصة').fill('44');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText('الفضة تحت $44.00');
    await expect(subtitle(page)).toContainText('8 تنبيهات نشطة');

    const sw = page.getByRole('switch', { name: 'تفعيل تنبيه الفضة تحت $44.00' });
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect(subtitle(page)).toContainText('7 تنبيهات نشطة');
    await page.reload();
    await expect(page.getByRole('switch', { name: 'تفعيل تنبيه الفضة تحت $44.00' })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('switch', { name: 'تفعيل تنبيه الفضة تحت $44.00' }).click();
    await expect(page.getByRole('switch', { name: 'تفعيل تنبيه الفضة تحت $44.00' })).toHaveAttribute('aria-checked', 'true');

    await page.getByRole('button', { name: 'حذف تنبيه الفضة تحت $44.00' }).click();
    await page.getByRole('button', { name: 'حذف تنبيه الذهب فوق $3,800' }).click();
    await expect(page.getByText('لا توجد تنبيهات سعرية · أضف أول تنبيه من الأعلى')).toBeVisible();
    await page.reload();
    await expect(page.getByText('لا توجد تنبيهات سعرية · أضف أول تنبيه من الأعلى')).toBeVisible();
  });

  test('كل مفاتيح تنبيهات الأحداث تُحفظ', async ({ page }) => {
    await open(page, '/alerts');
    const list = page.getByRole('list', { name: 'تنبيهات الأحداث' });
    const switches = list.getByRole('switch');
    await expect(switches).toHaveCount(8);
    const before: string[] = [];
    for (const s of await switches.all()) before.push((await s.getAttribute('aria-checked'))!);
    for (const s of await switches.all()) await s.click();
    for (const [i, s] of (await switches.all()).entries()) await expect(s).toHaveAttribute('aria-checked', before[i] === 'true' ? 'false' : 'true');
    await expect(subtitle(page)).toContainText('2 تنبيهات نشطة');
    await page.reload();
    for (const [i, s] of (await list.getByRole('switch').all()).entries()) await expect(s).toHaveAttribute('aria-checked', before[i] === 'true' ? 'false' : 'true');
  });

  test('مسار كامل: عبور السعر يظهر إشعاراً ويوقف التنبيه', async ({ page, request }) => {
    await open(page, '/alerts');
    await addAlert(page, 'ذهب', 'فوق', '3730');
    await expect(rows(page)).toHaveCount(1);
    try {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3731 } });
      const toast = page.getByRole('status').filter({ hasText: 'تحقق تنبيهك' });
      await expect(toast).toContainText('الذهب فوق $3,730');
      await expect(subtitle(page)).toContainText('الذهب الآن $3,731');
      await expect(page.getByRole('switch', { name: 'تفعيل تنبيه الذهب فوق $3,730' })).toHaveAttribute('aria-checked', 'false');
      await expect(rows(page).first().getByTestId('alert-sub')).toHaveText(/^تحقق \d{1,2} \S+ \d{2}:\d{2} عند \$3,731$/);
      await page.getByRole('button', { name: 'إغلاق الإشعار' }).click();
      await expect(toast).toHaveCount(0);
    } finally {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3724 } });
    }
  });

  test('زر الرجوع', async ({ page }) => {
    await open(page, '/alerts');
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

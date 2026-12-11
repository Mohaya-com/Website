import { expect, test } from '@playwright/test';
import { expectPressed, open } from './helpers';

test.describe('سجل الأداء', () => {
  test('العرض الافتراضي: سنة، المقاييس الأربعة، المنحنى ووسم الامتثال', async ({ page }) => {
    const errors = await open(page, '/track-record');
    await expect(page.getByRole('heading', { name: 'سجل الأداء', level: 1 })).toBeVisible();
    await expectPressed(page, 'الفترة', 'سنة');
    await expect(page.getByTestId('metric-نسبة صدق الإشارات')).toHaveText(/^\d+%$/);
    await expect(page.getByTestId('metric-عامل الربح')).toHaveText(/^[\d.]+$|^—$/);
    await expect(page.getByTestId('metric-أكبر تراجع')).toHaveText(/^−[\d.]+%$/);
    await expect(page.getByTestId('metric-عدد الإشارات')).toHaveText(/^\d+$/);
    await expect(page.getByRole('img', { name: /^منحنى أداء الإشارات · سنة/ })).toBeVisible();
    await expect(page.getByTestId('insight')).toContainText('خلال سنة');
    await expect(page.getByText('تحليل آلي لأغراض المعلومات', { exact: true })).toBeVisible();
    await expect(page.getByText(/الأداء السابق لا يضمن النتائج المستقبلية/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('كل أزرار الفترة تغيّر المقاييس والمنحنى', async ({ page }) => {
    await open(page, '/track-record');
    const group = page.getByRole('group', { name: 'الفترة' });
    const counts: number[] = [];
    const paths = new Set<string>();
    for (const name of ['3 أشهر', 'سنة', 'منذ الإطلاق']) {
      await group.getByRole('button', { name, exact: true }).click();
      await expectPressed(page, 'الفترة', name);
      await expect(page.getByRole('img', { name: new RegExp(`^منحنى أداء الإشارات · ${name}`) })).toBeVisible();
      counts.push(Number(await page.getByTestId('metric-عدد الإشارات').textContent()));
      paths.add((await page.getByTestId('st-path').getAttribute('d'))!);
    }
    expect(counts[0]!).toBeLessThanOrEqual(counts[1]!);
    expect(counts[1]!).toBeLessThanOrEqual(counts[2]!);
    expect(paths.size).toBe(3);
    await expect(page.getByTestId('insight')).toContainText('منذ الإطلاق');
  });

  test('الدقة حسب حالة السوق وآخر الإشارات', async ({ page }) => {
    await open(page, '/track-record');
    for (const r of ['اتجاه صاعد', 'اتجاه هابط', 'تذبذب عرضي']) await expect(page.getByRole('meter', { name: `الدقة في ${r}` })).toBeVisible();
    const items = page.getByRole('list', { name: 'آخر الإشارات' }).getByRole('listitem');
    await expect(items).toHaveCount(6);
    for (const li of await items.all()) {
      await expect(li).toContainText(/(شراء|بيع) (الذهب|الفضة)/);
      await expect(li.getByRole('img')).toHaveAttribute('aria-label', /^(رابحة|خاسرة|مفتوحة)$/);
    }
  });

  test('زر المحفظة التجريبية وزر الرجوع', async ({ page }) => {
    await open(page, '/track-record');
    await page.getByRole('link', { name: 'جرّب الإشارات في المحفظة التجريبية' }).click();
    await expect(page).toHaveURL(/\/portfolio\?view=paper$/);
    await page.goto('/track-record');
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page).toHaveURL(/\/forecast$/);
  });
});

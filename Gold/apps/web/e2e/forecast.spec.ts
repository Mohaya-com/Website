import { expect, test } from '@playwright/test';
import { expectPressed, open } from './helpers';

test.describe('التنبؤ والإشارة', () => {
  test('العرض الافتراضي: أفق أسبوع، حالة السوق، المؤشر ووسم الامتثال', async ({ page }) => {
    const errors = await open(page, '/forecast');
    await expect(page.getByRole('heading', { name: 'التنبؤ والإشارة', level: 1 })).toBeVisible();
    await expect(page.getByText('عينة توضيحية').first()).toBeVisible();
    await expectPressed(page, 'أفق التنبؤ', 'أسبوع');
    await expect(page.getByRole('status').filter({ hasText: 'حالة السوق' })).toContainText('تذبذب');
    await expect(page.getByText('مؤشر الاتجاه · أفق أسبوع')).toBeVisible();
    await expect(page.getByRole('img', { name: /^مؤشر الاتجاه: / })).toBeVisible();
    await expect(page.getByText('تحليل آلي لأغراض المعلومات', { exact: true })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'درجة الثقة' })).toHaveAttribute('aria-valuenow', /^\d+$/);
    await expect(page.getByText(/وليست توصية بالبيع أو الشراء/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('أزرار الأفق تغيّر النطاق والمؤشر والبطاقات', async ({ page }) => {
    await open(page, '/forecast');
    const group = page.getByRole('group', { name: 'أفق التنبؤ' });
    const seen = new Set<string>();
    for (const name of ['أسبوع', 'شهر', '3 أشهر']) {
      await group.getByRole('button', { name, exact: true }).click();
      await expectPressed(page, 'أفق التنبؤ', name);
      await expect(page.getByText(`مؤشر الاتجاه · أفق ${name}`)).toBeVisible();
      await expect(page.getByRole('img', { name: new RegExp(`الرسم البياني للتنبؤ · ${name}`) })).toBeVisible();
      const band = await page.getByTestId('band80').getAttribute('d');
      const tile = await page.getByTestId('tile-med').textContent();
      expect(tile).toMatch(/^\$\d{1,3}(,\d{3})*$/);
      seen.add(band!);
    }
    expect(seen.size).toBe(3);
  });

  test('العوامل: الأول مفتوح، والضغط يفتح ويطوي', async ({ page }) => {
    await open(page, '/forecast');
    const rows = page.locator('button[aria-expanded][aria-controls^="drv-"]');
    await expect(rows.first()).toBeVisible();
    const n = await rows.count();
    expect(n).toBeGreaterThan(2);
    await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'true');
    for (let i = 1; i < n; i++) await expect(rows.nth(i)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText(/كلفة الاحتفاظ/)).toBeVisible();
    await rows.nth(0).click();
    await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText(/كلفة الاحتفاظ/)).toHaveCount(0);
    for (let i = 1; i < n; i++) {
      await rows.nth(i).click();
      await expect(rows.nth(i)).toHaveAttribute('aria-expanded', 'true');
      for (let j = 0; j < n; j++) if (j !== i) await expect(rows.nth(j)).toHaveAttribute('aria-expanded', 'false');
    }
    // لوحة المفاتيح
    await rows.nth(0).focus();
    await page.keyboard.press('Enter');
    await expect(rows.nth(0)).toHaveAttribute('aria-expanded', 'true');
    await expect(rows.nth(0)).toContainText('ضاغط');
  });

  test('رابط سجل الأداء وزر الرجوع', async ({ page }) => {
    await open(page, '/forecast');
    await expect(page.getByTestId('track-summary')).toHaveText(/^صدق \d+% · عامل الربح [\d.]+ · أكبر تراجع −[\d.]+% · سنة$/);
    await page.getByRole('link', { name: /سجل الأداء الكامل/ }).click();
    await expect(page).toHaveURL(/\/track-record$/);
    await page.goto('/forecast');
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});

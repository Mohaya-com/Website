import { expect, test } from '@playwright/test';
import { expectPressed, open } from './helpers';

const cards = (page: import('@playwright/test').Page) => page.getByTestId('stock-list').getByRole('button');

test.describe('الأسهم', () => {
  test('الجلسات ومحركات اليوم، ولا ذكر للذهب في الشاشة', async ({ page }) => {
    const errors = await open(page, '/stocks');
    await expect(page.getByRole('heading', { name: 'الأسهم', level: 1 })).toBeVisible();
    await expect(page.getByText('أفضل 10 فرص شراء اليوم · السعودية وأمريكا')).toBeVisible();
    const sa = page.getByTestId('session-sa');
    await expect(sa).toContainText('تداول السعودية');
    await expect(sa).toContainText('الجلسة 10:00 – 15:00');
    await expect(sa).toContainText('تاسي 10,190 · إغلاق 9 ديسمبر');
    await expect(sa.getByRole('img')).toHaveAttribute('aria-label', 'تفتح 10:00');
    await expect(page.getByTestId('session-us')).toContainText('الجلسة 17:30 – 00:00');
    await expect(page.getByText('مؤشر أسعار المستهلك CPI 16:30، قبل افتتاح السوق الأمريكية بساعة')).toBeVisible();
    await expect(page.getByText(/^أقوى: البنوك/)).toBeVisible();
    await expect(page.getByText(/^أضعف: /)).toBeVisible();
    await expect(cards(page)).toHaveCount(10);
    await expect(page.locator('main')).not.toContainText('الذهب');
    await expect(page.getByText(/وليست توصية بالبيع أو الشراء/)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('مرشح السوق: الكل والسعودي والأمريكي مع العناوين والترتيب', async ({ page }) => {
    await open(page, '/stocks');
    const group = page.getByRole('group', { name: 'السوق' });
    await expect(cards(page)).toHaveCount(10);
    await expectPressed(page, 'السوق', 'الكل (10)');
    const sa = group.getByRole('button', { name: /^السعودي/ });
    const nSa = Number((await sa.textContent())!.match(/\d+/)![0]);
    await sa.click();
    await expect(page.getByRole('heading', { name: 'أفضل الأسهم السعودية اليوم' })).toBeVisible();
    await expect(cards(page)).toHaveCount(nSa);
    for (const c of await cards(page).all()) await expect(c).toContainText('تداول');
    const us = group.getByRole('button', { name: /^الأمريكي/ });
    await us.click();
    await expect(page.getByRole('heading', { name: 'أفضل الأسهم الأمريكية اليوم' })).toBeVisible();
    await expect(cards(page)).toHaveCount(10 - nSa);
    for (const c of await cards(page).all()) await expect(c).toContainText('أمريكي');
    // الترتيب العام يبقى كما هو بعد التصفية
    const ranks = await cards(page).evaluateAll((els) => els.map((e) => Number(e.querySelector('span span')!.textContent)));
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    await group.getByRole('button', { name: /^الكل/ }).click();
    await expect(page.getByRole('heading', { name: 'أفضل 10 للشراء اليوم' })).toBeVisible();
  });

  test('زر "كيف نرتّب" يفتح الشرح ويغلقه', async ({ page }) => {
    await open(page, '/stocks');
    const how = page.getByRole('button', { name: 'كيف نرتّب' });
    await expect(how).toHaveAttribute('aria-expanded', 'false');
    await how.click();
    await expect(how).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#how-ranked')).toContainText('أثر أحداث اليوم على القطاع (35%)');
    await expect(page.locator('#how-ranked')).toContainText('(30%)');
    await how.click();
    await expect(page.locator('#how-ranked')).toHaveCount(0);
  });

  test('لوحة التفاصيل: الخطة والمسار والأسباب، والإغلاق بثلاث طرق', async ({ page }) => {
    await open(page, '/stocks');
    const first = cards(page).first();
    const name = (await first.locator('span.text-\\[15px\\]').textContent())!;
    await first.click();
    const dlg = page.getByRole('dialog', { name });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'إغلاق' })).toBeFocused();
    await expect(dlg.getByText('تقييم معيار')).toBeVisible();
    await expect(dlg.getByRole('img', { name: /^المسار المتوقع للسهم خلال الجلسة/ })).toBeVisible();
    await expect(dlg.getByText('الدخول', { exact: true }).first()).toBeVisible();
    await expect(dlg.locator('dd').nth(0)).toContainText('قرب الافتتاح · آخر إغلاق');
    await expect(dlg.locator('dd').nth(1)).toHaveText(/\+[\d.]+%/);
    await expect(dlg.locator('dd').nth(2)).toHaveText(/−[\d.]+%/);
    await expect(dlg.getByRole('listitem')).not.toHaveCount(0);
    await expect(dlg.getByText('تحليل آلي لأغراض المعلومات، وليس توصية استثمارية.', { exact: false })).toBeVisible();
    // Tab يبقى داخل اللوحة
    for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
    await dlg.getByRole('button', { name: 'إغلاق' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(first).toBeFocused();

    await first.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await cards(page).nth(1).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'إغلاق التفاصيل' }).click({ position: { x: 20, y: 20 } });
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('أزرار اللوحة: تنبيه عند الدخول وجرّبها تجريبياً', async ({ page }) => {
    await open(page, '/stocks');
    await cards(page).first().click();
    await page.getByRole('link', { name: 'تنبيه عند الدخول' }).click();
    await expect(page).toHaveURL(/\/alerts$/);
    await page.goto('/stocks');
    await cards(page).first().click();
    await page.getByRole('link', { name: 'جرّبها تجريبياً' }).click();
    await expect(page).toHaveURL(/\/portfolio\?view=paper&add=\w+/);
  });
});

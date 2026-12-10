import { expect, test } from '@playwright/test';
import { open } from './helpers';

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8799}`;

test.describe('الودجت', () => {
  test('اللوحة تعرض الأقسام الأربعة بالأسعار والحدث القادم', async ({ page }) => {
    const errors = await open(page, '/widgets');
    await expect(page.getByRole('heading', { name: 'معيار خارج التطبيق', level: 1 })).toBeVisible();
    for (const h of ['ودجت الشاشة الرئيسية', 'ساعة أبل', 'نشاط مباشر على شاشة القفل', 'ودجت شاشة القفل']) {
      await expect(page.getByRole('heading', { name: h, level: 2 })).toBeVisible();
    }
    await expect(page.getByText('عينة توضيحية')).toBeVisible();

    const small = page.getByTestId('w-small');
    await expect(small).toHaveAccessibleName('ودجت صغير: الذهب 3,724 دولار للأونصة، التغير −1.64%');
    await expect(small.getByTestId('spark')).toBeVisible();

    const medium = page.getByTestId('w-medium');
    await expect(medium).toContainText('$3,724');
    await expect(medium).toContainText('$45.06');
    await expect(medium).toContainText('−1.16%');
    await expect(medium).toContainText('بيانات التضخم CPI');
    await expect(page.getByTestId('w-medium-in')).toHaveText(/^بعد 16 س \d{1,2} د$/);

    const watch = page.getByTestId('w-watch');
    await expect(watch).toContainText('3,724');
    await expect(watch).toContainText('CPI · 16:30');
    await expect(watch).toContainText('المتوقع +0.3%');

    const live = page.getByTestId('w-live');
    await expect(live).toContainText('مؤشر أسعار المستهلك CPI');
    await expect(live).toContainText('تأثير عالٍ');
    await expect(live).toContainText('العام المتوقع −0.1%');
    await expect(live).toContainText('الأساسي المتوقع +0.3%');
    await expect(page.getByTestId('w-island')).toHaveAccessibleName('الجزيرة الديناميكية: CPI');
    await expect(page.getByTestId('w-island')).toContainText(/16:\d{2}/);

    await expect(page.getByTestId('ring-gold')).toHaveAccessibleName('الذهب 3,724، عند 73% من المسافة بين الدعم 3,520 والمقاومة 3,800');
    await expect(page.getByTestId('ring-silver')).toHaveAccessibleName('الفضة 45.06، عند 53% من المسافة بين الدعم 41.25 والمقاومة 48.50');
    const ev = page.getByTestId('ring-event');
    await expect(ev).toHaveAccessibleName('مؤشر أسعار المستهلك CPI الساعة 16:30، يقترب موعده');
    await expect(ev).toHaveAttribute('data-near', 'true');
    await expect(page.getByText('معاينة للعرض فقط')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('العدّاد يتحرك كل ثانية بساعة الخادم', async ({ page }) => {
    await open(page, '/widgets');
    const count = page.getByTestId('w-live-count');
    await expect(count).toHaveText(/^16:[23]\d:\d{2}$/);
    const first = await count.textContent();
    await expect(count).not.toHaveText(first!, { timeout: 3000 });
    await expect(count).toHaveAttribute('dir', 'ltr');
  });

  test('السعر اللحظي يحدّث كل الودجت والحلقة دون إعادة تحميل', async ({ page, request }) => {
    await open(page, '/widgets');
    const small = page.getByTestId('w-small');
    await expect(small).toContainText('3,724');
    const arc = page.getByTestId('ring-gold-arc');
    const before = Number((await arc.getAttribute('stroke-dasharray'))!.split(' ')[0]);
    try {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3780 } });
      await expect(small).toContainText('3,780');
      await expect(small).toContainText('−0.16%');
      await expect(page.getByTestId('w-watch')).toContainText('3,780');
      await expect(page.getByTestId('w-live')).toContainText('$3,780');
      await expect(page.getByTestId('ring-gold')).toHaveAccessibleName(/^الذهب 3,780، عند 93% /);
      const after = Number((await arc.getAttribute('stroke-dasharray'))!.split(' ')[0]);
      expect(after).toBeGreaterThan(before);
    } finally {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3724 } });
    }
    await expect(small).toContainText('3,724');
  });

  test('الدخول من التنبيهات والرجوع إليها', async ({ page }) => {
    await open(page, '/alerts');
    await page.getByRole('link', { name: /الودجت وشاشة القفل والساعة/ }).click();
    await expect(page).toHaveURL(/\/widgets$/);
    await expect(page.getByRole('heading', { name: 'معيار خارج التطبيق' })).toBeVisible();
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(page.getByRole('heading', { name: 'التنبيهات', level: 1 })).toBeVisible();
  });

  test('على شاشة الجوال تلتف الأقسام دون تمرير أفقي', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/widgets');
    await expect(page.getByTestId('w-live')).toBeVisible();
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(sw).toBeLessThanOrEqual(cw);
    const box = await page.getByTestId('w-medium').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  });
});

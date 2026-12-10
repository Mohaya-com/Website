import { expect, test } from '@playwright/test';
import { expectPressed, open } from './helpers';

test.describe('تقويم الأحداث', () => {
  test('البطل والعد التنازلي بتوقيت الرياض وUTC', async ({ page }) => {
    const errors = await open(page, '/events');
    const hero = page.getByRole('region', { name: 'الحدث القادم' });
    await expect(hero.getByRole('heading', { name: 'مؤشر أسعار المستهلك CPI · نوفمبر' })).toBeVisible();
    await expect(hero.getByText('10 ديسمبر · الخميس · 16:30')).toBeVisible();
    await expect(hero.getByText('13:30 UTC')).toBeVisible();
    await expect(hero.getByRole('timer')).toHaveAttribute('aria-label', /متبقٍ 0 يوم و16 ساعة و(29|30) دقيقة/);
    await expect(hero.getByText('±1.2%')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('كل مرشحات التصفية', async ({ page }) => {
    await open(page, '/events');
    const titles = () => page.locator('article button[aria-expanded] span.block').allTextContents();
    await expectPressed(page, 'تصفية الأحداث', 'الكل');
    await expect.poll(titles).toEqual(['مؤشر أسعار المستهلك CPI · نوفمبر', 'محضر اجتماع الفيدرالي · ديسمبر', 'اجتماع الفيدرالي · قرار الفائدة', 'قرار الفيدرالي · ديسمبر']);
    const group = page.getByRole('group', { name: 'تصفية الأحداث' });
    await group.getByRole('button', { name: 'عالي التأثير' }).click();
    await expectPressed(page, 'تصفية الأحداث', 'عالي التأثير');
    await expect.poll(titles).toEqual(['مؤشر أسعار المستهلك CPI · نوفمبر', 'اجتماع الفيدرالي · قرار الفائدة', 'قرار الفيدرالي · ديسمبر']);
    await group.getByRole('button', { name: 'الفيدرالي' }).click();
    await expect.poll(titles).toEqual(['محضر اجتماع الفيدرالي · ديسمبر', 'اجتماع الفيدرالي · قرار الفائدة', 'قرار الفيدرالي · ديسمبر']);
    await group.getByRole('button', { name: 'التضخم' }).click();
    await expect.poll(titles).toEqual(['مؤشر أسعار المستهلك CPI · نوفمبر']);
    await expect(page.getByRole('heading', { name: 'صدرت مؤخراً' })).toHaveCount(0);
  });

  test('توسيع البطاقات وطيّها والسيناريوهات', async ({ page }) => {
    await open(page, '/events');
    const cpi = page.getByRole('button', { name: /مؤشر أسعار المستهلك CPI · نوفمبر.*الخميس/ });
    await expect(cpi).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('الأساسي · القراءة السابقة')).toBeVisible();
    await expect(page.getByRole('img', { name: 'ضاغط على الذهب · قوة الأثر 3 من 3' })).toBeVisible();
    await cpi.click();
    await expect(cpi).toHaveAttribute('aria-expanded', 'false');
    const past = page.getByRole('button', { name: /قرار الفيدرالي · ديسمبر/ });
    await past.click();
    await expect(past).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('رفع إلى 4.00–4.25%')).toBeVisible();
    await expect(page.getByText('−1.6% خلال دقائق')).toBeVisible();
    // لوحة المفاتيح
    const fomc = page.getByRole('button', { name: /اجتماع الفيدرالي · قرار الفائدة/ });
    await fomc.focus();
    await page.keyboard.press('Enter');
    await expect(fomc).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText('رفعتان في 2027')).toBeVisible();
  });

  test('التذكير يُحفظ ويُلغى', async ({ page, context }) => {
    await context.grantPermissions(['notifications']);
    await open(page, '/events');
    const btn = page.getByRole('button', { name: 'ذكّرني قبل الحدث بساعة' });
    await expect(btn).toHaveAttribute('aria-pressed', 'false');
    await btn.click();
    const on = page.getByRole('button', { name: 'سنذكّرك قبل الحدث بساعة' });
    await expect(on).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.getByRole('button', { name: 'سنذكّرك قبل الحدث بساعة' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'سنذكّرك قبل الحدث بساعة' }).click();
    await expect(page.getByRole('button', { name: 'ذكّرني قبل الحدث بساعة' })).toHaveAttribute('aria-pressed', 'false');
  });

  test('الروابط: رادار المفاجأة والرجوع', async ({ page }) => {
    await open(page, '/events');
    await expect(page.getByRole('navigation', { name: 'التنقل الرئيسي' }).getByRole('link', { name: 'الفرص' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('link', { name: /رادار المفاجأة/ }).click();
    await expect(page).toHaveURL(/\/opportunities$/);
    await open(page, '/events');
    await page.getByRole('link', { name: 'رجوع' }).click();
    await expect(page).toHaveURL(/\/opportunities$/);
  });
});

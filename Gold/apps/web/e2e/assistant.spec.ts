import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const sugg = (page: Page) => page.getByRole('group', { name: 'أسئلة مقترحة' }).getByRole('button');
const ai = (page: Page) => page.getByTestId('msg-ai');
const user = (page: Page) => page.getByTestId('msg-user');

test.describe('اسأل معيار', () => {
  test('العرض الافتراضي: الترحيب والإخلاء والأسئلة المقترحة', async ({ page }) => {
    const errors = await open(page, '/assistant');
    await expect(page.getByRole('heading', { name: 'اسأل معيار', level: 1 })).toBeVisible();
    const log = page.getByRole('log', { name: 'المحادثة' });
    await expect(log).toContainText('مرحباً، أنا مساعد معيار.');
    await expect(log).toContainText('إجاباتي معلومات تحليلية، وليست توصية استثمارية.');
    await expect(sugg(page)).toHaveText(['لماذا نزل الذهب اليوم؟', 'ماذا يعني رفع الفائدة لمحفظتي؟', 'متى اجتماع الفيدرالي القادم؟', 'ما الذي يحرّك الأسهم السعودية الآن؟']);
    await expect(page.getByLabel('اكتب سؤالك')).toHaveAttribute('placeholder', 'اكتب سؤالك عن السوق...');
    expect(errors).toEqual([]);
  });

  test('كل سؤال مقترح يعطي إجابة بالأرقام والمصادر ورابطاً، ثم يختفي من المقترحات', async ({ page }) => {
    await open(page, '/assistant');
    const cases: [string, RegExp, string[], string][] = [
      ['لماذا نزل الذهب اليوم؟', /رفع الفيدرالي أمس الفائدة ربع نقطة إلى 4\.00–4\.25%/, ['عينة توضيحية'], 'عرض الرسم البياني'],
      ['ماذا يعني رفع الفائدة لمحفظتي؟', /^المعادن الثمينة نحو \d+% من محفظتك/, ['محفظتك', 'نموذج معيار'], 'افتح محاكي «ماذا لو»'],
      ['متى اجتماع الفيدرالي القادم؟', /^يومي 26 و27 يناير 2027، ويُعلن القرار مساء 27 يناير الساعة 22:00 بتوقيت الرياض/, ['عينة توضيحية'], 'تقويم الأحداث'],
      ['ما الذي يحرّك الأسهم السعودية الآن؟', /أغلق تاسي عند 10,190 نقطة في 9 ديسمبر\.$/, ['عينة توضيحية'], 'عرض الأسهم'],
    ];
    for (const [i, [q, text, sources, action]] of cases.entries()) {
      await page.getByRole('group', { name: 'أسئلة مقترحة' }).getByRole('button', { name: q }).click();
      await expect(user(page).nth(i)).toHaveText(q);
      const a = ai(page).nth(i);
      await expect(a.locator('div').first()).toHaveText(text);
      await expect(a.getByRole('list', { name: 'المصادر' }).getByRole('listitem')).toHaveText(sources);
      await expect(a.getByRole('link', { name: action })).toBeVisible();
      await expect(page.getByRole('group', { name: 'أسئلة مقترحة' }).getByRole('button', { name: q })).toHaveCount(0);
    }
    await expect(page.getByRole('group', { name: 'أسئلة مقترحة' })).toHaveCount(0);
  });

  test('الكتابة والإرسال بالزر وبـ Enter، والسؤال خارج النطاق', async ({ page }) => {
    await open(page, '/assistant');
    const input = page.getByLabel('اكتب سؤالك');
    await page.getByRole('button', { name: 'إرسال' }).click();
    await expect(user(page)).toHaveCount(0);
    await input.fill('ليش الذهب نازل؟');
    await page.getByRole('button', { name: 'إرسال' }).click();
    await expect(input).toHaveValue('');
    await expect(ai(page).first()).toContainText('تراجع الذهب من نحو 3,786');
    await input.fill('كم سعر البيتكوين؟');
    await input.press('Enter');
    await expect(ai(page).nth(1)).toContainText('أجيب حالياً عن أسئلة محددة من البيانات الحية ومصادرها');
    await expect(ai(page).nth(1).getByRole('list', { name: 'المصادر' })).toHaveCount(0);
    await expect(ai(page).nth(1).getByRole('link')).toHaveCount(0);
  });

  test('رابط الإجابة ينقل للشاشة، والمحادثة تبقى، وزر محادثة جديدة يمسحها', async ({ page }) => {
    await open(page, '/assistant');
    await page.getByRole('button', { name: 'متى اجتماع الفيدرالي القادم؟' }).click();
    await ai(page).first().getByRole('link', { name: 'تقويم الأحداث' }).click();
    await expect(page).toHaveURL(/\/events$/);
    await page.getByRole('navigation', { name: 'التنقل الرئيسي' }).getByRole('link', { name: 'اسأل معيار' }).click();
    await expect(user(page)).toHaveText(['متى اجتماع الفيدرالي القادم؟']);
    await expect(sugg(page)).toHaveCount(3);
    await page.getByRole('button', { name: 'محادثة جديدة' }).click();
    await expect(user(page)).toHaveCount(0);
    await expect(ai(page)).toHaveCount(0);
    await expect(sugg(page)).toHaveCount(4);
  });
});

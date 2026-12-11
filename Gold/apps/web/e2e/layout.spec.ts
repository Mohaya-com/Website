/**
 * تخطيط الواجهة على مقاسات مختلفة: الجوال، والأجهزة القابلة للطي واللوحية، والحاسوب.
 * يتأكد أن الواجهة تملأ الشاشة، وأن التنقل يتبدل بين الشريط السفلي والقائمة الجانبية،
 * وأن الرسوم تتبع عرض المساحة المتاحة دون أن تخرج تسمياتها عنها.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { open } from './helpers';

const nav = (page: Page) => page.getByRole('navigation', { name: 'التنقل الرئيسي' });
const sidebar = (page: Page) => page.getByTestId('sidebar');
const bottomNav = (page: Page) => page.getByTestId('bottom-nav');

async function box(l: Locator) {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b!;
}

/** لا يتجاوز أي عنصر حدود الإطار أفقياً (لا قصّ ولا تمرير جانبي). */
async function expectNoSideOverflow(page: Page) {
  const over = await page.evaluate(() => {
    const f = document.querySelector('[data-testid=frame]')!.getBoundingClientRect();
    const bad: string[] = [];
    for (const el of document.querySelectorAll('[data-testid=frame] *')) {
      // عناصر داخل حاوية بتمرير أفقي مقصود (شرائح الاقتراحات) أو مقصوصة للزينة لا تُحسب
      if (el.closest('.overflow-x-auto, .overflow-hidden') && el.closest('.overflow-x-auto, .overflow-hidden') !== el) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > f.right + 1 || r.left < f.left - 1)) bad.push(`${el.tagName.toLowerCase()} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return bad.slice(0, 5);
  });
  expect(over).toEqual([]);
}

/** تسمية الحدث على الرسم تبقى داخل حدوده في كل فترة زمنية تظهر فيها. */
async function expectEventLabelInside(page: Page) {
  let seen = 0;
  for (const tf of ['يوم', 'أسبوع', 'شهر']) {
    await page.getByRole('group', { name: 'الفترة الزمنية' }).getByRole('button', { name: tf, exact: true }).click();
    const ev = page.getByTestId('chart-event');
    if (!(await ev.count())) continue;
    seen++;
    const e = await box(ev);
    const c = await box(ev.locator('..'));
    expect(e.x, `${tf}: بداية التسمية`).toBeGreaterThanOrEqual(c.x - 0.5);
    expect(e.x + e.width, `${tf}: نهاية التسمية`).toBeLessThanOrEqual(c.x + c.width + 0.5);
  }
  expect(seen, 'تظهر تسمية حدث واحدة على الأقل في بيانات العينة').toBeGreaterThan(0);
}

test.describe('الجوال (390)', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('شريط التنقل السفلي ظاهر والقائمة الجانبية مخفية، والإطار يملأ الشاشة', async ({ page }) => {
    const errors = await open(page, '/');
    await expect(page.getByRole('heading', { level: 1, name: 'معيار' })).toBeVisible();
    await expect(bottomNav(page)).toBeVisible();
    await expect(sidebar(page)).toBeHidden();
    await expect(nav(page)).toHaveCount(1);
    const f = await box(page.getByTestId('frame'));
    expect(Math.round(f.width)).toBe(390);
    expect(Math.round(f.height)).toBe(844);
    await expectEventLabelInside(page);
    await expectNoSideOverflow(page);
    expect(errors).toEqual([]);
  });

  test('تفاصيل السهم لوحة سفلية بعرض الشاشة', async ({ page }) => {
    await open(page, '/stocks');
    await page.getByTestId('stock-list').getByRole('button').first().click();
    const dlg = page.getByRole('dialog');
    // ننتظر انتهاء حركة الانزلاق من الأسفل
    await expect.poll(async () => Math.round((await box(dlg)).y + (await box(dlg)).height)).toBe(844);
    expect(Math.round((await box(dlg)).width)).toBe(390);
  });
});

test.describe('جهاز قابل للطي أو لوحي (670، لمس)', () => {
  test.use({ viewport: { width: 670, height: 900 }, isMobile: true, hasTouch: true });

  test('الواجهة تملأ الشاشة بدل إطار هاتف في وسطها', async ({ page }) => {
    await open(page, '/');
    const f = await box(page.getByTestId('frame'));
    expect(Math.round(f.width)).toBe(670);
    expect(Math.round(f.height)).toBe(900);
    await expect(bottomNav(page)).toBeVisible();
    await expect(sidebar(page)).toBeHidden();
    await expectEventLabelInside(page);
  });

  test('رسم مسار السهم يتمدد مع العرض وتسمياته داخله', async ({ page }) => {
    await open(page, '/stocks');
    await page.getByTestId('stock-list').getByRole('button').first().click();
    const dlg = page.getByRole('dialog');
    const chart = dlg.getByRole('img', { name: /المسار المتوقع للسهم/ });
    const c = await box(chart);
    expect(c.width).toBeGreaterThan(400);
    const wrap = await box(chart.locator('..'));
    const entry = await box(dlg.getByText('الدخول', { exact: true }).first());
    expect(entry.x + entry.width).toBeLessThanOrEqual(wrap.x + wrap.width + 0.5);
  });
});

test.describe('الحاسوب (1440)', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('القائمة الجانبية بدل الشريط السفلي، ومحتوى الصفحة في الوسط بعرض محدود', async ({ page }) => {
    const errors = await open(page, '/');
    await expect(page.getByRole('heading', { level: 1, name: 'الأسعار' })).toBeVisible();
    await expect(sidebar(page)).toBeVisible();
    await expect(bottomNav(page)).toBeHidden();
    await expect(nav(page)).toHaveCount(1);
    const f = await box(page.getByTestId('frame'));
    expect(Math.round(f.width)).toBe(1440);
    // القائمة على اليمين (الاتجاه من اليمين لليسار)
    const s = await box(sidebar(page));
    expect(Math.round(s.x + s.width)).toBe(1440);
    // المحتوى لا يمتد بلا حد على الشاشات العريضة
    const main = await box(page.locator('main'));
    expect(main.width).toBeLessThanOrEqual(1440 - s.width);
    await expectEventLabelInside(page);
    await expectNoSideOverflow(page);
    expect(errors).toEqual([]);
  });

  test('التنقل من القائمة الجانبية، وتمييز الأدوات فيها', async ({ page }) => {
    await open(page, '/');
    await nav(page).getByRole('link', { name: 'الأسهم' }).click();
    await expect(page).toHaveURL(/\/stocks$/);
    await expect(nav(page).getByRole('link', { name: 'الأسهم' })).toHaveAttribute('aria-current', 'page');
    const tools = page.getByRole('navigation', { name: 'أدوات' });
    await tools.getByRole('link', { name: 'التنبؤ والإشارة' }).click();
    await expect(page).toHaveURL(/\/forecast$/);
    await expect(tools.getByRole('link', { name: 'التنبؤ والإشارة' })).toHaveAttribute('aria-current', 'page');
    await expect(nav(page).locator('[aria-current=page]')).toHaveCount(0);
  });

  test('تفاصيل السهم نافذة في وسط الشاشة', async ({ page }) => {
    await open(page, '/stocks');
    await page.getByTestId('stock-list').getByRole('button').first().click();
    const dlg = page.getByRole('dialog');
    const center = async () => {
      const d = await box(dlg);
      return [Math.round(d.x + d.width / 2), Math.round(d.y + d.height / 2)];
    };
    await expect.poll(center).toEqual([720, 450]);
    expect((await box(dlg)).width).toBeLessThanOrEqual(640);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('عمودان في الشاشات العريضة: بطاقة السعر بجانب أسعار الأعيرة', async ({ page }) => {
    await open(page, '/');
    const price = await box(page.getByRole('group', { name: 'المعدن' }));
    const karats = await box(page.getByRole('group', { name: 'العملة' }));
    // في الاتجاه من اليمين لليسار: العمود الأول يميناً والثاني يساراً
    expect(karats.x + karats.width).toBeLessThan(price.x);
  });

  test('كل الشاشات بلا تجاوز أفقي ولا أخطاء', async ({ page }) => {
    for (const path of ['/stocks', '/opportunities', '/portfolio', '/assistant', '/forecast', '/events', '/alerts', '/track-record']) {
      const errors = await open(page, path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectNoSideOverflow(page);
      expect(errors, path).toEqual([]);
    }
  });

  test('إمكانية الوصول على الحاسوب: القائمة الجانبية والنافذة الوسطى', async ({ page }) => {
    const audit = async (label: string) => {
      await page.waitForTimeout(400);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const lines = r.violations.map((v) => `[${label}] ${v.id}: ${v.help} → ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join(', ')}`);
      expect(lines, lines.join('\n')).toEqual([]);
    };
    await open(page, '/');
    await audit('desktop-main');
    await open(page, '/stocks');
    await page.getByTestId('stock-list').getByRole('button').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await audit('desktop-stock-dialog');
  });

  test('رسم التنبؤ يملأ بطاقته', async ({ page }) => {
    await open(page, '/forecast');
    const svg = page.getByRole('img', { name: /الرسم البياني للتنبؤ/ });
    const s = await box(svg);
    const wrap = await box(svg.locator('..'));
    expect(s.width).toBeGreaterThan(wrap.width * 0.8);
    const med = await box(page.getByTestId('med-label'));
    expect(med.x + med.width).toBeLessThanOrEqual(wrap.x + wrap.width + 0.5);
  });
});

test.describe('حاسوب صغير (1024)', () => {
  test.use({ viewport: { width: 1024, height: 700 } });

  test('القائمة الجانبية ظاهرة والمحتوى عمود واحد', async ({ page }) => {
    await open(page, '/');
    await expect(sidebar(page)).toBeVisible();
    await expect(bottomNav(page)).toBeHidden();
    const price = await box(page.getByRole('group', { name: 'المعدن' }));
    const karats = await box(page.getByRole('group', { name: 'العملة' }));
    expect(karats.y).toBeGreaterThan(price.y + price.height);
    await expectNoSideOverflow(page);
  });
});

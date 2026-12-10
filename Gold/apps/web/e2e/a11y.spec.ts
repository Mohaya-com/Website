/**
 * فحص إمكانية الوصول الآلي (axe-core، معايير WCAG 2.1 A وAA) لكل الشاشات وحالاتها المهمة:
 * اللوحات المنبثقة والنماذج والقوائم الموسّعة. أي مخالفة تُفشل الاختبار مع وصفها والعناصر المعنية.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8799}`;

async function audit(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const lines = r.violations.map(
    (v) => `[${label}] ${v.id} (${v.impact}): ${v.help}\n` + v.nodes.slice(0, 6).map((n) => `    ${n.target.join(' ')} → ${n.failureSummary?.split('\n').slice(1, 3).join(' | ')}`).join('\n'),
  );
  expect(lines, lines.join('\n')).toEqual([]);
}

const ready = async (page: Page, path: string, heading: string | RegExp) => {
  const errors = await open(page, path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  // ننتظر انتهاء الحركات الافتتاحية كي تُقاس الألوان النهائية
  await page.waitForTimeout(400);
  return errors;
};

test.describe('إمكانية الوصول', () => {
  test('الرئيسية: الذهب والفضة', async ({ page }) => {
    await ready(page, '/', 'معيار');
    await audit(page, 'main-gold');
    await page.getByRole('group', { name: 'المعدن' }).getByRole('button', { name: 'فضة' }).click();
    await audit(page, 'main-silver');
  });

  test('الأحداث: القائمة والبطاقة الموسّعة', async ({ page }) => {
    await ready(page, '/events', 'تقويم الأحداث');
    await audit(page, 'events');
    const expand = page.getByRole('button', { expanded: false }).first();
    await expand.click();
    await audit(page, 'events-expanded');
  });

  test('التنبؤ', async ({ page }) => {
    await ready(page, '/forecast', 'التنبؤ والإشارة');
    await audit(page, 'forecast');
  });

  test('التنبيهات: مع تنبيه سعري وإشعارات ورسالة خطأ', async ({ page, request }) => {
    const device = 'e2e-a11y-alerts-0001';
    await page.addInitScript((d) => localStorage.setItem('meyar.device', d), device);
    await request.post(`${API}/api/dev/notify`, { data: { device, kind: 'price', title: 'الذهب فوق $3,730', body: 'تحقق تنبيهك: السعر الآن $3,731', url: '/alerts' } });
    await ready(page, '/alerts', 'التنبيهات');
    await page.getByLabel('السعر المستهدف · دولار للأونصة').fill('3800');
    await page.getByRole('button', { name: 'إضافة' }).click();
    await expect(page.getByRole('list', { name: 'تنبيهات الأسعار' }).getByRole('listitem')).toHaveCount(1);
    await page.getByLabel('السعر المستهدف · دولار للأونصة').fill('1');
    await page.getByRole('button', { name: 'إضافة' }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await audit(page, 'alerts');
  });

  test('الأسهم: القائمة والشرح ولوحة التفاصيل', async ({ page }) => {
    await ready(page, '/stocks', 'الأسهم');
    await audit(page, 'stocks');
    await page.getByRole('button', { name: /كيف نرتّب/ }).click();
    await audit(page, 'stocks-how');
    await page.getByRole('button', { name: /كيف نرتّب/ }).click();
    await page.getByTestId('stock-list').getByRole('button').first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(400);
    await audit(page, 'stocks-sheet');
  });

  test('الفرص', async ({ page }) => {
    await ready(page, '/opportunities', 'الفرص');
    await audit(page, 'opportunities');
  });

  test('المحفظة: الحقيقية الفارغة، التجريبية، ونافذة الإضافة', async ({ page }) => {
    await ready(page, '/portfolio', 'المحفظة');
    await audit(page, 'portfolio-real');
    await page.getByRole('button', { name: 'إضافة مقتنى' }).first().click();
    await expect(page.getByRole('dialog', { name: 'إضافة مقتنى' })).toBeVisible();
    await page.waitForTimeout(400);
    await audit(page, 'portfolio-add');
    await page.keyboard.press('Escape');
    await page.goto('/portfolio?view=paper');
    await expect(page.getByRole('heading', { level: 1, name: 'المحفظة' })).toBeVisible();
    await expect(page.getByText(/رأس مال افتراضي/)).toBeVisible();
    await page.waitForTimeout(400);
    await audit(page, 'portfolio-paper');
  });

  test('اسأل معيار: قبل السؤال وبعد الإجابة', async ({ page }) => {
    await ready(page, '/assistant', /اسأل معيار/);
    await audit(page, 'assistant');
    await page.getByRole('group', { name: 'أسئلة مقترحة' }).getByRole('button').first().click();
    await expect(page.getByTestId('msg-ai').first()).toBeVisible();
    await audit(page, 'assistant-answer');
  });

  test('سجل الأداء', async ({ page }) => {
    await ready(page, '/track-record', 'سجل الأداء');
    await audit(page, 'track-record');
  });

  test('الودجت والصفحة غير الموجودة', async ({ page }) => {
    await open(page, '/widgets');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(400);
    await audit(page, 'widgets');
    await open(page, '/no-such-page');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await audit(page, '404');
  });
});

const SCREENS: [string, string][] = [
  ['/', 'معيار'],
  ['/events', 'تقويم الأحداث'],
  ['/forecast', 'التنبؤ والإشارة'],
  ['/alerts', 'التنبيهات'],
  ['/stocks', 'الأسهم'],
  ['/opportunities', 'الفرص'],
  ['/portfolio', 'المحفظة'],
  ['/assistant', 'اسأل معيار'],
  ['/track-record', 'سجل الأداء'],
];

interface Focused {
  desc: string;
  outline: boolean;
  visible: boolean;
  hidden: boolean;
  nav: boolean;
}

const focusedInfo = (page: Page) =>
  page.evaluate((): Focused | null => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      desc: `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`,
      outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2,
      visible: r.width > 0 && r.height > 0,
      hidden: !!el.closest('[aria-hidden="true"], [inert]'),
      nav: !!el.closest('nav'),
    };
  });

test.describe('لوحة المفاتيح', () => {
  for (const [path, title] of SCREENS) {
    test(`التنقل بـ Tab في ${title}: تركيز ظاهر دون عناصر مخفية أو مصيدة`, async ({ page }) => {
      await ready(page, path, title);
      const seen: Focused[] = [];
      for (let i = 0; i < 90; i++) {
        await page.keyboard.press('Tab');
        const f = await focusedInfo(page);
        if (!f) continue;
        seen.push(f);
        if (f.nav) break;
      }
      const bad = seen.filter((f) => !f.outline || !f.visible || f.hidden).map((f) => f.desc);
      expect(bad, `عناصر بلا تركيز ظاهر: ${bad.join(' | ')}`).toEqual([]);
      // الوصول إلى الشريط السفلي يعني أنه لا توجد مصيدة تركيز في المحتوى
      expect(seen.some((f) => f.nav)).toBe(true);
    });
  }

  test('لوحة تفاصيل السهم تحبس التركيز، وEscape يغلقها ويعيده إلى البطاقة', async ({ page }) => {
    await ready(page, '/stocks', 'الأسهم');
    const card = page.getByTestId('stock-list').getByRole('button').first();
    await card.focus();
    await page.keyboard.press('Enter');
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await dlg.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await dlg.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(card).toBeFocused();
  });

  test('نافذة إضافة مقتنى تحبس التركيز، وEscape يغلقها ويعيده إلى الزر', async ({ page }) => {
    await ready(page, '/portfolio', 'المحفظة');
    const add = page.getByRole('button', { name: 'إضافة مقتنى' }).first();
    await add.focus();
    await page.keyboard.press('Enter');
    const dlg = page.getByRole('dialog', { name: 'إضافة مقتنى' });
    await expect(dlg).toBeVisible();
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      expect(await dlg.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(add).toBeFocused();
  });
});

test.describe('إعادة التدفق على شاشة 320 بكسل', () => {
  test.use({ viewport: { width: 320, height: 640 } });
  for (const [path, title] of SCREENS) {
    test(`${title}: لا تمرير أفقي ولا محتوى خارج الشاشة`, async ({ page }) => {
      await ready(page, path, title);
      const out = await page.evaluate(() => {
        const w = window.innerWidth;
        const res: string[] = [];
        if (document.documentElement.scrollWidth > w + 1) res.push(`الصفحة ${document.documentElement.scrollWidth}px`);
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('main *, header *'))) {
          // الحاويات المصممة للتمرير الأفقي (الأسئلة المقترحة) مستثناة، وكذلك نصوص قارئ الشاشة
          if (el.closest('.overflow-x-auto, .sr-only, svg')) continue;
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          if (r.right > w + 1 || r.left < -1) res.push(`${el.tagName.toLowerCase()}.${el.className.toString().slice(0, 50)} [${Math.round(r.left)}, ${Math.round(r.right)}]`);
        }
        return res.slice(0, 8);
      });
      expect(out, out.join('\n')).toEqual([]);
    });
  }
});

/** نمط الأرقام التي تنقلب في سياق عربي دون غلاف LTR: إشارة، نسبة، دولار، أو نطاق. */
const RISKY = String.raw`[+−]\s?\d|(?:^|[^\p{L}\d])-\d|\d\s?[–-]\s?\d|\d\s?[%×]|\$\s?\d`;

test.describe('اتجاه الأرقام', () => {
  for (const [path, title] of [...SCREENS, ['/portfolio?view=paper', 'المحفظة'] as [string, string]]) {
    test(`${path}: كل رقم بإشارة أو نسبة أو نطاق داخل نص عربي معروض باتجاه LTR`, async ({ page }) => {
      await ready(page, path, title);
      const bad = await page.evaluate((src) => {
        const re = new RegExp(src, 'u');
        const out: string[] = [];
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const t = n.textContent?.trim() ?? '';
          const el = n.parentElement;
          if (!t || !el || !re.test(t) || el.closest('.sr-only')) continue;
          if (getComputedStyle(el).direction !== 'ltr') out.push(t.slice(0, 80));
        }
        return out;
      }, RISKY);
      expect(bad).toEqual([]);
    });
  }
});

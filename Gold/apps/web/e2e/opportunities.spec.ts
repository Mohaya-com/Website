import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8799}`;
const radarGroup = (page: Page) => page.getByRole('group', { name: 'نتيجة افتراضية' });
const reactions = (page: Page) => page.getByRole('list', { name: 'رد الفعل المتوقع' }).getByRole('listitem');
const zones = (page: Page) => page.getByRole('list', { name: 'مستويات الدعم والمقاومة للذهب' });

async function expectRadarPressed(page: Page, label: string) {
  for (const b of await radarGroup(page).getByRole('button').all()) {
    const name = (await b.getAttribute('aria-label'))!;
    await expect(b).toHaveAttribute('aria-pressed', name.startsWith(label + ' ') ? 'true' : 'false');
  }
}

test.describe('الفرص', () => {
  test('العرض الافتراضي: حالة السوق والرادار والأقسام', async ({ page }) => {
    const errors = await open(page, '/opportunities');
    await expect(page.getByRole('heading', { name: 'الفرص', level: 1 })).toBeVisible();
    await expect(page.locator('header')).toContainText('عينة توضيحية');
    await expect(page.getByTestId('regime')).toContainText('حالة سوق الذهب: تذبذب بعد صدمة الفائدة');
    await expect(page.getByTestId('radar')).toContainText('CPI · اليوم 16:30');
    await expect(page.getByRole('heading', { name: 'ماذا لو جاء التضخم الأساسي الشهري...' })).toBeVisible();
    await expectRadarPressed(page, '0.4%');
    await expect(page.getByTestId('radar-headline')).toHaveText('أعلى من المتوقع بـ 0.1: ضغط على الذهب والفضة ودعم للبنوك السعودية والدولار');
    await expect(reactions(page)).toHaveCount(4);
    for (const h of ['الحركة التي يسعّرها السوق', 'مناطق الدخول · الذهب', 'حساسية الأسهم للعوامل الكبرى', 'معنويات سوق الذهب']) {
      await expect(page.getByRole('heading', { name: h, level: 2 })).toBeVisible();
    }
    await expect(page.getByText('تحليل آلي لأغراض المعلومات', { exact: true })).toBeVisible();
    await expect(page.locator('main')).toContainText('وليست توصية بالبيع أو الشراء');
    expect(errors).toEqual([]);
  });

  test('كل أزرار الرادار تغيّر العنوان وردود الفعل، وتعمل بلوحة المفاتيح', async ({ page }) => {
    await open(page, '/opportunities');
    const g = radarGroup(page);
    await expect(g).toHaveAttribute('dir', 'ltr');
    const cases: [string, string, string[]][] = [
      ['0.1% أقل', 'أقل من المتوقع بـ 0.2: دعم للذهب والفضة', ['الذهب +1.2%', 'الفضة +2.2%', 'البنوك السعودية −0.8%', 'الدولار −0.6%']],
      ['0.2% أقل', 'أقل من المتوقع بـ 0.1: دعم للذهب والفضة', ['الذهب +0.6%', 'الفضة +1.1%', 'البنوك السعودية −0.4%', 'الدولار −0.3%']],
      ['0.3% المتوقع', 'مطابق للتوقعات: حركة محدودة غالباً', ['الذهب ≈ 0%', 'الفضة ≈ 0%', 'البنوك السعودية ≈ 0%', 'الدولار ≈ 0%']],
      ['0.5% أعلى', 'أعلى من المتوقع بـ 0.2: ضغط على الذهب والفضة ودعم للبنوك السعودية والدولار', ['الذهب −1.2%', 'الفضة −2.2%', 'البنوك السعودية +0.8%', 'الدولار +0.6%']],
      ['0.4% أعلى', 'أعلى من المتوقع بـ 0.1: ضغط على الذهب والفضة ودعم للبنوك السعودية والدولار', ['الذهب −0.6%', 'الفضة −1.1%', 'البنوك السعودية +0.4%', 'الدولار +0.3%']],
    ];
    for (const [name, head, rows] of cases) {
      await g.getByRole('button', { name, exact: true }).click();
      await expectRadarPressed(page, name.split(' ')[0]!);
      await expect(page.getByTestId('radar-headline')).toHaveText(head);
      for (const [i, r] of rows.entries()) await expect(reactions(page).nth(i)).toHaveAttribute('aria-label', r);
    }
    // لوحة المفاتيح
    await g.getByRole('button', { name: '0.3% المتوقع', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expectRadarPressed(page, '0.3%');
    await g.getByRole('button', { name: '0.1% أقل', exact: true }).focus();
    await page.keyboard.press('Space');
    await expectRadarPressed(page, '0.1%');
  });

  test('الحركة المسعّرة لأقرب 3 أحداث حول السعر الحالي', async ({ page }) => {
    await open(page, '/opportunities');
    const items = page.getByRole('list', { name: 'الحركة المسعّرة حول الأحداث' }).getByRole('listitem');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveAttribute('aria-label', 'مؤشر أسعار المستهلك CPI · نوفمبر، اليوم · 16:30: ±1.2% · أعلى من المعتاد');
    await expect(items.nth(1)).toHaveAttribute('aria-label', 'محضر اجتماع الفيدرالي · ديسمبر، 30 ديسمبر · 22:00: ±0.6% · معتاد');
    await expect(items.nth(2)).toHaveAttribute('aria-label', 'اجتماع الفيدرالي · قرار الفائدة، 27 يناير · 22:00: ±1.9% · أعلى من المعتاد');
    await expect(items.nth(0)).toContainText('3,679');
    await expect(items.nth(0)).toContainText('3,724');
    await expect(items.nth(0)).toContainText('3,769');
  });

  test('جرس مناطق الدخول ينشئ تنبيهاً في شاشة التنبيهات ويلغيه', async ({ page }) => {
    await open(page, '/opportunities');
    await expect(zones(page).getByRole('listitem')).toHaveCount(6);
    await expect(page.getByTestId('zone-now')).toContainText('بعد قرار الفيدرالي');
    const bells = zones(page).getByRole('button');
    await expect(bells).toHaveCount(5);
    for (const b of await bells.all()) await expect(b).toHaveAttribute('aria-pressed', 'false');
    await expect(zones(page).getByRole('img', { name: /^قوة المستوى [123] من 3$/ })).toHaveCount(5);

    const res = page.getByRole('button', { name: 'تنبيه عند 3,840' });
    const sup = page.getByRole('button', { name: 'تنبيه عند 3,520' });
    await res.click();
    await expect(res).toHaveAttribute('aria-pressed', 'true');
    await sup.press('Enter');
    await expect(sup).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.getByRole('button', { name: 'تنبيه عند 3,840' })).toHaveAttribute('aria-pressed', 'true');

    await page.goto('/alerts');
    const rows = page.getByRole('list', { name: 'تنبيهات الأسعار' }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole('list', { name: 'تنبيهات الأسعار' })).toContainText('الذهب فوق $3,840');
    await expect(page.getByRole('list', { name: 'تنبيهات الأسعار' })).toContainText('الذهب تحت $3,520');

    await page.goto('/opportunities');
    await page.getByRole('button', { name: 'تنبيه عند 3,840' }).click();
    await expect(page.getByRole('button', { name: 'تنبيه عند 3,840' })).toHaveAttribute('aria-pressed', 'false');
    await page.goto('/alerts');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('الذهب تحت $3,520');
  });

  test('السعر الحي يحدّث صف السعر الآن ومسافات المستويات دون إعادة تحميل', async ({ page, request }) => {
    await open(page, '/opportunities');
    const now = page.getByTestId('zone-now');
    await expect(now).toContainText('3,724');
    const first = page.getByTestId('zone-resistance-3840');
    await expect(first).toContainText('+3.1%');
    try {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3760 } });
      await expect(now).toContainText('3,760');
      await expect(first).toContainText('+2.1%');
      await expect(page.getByRole('list', { name: 'الحركة المسعّرة حول الأحداث' }).getByRole('listitem').first()).toContainText('3,760');
    } finally {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3724 } });
    }
    await expect(now).toContainText('3,724');
  });

  test('جدول الحساسية بلا عمود للذهب، والمعنويات، ورابط التقويم', async ({ page }) => {
    await open(page, '/opportunities');
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveText(['السهم', 'النفط', 'الفائدة', 'الدولار']);
    await expect(table).not.toContainText('الذهب');
    await expect(table.getByRole('rowheader')).toHaveText(['الراجحي', 'الأهلي', 'أرامكو', 'سابك', 'أكوا باور', 'جي بي مورغان']);
    for (const c of await table.getByRole('cell').all()) await expect(c).toHaveText(/^(−?\d\.\d{2}|—)$/);
    await expect(page.getByText('آخر 90 يوماً')).toBeVisible();

    const s = page.getByTestId('sentiment');
    await expect(s).toContainText('محايدة تميل للإيجابية');
    await expect(s.getByRole('img', { name: 'مؤشر المعنويات: محايدة تميل للإيجابية' })).toBeVisible();
    await expect(s.getByRole('listitem')).toHaveCount(3);
    await expect(s.getByRole('listitem').nth(0)).toContainText('مشتريات البنوك المركزية');
    await expect(s.getByRole('listitem').nth(2)).toContainText('مراكز المضاربين');

    await page.getByRole('link', { name: 'التقويم الكامل للأحداث' }).click();
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole('heading', { name: 'تقويم الأحداث', level: 1 })).toBeVisible();
  });
});

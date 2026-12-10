import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? 8799}`;

const modeGroup = (page: Page) => page.getByRole('group', { name: 'نوع المحفظة' });
const holdings = (page: Page) => page.getByRole('list', { name: 'المقتنيات' }).getByRole('listitem');
const simTotal = (page: Page) => page.getByTestId('sim-total');

async function pressed(page: Page, group: string, name: string) {
  const g = page.getByRole('group', { name: group, exact: true });
  for (const b of await g.getByRole('button').all()) {
    const label = (await b.textContent())!.trim();
    await expect(b).toHaveAttribute('aria-pressed', label === name ? 'true' : 'false');
  }
}

test.describe('المحفظة', () => {
  test('العرض الافتراضي: الحقيقية، الإجمالي والتوزيع والتعرّض والمقتنيات', async ({ page }) => {
    const errors = await open(page, '/portfolio');
    await expect(page.getByRole('heading', { name: 'المحفظة', level: 1 })).toBeVisible();
    await pressed(page, 'نوع المحفظة', 'حقيقية');
    const total = page.getByTestId('total');
    await expect(total).toContainText('القيمة الإجمالية');
    await expect(total).toContainText(/اليوم [+−][\d,]+/);
    await expect(total).toContainText(/منذ الشراء [+−][\d,]+ \([+−][\d.]+%\)/);
    await expect(page.getByRole('img', { name: /^توزيع المحفظة: ذهب [\d.]+%، فضة [\d.]+%، أسهم [\d.]+%، نقد [\d.]+%$/ })).toBeVisible();
    const exp = page.getByTestId('exposure');
    await expect(exp).toContainText('تعرّض محفظتك لبيانات التضخم اليوم');
    await expect(exp).toContainText('16:30');
    await expect(exp).toContainText(/−[\d,]+\s*إلى\s*\+[\d,]+\s*ر\.س/);
    await expect(exp).toContainText('حصة البنوك تخفف الأثر جزئياً');
    await expect(holdings(page)).toHaveCount(7);
    await expect(holdings(page).first()).toContainText('ذهب عيار 24');
    await expect(holdings(page).last()).toContainText('نقد');
    await expect(page.locator('main')).toContainText('والنتائج تقديرية وليست توصية');
    expect(errors).toEqual([]);
  });

  test('التبديل بين الحقيقية والتجريبية يحدّث الرابط والمحتوى', async ({ page }) => {
    await open(page, '/portfolio');
    await modeGroup(page).getByRole('button', { name: 'تجريبية' }).click();
    await expect(page).toHaveURL(/\/portfolio\?view=paper$/);
    await pressed(page, 'نوع المحفظة', 'تجريبية');
    await expect(page.getByTestId('total')).toContainText('قيمة المحفظة التجريبية');
    await expect(page.getByTestId('paper-banner')).toContainText(/ترتيبك \d+ من \d+ في المحافظ التجريبية/);
    await expect(page.getByTestId('paper-banner')).toContainText('رأس مال افتراضي 100,000 ريال');
    await expect(holdings(page)).toHaveCount(4);
    await expect(holdings(page).last()).toContainText('نقد افتراضي');
    await modeGroup(page).getByRole('button', { name: 'حقيقية' }).click();
    await expect(page).toHaveURL(/\/portfolio$/);
    await expect(holdings(page)).toHaveCount(7);
    await expect(page.getByTestId('paper-banner')).toHaveCount(0);
  });

  test('محاكي ماذا لو: كل أزرار الحدث والنتيجة', async ({ page }) => {
    await open(page, '/portfolio');
    await pressed(page, 'الحدث', 'التضخم · اليوم');
    await pressed(page, 'النتيجة', 'أعلى من المتوقع');
    await expect(simTotal(page)).toContainText(/^−[\d,]+ ر\.س/);
    const rows = page.getByRole('list', { name: 'الأثر على كل مقتنى' }).getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect(rows.first()).toHaveAttribute('aria-label', /^ذهب عيار 24: −[\d,]+ ر\.س$/);
    await expect(page.getByRole('listitem', { name: /^مصرف الراجحي: \+[\d,]+ ر\.س$/ })).toBeVisible();

    const outs = page.getByRole('group', { name: 'النتيجة' });
    await outs.getByRole('button', { name: 'مطابق للتوقعات' }).click();
    await pressed(page, 'النتيجة', 'مطابق للتوقعات');
    await expect(simTotal(page)).toContainText(/^0 ر\.س/);
    await outs.getByRole('button', { name: 'أقل من المتوقع' }).click();
    await expect(simTotal(page)).toContainText(/^\+[\d,]+ ر\.س/);

    await page.getByRole('group', { name: 'الحدث' }).getByRole('button', { name: 'الفيدرالي · 27 يناير' }).click();
    await pressed(page, 'الحدث', 'الفيدرالي · 27 يناير');
    // تغيير الحدث يعيد النتيجة إلى الأولى
    await pressed(page, 'النتيجة', 'رفع ربع نقطة');
    await expect(simTotal(page)).toContainText(/^−/);
    await outs.getByRole('button', { name: 'تثبيت الفائدة' }).click();
    await expect(simTotal(page)).toContainText(/^\+/);
    await outs.getByRole('button', { name: 'تلميح بنهاية الرفع' }).press('Enter');
    await pressed(page, 'النتيجة', 'تلميح بنهاية الرفع');
  });

  test('حاسبة حجم الصفقة: الأداتان والحقول والتحذيرات', async ({ page }) => {
    await open(page, '/portfolio');
    const sizing = page.getByTestId('sizing');
    await pressed(page, 'الأداة', 'ذهب عيار 24 · غرام');
    await expect(page.getByLabel('سعر الدخول (ر.س)')).toHaveValue('449');
    await expect(page.getByLabel('المخاطرة القصوى (%)')).toHaveValue('1');
    await expect(sizing).toContainText(/الوقف المقترح تحت دعم \$[\d,]+ للأونصة ≈ [\d,]+ ريال للغرام/);

    await page.getByLabel('رأس المال (ر.س)').fill('100000');
    await page.getByLabel('سعر الدخول (ر.س)').fill('449');
    await page.getByLabel('وقف الخسارة (ر.س)').fill('440');
    await expect(page.getByTestId('size-units')).toHaveText('111');
    await expect(page.getByTestId('size-value')).toHaveText('49,839');
    await expect(page.getByTestId('size-loss')).toHaveText('999');
    await expect(sizing.getByRole('alert')).toHaveCount(0);

    await page.getByLabel('المخاطرة القصوى (%)').fill('5');
    // حجم يتجاوز رأس المال يسبق تحذير المخاطرة كما في التصميم
    await expect(sizing.getByRole('alert')).toHaveText('حجم الصفقة يتجاوز رأس المال، فقرّب وقف الخسارة أو خفّض المخاطرة');
    await page.getByLabel('المخاطرة القصوى (%)').fill('4');
    await page.getByLabel('وقف الخسارة (ر.س)').fill('400');
    await expect(page.getByTestId('size-units')).toHaveText('81');
    await expect(sizing.getByRole('alert')).toHaveText('مخاطرة أعلى من 3% في صفقة واحدة تعتبر مرتفعة لمعظم المستثمرين');
    await page.getByLabel('المخاطرة القصوى (%)').fill('1');
    await page.getByLabel('وقف الخسارة (ر.س)').fill('449');
    await expect(sizing.getByRole('alert')).toHaveText('وقف الخسارة يجب أن يكون أقل من سعر الدخول');
    await expect(page.getByTestId('size-units')).toHaveText('—');
    await page.getByLabel('وقف الخسارة (ر.س)').fill('448.9');
    await expect(sizing.getByRole('alert')).toHaveText('حجم الصفقة يتجاوز رأس المال، فقرّب وقف الخسارة أو خفّض المخاطرة');
    await page.getByLabel('رأس المال (ر.س)').fill('');
    await expect(sizing.getByRole('alert')).toHaveText('أدخل أرقاماً صحيحة في كل الحقول');

    await page.getByRole('group', { name: 'الأداة' }).getByRole('button', { name: 'سهم الراجحي' }).click();
    await pressed(page, 'الأداة', 'سهم الراجحي');
    await expect(page.getByLabel('سعر الدخول (ر.س)')).toHaveValue('61.3');
    await expect(sizing).toContainText('الوقف المقترح تحت آخر قاع قريب للسهم');
    await expect(sizing.getByText('سهم', { exact: true })).toBeVisible();
  });

  test('الحقيقية: إضافة مقتنى وتعديله وحذفه', async ({ page }) => {
    await open(page, '/portfolio');
    await page.getByRole('button', { name: 'إضافة مقتنى' }).click();
    const dlg = page.getByRole('dialog', { name: 'إضافة مقتنى' });
    await expect(dlg).toBeVisible();
    await pressed(page, 'نوع المقتنى', 'ذهب');
    await dlg.getByRole('group', { name: 'العيار' }).getByRole('button', { name: '18' }).click();
    await dlg.getByRole('button', { name: 'إضافة', exact: true }).click();
    await expect(dlg.getByRole('alert')).toHaveText('أدخل كمية صحيحة أكبر من صفر');
    await dlg.getByLabel('الكمية (غرام)').fill('20');
    await expect(dlg).toContainText(/القيمة [\d,]+ ر\.س/);
    await dlg.getByLabel('التكلفة الإجمالية (ر.س)').fill('6000');
    await dlg.getByRole('button', { name: 'إضافة', exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await expect(holdings(page)).toHaveCount(8);
    const row = page.getByRole('button', { name: 'تعديل ذهب عيار 18 · 20 غرام' });
    await expect(row).toBeVisible();

    await row.click();
    const edit = page.getByRole('dialog', { name: 'تعديل ذهب عيار 18' });
    await expect(edit.getByLabel('الكمية (غرام)')).toHaveValue('20');
    await expect(edit.getByLabel('التكلفة الإجمالية (ر.س)')).toHaveValue('6000');
    await edit.getByLabel('الكمية (غرام)').fill('1500');
    await edit.getByRole('button', { name: 'حفظ', exact: true }).click();
    await expect(page.getByRole('button', { name: 'تعديل ذهب عيار 18 · 1.5 كغ' })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'تعديل ذهب عيار 18 · 1.5 كغ' }).click();
    await page.getByRole('dialog', { name: 'تعديل ذهب عيار 18' }).getByRole('button', { name: 'حذف من المحفظة' }).click();
    await expect(holdings(page)).toHaveCount(7);

    // سهم ونقد، وإغلاق اللوحة بـ Esc
    await page.getByRole('button', { name: 'إضافة مقتنى' }).click();
    await page.getByRole('group', { name: 'نوع المقتنى' }).getByRole('button', { name: 'سهم' }).click();
    await page.getByLabel('السهم').selectOption('JPM');
    await page.getByLabel('الكمية (سهم)').fill('3');
    await page.getByRole('button', { name: 'إضافة', exact: true }).click();
    await expect(page.getByRole('button', { name: 'تعديل جي بي مورغان · 3 سهم' })).toBeVisible();
    await page.getByRole('button', { name: 'إضافة مقتنى' }).click();
    await page.getByRole('group', { name: 'نوع المقتنى' }).getByRole('button', { name: 'نقد' }).click();
    await expect(page.getByLabel('التكلفة الإجمالية (ر.س)')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'إضافة مقتنى' })).toBeFocused();
  });

  test('التجريبية: الشراء من رابط الأسهم، البيع، وإعادة الضبط', async ({ page }) => {
    await open(page, '/stocks');
    await page.locator('[data-testid=stock-list] button').first().click();
    const stockName = (await page.getByRole('dialog').getAttribute('aria-label'))!;
    await page.getByRole('link', { name: 'جرّبها تجريبياً' }).click();
    await expect(page).toHaveURL(/\/portfolio\?view=paper$/);
    const dlg = page.getByRole('dialog', { name: 'شراء تجريبي' });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByLabel('السهم')).toHaveValue(/.+/);
    await expect(dlg.getByLabel('الكمية (سهم)')).not.toHaveValue('');
    await expect(dlg).toContainText('النقد الافتراضي المتاح 30,400 ر.س');
    await dlg.getByLabel('الكمية (سهم)').fill('10');
    await dlg.getByRole('button', { name: 'شراء تجريبي' }).click();
    await expect(dlg).toHaveCount(0);
    await expect(holdings(page)).toHaveCount(5);
    await expect(page.getByRole('list', { name: 'المقتنيات' })).toContainText(stockName);
    const cashText = await holdings(page).last().textContent();
    expect(cashText).not.toContain('30,400 ر.س');
    // النقد الافتراضي ليس زراً
    await expect(holdings(page).last().getByRole('button')).toHaveCount(0);

    // البيع الكامل يعيد النقد
    const bought = page.getByRole('button', { name: /· 10 سهم$/ });
    await bought.click();
    const edit = page.getByRole('dialog', { name: /^تعديل / });
    await expect(edit).toContainText('الشراء والبيع بسعر السوق الحالي');
    await expect(edit.getByLabel('التكلفة الإجمالية (ر.س)')).toHaveCount(0);
    await edit.getByRole('button', { name: 'بيع الكل تجريبياً' }).click();
    await expect(holdings(page)).toHaveCount(4);
    await expect(holdings(page).last()).toContainText('30,400 ر.س');

    // الرصيد لا يكفي
    await page.getByRole('button', { name: 'شراء تجريبي' }).click();
    await page.getByRole('group', { name: 'نوع المقتنى' }).getByRole('button', { name: 'ذهب' }).click();
    await page.getByLabel('الكمية (غرام)').fill('100000');
    await page.getByRole('dialog').getByRole('button', { name: 'شراء تجريبي' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('الرصيد الافتراضي لا يكفي: المتاح 30,400 ر.س');
    await page.getByRole('dialog').getByRole('button', { name: 'إغلاق' }).click();

    // إعادة الضبط بخطوتين
    await page.getByRole('button', { name: 'تعديل البنك الأهلي السعودي · 800 سهم' }).click();
    await page.getByRole('dialog').getByLabel('الكمية (سهم)').fill('100');
    await page.getByRole('dialog').getByRole('button', { name: 'حفظ', exact: true }).click();
    await expect(page.getByRole('button', { name: 'تعديل البنك الأهلي السعودي · 100 سهم' })).toBeVisible();
    await page.getByRole('button', { name: 'إعادة ضبط المحفظة التجريبية' }).click();
    await page.getByRole('button', { name: 'تأكيد: إعادة الضبط' }).click();
    await expect(page.getByRole('button', { name: 'تعديل البنك الأهلي السعودي · 800 سهم' })).toBeVisible();
    await expect(holdings(page).last()).toContainText('30,400 ر.س');
  });

  test('السعر الحي يعيد تقييم المعادن دون إعادة تحميل', async ({ page, request }) => {
    await open(page, '/portfolio');
    const g24 = page.getByRole('button', { name: 'تعديل ذهب عيار 24 · 150 غرام' });
    await expect(g24).toContainText('67,348 ر.س');
    try {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3800 } });
      const expected = Math.round((150 * 3800 * 3.75) / 31.1035).toLocaleString('en-US');
      await expect(g24).toContainText(`${expected} ر.س`);
    } finally {
      await request.post(`${API}/api/dev/tick`, { data: { metal: 'gold', price: 3724 } });
    }
    await expect(g24).toContainText('67,348 ر.س');
  });

  test('زر المحفظة التجريبية في سجل الأداء يفتح التجريبية', async ({ page }) => {
    await open(page, '/track-record');
    await page.getByRole('link', { name: /المحفظة التجريبية/ }).click();
    await expect(page).toHaveURL(/\/portfolio\?view=paper$/);
    await pressed(page, 'نوع المحفظة', 'تجريبية');
  });
});

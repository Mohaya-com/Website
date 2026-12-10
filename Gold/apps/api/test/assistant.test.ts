import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AssistantAnswerDTO, AssistantDTO } from '@meyar/core';
import { getJson, H, testApp } from './helpers';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
});
afterAll(async () => t.close());

const ask = async (question: string, headers: Record<string, string> = H) => {
  const r = await t.app.inject({ method: 'POST', url: '/api/assistant', headers, payload: { question } });
  return { status: r.statusCode, body: r.json() as AssistantAnswerDTO };
};

describe('اسأل معيار', () => {
  it('الأسئلة المقترحة تتبع حركة الذهب واتجاه الفائدة', async () => {
    const v = await getJson<AssistantDTO>(t.app, '/api/assistant');
    expect(v.suggestions.map((s) => s.text)).toEqual(['لماذا نزل الذهب اليوم؟', 'ماذا يعني رفع الفائدة لمحفظتي؟', 'متى اجتماع الفيدرالي القادم؟', 'ما الذي يحرّك الأسهم السعودية الآن؟']);
  });

  it('لماذا نزل الذهب: القرار والتصويت والإشارة وحركة السعر من البيانات', async () => {
    const { body } = await ask('لماذا نزل الذهب اليوم؟');
    expect(body.intent).toBe('why-gold');
    expect(body.text).toContain('رفع الفيدرالي أمس الفائدة ربع نقطة إلى 4.00–4.25% بإجماع الأعضاء، وأشار لرفعتين إضافيتين في 2027.');
    expect(body.text).toContain('تراجع الذهب من نحو 3,786 قبل القرار إلى 3,724 دولاراً الآن، أي نحو 1.6%.');
    expect(body.sources).toEqual(['عينة توضيحية']);
    expect(body.action).toEqual({ label: 'عرض الرسم البياني', href: '/' });
  });

  it('أثر الفائدة على المحفظة يستخدم محفظة الجهاز والمحاكي', async () => {
    const { body } = await ask('ماذا يعني رفع الفائدة لمحفظتي؟');
    expect(body.intent).toBe('rates-portfolio');
    expect(body.text).toMatch(/^المعادن الثمينة نحو \d+% من محفظتك، لذلك هي حساسة لقرارات الفائدة\. لو رفع الفيدرالي مجدداً في يناير، يقدّر المحاكي تراجع محفظتك نحو [\d,]+ ريالاً \(−[\d.]+%\)\. حصة مصرف الراجحي تخفف الأثر لأن البنوك تستفيد عادةً من الفائدة المرتفعة\.$/);
    expect(body.sources).toEqual(['محفظتك', 'نموذج معيار']);
    // بعد بيع المعادن من المحفظة تتغير الإجابة
    const p = await getJson(t.app, '/api/portfolio?mode=real', H);
    for (const h of p.holdings.filter((x: { category: string }) => x.category === 'gold' || x.category === 'silver')) {
      await t.app.inject({ method: 'DELETE', url: `/api/portfolio/real/holdings/${h.id}`, headers: H });
    }
    const after = await ask('ماذا يعني رفع الفائدة لمحفظتي؟');
    expect(after.body.text).not.toContain('المعادن الثمينة');
  });

  it('موعد الفيدرالي القادم ومحضر الاجتماع قبله', async () => {
    const { body } = await ask('متى اجتماع الفيدرالي القادم؟');
    expect(body.text).toBe('يومي 26 و27 يناير 2027، ويُعلن القرار مساء 27 يناير الساعة 22:00 بتوقيت الرياض، ثم المؤتمر الصحفي الساعة 22:30. وقبله يصدر محضر اجتماع ديسمبر يوم 30 ديسمبر.');
    expect(body.action!.href).toBe('/events');
  });

  it('محركات الأسهم السعودية وإغلاق تاسي', async () => {
    const { body } = await ask('ما الذي يحرّك الأسهم السعودية الآن؟');
    expect(body.text.startsWith('البنك المركزي السعودي يتبع الفيدرالي عادةً بسبب ربط الريال بالدولار')).toBe(true);
    expect(body.text).toContain('القطاعات الأقوى الآن البنوك');
    expect(body.text).toContain('أغلق تاسي عند 10,190 نقطة في 9 ديسمبر.');
    expect(body.text).not.toContain('الذهب');
  });

  it('مطابقة الصياغات الحرة بالكلمات المفتاحية', async () => {
    expect((await ask('ليش الذهب نازل؟')).body.intent).toBe('why-gold');
    expect((await ask('موعد قرار الفائدة؟')).body.intent).toBe('next-fomc');
    expect((await ask('كيف حال تاسي')).body.intent).toBe('saudi-drivers');
    expect((await ask('محفظتي')).body.intent).toBe('rates-portfolio');
  });

  it('سؤال خارج النطاق يعطي رسالة توضيحية بلا مصادر', async () => {
    const { body } = await ask('كم سعر البيتكوين؟');
    expect(body).toEqual({ intent: null, text: t.ctx.cfg.assistant.texts.fallback, sources: [], action: null });
  });

  it('التحقق من المدخلات', async () => {
    expect((await ask('   ')).status).toBe(400);
    expect((await ask('س'.repeat(301))).status).toBe(400);
    // بلا معرّف جهاز تعمل الإجابة بمحفظة العينة
    expect((await ask('ماذا يعني رفع الفائدة لمحفظتي؟', {})).body.text).toContain('المعادن الثمينة');
  });
});

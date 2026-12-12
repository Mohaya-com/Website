import { describe, expect, it } from "vitest";
import { hijriToGregorian, isValidSaudiId, normalizeDigits, parseIdText } from "./parse";

// All values are synthetic test data.
describe("OCR id parser", () => {
  it("validates the Saudi ID checksum", () => {
    expect(isValidSaudiId("1000000008")).toBe(true);
    expect(isValidSaudiId("2123456788")).toBe(true);
    expect(isValidSaudiId("1000000009")).toBe(false);
    expect(isValidSaudiId("3000000008")).toBe(false);
    expect(isValidSaudiId("100000000")).toBe(false);
  });

  it("normalizes Arabic-Indic and Persian digits", () => {
    expect(normalizeDigits("١٢٣٤ ۵۶")).toBe("1234 56");
  });

  it("converts Umm al-Qura Hijri dates", () => {
    expect(hijriToGregorian(1449, 10, 19)).toBe("2028-03-15");
    expect(hijriToGregorian(1449, 13, 1)).toBeNull();
  });

  it("reads a labelled English synthetic card with high confidence", () => {
    const text = [
      "SYNTHETIC SAMPLE - NOT A REAL ID",
      "Name: Faris Demo Sample ض",
      "ID No. 1987 654 322",
      "Expiry: 2028/03/15",
    ].join("\n");
    const r = parseIdText(text);
    expect(r.synthetic).toBe(true);
    expect(r.name).toEqual({ value: "Faris Demo Sample", confidence: "high" });
    expect(r.idNumber).toEqual({ value: "1987654322", confidence: "high" });
    expect(r.expiry).toEqual({ value: "2028-03-15", confidence: "high" });
  });

  it("reads Arabic labels, Arabic-Indic digits and a Hijri expiry", () => {
    const text = ["بطاقة تجريبية", "الاسم: فارس تجربة عينة", "رقم الهوية ٢١٢٣٤٥٦٧٨٨", "تاريخ الانتهاء ١٤٤٩/١٠/١٩"].join("\n");
    const r = parseIdText(text);
    expect(r.name.value).toBe("فارس تجربة عينة");
    expect(r.idNumber).toEqual({ value: "2123456788", confidence: "high" });
    expect(r.expiry).toEqual({ value: "2028-03-15", confidence: "high" });
  });

  it("marks unlabelled or failing-checksum values as low confidence", () => {
    const r = parseIdText("Omar Placeholder Person\n1000000009\n01-02-2027\n15-06-2029");
    expect(r.name.confidence).toBe("low");
    expect(r.idNumber).toEqual({ value: "1000000009", confidence: "low" });
    expect(r.expiry).toEqual({ value: "2029-06-15", confidence: "low" });
  });

  it("returns empty fields when nothing is readable", () => {
    const r = parseIdText("~~ ## ..");
    expect(r.name.confidence).toBe("none");
    expect(r.idNumber.value).toBe("");
    expect(r.expiry.value).toBe("");
  });

  it("reads the Premium Residency layout (two fields per row, employer lines) by label", () => {
    // Shape of the OCR text from tests/fixtures/synthetic-premium-residency.png after the digit pass.
    const text = [
      "المملكة العربية السعودية هوية مقيم مميز الإقامة المميزة",
      "Premium Residency PREMIUM RESIDENT IDENTITY KINGDOM OF SAUDI ARABIA",
      "رقم النسخة ١٣",
      "فارس ت< بة عينة : ذج",
      "FARIS TAJRIBA SAMPLE NAMOOTHAJ",
      "رقم الهوية: ٢١٢٣٤٥٦٧٨٨ تاريخ الانتهاء: ٣١/٠٥/٢٠٣٠",
      "تاريخ الميلاد: ٢٢/١١/١٩٨٠ مكان الميلاد: عينة",
      "هوية صاحب العمل: ٧٠٠٠٠٠٠٠٨٥",
      "صاحب العمل: حاصل على اقامة مميزة محددة المدة",
    ].join("\n");
    const r = parseIdText(text);
    expect(r.name).toEqual({ value: "FARIS TAJRIBA SAMPLE NAMOOTHAJ", confidence: "high" });
    expect(r.idNumber).toEqual({ value: "2123456788", confidence: "high" });
    expect(r.expiry).toEqual({ value: "2030-05-31", confidence: "high" });
  });

  it("never takes the employer line as the name or the employer ID as the ID", () => {
    const text = ["هوية صاحب العمل: 7000000085", "صاحب العمل: حاصل على اقامة مميزة محددة المدة", "تاريخ الميلاد: 22/11/1980"].join("\n");
    const r = parseIdText(text);
    expect(r.name.value).toBe("");
    expect(r.idNumber.value).toBe("");
    expect(r.expiry.value).toBe("");
  });
});

import { chooseReading } from "./refine";
describe("digit re-reading choice", () => {
  it("keeps a reading that is already valid", () => {
    expect(chooseReading("2123456788", ["٢١٢٣٤٥٦٧٨٩"], [], true)).toBeNull();
  });
  it("prefers the first checksum-valid ID among the alternatives", () => {
    expect(chooseReading("1176177", ["١٩٦٢٨٥٢٧٤٢", "١٩٦٣٨٥٢٧٤٢"], ["1962852742"], true)).toBe("1963852742");
  });
  it("treats slashed readings as dates, never as IDs", () => {
    expect(chooseReading("6/1/4", ["١٤/٠٩/٢٠٢٩", "١٤٢٠٩٤٢٠٢٩"], [], true)).toBe("14/09/2029");
  });
  it("keeps the original when nothing fits", () => {
    expect(chooseReading("12", ["١٢"], ["12"], true)).toBeNull();
  });
});

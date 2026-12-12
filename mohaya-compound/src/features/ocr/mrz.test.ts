import { describe, expect, it } from "vitest";
import { checkDigit, findTd1Lines, parseMrz, parseTd1 } from "./mrz";
import { idFromBarcodeText } from "./barcode";

// Synthetic TD1 MRZ built with the ICAO rules (no real person). ID 2123456788 passes the Saudi checksum.
function td1(opts: { doc?: string; opt1?: string; birth?: string; expiry?: string; names?: string } = {}) {
  const doc = (opts.doc ?? "X12345678").padEnd(9, "<");
  const opt1 = (opts.opt1 ?? "2123456788").padEnd(15, "<");
  const birth = opts.birth ?? "900101";
  const expiry = opts.expiry ?? "300531";
  const l1 = `IDSAU${doc}${checkDigit(doc)}${opt1}`;
  const mid = `${birth}${checkDigit(birth)}M${expiry}${checkDigit(expiry)}XXX`;
  const opt2 = "<".repeat(11);
  const composite = checkDigit(l1.slice(5, 30) + mid.slice(0, 7) + mid.slice(8, 15) + opt2);
  const l2 = `${mid}${opt2}${composite}`;
  const l3 = (opts.names ?? "SAMPLE<<FARIS<TAJRIBA").padEnd(30, "<");
  return [l1, l2, l3].join("\n");
}

describe("MRZ (TD1)", () => {
  it("check digits follow ICAO 9303", () => {
    expect(checkDigit("L898902C3")).toBe("6");
    expect(checkDigit("740812")).toBe("2");
  });

  it("reads name, ID and expiry from a clean MRZ", () => {
    const p = parseMrz(td1())!;
    expect(p.name.value).toBe("FARIS TAJRIBA SAMPLE");
    expect(p.idNumber).toEqual({ value: "2123456788", confidence: "high" });
    expect(p.expiry.value).toBe("2030-05-31");
  });

  it("tolerates OCR noise: spaces, lower case, O for 0 in number fields", () => {
    const noisy = td1().split("\n").map((l, i) => (i === 1 ? l.replace(/0/g, "O") : l.toLowerCase().replace(/(.{10})/, "$1 "))).join("\n");
    const p = parseMrz(`KINGDOM OF SAUDI ARABIA\n${noisy}\n`)!;
    expect(p.idNumber.value).toBe("2123456788");
    expect(p.expiry.value).toBe("2030-05-31");
  });

  it("rejects an MRZ whose check digits fail (misread)", () => {
    const bad = td1().replace("300531", "300631");
    expect(parseTd1(findTd1Lines(bad)!).checks.expiry).toBe(false);
    expect(parseMrz(bad.replace(/^(.{14})./, "$1" + "9"))).toBeNull();
  });

  it("does not invent an ID when the MRZ has none that passes the Saudi checksum", () => {
    const p = parseMrz(td1({ opt1: "1234567890" }))!;
    expect(p.idNumber.value).toBe("");
  });

  it("returns null for text without an MRZ", () => {
    expect(parseMrz("المملكة العربية السعودية\nرقم الهوية 2123456788")).toBeNull();
  });
});

describe("barcode text", () => {
  it("takes a checksum-valid 10-digit ID", () => {
    expect(idFromBarcodeText("2123456788")).toBe("2123456788");
    expect(idFromBarcodeText("ID:1987654322;V2")).toBe("1987654322");
    expect(idFromBarcodeText("0021234567889")).toBe("2123456788");
  });
  it("ignores numbers that fail the checksum", () => {
    expect(idFromBarcodeText("1234567890")).toBe("");
    expect(idFromBarcodeText("")).toBe("");
  });
});

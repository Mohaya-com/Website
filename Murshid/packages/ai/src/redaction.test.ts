import { describe, expect, it } from "vitest";
import { redact } from "./redaction";

describe("redact", () => {
  it("masks national ID and iqama numbers in Western and Eastern Arabic digits", () => {
    expect(redact("ID 1012345678 and iqama ٢٠١٢٣٤٥٦٧٨").text).toBe("ID [NATIONAL_ID] and iqama [NATIONAL_ID]");
  });

  it("does not mask other ten-digit numbers or longer numbers", () => {
    expect(redact("ticket 3012345678 and 101234567890").text).toBe("ticket 3012345678 and 101234567890");
  });

  it("masks Saudi IBANs, with or without spaces", () => {
    const r = redact("Pay SA0380000000608010167519 or SA03 8000 0000 6080 1016 7519.");
    expect(r.text).toBe("Pay [IBAN] or [IBAN].");
    expect(r.count).toBe(2);
  });

  it("masks Saudi mobile and landline numbers", () => {
    expect(redact("Call +966 501234567, 0551234567 or 0112345678").text).toBe("Call [PHONE], [PHONE] or [PHONE]");
  });

  it("masks email addresses", () => {
    expect(redact("Write to fahad.alqahtani@demobank.example today").text).toBe("Write to [EMAIL] today");
  });

  it("masks directory names in Arabic and English, whole words only", () => {
    const r = redact("فهد القحطاني approved; Fahad Alqahtani agreed; Fahadi is someone else", [
      "فهد القحطاني",
      "Fahad Alqahtani",
      "Fahad",
    ]);
    expect(r.text).toBe("[NAME] approved; [NAME] agreed; Fahadi is someone else");
  });

  it("leaves text without personal data unchanged", () => {
    const text = "Control 3.3.8 requires an approved change management policy reviewed every 12 months.";
    expect(redact(text)).toEqual({ text, count: 0 });
  });
});

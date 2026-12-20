import { describe, expect, it } from "vitest";
import { parseCsv, reconcile, type CmdbRecord } from "./reconcile";

describe("parseCsv", () => {
  it("reads a header row, quoted cells and CRLF line ends", () => {
    const { rows, errors } = parseCsv('\uFEFFname,ci_class,ip,extra\r\nsrv-01,server,10.0.0.1,x\r\n"db, primary",database,"10.0.0.""2"""\r\n');
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { name: "srv-01", ci_class: "server", ip: "10.0.0.1" },
      { name: "db, primary", ci_class: "database", ip: '10.0.0."2"' },
    ]);
  });

  it("reports rows without a name and duplicates", () => {
    const { rows, errors } = parseCsv("name,os\n,linux\nsrv-01,linux\nSRV-01,linux\n\n");
    expect(rows).toHaveLength(1);
    expect(errors).toEqual(["Row 2: no name", "Row 4: SRV-01 is listed twice"]);
  });

  it("refuses a file without a name column", () => {
    expect(parseCsv("host,ip\na,b").errors).toEqual(["The header has no 'name' column"]);
  });
});

describe("reconcile", () => {
  const cmdb: CmdbRecord[] = [
    { id: "1", name: "srv-01", ciClass: "server", environment: "production", status: "active", attributes: { ip: "10.0.0.1", os: "RHEL 9" } },
    { id: "2", name: "srv-02", ciClass: "server", environment: "production", status: "active", attributes: { ip: "10.0.0.2" } },
    { id: "3", name: "srv-03", ciClass: "server", environment: "dr", status: "active", attributes: {} },
    { id: "4", name: "Internet Banking", ciClass: "business_service", environment: "production", status: "active", attributes: {} },
  ];

  it("sorts discovered rows into matched, drifted and unknown, and finds missing CIs in scope", () => {
    const report = reconcile(
      cmdb,
      [
        { name: "SRV-01", os: "rhel 9", ip: "10.0.0.1" },
        { name: "srv-02", ip: "10.0.0.20", environment: "production" },
        { name: "srv-99", ip: "10.0.0.99" },
      ],
      (c) => c.ciClass !== "business_service",
    );
    expect(report.total).toBe(3);
    expect(report.matched).toEqual(["srv-01"]);
    expect(report.drifted).toEqual([{ name: "srv-02", ciId: "2", field: "ip", cmdb: "10.0.0.2", discovered: "10.0.0.20" }]);
    expect(report.unknown).toEqual(["srv-99"]);
    expect(report.missing).toEqual(["srv-03"]);
  });

  it("does not compare empty discovered cells", () => {
    expect(reconcile(cmdb, [{ name: "srv-03", os: "" }]).matched).toEqual(["srv-03"]);
  });
});

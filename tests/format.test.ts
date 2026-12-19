import { describe, expect, test } from "bun:test";
import { fmtPrice, fmtPct, fmtVolume } from "../client/src/format";

describe("fmtPrice", () => {
  test("sub-cent coins keep significant figures instead of 0.0000", () => {
    expect(fmtPrice(0.00000319, "USD")).toBe("0.00000319");
    expect(fmtPrice(0.00012, "USD")).toBe("0.000120");
  });
  test("ordinary magnitudes unchanged", () => {
    expect(fmtPrice(179000, "KRW")).toBe("179,000");
    expect(fmtPrice(5153.66, "KRW")).toBe("5,154");
    expect(fmtPrice(279.9, "USD")).toBe("279.9");
    expect(fmtPrice(55.91, "USD")).toBe("55.91");
    expect(fmtPrice(0.7606, "USD")).toBe("0.7606");
    expect(fmtPrice(0.04553, "USD")).toBe("0.0455");
  });
  test("KRW pairs below won-stock magnitude keep decimals", () => {
    expect(fmtPrice(8.63, "KRW")).toBe("8.63");
  });
  test("missing values render as dash", () => {
    expect(fmtPrice(null)).toBe("-");
    expect(fmtPrice(undefined)).toBe("-");
    expect(fmtPrice(Number.NaN)).toBe("-");
    expect(fmtPrice(0)).toBe("0");
  });
});

describe("fmtPct / fmtVolume", () => {
  test("signs and units", () => {
    expect(fmtPct(2.261)).toBe("+2.26%");
    expect(fmtPct(-1.1)).toBe("-1.10%");
    expect(fmtPct(null)).toBe("-");
    expect(fmtVolume(0)).toBe("-");
    expect(fmtVolume(351280000)).toBe("3.51억");
  });
});

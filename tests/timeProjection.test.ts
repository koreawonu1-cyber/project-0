// Wave time projection (기간 추정): duration equality + Fibonacci time.
// The BTC monthly W-X-Y case from live use is the anchor: W ~6mo
// (2025-08 -> 2026-02), X ~7mo (2026-02 -> 2026-09), Y in progress
// from 2026-09 must project a core end window of 2027년 3~4월.
import { describe, expect, test } from "bun:test";
import {
  fmtProjectionRange,
  fmtWaveDuration,
  projectWaveEnd,
  waveInProgress,
} from "../client/src/timeProjection";

const t = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000);
const DAY = 86_400;

describe("projectWaveEnd", () => {
  test("BTC monthly W-X-Y: core window is 2027년 3~4월", () => {
    const p = projectWaveEnd(
      [
        { label: "0", t: t("2025-08-01") },
        { label: "W", t: t("2026-02-01") },
        { label: "X", t: t("2026-09-01") },
        { label: "Y", t: t("2026-12-01") },
      ],
      t("2026-12-17"),
    );
    expect(p).not.toBeNull();
    if (!p) return;
    expect(p.waveLabel).toBe("Y");
    expect(p.equality.map((e) => e.label)).toEqual(["W", "X"]);
    // Equality: +W duration lands in Mar 2027, +X duration in Apr 2027.
    expect(new Date((p.equality[0]?.endT ?? 0) * 1000).getUTCFullYear()).toBe(2027);
    expect(new Date((p.equality[0]?.endT ?? 0) * 1000).getUTCMonth() + 1).toBe(3);
    expect(new Date((p.equality[1]?.endT ?? 0) * 1000).getUTCMonth() + 1).toBe(4);
    expect(fmtProjectionRange(p.coreStartT, p.coreEndT, p.granularity)).toBe(
      "2027년 3~4월",
    );
    // Extended window spans fib 0.618 (Jan 2027) to 1.618 (Aug 2027).
    expect(fmtProjectionRange(p.extStartT, p.extEndT, p.granularity)).toBe(
      "2027년 1~8월",
    );
    expect(p.state).toBe("before");
    expect(p.granularity).toBe("month");
  });

  test("single prior wave widens instead of a point estimate", () => {
    const start = t("2026-01-01");
    const p = projectWaveEnd(
      [
        { label: "0", t: start - 60 * DAY },
        { label: "1", t: start },
        { label: "2", t: start + 20 * DAY },
      ],
      start + 20 * DAY,
    );
    expect(p).not.toBeNull();
    if (!p) return;
    expect(p.coreEndT - p.coreStartT).toBeGreaterThan(10 * DAY);
    expect(p.coreStartT).toBeLessThan(start + 60 * DAY);
    expect(p.coreEndT).toBeGreaterThan(start + 60 * DAY);
    expect(p.extStartT).toBeLessThan(p.coreStartT);
    expect(p.extEndT).toBeGreaterThan(p.coreEndT);
  });

  test("full impulse + W-X-Y count measures Y against W/X only", () => {
    // The live BTC monthly count carries the whole impulse before the
    // correction; its multi-year legs must not enter Y's projection.
    const p = projectWaveEnd(
      [
        { label: "0", t: t("2023-06-01") },
        { label: "1", t: t("2024-03-01") },
        { label: "2", t: t("2024-05-01") },
        { label: "3", t: t("2025-01-01") },
        { label: "4", t: t("2025-04-01") },
        { label: "5", t: t("2025-08-01") },
        { label: "W", t: t("2026-02-01") },
        { label: "X", t: t("2026-09-01") },
        { label: "Y", t: t("2026-12-01") },
      ],
      t("2026-12-17"),
    );
    expect(p).not.toBeNull();
    if (!p) return;
    expect(p.equality.map((e) => e.label)).toEqual(["W", "X"]);
    expect(fmtProjectionRange(p.coreStartT, p.coreEndT, p.granularity)).toBe(
      "2027년 3~4월",
    );
  });

  test("one outlier leg cannot stretch the core window (quartile)", () => {
    const start = t("2026-06-01");
    // Corrective legs A=200d (monster), B=10d, C=12d, D=11d, E forming.
    // Fib runs off the last, normal leg; the quartile must ignore A.
    const pts = [
      { label: "0", t: start - (200 + 10 + 12 + 11) * DAY },
      { label: "A", t: start - (10 + 12 + 11) * DAY },
      { label: "B", t: start - (12 + 11) * DAY },
      { label: "C", t: start - 11 * DAY },
      { label: "D", t: start },
      { label: "E", t: start + 5 * DAY },
    ];
    const p = projectWaveEnd(pts, start + 5 * DAY);
    expect(p).not.toBeNull();
    if (!p) return;
    // Central estimates: 200/10/12/11d equality + 11d fib1.0 ->
    // quartiles sit inside the normal cluster, far from +200d.
    expect(p.coreEndT - start).toBeLessThan(30 * DAY);
    expect(p.coreStartT - start).toBeGreaterThan(5 * DAY);
  });

  test("overdue state once now passes the core window", () => {
    const p = projectWaveEnd(
      [
        { label: "0", t: t("2025-08-01") },
        { label: "W", t: t("2026-02-01") },
        { label: "X", t: t("2026-09-01") },
        { label: "Y", t: t("2026-12-01") },
      ],
      t("2027-06-01"),
    );
    expect(p?.state).toBe("overdue");
  });

  test("null without a completed prior wave", () => {
    expect(projectWaveEnd([{ label: "0", t: 100 }, { label: "1", t: 200 }])).toBeNull();
    expect(projectWaveEnd([])).toBeNull();
    expect(
      projectWaveEnd([
        { label: "0", t: 300 },
        { label: "1", t: 200 },
        { label: "2", t: 400 },
      ]),
    ).toBeNull();
  });
});

describe("waveInProgress", () => {
  test("only forming waves project", () => {
    expect(waveInProgress("하락 추진 · Y파(조정) 진행 중")).toBe(true);
    expect(waveInProgress("조정 Y파 진행 중 (상위 2파 구간)")).toBe(true);
    expect(waveInProgress("상승 추진 · 5파 완료 · 전환 대기")).toBe(false);
    expect(waveInProgress("직전 구조 · 하락 추진 · C파(조정) 종료 · 새 구조 미확정")).toBe(false);
  });
});

describe("formatting", () => {
  test("ranges at month/day/hour precision", () => {
    expect(fmtProjectionRange(t("2027-03-04"), t("2027-04-01"), "month")).toBe("2027년 3~4월");
    expect(fmtProjectionRange(t("2026-12-15"), t("2027-02-10"), "month")).toBe("2026년 12월~2027년 2월");
    expect(fmtProjectionRange(t("2027-03-05"), t("2027-03-12"), "day")).toBe("2027년 3월 5~12일");
    expect(fmtWaveDuration(184 * DAY)).toBe("약 6개월");
    expect(fmtWaveDuration(21 * DAY)).toBe("약 3주");
    expect(fmtWaveDuration(9 * 3600)).toBe("약 9시간");
  });
});

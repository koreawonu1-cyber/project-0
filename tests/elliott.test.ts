// Synthetic Elliott regression tests. These verify textbook-form
// handling (triangle strictness, expanding diagonal, extension,
// strict subdivision grade) on constructed log-price structures.
// They are NOT empirical accuracy calibration against labeled
// real-world counts.
import { describe, expect, test } from "bun:test";
import {
  adx,
  aroon,
  awesomeOscillator,
  cci,
  chaikinMoneyFlow,
  chaikinOscillator,
  chandeMomentumOscillator,
  deMarker,
  detrendedPriceOscillator,
  supertrend,
  elderRayPower,
  analyzeLeg,
  cleanBarsForAnalysis,
  decompositionVerdict,
  dmi,
  mfi,
  driftBarrierConditional,
  elliott,
  finiteHorizonBarrierProbabilities,
  forceIndex,
  ichimokuCloud,
  knowSureThing,
  makeCtx,
  nestedChildCount,
  onBalanceVolume,
  parabolicSar,
  poolSignalWalkForward,
  relativeVigorIndex,
  schaffTrendCycle,
  stochasticMomentumIndex,
  easeOfMovement,
  klingerOscillator,
  fisherTransform,
  waveTrend,
  poolWalkForwardResults,
  referenceSensitivityReadings,
  referenceStabilityReadings,
  snapWavePoint,
  tradeSignal,
  trix,
  trueStrengthIndex,
  ultimateOscillator,
  vortexIndicator,
  wavePointIsHigh,
  walkForwardElliott,
  walkForwardReference,
  walkForwardSignal,
  type Bar,
  type WalkForwardBreakdown,
  type WalkForwardResult,
} from "../client/src/analysis";

type Kind = "motive" | "corrective" | "doubleExt";
interface LegSpec {
  to: number;
  kind: Kind;
  bars?: number;
}

function subFractions(kind: Kind): { fracs: number[]; kinds: Kind[] } {
  if (kind === "motive") {
    return {
      fracs: [0, 0.28, 0.18, 0.75, 0.62, 1],
      kinds: ["motive", "corrective", "motive", "corrective", "motive"],
    };
  }
  return {
    fracs: [0, 0.55, 0.3, 1],
    kinds: ["motive", "corrective", "motive"],
  };
}

function expand(
  a: number,
  b: number,
  kind: Kind,
  depth: number,
  out: { q: number; bars: number }[],
  bars: number,
) {
  if (depth === 0) {
    out.push({ q: b, bars });
    return;
  }
  if (kind === "doubleExt") {
    const groups: { end: number; kind: Kind }[] = [
      { end: 0.4, kind: "motive" },
      { end: 0.26, kind: "corrective" },
      { end: 0.9, kind: "motive" },
      { end: 0.74, kind: "corrective" },
      { end: 1, kind: "motive" },
    ];
    let prev = 0;
    for (const g of groups) {
      expand(
        a + (b - a) * prev,
        a + (b - a) * g.end,
        g.kind,
        1,
        out,
        Math.max(6, Math.round(bars / 5)),
      );
      prev = g.end;
    }
    return;
  }
  const { fracs, kinds } = subFractions(kind);
  for (let i = 1; i < fracs.length; i++) {
    expand(
      a + (b - a) * (fracs[i - 1] ?? 0),
      a + (b - a) * (fracs[i] ?? 1),
      kinds[i - 1] ?? "corrective",
      depth - 1,
      out,
      Math.max(3, Math.round(bars / (fracs.length - 1))),
    );
  }
}

function build(startQ: number, legs: LegSpec[]): Bar[] {
  const pts: { q: number; bars: number }[] = [{ q: startQ, bars: 0 }];
  let prev = startQ;
  for (const leg of legs) {
    expand(prev, leg.to, leg.kind, 1, pts, leg.bars ?? 22);
    prev = leg.to;
  }
  const bars: Bar[] = [];
  let t = 946684800;
  let prevClose = Math.exp(pts[0]?.q ?? 0) * 100;
  for (let k = 0; k < 70; k++) {
    const c = prevClose * (1 + 0.004 * Math.sin(k / 5));
    bars.push({
      t,
      o: prevClose,
      h: Math.max(prevClose, c) * 1.002,
      l: Math.min(prevClose, c) * 0.998,
      c,
      v: 900,
    });
    prevClose = c;
    t += 604800;
  }
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]?.q ?? 0;
    const b = pts[i]?.q ?? 0;
    const n = pts[i]?.bars ?? 10;
    for (let k = 1; k <= n; k++) {
      const c = Math.exp(a + (b - a) * (k / n)) * 100;
      const o = prevClose;
      bars.push({
        t,
        o,
        h: Math.max(o, c) * 1.001,
        l: Math.min(o, c) * 0.999,
        c,
        v: 1000 + ((bars.length * 37) % 500),
      });
      prevClose = c;
      t += 604800;
    }
  }
  return bars;
}

const M: Kind = "motive";
const C: Kind = "corrective";
const IMPULSE: LegSpec[] = [
  { to: 0.3, kind: M },
  { to: 0.18, kind: C },
  { to: 0.75, kind: M },
  { to: 0.6, kind: C },
  { to: 0.95, kind: M },
];

function legAnalysis(bars: Bar[]) {
  const ctx = makeCtx(bars, 3);
  return analyzeLeg(
    ctx,
    { idx: 70, price: bars[70]?.c ?? 100, kind: "L", provisional: false },
    {
      idx: bars.length - 1,
      price: bars[bars.length - 1]?.c ?? 100,
      kind: "H",
      provisional: false,
    },
  );
}

describe("synthetic Elliott structures", () => {
  test("contracting triangle correction with thrust target, strict grade", () => {
    const el = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.7, kind: C },
        { to: 0.88, kind: C },
        { to: 0.72, kind: C },
        { to: 0.84, kind: C },
        { to: 0.76, kind: C },
      ]),
      "normal",
      {},
    );
    expect(el).not.toBeNull();
    expect(el?.points[el.points.length - 1]?.label).toBe("E");
    expect(el?.correction?.type).toContain("삼각형");
    expect(el?.targets.some((t) => t.label.includes("thrust"))).toBe(true);
    // Strict badge semantics: verified means every completed leg passed.
    if (el?.subdivisionGrade === "verified") {
      expect(el.subdivisionPass).toBe(el.subdivisionCompleted);
      expect(el.subdivisionChecked).toBe(el.subdivisionCompleted);
    }
  });

  test("triangle D leg that does not contract is not labeled triangle E", () => {
    const el = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.7, kind: C },
        { to: 0.88, kind: C },
        { to: 0.72, kind: C },
        { to: 0.9, kind: C },
        { to: 0.8, kind: C },
      ]),
      "normal",
      {},
    );
    expect(el?.points[el.points.length - 1]?.label).not.toBe("E");
  });

  test("one motive-contradicted triangle leg rejects the triangle reading", () => {
    const el = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.7, kind: C },
        { to: 0.88, kind: M },
        { to: 0.72, kind: C },
        { to: 0.84, kind: C },
        { to: 0.76, kind: C },
      ]),
      "normal",
      {},
    );
    expect(el?.points[el.points.length - 1]?.label).not.toBe("E");
    const leg = legAnalysis(
      build(0.95, [
        { to: 0.7, kind: C },
        { to: 0.88, kind: M },
        { to: 0.72, kind: C },
        { to: 0.84, kind: C },
        { to: 0.76, kind: C },
      ]),
    );
    expect(leg.triangleValid).toBe(false);
  });

  test("wave-4 triangle leg verifies as triangle form", () => {
    const leg = legAnalysis(
      build(0.8, [
        { to: 0.62, kind: C, bars: 40 },
        { to: 0.74, kind: C, bars: 36 },
        { to: 0.65, kind: C, bars: 32 },
        { to: 0.72, kind: C, bars: 28 },
        { to: 0.66, kind: C, bars: 24 },
      ]),
    );
    expect(leg.triangleValid).toBe(true);
    expect(leg.formKind).toBe("triangle");
    expect(leg.detail).toContain("경계선 수렴");
  });

  test("alternation uses actual leg forms, not only depth proxy", () => {
    const el = elliott(build(0, IMPULSE), "normal", {});
    const alt = el?.rules.find((r) => r.label.includes("교대"));
    expect(alt?.detail).toContain("실제 내부 형태");
    expect(el?.subdivisions.find((s) => s.label === "2")?.formKind).toBe(
      "zigzag",
    );
  });

  test("expanding ending diagonal recognized with retracement target", () => {
    const el = elliott(
      build(0, [
        { to: 0.3, kind: C, bars: 70 },
        { to: 0.12, kind: C, bars: 50 },
        { to: 0.55, kind: C, bars: 80 },
        { to: 0.28, kind: C, bars: 60 },
        { to: 0.75, kind: C, bars: 90 },
      ]),
      "normal",
      {},
    );
    expect(el?.diagonalType).toContain("확장 종결 대각삼각형");
    expect(
      el?.targets.some((t) => t.label.includes("급격 되돌림")),
    ).toBe(true);
  });

  test("extended motive leg is not collapsed to a plain 5-wave reading", () => {
    const leg = legAnalysis(
      build(0.13, [{ to: 1.05, kind: "doubleExt", bars: 420 }]),
    );
    expect(leg.motiveValid).toBe(true);
    expect(leg.legs).toBeGreaterThanOrEqual(9);
    expect(leg.detail).toContain("연장");
  });

  test("plain impulse subdivision grade is strict", () => {
    const el = elliott(build(0, IMPULSE), "normal", {});
    expect(el?.subdivisionGrade).toBe("verified");
    expect(el?.subdivisionPass).toBe(el?.subdivisionCompleted);
    expect(el?.subdivisionCompleted).toBeGreaterThanOrEqual(2);
  });

  // Textbook correction forms keep the true origin and form label.
  const correctionCases: [string, LegSpec[], string][] = [
    [
      "zigzag",
      [
        { to: 0.7, kind: M },
        { to: 0.82, kind: C },
        { to: 0.55, kind: M },
      ],
      "지그재그",
    ],
    [
      "flat",
      [
        { to: 0.72, kind: C },
        { to: 0.93, kind: C },
        { to: 0.7, kind: M },
      ],
      "플랫",
    ],
    [
      "expanded flat",
      [
        { to: 0.72, kind: C },
        { to: 1.02, kind: C },
        { to: 0.62, kind: M },
      ],
      "확장 플랫",
    ],
    [
      "running flat",
      [
        { to: 0.75, kind: C },
        { to: 1.0, kind: C },
        { to: 0.85, kind: M },
      ],
      "러닝 플랫",
    ],
  ];
  for (const [name, legs, form] of correctionCases) {
    test(`${name} correction labeled with true origin`, () => {
      const el = elliott(build(0, [...IMPULSE, ...legs]), "normal", {});
      expect(el?.points.map((p) => p.label).join("")).toBe("012345ABC");
      expect(el?.correction?.type).toContain(form);
      expect(Math.log((el?.points[0]?.price ?? 100) / 100)).toBeCloseTo(0, 1);
    });
  }

  test("double combination W-X-Y and triple W-X-Y-X-Z", () => {
    const dbl = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.68, kind: C },
        { to: 0.84, kind: C },
        { to: 0.5, kind: C },
      ]),
      "normal",
      {},
    );
    expect(dbl?.points.map((p) => p.label).join("")).toBe("012345WXY");
    expect(dbl?.correction?.type).toContain("W-X-Y");
    const tpl = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.7, kind: C },
        { to: 0.85, kind: C },
        { to: 0.66, kind: C },
        { to: 0.8, kind: C },
        { to: 0.68, kind: C },
        { to: 0.82, kind: C },
        { to: 0.6, kind: C },
      ]),
      "normal",
      {},
    );
    expect(tpl?.points.map((p) => p.label).join("")).toBe("012345WXYXZ");
    expect(tpl?.correction?.type).toContain("삼중 조정");
  });

  test("barrier, running and expanding triangles", () => {
    const barrier = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.7, kind: C },
        { to: 0.97, kind: C },
        { to: 0.74, kind: C },
        { to: 0.95, kind: C },
        { to: 0.8, kind: C },
      ]),
      "normal",
      {},
    );
    expect(barrier?.correction?.type).toContain("배리어 삼각형");
    const running = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.78, kind: C },
        { to: 1.05, kind: C },
        { to: 0.82, kind: C },
        { to: 0.98, kind: C },
        { to: 0.86, kind: C },
      ]),
      "normal",
      {},
    );
    expect(running?.correction?.type).toContain("러닝 삼각형");
    const expanding = elliott(
      build(0, [
        ...IMPULSE,
        { to: 0.74, kind: C },
        { to: 0.98, kind: C },
        { to: 0.66, kind: C },
        { to: 1.06, kind: C },
        { to: 0.56, kind: C },
      ]),
      "normal",
      {},
    );
    expect(expanding?.correction?.type).toContain("확장 삼각형");
  });

  test("wave-5 truncation flagged, not rejected", () => {
    const el = elliott(
      build(0, [
        { to: 0.3, kind: M },
        { to: 0.18, kind: C },
        { to: 0.8, kind: M },
        { to: 0.62, kind: C },
        { to: 0.76, kind: M },
      ]),
      "normal",
      {},
    );
    expect(el?.points[el.points.length - 1]?.label).toBe("5");
    expect(el?.flags.some((f) => f.includes("절단"))).toBe(true);
  });

  test("down impulse with zigzag correction", () => {
    const el = elliott(
      build(1.0, [
        { to: 0.7, kind: M },
        { to: 0.82, kind: C },
        { to: 0.25, kind: M },
        { to: 0.4, kind: C },
        { to: 0.05, kind: M },
        { to: 0.3, kind: M },
        { to: 0.18, kind: C },
        { to: 0.45, kind: M },
      ]),
      "normal",
      {},
    );
    expect(el?.direction).toBe(-1);
    expect(el?.correction?.type).toContain("지그재그");
  });

  test("deep wave 2 and shallow wave 4 keep the true origin", () => {
    const deep = elliott(
      build(0, [
        { to: 0.4, kind: M },
        { to: 0.086, kind: C },
        { to: 0.85, kind: M },
        { to: 0.66, kind: C },
        { to: 1.0, kind: M },
      ]),
      "normal",
      {},
    );
    expect(Math.log((deep?.points[0]?.price ?? 100) / 100)).toBeCloseTo(0, 1);
    const shallow = elliott(
      build(0, [
        { to: 0.3, kind: M },
        { to: 0.18, kind: C },
        { to: 0.85, kind: M },
        { to: 0.78, kind: C },
        { to: 1.05, kind: M },
      ]),
      "normal",
      {},
    );
    expect(Math.log((shallow?.points[0]?.price ?? 100) / 100)).toBeCloseTo(
      0,
      1,
    );
  });

  test("whole expanding ending diagonal recognized", () => {
    const el = elliott(
      build(0, [
        { to: 0.3, kind: C, bars: 70 },
        { to: 0.12, kind: C, bars: 50 },
        { to: 0.55, kind: C, bars: 80 },
        { to: 0.28, kind: C, bars: 60 },
        { to: 0.75, kind: C, bars: 90 },
      ]),
      "normal",
      {},
    );
    expect(el?.diagonalType).toContain("종결 대각삼각형");
  });

  test("placeholder and negative-price bars cleaned for analysis", () => {
    const dirty: Bar[] = [
      { t: 1, o: 10, h: 11, l: 9, c: 10, v: 1 },
      { t: 2, o: 0, h: 0, l: 0, c: 10.5, v: 0 },
      { t: 3, o: 17, h: 18, l: -40, c: -37, v: 5 },
    ];
    const cleaned = cleanBarsForAnalysis(dirty);
    expect(cleaned.length).toBe(3);
    for (const b of cleaned) {
      expect(b.o).toBeGreaterThan(0);
      expect(b.h).toBeGreaterThanOrEqual(Math.max(b.o, b.c));
      expect(b.l).toBeGreaterThan(0);
      expect(b.l).toBeLessThanOrEqual(Math.min(b.o, b.c));
    }
    const clean: Bar[] = [{ t: 1, o: 10, h: 11, l: 9, c: 10, v: 1 }];
    expect(cleanBarsForAnalysis(clean)).toBe(clean);
  });

  test("same structure recounted at finer degree reads as agreeing", () => {
    const bars = build(0, [
      ...IMPULSE,
      { to: 0.7, kind: M },
      { to: 0.82, kind: C },
      { to: 0.55, kind: M },
    ]);
    const parent = elliott(bars, "normal", {});
    const child = nestedChildCount(
      bars,
      parent,
      "월봉 최상위 파동",
      bars,
      bars,
      "normal",
    );
    expect(child?.nested?.state).toBe("agreeing");
    expect(child?.currentWave).toBe(parent?.currentWave);
  });

  test("no target sits on the invalidation line", () => {
    // Expanding triangle after a down impulse: the E leg is the
    // widest, so a thrust projection that included it landed exactly
    // on the D endpoint (the invalidation line).
    const el = elliott(
      build(1.0, [
        { to: 0.7, kind: M },
        { to: 0.82, kind: C },
        { to: 0.45, kind: M },
        { to: 0.6, kind: C },
        { to: 0.35, kind: M },
        { to: 0.55, kind: C },
        { to: 0.3, kind: C },
        { to: 0.62, kind: C },
        { to: 0.22, kind: C },
        { to: 0.7, kind: C },
      ]),
      "normal",
      {},
    );
    expect(el).not.toBeNull();
    if (el?.invalidation) {
      for (const t of el.targets) {
        expect(
          Math.abs(Math.log(t.price / el.invalidation.price)),
        ).toBeGreaterThanOrEqual(0.0015);
      }
    }
  });

  test("walk-forward counts sum and stay in range", () => {
    // Deterministic pseudo-random walk with drift regimes; the test
    // checks accounting invariants, not predictive performance.
    const bars: Bar[] = [];
    let q = 4.6;
    let seed = 123456789;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 1600; i++) {
      const drift = Math.sin(i / 180) * 0.0012;
      const o = Math.exp(q);
      q += drift + (rand() - 0.5) * 0.03;
      const c = Math.exp(q);
      bars.push({
        t: 1_500_000_000 + i * 86400,
        o,
        h: Math.max(o, c) * (1 + rand() * 0.004),
        l: Math.min(o, c) * (1 - rand() * 0.004),
        c,
        v: 1000,
      });
    }
    const wf = walkForwardElliott(bars, "normal");
    expect(wf).not.toBeNull();
    if (!wf) return;
    expect(wf.sampled).toBeGreaterThan(0);
    expect(wf.evaluated).toBeLessThanOrEqual(wf.sampled);
    expect(
      wf.targetFirst + wf.invalidationFirst + wf.ambiguous + wf.unresolved,
    ).toBe(wf.evaluated);
    const resolved = wf.targetFirst + wf.invalidationFirst;
    expect(wf.expectedTargetFirst).toBeGreaterThanOrEqual(0);
    expect(wf.expectedTargetFirst).toBeLessThanOrEqual(resolved);
    // Finite-horizon baseline also predicts how many evaluated
    // samples resolve at all.
    expect(wf.expectedResolved).toBeGreaterThanOrEqual(0);
    expect(wf.expectedResolved).toBeLessThanOrEqual(wf.evaluated);
    expect(wf.buckets.reduce((s, b) => s + b.resolved, 0)).toBe(resolved);
    expect(wf.buckets.reduce((s, b) => s + b.targetFirst, 0)).toBe(
      wf.targetFirst,
    );
    // Per-bucket and per-grade expectations partition the overall
    // distance-implied expectation; excess/z are derived from it.
    expect(
      wf.buckets.reduce((s, b) => s + b.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    expect(wf.grades.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(
      wf.grades.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    // Subdivision-term breakdown partitions the same totals, with
    // the negative side split at -6 — the exact threshold the
    // signal halves the wave vote at.
    expect(wf.subdivParts.map((g) => g.label)).toEqual([
      "세분 점수 양수",
      "세분 점수 0",
      "세분 점수 -5~-1",
      "세분 점수 -6 이하",
    ]);
    expect(wf.subdivParts.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(wf.subdivParts.reduce((s, g) => s + g.targetFirst, 0)).toBe(
      wf.targetFirst,
    );
    expect(
      wf.subdivParts.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    expect(wf.excessTargetFirst).toBeCloseTo(
      wf.targetFirst - wf.expectedTargetFirst,
      9,
    );
    if (resolved > 0) {
      expect(wf.expectedSd).toBeGreaterThan(0);
      expect(wf.zScore).not.toBeNull();
      expect(Math.abs(wf.zScore ?? 0)).toBeLessThanOrEqual(
        Math.abs(wf.excessTargetFirst) / wf.expectedSd + 1e-9,
      );
    }
    // Every sampled cutoff is either evaluated or excluded for a
    // named reason — selection into the evaluated subset is visible.
    expect(wf.exclusions.reduce((s, e) => s + e.count, 0)).toBe(
      wf.sampled - wf.evaluated,
    );
    // Stability (repaint) breakdown partitions the same totals;
    // the first sampled cutoff lands in "비교 대상 없음".
    expect(wf.stability.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(wf.stability.reduce((s, g) => s + g.targetFirst, 0)).toBe(
      wf.targetFirst,
    );
    expect(
      wf.stability.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    // Vote-discount-state breakdown partitions too, with the exact
    // structural discounts tradeSignal applies named in the labels.
    expect(wf.voteParts.map((g) => g.label)).toEqual([
      "진행 중 · 강한 반대 대안 없음",
      "완료 · 전환 대기 (신호 60%)",
      "진행 중 · 강한 반대 대안 있음 (신호 절반)",
      "완료 · 강한 반대 대안 있음 (신호 30%)",
    ]);
    expect(wf.voteParts.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(wf.voteParts.reduce((s, g) => s + g.targetFirst, 0)).toBe(
      wf.targetFirst,
    );
    expect(
      wf.voteParts.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    // Too-short series: honest null, not fabricated zeros.
    expect(walkForwardElliott(bars.slice(0, 200), "normal")).toBeNull();
  });

  test("finite-horizon barrier baseline limits and symmetry", () => {
    // Equal distances: conditional split is 50/50 at any horizon.
    const sym = finiteHorizonBarrierProbabilities(0.1, 0.1, 0.02, 26);
    expect(sym.conditionalTarget).toBeCloseTo(0.5, 6);
    expect(sym.target).toBeCloseTo(sym.invalidation, 9);
    expect(sym.resolved).toBeGreaterThan(0);
    expect(sym.resolved).toBeLessThanOrEqual(1);
    // Long horizon / high volatility: conditional split tends to the
    // eventual-hit ratio dI/(dI+dT) = 0.2/(0.1+0.2) = 2/3.
    const long = finiteHorizonBarrierProbabilities(0.1, 0.2, 0.02, 100_000);
    expect(long.conditionalTarget).toBeCloseTo(2 / 3, 3);
    expect(long.resolved).toBeCloseTo(1, 6);
    // Short horizon favors the nearer line beyond the eventual
    // ratio: target twice as close resolves target-first more than
    // 2/3 of the time conditional on resolving at all. This is the
    // bias the old distance-only baseline missed.
    const short = finiteHorizonBarrierProbabilities(0.05, 0.1, 0.01, 10);
    expect(short.conditionalTarget).toBeGreaterThan(2 / 3);
    expect(short.resolved).toBeLessThan(0.5);
    // Mirror image: nearer invalidation flips the split.
    const mirror = finiteHorizonBarrierProbabilities(0.1, 0.05, 0.01, 10);
    expect(mirror.conditionalTarget).toBeLessThan(1 / 3);
    expect(mirror.conditionalTarget).toBeCloseTo(1 - short.conditionalTarget, 6);
    // Resolution probability grows with horizon and volatility.
    const base = finiteHorizonBarrierProbabilities(0.1, 0.1, 0.01, 10);
    expect(
      finiteHorizonBarrierProbabilities(0.1, 0.1, 0.01, 60).resolved,
    ).toBeGreaterThan(base.resolved);
    expect(
      finiteHorizonBarrierProbabilities(0.1, 0.1, 0.03, 10).resolved,
    ).toBeGreaterThan(base.resolved);
    // Degenerate inputs stay honest: no volatility, no resolution,
    // conditional falls back to the eventual ratio.
    const flat = finiteHorizonBarrierProbabilities(0.1, 0.3, 0, 60);
    expect(flat.resolved).toBe(0);
    expect(flat.conditionalTarget).toBeCloseTo(0.75, 9);
  });

  test("drift barrier lattice matches driftless baseline and drift sign", () => {
    // mu=0: lattice DP approximates the analytic finite-horizon
    // conditional (barrier absorption at grid points costs ~1-2pp).
    for (const [dT, dI, sigma, horizon] of [
      [0.1, 0.1, 0.02, 26],
      [0.05, 0.1, 0.01, 10],
      [0.2, 0.08, 0.03, 60],
      [0.15, 0.15, 0.015, 60],
    ] as const) {
      const analytic = finiteHorizonBarrierProbabilities(
        dT,
        dI,
        sigma,
        horizon,
      ).conditionalTarget;
      const lattice = driftBarrierConditional(dT, dI, sigma, horizon, 0);
      expect(Math.abs(lattice - analytic)).toBeLessThan(0.03);
    }
    // Drift toward the target raises the conditional, away lowers it.
    const base = driftBarrierConditional(0.1, 0.1, 0.02, 26, 0);
    expect(driftBarrierConditional(0.1, 0.1, 0.02, 26, 0.005)).toBeGreaterThan(base);
    expect(driftBarrierConditional(0.1, 0.1, 0.02, 26, -0.005)).toBeLessThan(base);
    // Long horizon tends to the scale-function eventual ratio:
    // mu=0.002, sigma=0.02, a=b=0.1 -> (1-e^-1)/(1-e^-2) = 0.731.
    expect(driftBarrierConditional(0.1, 0.1, 0.02, 100_000, 0.002)).toBeCloseTo(
      (1 - Math.exp(-1)) / (1 - Math.exp(-2)),
      2,
    );
  });

  test("decomposition partitions, contrasts stay in range, placebo deterministic", () => {
    const bars: Bar[] = [];
    let q = 4.6;
    let seed = 123456789;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 1600; i++) {
      const drift = Math.sin(i / 180) * 0.0012;
      const o = Math.exp(q);
      q += drift + (rand() - 0.5) * 0.03;
      const c = Math.exp(q);
      bars.push({
        t: 1_500_000_000 + i * 86400,
        o,
        h: Math.max(o, c) * (1 + rand() * 0.004),
        l: Math.min(o, c) * (1 - rand() * 0.004),
        c,
        v: 1000,
      });
    }
    const wf = walkForwardElliott(bars, "normal");
    expect(wf).not.toBeNull();
    if (!wf) return;
    const resolved = wf.targetFirst + wf.invalidationFirst;
    const dec = wf.decomposition;
    // Every decomposition axis partitions the resolved samples and
    // the headline expectation — pre-registered bins, no leakage.
    for (const rows of [
      dec.waveLabels,
      dec.directions,
      dec.distanceRatios,
      dec.legProgress,
    ]) {
      expect(rows.reduce((sum, r) => sum + r.resolved, 0)).toBe(resolved);
      expect(rows.reduce((sum, r) => sum + r.targetFirst, 0)).toBe(wf.targetFirst);
      expect(
        rows.reduce((sum, r) => sum + r.expectedTargetFirst, 0),
      ).toBeCloseTo(wf.expectedTargetFirst, 9);
      for (const r of rows) {
        expect(r.variance).toBeGreaterThanOrEqual(0);
        expect(r.variance).toBeLessThanOrEqual(r.resolved / 4 + 1e-9);
      }
    }
    expect(dec.waveLabels).toHaveLength(9);
    expect(dec.distanceRatios).toHaveLength(4);
    expect(dec.legProgress).toHaveLength(5);
    // Alternate contrast: paired subset is a subset of both sides.
    expect(dec.alternate.resolved).toBeLessThanOrEqual(dec.alternate.evaluated);
    expect(dec.alternate.paired.resolved).toBeLessThanOrEqual(
      Math.min(resolved, dec.alternate.resolved),
    );
    expect(dec.alternate.exclusions.reduce((sum, e) => sum + e.count, 0)).toBe(
      wf.evaluated - dec.alternate.evaluated,
    );
    // Placebo: 20 deterministic draws, means consistent, rerun equal.
    expect(dec.placebo.draws).toBe(20);
    expect(dec.placebo.drawExcesses).toHaveLength(20);
    expect(dec.placebo.meanResolved).toBeGreaterThanOrEqual(0);
    expect(dec.placebo.meanResolved).toBeLessThanOrEqual(wf.evaluated);
    const wf2 = walkForwardElliott(bars, "normal");
    expect(wf2?.decomposition.placebo.drawExcesses).toEqual(
      dec.placebo.drawExcesses,
    );
    // Drift baseline expectation is a count over resolved samples.
    expect(dec.drift.expectedTargetFirst).toBeGreaterThanOrEqual(0);
    expect(dec.drift.expectedTargetFirst).toBeLessThanOrEqual(resolved);
    expect(dec.drift.excess).toBeCloseTo(
      wf.targetFirst - dec.drift.expectedTargetFirst,
      9,
    );
    // Next-wave direction: evaluated + no-bias covers evaluated
    // samples with a horizon-end bar (all of them here).
    expect(dec.nextWave.evaluated + dec.nextWave.excludedNoBias).toBe(
      wf.evaluated,
    );
    expect(dec.nextWave.correct).toBeLessThanOrEqual(dec.nextWave.evaluated);
    expect(dec.nextWave.expectedCorrect).toBeGreaterThanOrEqual(0);
    expect(dec.nextWave.expectedCorrect).toBeLessThanOrEqual(
      dec.nextWave.evaluated,
    );
    // Scenario contrast (form-line / same-direction states the
    // headline test cannot score): rows partition its resolved
    // samples, excess is the identity, and its evaluated samples
    // come only from headline exclusions.
    const scenario = dec.scenario;
    expect(scenario.rows).toHaveLength(4);
    expect(scenario.rows.reduce((sum, r) => sum + r.resolved, 0)).toBe(
      scenario.resolved,
    );
    expect(scenario.rows.reduce((sum, r) => sum + r.targetFirst, 0)).toBe(
      scenario.targetFirst,
    );
    expect(
      scenario.rows.reduce((sum, r) => sum + r.expectedTargetFirst, 0),
    ).toBeCloseTo(scenario.expectedTargetFirst, 9);
    expect(scenario.excess).toBeCloseTo(
      scenario.targetFirst - scenario.expectedTargetFirst,
      9,
    );
    expect(scenario.resolved).toBeLessThanOrEqual(scenario.evaluated);
    expect(scenario.evaluated).toBeLessThanOrEqual(
      wf.sampled - wf.evaluated,
    );
    // Pooling two copies doubles counts and placebo draws.
    const pooled = poolWalkForwardResults([wf, wf]);
    expect(pooled?.targetFirst).toBe(wf.targetFirst * 2);
    expect(pooled?.decomposition.scenario.evaluated).toBe(
      scenario.evaluated * 2,
    );
    expect(
      pooled?.decomposition.scenario.rows.reduce(
        (sum, r) => sum + r.resolved,
        0,
      ),
    ).toBe(scenario.resolved * 2);
    expect(
      pooled?.decomposition.waveLabels.reduce((sum, r) => sum + r.resolved, 0),
    ).toBe(resolved * 2);
    expect(pooled?.decomposition.placebo.meanExcess).toBeCloseTo(
      dec.placebo.meanExcess * 2,
      9,
    );
  // 15s: the 1600-bar walk-forward runs ~3.8s -> ~5.5s since the
  // merged-candidate cap went 1200 -> 3000 (bench/RESULTS.md).
  }, 15000);

  test("decomposition verdict follows pre-registered thresholds", () => {
    const row = (
      label: string,
      resolved: number,
      perExcess: number,
    ): WalkForwardBreakdown => ({
      label,
      resolved,
      targetFirst: Math.round(resolved / 2 + perExcess * resolved),
      expectedTargetFirst: resolved / 2,
      variance: resolved / 4,
    });
    const mkWf = (
      waveLabels: WalkForwardBreakdown[],
      placeboPer: number | null,
    ): Pick<
      WalkForwardResult,
      "targetFirst" | "invalidationFirst" | "excessTargetFirst" | "decomposition"
    > => {
      const resolved = waveLabels.reduce((sum, r) => sum + r.resolved, 0);
      const excess = waveLabels.reduce(
        (sum, r) => sum + (r.targetFirst - r.expectedTargetFirst),
        0,
      );
      const empty = (labels: string[]) => labels.map((l) => row(l, 0, 0));
      return {
        targetFirst: Math.round(resolved / 2 + excess),
        invalidationFirst: resolved - Math.round(resolved / 2 + excess),
        excessTargetFirst: excess,
        decomposition: {
          waveLabels,
          directions: empty(["상승 카운트", "하락 카운트"]),
          distanceRatios: empty(["a", "b", "c", "d"]),
          legProgress: empty(["a", "b", "c", "d", "e"]),
          alternate: {
            evaluated: 0,
            resolved: 0,
            targetFirst: 0,
            expectedTargetFirst: 0,
            excess: 0,
            zScore: null,
            exclusions: [],
            paired: {
              resolved: 0,
              primaryTargetFirst: 0,
              primaryExpected: 0,
              altTargetFirst: 0,
              altExpected: 0,
            },
          },
          placebo: {
            draws: 20,
            meanResolved: resolved,
            meanTargetFirst: 0,
            meanExpected: 0,
            meanExcess: (placeboPer ?? 0) * resolved,
            sdExcess: 1,
            excessPerResolved: placeboPer,
            shareDrawsAtOrBelowPrimary: null,
            drawExcesses: [],
            drawResolved: [],
          },
          drift: {
            expectedTargetFirst: 0,
            excess: 0,
            zScore: null,
            meanMuTowardTargetSigma: null,
          },
          nextWave: {
            evaluated: 0,
            correct: 0,
            expectedCorrect: 0,
            excess: 0,
            zScore: null,
            excludedNoBias: 0,
            alternate: { evaluated: 0, correct: 0, expectedCorrect: 0, excess: 0 },
          },
          scenario: {
            evaluated: 0,
            resolved: 0,
            targetFirst: 0,
            expectedTargetFirst: 0,
            excess: 0,
            zScore: null,
            rows: empty(["5파 형태선", "B파 형태선", "같은 방향", "기타 형태선"]),
            exclusions: [],
          },
        },
      };
    };
    // Concentrated: one label deeply negative, siblings at baseline.
    expect(
      decompositionVerdict(
        mkWf([row("3파", 40, -0.2), row("5파", 40, 0), row("C파", 40, 0.01)], 0),
      ).kind,
    ).toBe("concentrated");
    // Uniform: every qualifying row negative, removal cannot restore.
    expect(
      decompositionVerdict(
        mkWf([row("3파", 40, -0.08), row("5파", 40, -0.06), row("C파", 40, -0.1)], 0),
      ).kind,
    ).toBe("uniform-negative");
    // Placebo bias wins even over a concentrated pattern.
    expect(
      decompositionVerdict(
        mkWf([row("3파", 40, -0.2), row("5파", 40, 0), row("C파", 40, 0.01)], -0.05),
      ).kind,
    ).toBe("placebo-bias");
    // Small cells: verdict withheld.
    expect(
      decompositionVerdict(mkWf([row("3파", 4, -0.2), row("5파", 4, 0)], 0)).kind,
    ).toBe("insufficient");
  });

  test("low-fit count no longer votes at half weight in the signal", () => {
    const bars = build(0, IMPULSE);
    const el = elliott(bars, "normal");
    expect(el).not.toBeNull();
    if (!el) return;
    const n = bars.length;
    const nulls = Array.from({ length: n }, () => null);
    const signalFor = (score: number) =>
      tradeSignal({
        bars,
        band: { mid: nulls, sigma: nulls, z: nulls },
        vwap: nulls,
        rsiSeries: nulls,
        macdHist: nulls,
        ma20: nulls,
        ma60: nulls,
        elliott: { ...el, score, alternates: [] },
        support: [],
        resistance: [],
      });
    const waveWeight = (score: number) =>
      signalFor(score).factors.find((f) => f.label === "엘리엇 파동")
        ?.weight ?? null;
    const high = waveWeight(80);
    const low = waveWeight(40);
    expect(high).not.toBeNull();
    expect(high).not.toBe(0);
    // The standalone fit<55 halving was removed after two frozen
    // holdouts failed to replicate it (+1.2 over 21 resolved, then
    // +0.6 over 24 with fit<55 the best bucket on that universe).
    expect(low).toBe(high);
    const lowDetail =
      signalFor(40).factors.find((f) => f.label === "엘리엇 파동")
        ?.detail ?? "";
    expect(lowDetail).not.toContain("55 미만");
  });

  test("strongly negative subdivision term no longer halves the wave vote", () => {
    const bars = build(0, IMPULSE);
    const el = elliott(bars, "normal");
    expect(el).not.toBeNull();
    if (!el) return;
    const n = bars.length;
    const nulls = Array.from({ length: n }, () => null);
    const signalFor = (subdivision: number) =>
      tradeSignal({
        bars,
        band: { mid: nulls, sigma: nulls, z: nulls },
        vwap: nulls,
        rsiSeries: nulls,
        macdHist: nulls,
        ma20: nulls,
        ma60: nulls,
        elliott: {
          ...el,
          score: 80,
          alternates: [],
          scoreParts: { ...el.scoreParts, subdivision },
        },
        support: [],
        resistance: [],
      });
    const wave = (subdivision: number) =>
      signalFor(subdivision).factors.find((f) => f.label === "엘리엇 파동");
    const neutral = wave(0);
    const negative = wave(-8);
    const mild = wave(-3);
    expect(neutral?.weight).not.toBe(0);
    // The <=-6 halving was removed after a frozen holdout on 20
    // unused symbols read excess +2.8 over 21 resolved on the
    // daily population it came from (second independent failure).
    expect(negative?.weight).toBe(neutral?.weight);
    expect(negative?.detail).not.toContain("세분 구조 점수 -8");
    expect(mild?.weight).toBe(neutral?.weight);
  });
  test("reference walk-forward counts sum and states partition", () => {
    // Weekly pseudo-random walk with drift regimes + monthly bars
    // aggregated from the same weeks. Accounting invariants only.
    const weekly: Bar[] = [];
    let q = 4.6;
    let seed = 987654321;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 900; i++) {
      const drift = Math.sin(i / 90) * 0.004;
      const o = Math.exp(q);
      q += drift + (rand() - 0.5) * 0.07;
      const c = Math.exp(q);
      weekly.push({
        t: 1_200_000_000 + i * 604_800,
        o,
        h: Math.max(o, c) * (1 + rand() * 0.01),
        l: Math.min(o, c) * (1 - rand() * 0.01),
        c,
        v: 1000,
      });
    }
    const monthly: Bar[] = [];
    for (let i = 0; i + 4 <= weekly.length; i += 4) {
      const chunk = weekly.slice(i, i + 4);
      monthly.push({
        t: chunk[0]?.t ?? 0,
        o: chunk[0]?.o ?? 0,
        h: Math.max(...chunk.map((b) => b.h)),
        l: Math.min(...chunk.map((b) => b.l)),
        c: chunk[chunk.length - 1]?.c ?? 0,
        v: 4000,
      });
    }
    const wf = walkForwardReference(weekly, monthly, "normal");
    expect(wf).not.toBeNull();
    if (!wf) return;
    expect(wf.horizonBars).toBe(26);
    expect(wf.sampled).toBeGreaterThan(0);
    expect(
      wf.targetFirst + wf.invalidationFirst + wf.ambiguous + wf.unresolved,
    ).toBe(wf.evaluated);
    const resolved = wf.targetFirst + wf.invalidationFirst;
    // Nesting-state breakdown partitions the same totals as buckets.
    expect(wf.states.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(wf.states.reduce((s, g) => s + g.targetFirst, 0)).toBe(
      wf.targetFirst,
    );
    expect(
      wf.states.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    // Era split (2020) partitions the same resolved totals.
    expect(wf.eras.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(wf.eras.reduce((s, g) => s + g.targetFirst, 0)).toBe(
      wf.targetFirst,
    );
    expect(
      wf.eras.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    expect(wf.exclusions.reduce((s, e) => s + e.count, 0)).toBe(
      wf.sampled - wf.evaluated,
    );
    // No daily bars supplied: no fine replay claimed.
    expect(wf.fineReplayed).toBe(0);
    // Daily fine replay: five interpolated days per week. Cutoffs
    // with >=250 daily bars before the next weekly bar replay the
    // displayed count's subdivision grading; accounting still
    // partitions, and wild daily bars AFTER every cutoff must not
    // change anything (no lookahead leak through the fine slice).
    const daily: Bar[] = [];
    for (const w of weekly) {
      for (let d = 0; d < 5; d++) {
        const c = w.o + ((w.c - w.o) * (d + 1)) / 5;
        daily.push({
          t: w.t + d * 86_400,
          o: d === 0 ? w.o : w.o + ((w.c - w.o) * d) / 5,
          h: Math.max(w.h, c),
          l: Math.min(w.l, c),
          c,
          v: 800,
        });
      }
    }
    const wfFine = walkForwardReference(weekly, monthly, "normal", daily);
    expect(wfFine).not.toBeNull();
    if (!wfFine) return;
    expect(wfFine.fineReplayed).toBeGreaterThan(0);
    expect(wfFine.fineReplayed).toBeLessThanOrEqual(wfFine.sampled);
    expect(
      wfFine.targetFirst +
        wfFine.invalidationFirst +
        wfFine.ambiguous +
        wfFine.unresolved,
    ).toBe(wfFine.evaluated);
    expect(wfFine.grades.reduce((s, g) => s + g.resolved, 0)).toBe(
      wfFine.targetFirst + wfFine.invalidationFirst,
    );
    const lastT = weekly[weekly.length - 1]?.t ?? 0;
    const wildFuture: Bar[] = Array.from({ length: 300 }, (_, i) => ({
      t: lastT + (i + 1) * 86_400,
      o: 1e6,
      h: 1e6,
      l: 1e6,
      c: 1e6,
      v: 1,
    }));
    const wfWild = walkForwardReference(weekly, monthly, "normal", [
      ...daily,
      ...wildFuture,
    ]);
    expect(wfWild?.evaluated).toBe(wfFine.evaluated);
    expect(wfWild?.targetFirst).toBe(wfFine.targetFirst);
    expect(wfWild?.invalidationFirst).toBe(wfFine.invalidationFirst);
    expect(wfWild?.fineReplayed).toBe(wfFine.fineReplayed);
    // Sensitivity readings: one per sensitivity that produced a
    // count, honest empty without monthly background bars.
    const readings = referenceSensitivityReadings(weekly, monthly, daily);
    expect(readings.length).toBeGreaterThan(0);
    expect(readings.length).toBeLessThanOrEqual(3);
    expect(new Set(readings.map((r) => r.sensitivity)).size).toBe(
      readings.length,
    );
    for (const r of readings) {
      expect([-1, 0, 1]).toContain(r.bias);
      expect(r.currentWave.length).toBeGreaterThan(0);
    }
    expect(referenceSensitivityReadings(weekly, undefined, daily)).toEqual([]);
    // Stability readings: 4/8-weeks-ago replays of the 기준 카운트,
    // honest empty without monthly background or enough history.
    // Future daily bars must not change past readings (no leak).
    const stab = referenceStabilityReadings(weekly, monthly, daily, "normal");
    expect(stab.length).toBeGreaterThan(0);
    expect(stab.length).toBeLessThanOrEqual(2);
    for (const r of stab) {
      expect([4, 8]).toContain(r.weeksAgo);
      expect([-1, 0, 1]).toContain(r.bias);
      expect(r.currentWave.length).toBeGreaterThan(0);
      expect(typeof r.sameStructure).toBe("boolean");
      // Same structure can still advance a wave, but a bias flip
      // inside the identical structure must be reported as such.
      if (r.sameStructure && !r.sameBias) expect(r.bias).not.toBe(0);
    }
    expect(
      referenceStabilityReadings(weekly, undefined, daily, "normal"),
    ).toEqual([]);
    expect(
      referenceStabilityReadings(weekly.slice(0, 50), monthly, daily, "normal"),
    ).toEqual([]);
    // Reference WF stability breakdown partitions too.
    expect(wf.stability.reduce((s, g) => s + g.resolved, 0)).toBe(resolved);
    expect(
      wf.stability.reduce((s, g) => s + g.expectedTargetFirst, 0),
    ).toBeCloseTo(wf.expectedTargetFirst, 9);
    // Too-short weekly/monthly history: honest null.
    expect(
      walkForwardReference(weekly.slice(0, 200), monthly, "normal"),
    ).toBeNull();
    expect(walkForwardReference(weekly, monthly.slice(0, 10), "normal")).toBeNull();
    // Three full reference replays (WF, fine WF, stability) exceed
    // bun's 5s default on a loaded machine.
  }, 60_000);

  test("signal walk-forward rows partition evaluated samples", () => {
    // Same synthetic regime walk as the reference WF test, with
    // daily bars interpolated inside each week. Accounting
    // invariants only — synthetic data proves no edge.
    const weekly: Bar[] = [];
    let q = 4.6;
    let seed = 246813579;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 900; i++) {
      const drift = Math.sin(i / 90) * 0.004;
      const o = Math.exp(q);
      q += drift + (rand() - 0.5) * 0.07;
      const c = Math.exp(q);
      weekly.push({
        t: 1_200_000_000 + i * 604_800,
        o,
        h: Math.max(o, c) * (1 + rand() * 0.01),
        l: Math.min(o, c) * (1 - rand() * 0.01),
        c,
        v: 1000,
      });
    }
    const monthly: Bar[] = [];
    for (let i = 0; i + 4 <= weekly.length; i += 4) {
      const chunk = weekly.slice(i, i + 4);
      monthly.push({
        t: chunk[0]?.t ?? 0,
        o: chunk[0]?.o ?? 0,
        h: Math.max(...chunk.map((b) => b.h)),
        l: Math.min(...chunk.map((b) => b.l)),
        c: chunk[chunk.length - 1]?.c ?? 0,
        v: 4000,
      });
    }
    const daily: Bar[] = [];
    for (const w of weekly) {
      for (let d = 0; d < 5; d++) {
        const c = w.o + ((w.c - w.o) * (d + 1)) / 5;
        daily.push({
          t: w.t + d * 86_400,
          o: d === 0 ? w.o : w.o + ((w.c - w.o) * d) / 5,
          h: Math.max(w.h, c),
          l: Math.min(w.l, c),
          c,
          v: 800,
        });
      }
    }
    const sig = walkForwardSignal(daily, weekly, monthly, "normal");
    expect(sig).not.toBeNull();
    if (!sig) return;
    expect(sig.horizonBars).toBe(20);
    expect(sig.evaluated).toBeGreaterThan(0);
    expect(sig.evaluated).toBeLessThanOrEqual(sig.sampled);
    // Verdict, gate, and score rows each partition the evaluated
    // samples exactly once.
    for (const rows of [sig.verdictRows, sig.gateRows, sig.scoreRows]) {
      expect(rows.reduce((s, r) => s + r.n, 0)).toBe(sig.evaluated);
      for (const r of rows) {
        expect(r.hits).toBeLessThanOrEqual(r.n);
        expect(r.barrierTargetFirst).toBeLessThanOrEqual(r.barrierResolved);
        expect(r.barrierExpected).toBeGreaterThanOrEqual(0);
        expect(r.barrierExpected).toBeLessThanOrEqual(r.barrierResolved);
        // R accounting: only samples with a valid target/stop pair,
        // resolved barrier samples are a subset.
        expect(r.rN).toBeLessThanOrEqual(r.n);
        expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
        expect(Number.isFinite(r.sumR)).toBe(true);
      }
    }
    // Unconditional baseline is the verdict rows' pooled mean.
    expect(sig.meanFwdAll).not.toBeNull();
    expect(
      sig.verdictRows.reduce((s, r) => s + r.sumFwd, 0) / sig.evaluated,
    ).toBeCloseTo(sig.meanFwdAll ?? 0, 12);
    // Directional verdicts are exactly the 방향 제안 gate row.
    const directional = sig.verdictRows
      .filter((r) => r.label !== "관망")
      .reduce((s, r) => s + r.n, 0);
    expect(sig.gateRows[0]?.n).toBe(directional);
    // Score buckets are the pre-registered eleven (re-cut at
    // ±18/24/30/36/45 for the ±30 strong-threshold candidate).
    expect(sig.scoreRows).toHaveLength(11);
    // Confirmation-strength rows partition exactly the directional
    // proposals (buy/sell x weak/strong wave confirmation).
    expect(sig.confirmRows).toHaveLength(4);
    expect(sig.confirmRows.reduce((s, r) => s + r.n, 0)).toBe(directional);
    for (const r of sig.confirmRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Plan-mechanics rows: promotion applied/not and stop-cap
    // applied/not each partition the directional proposals.
    expect(sig.planRows).toHaveLength(4);
    expect((sig.planRows[0]?.n ?? 0) + (sig.planRows[1]?.n ?? 0)).toBe(directional);
    expect((sig.planRows[2]?.n ?? 0) + (sig.planRows[3]?.n ?? 0)).toBe(directional);
    for (const r of sig.planRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Target/stop source rows: each half counts only directional
    // proposals that have that leg, so each half is <= directional.
    expect(sig.sourceRows).toHaveLength(5);
    expect((sig.sourceRows[0]?.n ?? 0) + (sig.sourceRows[1]?.n ?? 0)).toBeLessThanOrEqual(directional);
    expect(
      (sig.sourceRows[2]?.n ?? 0) +
        (sig.sourceRows[3]?.n ?? 0) +
        (sig.sourceRows[4]?.n ?? 0),
    ).toBeLessThanOrEqual(directional);
    // Stop-cap plan row and ATR-cap source row are the same samples.
    expect(sig.sourceRows[4]?.n).toBe(sig.planRows[2]?.n);
    for (const r of sig.sourceRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // RR buckets partition directional proposals that have an RR.
    expect(sig.rrRows).toHaveLength(3);
    expect(sig.rrRows.reduce((s, r) => s + r.n, 0)).toBeLessThanOrEqual(directional);
    for (const r of sig.rrRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Paired rows come in equal-n pairs scored on identical
    // samples: same forward sums, R is the comparison. The last
    // pair is the stop pair re-scored after the ATR cap.
    expect(sig.pairedRows).toHaveLength(6);
    expect(sig.pairedRows[0]?.n).toBe(sig.pairedRows[1]?.n);
    expect(sig.pairedRows[2]?.n).toBe(sig.pairedRows[3]?.n);
    expect(sig.pairedRows[4]?.n).toBe(sig.pairedRows[2]?.n);
    expect(sig.pairedRows[5]?.n).toBe(sig.pairedRows[3]?.n);
    expect(sig.pairedRows[0]?.sumFwd).toBeCloseTo(sig.pairedRows[1]?.sumFwd ?? 0, 12);
    expect(sig.pairedRows[2]?.sumFwd).toBeCloseTo(sig.pairedRows[3]?.sumFwd ?? 0, 12);
    expect(sig.pairedRows[4]?.sumFwd).toBeCloseTo(sig.pairedRows[5]?.sumFwd ?? 0, 12);
    for (const r of sig.pairedRows) {
      expect(r.n).toBeLessThanOrEqual(directional);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Entry pair: immediate vs pullback on identical samples.
    // Every pullback sample is R-scored (missed trade = R 0).
    expect(sig.entryRows).toHaveLength(2);
    expect(sig.gradeRows).toHaveLength(5);
    expect(sig.nestedRows).toHaveLength(5);
    // Exit pair: fixed stop vs breakeven-after-1R on identical
    // samples; the half-target variant is observation only and
    // may drop its own ambiguous samples.
    expect(sig.meanrevRows).toHaveLength(3);
    expect(sig.meanrevRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    // Wave-phase rows partition the directional proposals exactly
    // (추진 진행 / 눌림·마무리 / 말단·조정 시작 / 조정 세분 /
    // 카운트 없음).
    expect(sig.phaseRows).toHaveLength(5);
    expect(sig.phaseRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.phaseRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Gate-reason split partitions the wave-gated gate row
    // exactly (반대 강등 + 침묵 강등 = 파동 게이트 강등).
    expect(sig.gateSplitRows).toHaveLength(2);
    expect(sig.gateSplitRows.reduce((a, r) => a + r.n, 0)).toBe(
      sig.gateRows[1]?.n,
    );
    expect(sig.gateSplitRows.reduce((a, r) => a + r.sumFwd, 0)).toBeCloseTo(
      sig.gateRows[1]?.sumFwd ?? 0,
      12,
    );
    expect(sig.gateSplitRows.reduce((a, r) => a + r.rN, 0)).toBe(
      sig.gateRows[1]?.rN,
    );
    for (const r of sig.gateSplitRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Group-agreement rows partition the directional proposals
    // exactly (일치 1개 이하 / 2개 / 3개 이상).
    expect(sig.agreeRows).toHaveLength(3);
    expect(sig.agreeRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.agreeRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Trend-opposition rows partition the directional proposals
    // exactly (반대 강함 / 중립·약함 / 동행 강함).
    expect(sig.trendRows).toHaveLength(3);
    expect(sig.trendRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.trendRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Score-margin rows partition the directional proposals
    // exactly (18~24 / 24~30 / 30+).
    expect(sig.marginRows).toHaveLength(3);
    expect(sig.marginRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.marginRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Stop-distance rows cover only directional proposals that
    // carry a stop (<1xATR / 1~2xATR / >=2xATR), so they sum to
    // at most the directional count.
    expect(sig.stopDistRows).toHaveLength(3);
    expect(sig.stopDistRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.stopDistRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Target-distance rows cover only directional proposals that
    // carry a target (<2xATR / 2~4xATR / >=4xATR), so they sum
    // to at most the directional count.
    expect(sig.targetDistRows).toHaveLength(3);
    expect(sig.targetDistRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.targetDistRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Range-position (chase) rows partition the directional
    // proposals (추격 >=0.8 / 중간 0.5~0.8 / 역행 <0.5, signed
    // toward the proposal); only a zero-width 250-bar range
    // would drop a sample, so they sum to at most directional.
    expect(sig.chaseRows).toHaveLength(3);
    expect(sig.chaseRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.chaseRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Volatility-regime rows partition the directional proposals
    // (고변동 ratio >=1.3 / 준고변동 1.2~1.3 / 보통 0.77~1.2 /
    // 저변동 <0.77, recent 20-bar median true-range % over the
    // 250-bar median); only a non-positive ATR would drop a
    // sample, so they sum to at most directional.
    expect(sig.volRows).toHaveLength(4);
    expect(sig.volRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.volRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Volume-regime rows partition the directional proposals
    // with positive baseline volume (급증 ratio >=1.4 / 준급증
    // 1.2~1.4 / 보통 0.71~1.2 / 위축 <0.71, last-5-bar mean
    // volume over the prior 55-bar mean); volume-less samples
    // drop out, so they sum to at most directional. The
    // synthetic series has constant volume, so every sample
    // lands in 보통.
    expect(sig.volSurgeRows).toHaveLength(4);
    expect(sig.volSurgeRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    expect(sig.volSurgeRows[0]?.n).toBe(0);
    expect(sig.volSurgeRows[1]?.n).toBe(0);
    expect(sig.volSurgeRows[3]?.n).toBe(0);
    for (const r of sig.volSurgeRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Pivot-age rows partition the directional proposals with a
    // confirmed pivot (>=26w / 13~26w / 5~13w / <5w since the
    // last confirmed pivot of the 기준 카운트); count-less samples
    // drop out, so they sum to at most directional.
    expect(sig.pivotAgeRows).toHaveLength(4);
    expect(sig.pivotAgeRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.pivotAgeRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Opposing-alternate proximity rows partition every
    // directional proposal (near within 6 ranking points /
    // opposing alternate farther behind / no opposing alternate
    // / no count), so they sum to directional exactly.
    expect(sig.altRows).toHaveLength(4);
    expect(sig.altRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.altRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    expect(sig.exitRows).toHaveLength(3);
    expect(sig.exitRows[0]?.n).toBe(sig.exitRows[1]?.n);
    expect(sig.exitRows[0]?.sumFwd).toBeCloseTo(sig.exitRows[1]?.sumFwd ?? 0, 12);
    for (const r of sig.exitRows) {
      expect(r.n).toBeLessThanOrEqual(directional);
      expect(r.rN).toBe(r.n);
      expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Partial-exit pair: full exit at target 1 vs half carried to
    // target 2 (breakeven stop main axis, kept stop observation)
    // on identical samples; ambiguous-order samples drop out of
    // all three rows together.
    expect(sig.partialRows).toHaveLength(3);
    expect(sig.partialRows[0]?.n).toBe(sig.partialRows[1]?.n);
    expect(sig.partialRows[0]?.n).toBe(sig.partialRows[2]?.n);
    expect(sig.partialRows[0]?.sumFwd).toBeCloseTo(sig.partialRows[1]?.sumFwd ?? 0, 12);
    for (const r of sig.partialRows) {
      expect(r.n).toBeLessThanOrEqual(directional);
      expect(r.rN).toBe(r.n);
      expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Time-stop pair: 20-bar exit vs 60-bar hold (40-bar
    // observation) on identical samples; ambiguous-order samples
    // drop out of all three rows together, and the 60-bar row
    // resolves at least as many barriers as the 20-bar row.
    expect(sig.timeRows).toHaveLength(3);
    expect(sig.timeRows[0]?.n).toBe(sig.timeRows[1]?.n);
    expect(sig.timeRows[0]?.n).toBe(sig.timeRows[2]?.n);
    expect(sig.timeRows[0]?.sumFwd).toBeCloseTo(sig.timeRows[1]?.sumFwd ?? 0, 12);
    expect(sig.timeRows[1]?.barrierResolved).toBeGreaterThanOrEqual(
      sig.timeRows[0]?.barrierResolved ?? 0,
    );
    for (const r of sig.timeRows) {
      expect(r.n).toBeLessThanOrEqual(directional);
      expect(r.rN).toBe(r.n);
      expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Trailing-stop pair: fixed stop vs 1R trail (2R trail
    // observation) on identical samples; ambiguous-order samples
    // drop out of all three rows together, and the trailing rows
    // resolve at least as many barriers as the fixed row (their
    // stop only moves closer).
    expect(sig.trailingRows).toHaveLength(3);
    expect(sig.trailingRows[0]?.n).toBe(sig.trailingRows[1]?.n);
    expect(sig.trailingRows[0]?.n).toBe(sig.trailingRows[2]?.n);
    expect(sig.trailingRows[0]?.sumFwd).toBeCloseTo(
      sig.trailingRows[1]?.sumFwd ?? 0,
      12,
    );
    expect(sig.trailingRows[1]?.barrierResolved).toBeGreaterThanOrEqual(
      sig.trailingRows[0]?.barrierResolved ?? 0,
    );
    for (const r of sig.trailingRows) {
      expect(r.n).toBeLessThanOrEqual(directional);
      expect(r.rN).toBe(r.n);
      expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Fixed-multiple target / stop-width paired rows: equal-n
    // bundles on identical samples, same forward sums.
    expect(sig.fixedTargetRows).toHaveLength(3);
    expect(sig.stopWidthRows).toHaveLength(3);
    for (const rows of [sig.fixedTargetRows, sig.stopWidthRows]) {
      expect(rows[0]?.n).toBe(rows[1]?.n);
      expect(rows[0]?.n).toBe(rows[2]?.n);
      expect(rows[0]?.rN).toBe(rows[0]?.n);
      expect(rows[0]?.sumFwd).toBeCloseTo(rows[1]?.sumFwd ?? 0, 12);
      expect(rows[0]?.sumFwd).toBeCloseTo(rows[2]?.sumFwd ?? 0, 12);
      for (const r of rows) {
        expect(r.hits).toBeLessThanOrEqual(r.n);
        expect(r.barrierTargetFirst).toBeLessThanOrEqual(r.barrierResolved);
        expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
        expect(Number.isFinite(r.sumR)).toBe(true);
      }
    }
    // Short-term extension rows partition the directional
    // proposals (synthetic slice always has ATR and 5 bars).
    expect(sig.stretchRows).toHaveLength(3);
    expect(sig.stretchRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.stretchRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Signal-bar range rows partition the directional proposals
    // (synthetic slice always has ATR and a previous bar).
    expect(sig.climaxRows).toHaveLength(3);
    expect(sig.climaxRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.climaxRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Closing-streak rows partition the directional proposals.
    expect(sig.streakRows).toHaveLength(3);
    expect(sig.streakRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.streakRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Signal-bar close-location rows partition the directional
    // proposals (synthetic bars always have a positive range).
    expect(sig.closeRows).toHaveLength(3);
    expect(sig.closeRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.closeRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Signal-bar opening-gap rows partition the directional
    // proposals (synthetic bars have a positive ATR).
    expect(sig.gapRows).toHaveLength(3);
    expect(sig.gapRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.gapRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // MA20-distance rows partition the directional proposals
    // (synthetic slice always has 20 bars and a positive ATR).
    expect(sig.maDistRows).toHaveLength(3);
    expect(sig.maDistRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.maDistRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // MA20-slope rows partition the directional proposals
    // (synthetic slice always has 25 bars and a positive ATR).
    expect(sig.maSlopeRows).toHaveLength(3);
    expect(sig.maSlopeRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.maSlopeRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // RSI-heat rows partition the directional proposals
    // (synthetic slice always yields an RSI value).
    expect(sig.rsiRows).toHaveLength(3);
    expect(sig.rsiRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.rsiRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Anchored-VWAP-distance rows partition the directional
    // proposals (synthetic slice always yields an anchored
    // VWAP and a positive ATR).
    expect(sig.vwapDistRows).toHaveLength(3);
    expect(sig.vwapDistRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.vwapDistRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // MACD-opposition rows partition the directional proposals
    // (synthetic slice always yields a nonzero histogram).
    expect(sig.macdRows).toHaveLength(3);
    expect(sig.macdRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.macdRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // VWMA100-slope-opposition rows partition the directional
    // proposals (synthetic slice always yields a band mid with a
    // nonzero 10-bar slope).
    expect(sig.vwmaSlopeRows).toHaveLength(3);
    expect(sig.vwmaSlopeRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.vwmaSlopeRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // MA-arrangement-opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero
    // MA20-MA60 spread).
    expect(sig.maCrossRows).toHaveLength(3);
    expect(sig.maCrossRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.maCrossRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // 20-bar boundary breakout rows partition the directional
    // proposals (synthetic slice always has 21 bars and a
    // positive ATR).
    expect(sig.breakoutRows).toHaveLength(3);
    expect(sig.breakoutRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.breakoutRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // VWMA100 z-heat rows partition the directional proposals
    // (synthetic slice always yields a band z).
    expect(sig.zRows).toHaveLength(3);
    expect(sig.zRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.zRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    expect(sig.vwmaSideRows).toHaveLength(3);
    expect(sig.vwmaSideRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.vwmaSideRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Invalidation/form-line proximity-factor rows partition the
    // directional proposals (요인 없음 absorbs every sample
    // without the factor).
    expect(sig.invRows).toHaveLength(3);
    expect(sig.invRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.invRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Volume-factor rows partition the directional proposals
    // (요인 없음 absorbs every sample without the factor).
    expect(sig.volFactorRows).toHaveLength(3);
    expect(sig.volFactorRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.volFactorRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // 200-day-line position rows partition the directional
    // proposals (synthetic slice always yields a nonzero
    // close-vs-sma200 spread).
    expect(sig.ma200Rows).toHaveLength(3);
    expect(sig.ma200Rows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.ma200Rows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Stochastic-heat rows partition the directional proposals
    // (synthetic slice always yields a %K).
    expect(sig.stochRows).toHaveLength(3);
    expect(sig.stochRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.stochRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // ADX trend-strength rows partition the directional
    // proposals (synthetic slice always yields an ADX).
    expect(sig.adxRows).toHaveLength(3);
    expect(sig.adxRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.adxRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Bollinger %B heat rows partition the directional
    // proposals (synthetic slice always yields a nonzero band).
    expect(sig.bbRows).toHaveLength(3);
    expect(sig.bbRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.bbRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // CCI heat rows partition the directional proposals
    // (synthetic slice always yields a CCI).
    expect(sig.cciRows).toHaveLength(3);
    expect(sig.cciRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.cciRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Parabolic SAR opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero
    // close-vs-SAR spread).
    expect(sig.sarRows).toHaveLength(3);
    expect(sig.sarRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.sarRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Ichimoku cloud opposition rows partition the directional
    // proposals (synthetic slice always yields a cloud).
    expect(sig.ichiRows).toHaveLength(3);
    expect(sig.ichiRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.ichiRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // DMI direction opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero DI
    // spread).
    expect(sig.dmiRows).toHaveLength(3);
    expect(sig.dmiRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.dmiRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // MFI heat rows partition the directional proposals
    // (synthetic slice always yields an MFI: volume is nonzero).
    expect(sig.mfiRows).toHaveLength(3);
    expect(sig.mfiRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.mfiRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Aroon direction opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero Aroon
    // spread).
    expect(sig.aroonRows).toHaveLength(3);
    expect(sig.aroonRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.aroonRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // CMF direction opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero CMF:
    // volume is nonzero and closes sit off mid-range).
    expect(sig.cmfRows).toHaveLength(3);
    expect(sig.cmfRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.cmfRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Force Index direction opposition rows partition the
    // directional proposals (synthetic slice always yields a
    // nonzero Force Index: closes move and volume is nonzero).
    expect(sig.forceRows).toHaveLength(3);
    expect(sig.forceRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.forceRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // TSI direction opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero TSI:
    // closes move every bar).
    expect(sig.tsiRows).toHaveLength(3);
    expect(sig.tsiRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    for (const r of sig.tsiRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Chaikin Oscillator direction opposition rows partition
    // the directional proposals with nonzero volume (synthetic
    // slice always yields a nonzero oscillator).
    expect(sig.chaikinRows).toHaveLength(3);
    expect(sig.chaikinRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.chaikinRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Awesome Oscillator direction opposition rows partition
    // the directional proposals (synthetic slice always yields
    // a nonzero AO once 34 bars exist).
    expect(sig.aoRows).toHaveLength(3);
    expect(sig.aoRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.aoRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Vortex Indicator direction opposition rows partition the
    // directional proposals (synthetic slice always yields an
    // unequal VI pair once 14 bars exist).
    expect(sig.vortexRows).toHaveLength(3);
    expect(sig.vortexRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.vortexRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // On-Balance Volume direction opposition rows partition
    // the directional proposals (synthetic slice carries
    // volume, so the OBV spread is nonzero once the EMA20
    // signal seeds).
    expect(sig.obvRows).toHaveLength(3);
    expect(sig.obvRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.obvRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // TRIX direction opposition rows partition the directional
    // proposals (synthetic slice always yields a nonzero TRIX
    // once the triple EMA15 seeds complete).
    expect(sig.trixRows).toHaveLength(3);
    expect(sig.trixRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.trixRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Ultimate Oscillator direction opposition rows partition
    // the directional proposals (synthetic slice always yields
    // a UO once 28 buying-pressure bars exist; exactly-50
    // reads enter no row).
    expect(sig.uoRows).toHaveLength(3);
    expect(sig.uoRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.uoRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Know Sure Thing direction opposition rows partition the
    // directional proposals (synthetic slice always yields a
    // KST once the ROC30 SMA15 completes; zero reads enter no
    // row).
    expect(sig.kstRows).toHaveLength(3);
    expect(sig.kstRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.kstRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Chande Momentum Oscillator direction opposition rows
    // partition the directional proposals (synthetic slice
    // always yields a CMO once 14 close changes exist; zero
    // reads enter no row).
    expect(sig.cmoRows).toHaveLength(3);
    expect(sig.cmoRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.cmoRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Relative Vigor Index direction opposition rows partition
    // the directional proposals (synthetic slice always yields
    // an RVI once 10 smoothed body/range values exist; zero
    // reads enter no row).
    expect(sig.rviRows).toHaveLength(3);
    expect(sig.rviRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.rviRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // DeMarker direction opposition rows partition the
    // directional proposals (synthetic slice always yields a
    // DeMarker once 14 high/low expansions exist; exactly-0.5
    // reads enter no row).
    expect(sig.demRows).toHaveLength(3);
    expect(sig.demRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.demRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Elder Ray direction opposition rows partition the
    // directional proposals (synthetic slice always yields a
    // combined power once the EMA13 seeds; zero reads enter
    // no row).
    expect(sig.elderRows).toHaveLength(3);
    expect(sig.elderRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.elderRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Schaff Trend Cycle direction opposition rows partition
    // the directional proposals (synthetic slice always yields
    // an STC once the second stochastic completes; exactly-50
    // reads enter no row).
    expect(sig.stcRows).toHaveLength(3);
    expect(sig.stcRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.stcRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // DPO direction opposition rows partition the directional
    // proposals (synthetic slice always yields a DPO once the
    // shifted SMA20 exists; zero reads enter no row).
    expect(sig.dpoRows).toHaveLength(3);
    expect(sig.dpoRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.dpoRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Supertrend direction opposition rows partition the
    // directional proposals (synthetic slice always yields a
    // Supertrend value once ATR seeds; zero reads enter no
    // row).
    expect(sig.supertrendRows).toHaveLength(3);
    expect(
      sig.supertrendRows.reduce((a, r) => a + r.n, 0),
    ).toBeLessThanOrEqual(directional);
    for (const r of sig.supertrendRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // SMI direction opposition rows partition the directional
    // proposals (synthetic slice always yields an SMI once
    // both EMA seeds complete; zero reads enter no row).
    expect(sig.smiRows).toHaveLength(3);
    expect(sig.smiRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.smiRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // EMV direction opposition rows partition the directional
    // proposals (synthetic slice always yields an EMV once 14
    // raw values exist; zero reads enter no row).
    expect(sig.emvRows).toHaveLength(3);
    expect(sig.emvRows.reduce((a, r) => a + r.n, 0)).toBeLessThanOrEqual(
      directional,
    );
    for (const r of sig.emvRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Klinger direction opposition rows partition the
    // directional proposals (synthetic slice always yields a
    // Klinger value once the EMA55 seed completes; zero reads
    // enter no row).
    expect(sig.klingerRows).toHaveLength(3);
    expect(
      sig.klingerRows.reduce((a, r) => a + r.n, 0),
    ).toBeLessThanOrEqual(directional);
    for (const r of sig.klingerRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Fisher Transform direction opposition rows partition
    // the directional proposals (synthetic slice always
    // yields a Fisher value once 10 midpoints exist; zero
    // reads enter no row).
    expect(sig.fisherRows).toHaveLength(3);
    expect(
      sig.fisherRows.reduce((a, r) => a + r.n, 0),
    ).toBeLessThanOrEqual(directional);
    for (const r of sig.fisherRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // WaveTrend direction opposition rows partition the
    // directional proposals (synthetic slice always yields
    // a WaveTrend value once the EMA21 seed completes; zero
    // reads enter no row).
    expect(sig.wavetrendRows).toHaveLength(3);
    expect(
      sig.wavetrendRows.reduce((a, r) => a + r.n, 0),
    ).toBeLessThanOrEqual(directional);
    for (const r of sig.wavetrendRows) {
      expect(r.hits).toBeLessThanOrEqual(r.n);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Both bundles share the chosen-plan control outcome where
    // both are populated on the same samples is NOT guaranteed
    // (ambiguous exclusion is per bundle), so no cross-bundle
    // equality is asserted.
    // Every directional proposal lands in exactly one grade row
    // and one nested-state row.
    expect(sig.gradeRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    expect(sig.nestedRows.reduce((a, r) => a + r.n, 0)).toBe(directional);
    expect(sig.entryRows[0]?.n).toBe(sig.entryRows[1]?.n);
    expect(sig.entryRows[0]?.sumFwd).toBeCloseTo(sig.entryRows[1]?.sumFwd ?? 0, 12);
    expect(sig.entryRows[1]?.rN).toBe(sig.entryRows[1]?.n);
    for (const r of sig.entryRows) {
      expect(r.n).toBeLessThanOrEqual(directional);
      expect(r.rN).toBeLessThanOrEqual(r.n);
      expect(r.barrierResolved).toBeLessThanOrEqual(r.rN);
      expect(Number.isFinite(r.sumR)).toBe(true);
    }
    // Repaint transitions: one per evaluated cutoff, categories
    // partition the counted transitions, and each counted
    // transition lands in exactly one row of each cause split
    // (provisional / margin / grade / nested = 4 group rows).
    const rp = sig.repaint;
    expect(rp.transitions).toBe(sig.evaluated);
    const rpCounted =
      rp.same + rp.advanced + rp.originChanged + rp.directionFlipped;
    expect(rpCounted + rp.vanished + rp.appeared).toBeLessThanOrEqual(
      rp.transitions,
    );
    expect(rp.biasFlips).toBeLessThanOrEqual(rpCounted);
    expect(rp.groups.reduce((a, g) => a + g.n, 0)).toBe(rpCounted * 4);
    expect(rp.groups.reduce((a, g) => a + g.repaint, 0)).toBe(
      (rp.originChanged + rp.directionFlipped) * 4,
    );
    expect(rp.signedFwdN).toBeLessThanOrEqual(rpCounted);
    expect(Number.isFinite(rp.signedFwdSum)).toBe(true);
    // Near-opposing-alternate confidence A/B partitions the
    // base directional claims into claimed + near, on every
    // counter (hits, signed sum, repaint).
    const ac = sig.altConfidence;
    expect(ac.claimed + ac.near).toBe(ac.base);
    expect(ac.claimedHits + ac.nearHits).toBe(ac.baseHits);
    expect(ac.claimedRepaint + ac.nearRepaint).toBe(ac.baseRepaint);
    expect(ac.claimedSignedSum + ac.nearSignedSum).toBeCloseTo(
      ac.baseSignedSum,
      12,
    );
    expect(ac.base).toBeLessThanOrEqual(rp.signedFwdN);
    expect(ac.baseHits).toBeLessThanOrEqual(ac.base);
    expect(ac.baseRepaint).toBeLessThanOrEqual(ac.base);
    // Pooling two copies doubles counts, keeps the mean.
    const pooled = poolSignalWalkForward([sig, sig]);
    expect(pooled?.evaluated).toBe(sig.evaluated * 2);
    expect(pooled?.gateRows[0]?.rN).toBe((sig.gateRows[0]?.rN ?? 0) * 2);
    expect(pooled?.gateRows[0]?.sumR).toBeCloseTo((sig.gateRows[0]?.sumR ?? 0) * 2, 12);
    expect(pooled?.meanFwdAll).toBeCloseTo(sig.meanFwdAll ?? 0, 12);
    expect(pooled?.repaint.transitions).toBe(sig.repaint.transitions * 2);
    expect(pooled?.repaint.originChanged).toBe(sig.repaint.originChanged * 2);
    expect(pooled?.repaint.groups[0]?.n).toBe((sig.repaint.groups[0]?.n ?? 0) * 2);
    expect(pooled?.altConfidence.base).toBe(sig.altConfidence.base * 2);
    expect(pooled?.altConfidence.claimed).toBe(sig.altConfidence.claimed * 2);
    expect(pooled?.altConfidence.nearRepaint).toBe(
      sig.altConfidence.nearRepaint * 2,
    );
    expect(poolSignalWalkForward([])).toBeNull();
    // Too-short history: honest null, no invented samples.
    expect(
      walkForwardSignal(daily.slice(0, 300), weekly, monthly, "normal"),
    ).toBeNull();
    expect(
      walkForwardSignal(daily, weekly.slice(0, 200), monthly, "normal"),
    ).toBeNull();
  }, 60_000);

  test("adx reads strong on a steady trend and zero on flat bars", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v: 1000,
    });
    const trending = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i));
    const flat = Array.from({ length: 80 }, (_, i) => mk(100, i));
    const trendAdx = adx(trending, 14);
    const flatAdx = adx(flat, 14);
    expect(trendAdx[26]).toBeNull();
    expect(trendAdx[27]).not.toBeNull();
    expect(trendAdx[79] ?? 0).toBeGreaterThan(25);
    expect(flatAdx[79]).toBe(0);
    expect(adx(trending.slice(0, 20), 14).every((v) => v == null)).toBe(true);
  });

  test("cci reads heated on a steady trend and null on flat bars", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v: 1000,
    });
    const trending = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i));
    const flat = Array.from({ length: 80 }, (_, i) => mk(100, i));
    const trendCci = cci(trending, 20);
    const flatCci = cci(flat, 20);
    expect(trendCci[18]).toBeNull();
    expect(trendCci[19]).not.toBeNull();
    expect(trendCci[79] ?? 0).toBeGreaterThan(100);
    expect(flatCci[79]).toBeNull();
    expect(cci(trending.slice(0, 10), 20).every((v) => v == null)).toBe(true);
  });

  test("parabolic SAR trails under an uptrend, over a downtrend, flips on reversal", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v: 1000,
    });
    const up = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i));
    const down = Array.from({ length: 80 }, (_, i) => mk(100 * 0.99 ** i, i));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400, o: 100, h: 100, l: 100, c: 100, v: 1000,
    }));
    const upSar = parabolicSar(up);
    const downSar = parabolicSar(down);
    const flatSar = parabolicSar(flat);
    expect(upSar[0]).toBeNull();
    expect(upSar[79] ?? Infinity).toBeLessThan(up[79]?.c ?? 0);
    expect(downSar[79] ?? 0).toBeGreaterThan(down[79]?.c ?? Infinity);
    expect(flatSar[79]).toBe(100);
    // Sharp reversal: SAR ends over the close after the drop.
    const reversal = [
      ...Array.from({ length: 40 }, (_, i) => mk(100 * 1.01 ** i, i)),
      ...Array.from({ length: 40 }, (_, i) => mk(148 * 0.97 ** (i + 1), 40 + i)),
    ];
    const revSar = parabolicSar(reversal);
    expect(revSar[79] ?? 0).toBeGreaterThan(reversal[79]?.c ?? Infinity);
    expect(parabolicSar(up.slice(0, 1)).every((v) => v == null)).toBe(true);
  });

  test("ichimoku cloud trails under an uptrend and over a downtrend", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v: 1000,
    });
    const up = Array.from({ length: 120 }, (_, i) => mk(100 * 1.01 ** i, i));
    const down = Array.from({ length: 120 }, (_, i) => mk(100 * 0.99 ** i, i));
    const upCloud = ichimokuCloud(up);
    const downCloud = ichimokuCloud(down);
    // Cloud needs 52 bars of span B plus the 26-bar shift.
    expect(upCloud.top[76]).toBeNull();
    expect(upCloud.top[77]).not.toBeNull();
    expect(upCloud.top[119] ?? Infinity).toBeLessThan(up[119]?.c ?? 0);
    expect(upCloud.bottom[119] ?? Infinity).toBeLessThanOrEqual(
      upCloud.top[119] ?? 0,
    );
    expect(downCloud.bottom[119] ?? 0).toBeGreaterThan(down[119]?.c ?? Infinity);
    expect(
      ichimokuCloud(up.slice(0, 60)).top.every((v) => v == null),
    ).toBe(true);
  });

  test("dmi plus line leads on an uptrend, minus on a downtrend, flat reads 0/0", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v: 1000,
    });
    const up = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i));
    const down = Array.from({ length: 80 }, (_, i) => mk(100 * 0.99 ** i, i));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400, o: 100, h: 100, l: 100, c: 100, v: 1000,
    }));
    const upDi = dmi(up, 14);
    const downDi = dmi(down, 14);
    const flatDi = dmi(flat, 14);
    expect(upDi.plus[13]).toBeNull();
    expect(upDi.plus[14]).not.toBeNull();
    expect(upDi.plus[79] ?? 0).toBeGreaterThan(upDi.minus[79] ?? Infinity);
    expect(downDi.minus[79] ?? 0).toBeGreaterThan(downDi.plus[79] ?? Infinity);
    expect(flatDi.plus[79]).toBe(0);
    expect(flatDi.minus[79]).toBe(0);
    expect(dmi(up.slice(0, 10), 14).plus.every((v) => v == null)).toBe(true);
  });

  test("mfi reads heated on a steady trend, cold on a decline, null without volume", () => {
    const mk = (c: number, i: number, v = 1000): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v,
    });
    const up = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i));
    const down = Array.from({ length: 80 }, (_, i) => mk(100 * 0.99 ** i, i));
    const noVol = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i, 0));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400, o: 100, h: 100, l: 100, c: 100, v: 1000,
    }));
    const upMfi = mfi(up, 14);
    expect(upMfi[13]).toBeNull();
    expect(upMfi[14]).not.toBeNull();
    expect(upMfi[79]).toBe(100);
    expect(mfi(down, 14)[79]).toBe(0);
    expect(mfi(noVol, 14)[79]).toBeNull();
    expect(mfi(flat, 14)[79]).toBeNull();
    expect(mfi(up.slice(0, 10), 14).every((v) => v == null)).toBe(true);
  });

  test("aroon reads up-dominant on a steady trend, down on a decline, tied on flat bars", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c * 1.005,
      l: c * 0.995,
      c,
      v: 1000,
    });
    const up = Array.from({ length: 80 }, (_, i) => mk(100 * 1.01 ** i, i));
    const down = Array.from({ length: 80 }, (_, i) => mk(100 * 0.99 ** i, i));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400, o: 100, h: 100, l: 100, c: 100, v: 1000,
    }));
    const upAr = aroon(up, 25);
    expect(upAr.up[24]).toBeNull();
    expect(upAr.up[25]).toBe(100);
    expect(upAr.up[79]).toBe(100);
    expect(upAr.down[79]).toBe(0);
    const downAr = aroon(down, 25);
    expect(downAr.down[79]).toBe(100);
    expect(downAr.up[79]).toBe(0);
    const flatAr = aroon(flat, 25);
    expect(flatAr.up[79]).toBe(100);
    expect(flatAr.down[79]).toBe(100);
    expect(aroon(up.slice(0, 10), 25).up.every((v) => v == null)).toBe(true);
  });

  test("cmf reads +1 on high closes, -1 on low closes, 0 mid-range, null without volume", () => {
    const mk = (c: number, i: number, v = 1000): Bar => ({
      t: i * 86_400,
      o: 100,
      h: 101,
      l: 99,
      c,
      v,
    });
    const highClose = Array.from({ length: 80 }, (_, i) => mk(101, i));
    const lowClose = Array.from({ length: 80 }, (_, i) => mk(99, i));
    const midClose = Array.from({ length: 80 }, (_, i) => mk(100, i));
    const noVol = Array.from({ length: 80 }, (_, i) => mk(101, i, 0));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400, o: 100, h: 100, l: 100, c: 100, v: 1000,
    }));
    const upCmf = chaikinMoneyFlow(highClose, 20);
    expect(upCmf[18]).toBeNull();
    expect(upCmf[19]).toBe(1);
    expect(upCmf[79]).toBe(1);
    expect(chaikinMoneyFlow(lowClose, 20)[79]).toBe(-1);
    expect(chaikinMoneyFlow(midClose, 20)[79]).toBe(0);
    expect(chaikinMoneyFlow(flat, 20)[79]).toBe(0);
    expect(chaikinMoneyFlow(noVol, 20)[79]).toBeNull();
    expect(
      chaikinMoneyFlow(highClose.slice(0, 10), 20).every((v) => v == null),
    ).toBe(true);
  });

  test("force index is positive on rising closes, negative on falling, 0 without volume", () => {
    const mk = (c: number, i: number, v = 1000): Bar => ({
      t: i * 86_400,
      o: c,
      h: c + 1,
      l: c - 1,
      c,
      v,
    });
    const rising = Array.from({ length: 80 }, (_, i) => mk(100 + i, i));
    const falling = Array.from({ length: 80 }, (_, i) => mk(200 - i, i));
    const flat = Array.from({ length: 80 }, (_, i) => mk(100, i));
    const noVol = Array.from({ length: 80 }, (_, i) => mk(100 + i, i, 0));
    const upFi = forceIndex(rising, 13);
    expect(upFi[12]).toBeNull();
    expect(upFi[13]).toBe(1000);
    expect(upFi[79]).toBeCloseTo(1000, 9);
    expect(forceIndex(falling, 13)[79]).toBeCloseTo(-1000, 9);
    expect(forceIndex(flat, 13)[79]).toBe(0);
    expect(forceIndex(noVol, 13)[79]).toBe(0);
    expect(
      forceIndex(rising.slice(0, 10), 13).every((v) => v == null),
    ).toBe(true);
  });

  test("TSI is +100 on steadily rising closes, -100 falling, 0 flat", () => {
    const mk = (c: number, i: number): Bar => ({
      t: i * 86_400,
      o: c,
      h: c + 1,
      l: c - 1,
      c,
      v: 1000,
    });
    const rising = Array.from({ length: 80 }, (_, i) => mk(100 + i, i));
    const falling = Array.from({ length: 80 }, (_, i) => mk(200 - i, i));
    const flat = Array.from({ length: 80 }, (_, i) => mk(100, i));
    const upTsi = trueStrengthIndex(rising, 25, 13);
    expect(upTsi[36]).toBeNull();
    expect(upTsi[37]).toBeCloseTo(100, 9);
    expect(upTsi[79]).toBeCloseTo(100, 9);
    expect(trueStrengthIndex(falling, 25, 13)[79]).toBeCloseTo(-100, 9);
    expect(trueStrengthIndex(flat, 25, 13)[79]).toBe(0);
    expect(
      trueStrengthIndex(rising.slice(0, 30), 25, 13).every((v) => v == null),
    ).toBe(true);
  });

  test("Chaikin Oscillator tracks money-flow momentum sign", () => {
    const highClose = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 101 + i,
      l: 99 + i,
      c: 101 + i,
      v: 1000,
    }));
    const lowClose = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 200 - i,
      h: 201 - i,
      l: 199 - i,
      c: 199 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 101,
      l: 99,
      c: 100,
      v: 1000,
    }));
    const noVol = highClose.map((b) => ({ ...b, v: 0 }));
    const up = chaikinOscillator(highClose, 3, 10);
    expect(up[8]).toBeNull();
    // A/D rises by 1000/bar; EMA3-EMA10 settles at
    // 1000 x (lag10 - lag3) = 1000 x 3.5.
    expect(up[79]).toBeCloseTo(3500, 1);
    expect(chaikinOscillator(lowClose, 3, 10)[79]).toBeCloseTo(-3500, 1);
    expect(chaikinOscillator(flat, 3, 10)[79]).toBe(0);
    expect(chaikinOscillator(noVol, 3, 10)[79]).toBe(0);
    expect(
      chaikinOscillator(highClose.slice(0, 9), 3, 10).every((v) => v == null),
    ).toBe(true);
  });

  test("Awesome Oscillator tracks median-price momentum sign", () => {
    const rising = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 101 + i,
      l: 99 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 200 - i,
      h: 201 - i,
      l: 199 - i,
      c: 200 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 101,
      l: 99,
      c: 100,
      v: 1000,
    }));
    const up = awesomeOscillator(rising, 5, 34);
    expect(up[32]).toBeNull();
    // Median rises 1/bar; SMA5 lags 2 bars, SMA34 lags 16.5.
    expect(up[79]).toBeCloseTo(14.5, 6);
    expect(awesomeOscillator(falling, 5, 34)[79]).toBeCloseTo(-14.5, 6);
    expect(awesomeOscillator(flat, 5, 34)[79]).toBe(0);
    expect(
      awesomeOscillator(rising.slice(0, 33), 5, 34).every((v) => v == null),
    ).toBe(true);
  });

  test("Vortex Indicator tracks cross-bar extreme arrangement", () => {
    const rising = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 101 + i,
      l: 99 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 200 - i,
      h: 201 - i,
      l: 199 - i,
      c: 200 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 101,
      l: 99,
      c: 100,
      v: 1000,
    }));
    const zeroRange = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = vortexIndicator(rising, 14);
    expect(up.plus[13]).toBeNull();
    // Rising 1/bar with ±1 range: VM+ = 3, VM- = 1, TR = 2.
    expect(up.plus[79]).toBeCloseTo(1.5, 6);
    expect(up.minus[79]).toBeCloseTo(0.5, 6);
    const down = vortexIndicator(falling, 14);
    expect(down.plus[79]).toBeCloseTo(0.5, 6);
    expect(down.minus[79]).toBeCloseTo(1.5, 6);
    const flatVi = vortexIndicator(flat, 14);
    expect(flatVi.plus[79]).toBe(1);
    expect(flatVi.minus[79]).toBe(1);
    expect(
      vortexIndicator(zeroRange, 14).plus.every((v) => v == null),
    ).toBe(true);
    expect(
      vortexIndicator(rising.slice(0, 14), 14).plus.every((v) => v == null),
    ).toBe(true);
  });

  test("On-Balance Volume accumulates signed volume vs its EMA", () => {
    const rising = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 101 + i,
      l: 99 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 200 - i,
      h: 201 - i,
      l: 199 - i,
      c: 200 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 101,
      l: 99,
      c: 100,
      v: 1000,
    }));
    const zeroVolume = rising.map((b) => ({ ...b, v: 0 }));
    const up = onBalanceVolume(rising, 20);
    expect(up.obv[0]).toBe(0);
    expect(up.obv[79]).toBe(79_000);
    expect(up.signal[18]).toBeNull();
    // OBV rises 1000/bar; the EMA20 lags it, so the spread is
    // positive once seeded.
    expect((up.obv[79] ?? 0) - (up.signal[79] ?? 0)).toBeGreaterThan(0);
    const down = onBalanceVolume(falling, 20);
    expect(down.obv[79]).toBe(-79_000);
    expect((down.obv[79] ?? 0) - (down.signal[79] ?? 0)).toBeLessThan(0);
    const flatObv = onBalanceVolume(flat, 20);
    expect(flatObv.obv[79]).toBe(0);
    expect(flatObv.signal[79]).toBe(0);
    const fx = onBalanceVolume(zeroVolume, 20);
    expect(fx.obv[79]).toBe(0);
    expect(fx.signal[79]).toBe(0);
    expect(
      onBalanceVolume(rising.slice(0, 19), 20).signal.every((v) => v == null),
    ).toBe(true);
  });

  test("TRIX tracks triple-smoothed momentum sign, 0 flat, null while seeding", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 101 + i,
      l: 99 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 221 - i,
      l: 219 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 101,
      l: 99,
      c: 100,
      v: 1000,
    }));
    const up = trix(rising, 15);
    // Third EMA15 seed lands at bar 42 (14*3); the first 1-bar
    // change of the triple-smoothed level reads at bar 43.
    expect(up[42]).toBeNull();
    expect(up[43]).not.toBeNull();
    expect(up[119] ?? 0).toBeGreaterThan(0);
    expect(trix(falling, 15)[119] ?? 0).toBeLessThan(0);
    expect(trix(flat, 15)[119]).toBe(0);
    expect(trix(rising.slice(0, 43), 15).every((v) => v == null)).toBe(true);
  });

  test("Ultimate Oscillator reads buying-pressure share, 50 flat, null while seeding", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.1 + i,
      l: 98.1 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 221.9 - i,
      l: 219.9 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = ultimateOscillator(rising, 7, 14, 28);
    // 28 buying-pressure bars (bars 1..28) complete at bar 28.
    expect(up[27]).toBeNull();
    expect(up[28]).not.toBeNull();
    expect(up[119] ?? 0).toBeGreaterThan(90);
    expect(ultimateOscillator(falling, 7, 14, 28)[119] ?? 100).toBeLessThan(10);
    expect(ultimateOscillator(flat, 7, 14, 28)[119]).toBe(50);
    expect(
      ultimateOscillator(rising.slice(0, 28), 7, 14, 28).every(
        (v) => v == null,
      ),
    ).toBe(true);
  });

  test("know sure thing sign follows the trend and seeds at bar 44", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.1 + i,
      l: 98.1 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 221.9 - i,
      l: 219.9 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = knowSureThing(rising);
    // ROC30 smoothed by SMA15 completes at bar 30 + 15 - 1.
    expect(up[43]).toBeNull();
    expect(up[44]).not.toBeNull();
    expect(up[119] ?? 0).toBeGreaterThan(0);
    expect(knowSureThing(falling)[119] ?? 0).toBeLessThan(0);
    expect(knowSureThing(flat)[119]).toBe(0);
    expect(knowSureThing(rising.slice(0, 44)).every((v) => v == null)).toBe(
      true,
    );
  });

  test("chande momentum oscillator sign follows the trend and seeds at bar 14", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.1 + i,
      l: 98.1 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 221.9 - i,
      l: 219.9 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = chandeMomentumOscillator(rising, 14);
    // 14 close changes (bars 1..14) complete at bar 14; a
    // one-directional run saturates at +100 / -100.
    expect(up[13]).toBeNull();
    expect(up[14]).toBe(100);
    expect(up[119]).toBe(100);
    expect(chandeMomentumOscillator(falling, 14)[119]).toBe(-100);
    expect(chandeMomentumOscillator(flat, 14)[119]).toBe(0);
    expect(
      chandeMomentumOscillator(rising.slice(0, 14), 14).every(
        (v) => v == null,
      ),
    ).toBe(true);
  });

  test("relative vigor index sign follows the bar body and seeds at bar 12", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 99 + i,
      h: 100.5 + i,
      l: 98.5 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 221 - i,
      h: 221.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = relativeVigorIndex(rising, 10);
    // 4-bar smoothing completes at bar 3; 10 smoothed values
    // complete at bar 12. Body 1 over range 2 reads +0.5.
    expect(up[11]).toBeNull();
    expect(up[12]).toBeCloseTo(0.5, 12);
    expect(up[119]).toBeCloseTo(0.5, 12);
    expect(relativeVigorIndex(falling, 10)[119]).toBeCloseTo(-0.5, 12);
    expect(relativeVigorIndex(flat, 10)[119]).toBe(0);
    expect(
      relativeVigorIndex(rising.slice(0, 12), 10).every((v) => v == null),
    ).toBe(true);
  });

  test("demarker reads high/low expansion balance and seeds at bar 14", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 99 + i,
      h: 100.5 + i,
      l: 98.5 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 221 - i,
      h: 221.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = deMarker(rising, 14);
    // 14 DeMax/DeMin values (bars 1..14) complete at bar 14;
    // highs expanding with no low expansion saturates at 1.
    expect(up[13]).toBeNull();
    expect(up[14]).toBe(1);
    expect(up[119]).toBe(1);
    expect(deMarker(falling, 14)[119]).toBe(0);
    expect(deMarker(flat, 14)[119]).toBe(0.5);
    expect(deMarker(rising.slice(0, 14), 14).every((v) => v == null)).toBe(
      true,
    );
  });

  test("elder ray combined power reads high/low vs EMA13 and seeds at bar 12", () => {
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 99 + i,
      h: 100.5 + i,
      l: 98.5 + i,
      c: 100 + i,
      v: 1000,
    }));
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 221 - i,
      h: 221.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1000,
    }));
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const up = elderRayPower(rising, 13);
    // EMA13 seeds at bar 12 (ema() convention); in a steady
    // rise the bar midpoint sits above the lagging EMA.
    expect(up[11]).toBeNull();
    expect(up[12]).toBeGreaterThan(0);
    expect(up[119]).toBeGreaterThan(0);
    expect(elderRayPower(falling, 13)[119]).toBeLessThan(0);
    expect(elderRayPower(flat, 13)[119]).toBe(0);
    expect(
      elderRayPower(rising.slice(0, 12), 13).every((v) => v == null),
    ).toBe(true);
  });

  test("schaff trend cycle stays in 0..100, seeds at bar 67, and reads 50 flat", () => {
    const wave = Array.from({ length: 180 }, (_, i) => {
      const c = 100 + 10 * Math.sin(i / 8);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const stc = schaffTrendCycle(wave, 23, 50, 10);
    // EMA50 seeds at bar 49; each 10-bar stochastic stage
    // needs 9 more bars, so the first STC lands at bar 67.
    expect(stc[66]).toBeNull();
    expect(stc[67]).not.toBeNull();
    const values = stc.filter((v): v is number => v != null);
    expect(values.every((v) => v >= 0 && v <= 100)).toBe(true);
    expect(Math.max(...values)).toBeGreaterThan(50);
    expect(Math.min(...values)).toBeLessThan(50);
    expect(schaffTrendCycle(flat, 23, 50, 10)[119]).toBe(50);
    expect(
      schaffTrendCycle(wave.slice(0, 67), 23, 50, 10).every(
        (v) => v == null,
      ),
    ).toBe(true);
  });

  test("dpo seeds at bar 30, reads zero flat, and signs the cycle", () => {
    const wave = Array.from({ length: 180 }, (_, i) => {
      const c = 100 + 10 * Math.sin(i / 8);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const dpo = detrendedPriceOscillator(wave, 20);
    // SMA20 seeds at bar 19 and the shift is 11 bars, so the
    // first DPO lands at bar 30.
    expect(dpo[29]).toBeNull();
    expect(dpo[30]).not.toBeNull();
    const values = dpo.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(detrendedPriceOscillator(flat, 20)[119]).toBe(0);
    expect(
      detrendedPriceOscillator(wave.slice(0, 30), 20).every(
        (v) => v == null,
      ),
    ).toBe(true);
    // A steady rise sits above its detrended mean.
    const rising = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100 + i,
      l: 100 + i,
      c: 100 + i,
      v: 1000,
    }));
    expect(detrendedPriceOscillator(rising, 20)[79]).toBeGreaterThan(0);
  });

  test("supertrend seeds at bar 10, reads zero flat, and flips with trend", () => {
    const wave = Array.from({ length: 240 }, (_, i) => {
      const c = 100 + 15 * Math.sin(i / 10);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const st = supertrend(wave, 10, 3);
    // ATR(10) seeds from the first 10 true ranges, so the
    // first Supertrend value lands at bar 10.
    expect(st[9]).toBeNull();
    expect(st[10]).not.toBeNull();
    const values = st.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(supertrend(flat, 10, 3)[119]).toBe(0);
    expect(
      supertrend(wave.slice(0, 10), 10, 3).every((v) => v == null),
    ).toBe(true);
    // A steady rise stays above the line; a steady fall below.
    const rising = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.5 + i,
      l: 99.5 + i,
      c: 100 + i,
      v: 1000,
    }));
    expect(supertrend(rising, 10, 3)[79]).toBeGreaterThan(0);
    const falling = Array.from({ length: 80 }, (_, i) => ({
      t: i * 86_400,
      o: 180 - i,
      h: 180.5 - i,
      l: 179.5 - i,
      c: 180 - i,
      v: 1000,
    }));
    expect(supertrend(falling, 10, 3)[79]).toBeLessThan(0);
  });

  test("smi seeds at bar 37, reads zero flat, and signs range position", () => {
    const wave = Array.from({ length: 240 }, (_, i) => {
      const c = 100 + 15 * Math.sin(i / 10);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const smi = stochasticMomentumIndex(wave, 13, 25, 2);
    // The 13-bar range starts at bar 12; EMA25 then EMA2
    // seeding puts the first SMI at bar 37.
    expect(smi[36]).toBeNull();
    expect(smi[37]).not.toBeNull();
    const values = smi.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(stochasticMomentumIndex(flat, 13, 25, 2)[119]).toBe(0);
    expect(
      stochasticMomentumIndex(wave.slice(0, 37), 13, 25, 2).every(
        (v) => v == null,
      ),
    ).toBe(true);
    // A steady rise closes in the upper half of its range; a
    // steady fall in the lower half.
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.5 + i,
      l: 99.5 + i,
      c: 100 + i,
      v: 1000,
    }));
    expect(stochasticMomentumIndex(rising, 13, 25, 2)[119]).toBeGreaterThan(0);
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 220.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1000,
    }));
    expect(stochasticMomentumIndex(falling, 13, 25, 2)[119]).toBeLessThan(0);
  });

  test("emv seeds at bar 14, reads zero flat or volumeless, and signs midpoint travel", () => {
    const wave = Array.from({ length: 240 }, (_, i) => {
      const c = 100 + 15 * Math.sin(i / 10);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1_000_000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const emv = easeOfMovement(wave, 14);
    // Raw values start at bar 1; 14 of them put the first
    // EMV at bar 14.
    expect(emv[13]).toBeNull();
    expect(emv[14]).not.toBeNull();
    const values = emv.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(easeOfMovement(flat, 14)[119]).toBe(0);
    // Volume-less series (FX) read exactly 0, never a sign.
    const volumeless = wave.map((b) => ({ ...b, v: 0 }));
    expect(easeOfMovement(volumeless, 14)[239]).toBe(0);
    expect(
      easeOfMovement(wave.slice(0, 14), 14).every((v) => v == null),
    ).toBe(true);
    // A steady rise travels the midpoint up on light volume;
    // a steady fall travels it down.
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.5 + i,
      l: 99.5 + i,
      c: 100 + i,
      v: 1_000_000,
    }));
    expect(easeOfMovement(rising, 14)[119]).toBeGreaterThan(0);
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 220.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1_000_000,
    }));
    expect(easeOfMovement(falling, 14)[119]).toBeLessThan(0);
  });

  test("klinger seeds at bar 55, reads zero flat or volumeless, and signs volume force", () => {
    const wave = Array.from({ length: 240 }, (_, i) => {
      const c = 100 + 15 * Math.sin(i / 10);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1_000_000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const klinger = klingerOscillator(wave, 34, 55);
    // Volume force starts at bar 1; 55 of them complete the
    // EMA55 seed and put the first Klinger value at bar 55.
    expect(klinger[54]).toBeNull();
    expect(klinger[55]).not.toBeNull();
    const values = klinger.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(klingerOscillator(flat, 34, 55)[119]).toBe(0);
    // Volume-less series (FX) read exactly 0, never a sign.
    const volumeless = wave.map((b) => ({ ...b, v: 0 }));
    expect(klingerOscillator(volumeless, 34, 55)[239]).toBe(0);
    expect(
      klingerOscillator(wave.slice(0, 55), 34, 55).every((v) => v == null),
    ).toBe(true);
    // A steady rise keeps the typical-price trend up, so the
    // volume force stays positive and the fast EMA leads; a
    // steady fall mirrors it.
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.5 + i,
      l: 99.5 + i,
      c: 100 + i,
      v: 1_000_000,
    }));
    expect(klingerOscillator(rising, 34, 55)[119]).toBeGreaterThan(0);
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 220.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1_000_000,
    }));
    expect(klingerOscillator(falling, 34, 55)[119]).toBeLessThan(0);
  });

  test("fisher transform seeds at bar 9, reads zero flat, and signs midpoint position", () => {
    const wave = Array.from({ length: 240 }, (_, i) => {
      const c = 100 + 15 * Math.sin(i / 10);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1_000_000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const fisher = fisherTransform(wave, 10);
    // 10 midpoints complete the first range and put the
    // first Fisher value at bar 9.
    expect(fisher[8]).toBeNull();
    expect(fisher[9]).not.toBeNull();
    const values = fisher.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(values.every((v) => Number.isFinite(v))).toBe(true);
    // A flat series sits at position 0.5, so it reads
    // exactly 0, never a sign.
    expect(fisherTransform(flat, 10)[119]).toBe(0);
    expect(
      fisherTransform(wave.slice(0, 9), 10).every((v) => v == null),
    ).toBe(true);
    // A steady rise pins the midpoint at the top of its
    // range, so the transform stays positive; a steady fall
    // mirrors it.
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.5 + i,
      l: 99.5 + i,
      c: 100 + i,
      v: 1_000_000,
    }));
    expect(fisherTransform(rising, 10)[119]).toBeGreaterThan(0);
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 220.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1_000_000,
    }));
    expect(fisherTransform(falling, 10)[119]).toBeLessThan(0);
  });

  test("wavetrend seeds at bar 38, reads zero flat, and signs typical-price deviation", () => {
    const wave = Array.from({ length: 240 }, (_, i) => {
      const c = 100 + 15 * Math.sin(i / 10);
      return {
        t: i * 86_400,
        o: c,
        h: c + 0.5,
        l: c - 0.5,
        c,
        v: 1_000_000,
      };
    });
    const flat = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100,
      h: 100,
      l: 100,
      c: 100,
      v: 1000,
    }));
    const wt = waveTrend(wave, 10, 21);
    // esa seeds at bar 9, d/ci at bar 18, and 21 ci values
    // complete the EMA21 seed at bar 38.
    expect(wt[37]).toBeNull();
    expect(wt[38]).not.toBeNull();
    const values = wt.filter((v): v is number => v != null);
    expect(Math.max(...values)).toBeGreaterThan(0);
    expect(Math.min(...values)).toBeLessThan(0);
    expect(values.every((v) => Number.isFinite(v))).toBe(true);
    // A flat series has zero deviation and zero d, so it
    // reads exactly 0, never a sign.
    expect(waveTrend(flat, 10, 21)[119]).toBe(0);
    expect(
      waveTrend(wave.slice(0, 38), 10, 21).every((v) => v == null),
    ).toBe(true);
    // A steady rise keeps typical price above its EMA10, so
    // the normalized deviation stays positive; a steady
    // fall mirrors it.
    const rising = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 100 + i,
      h: 100.5 + i,
      l: 99.5 + i,
      c: 100 + i,
      v: 1_000_000,
    }));
    expect(waveTrend(rising, 10, 21)[119]).toBeGreaterThan(0);
    const falling = Array.from({ length: 120 }, (_, i) => ({
      t: i * 86_400,
      o: 220 - i,
      h: 220.5 - i,
      l: 219.5 - i,
      c: 220 - i,
      v: 1_000_000,
    }));
    expect(waveTrend(falling, 10, 21)[119]).toBeLessThan(0);
  });

  test("low risk/reward warns but no longer downgrades the verdict", () => {
    // The RR 0.7 downgrade was removed after two fresh-universe
    // whole-proposal walk-forwards showed the blocked samples
    // beating the directional proposals in both signed return
    // and R expectancy (see tradeSignal). A bullish call with a
    // near target and far stop must stay 매수, with the warning
    // in the summary and the RR figure still reported.
    const base = elliott(build(0, IMPULSE), "normal");
    expect(base).not.toBeNull();
    if (!base) return;
    const bars: Bar[] = Array.from({ length: 60 }, (_, i) => ({
      t: 1_700_000_000 + i * 86_400,
      o: 100,
      h: 108,
      l: 92,
      c: 100,
      v: 1000,
    }));
    const n = bars.length;
    const series = (v: number) => Array.from({ length: n }, () => v);
    const nulls = Array.from({ length: n }, () => null);
    const signalArgs = {
      bars,
      band: { mid: series(90), sigma: nulls, z: nulls },
      vwap: series(95),
      rsiSeries: nulls,
      macdHist: series(1),
      ma20: series(98),
      ma60: series(96),
      elliott: {
        ...base,
        direction: 1 as const,
        points: base.points.map((p, i) =>
          i === base.points.length - 1 ? { ...p, label: "3" } : p,
        ),
        alternates: [],
        invalidation: null,
        targets: [{ price: 101, label: "가까운 목표" }],
        provisionalLast: true,
        subdivisionGrade: "partial" as const,
        subdivisionVerified: true,
      },
      support: [90],
      resistance: [],
    };
    const signal = tradeSignal(signalArgs);
    expect(signal.score).toBeGreaterThanOrEqual(18);
    expect(signal.riskReward).not.toBeNull();
    expect(signal.riskReward ?? 1).toBeLessThan(0.7);
    expect(signal.verdict).toBe("매수");
    expect(signal.entry?.label).toBe("현재가 진입");
    expect(signal.summary).toContain("손익비");
    expect(signal.summary).not.toContain("진입 보류");
    // TSI opposition warning (BZ+CA + CB+CC replication,
    // 2026-12-13): a buy call with negative TSI warns in the
    // summary without changing score or verdict; agreeing or
    // missing TSI stays silent.
    const opposed = tradeSignal({ ...signalArgs, tsi: -12.3 });
    expect(opposed.summary).toContain("TSI -12.3");
    expect(opposed.summary).toContain("모멘텀이 제안과 반대");
    expect(opposed.verdict).toBe(signal.verdict);
    expect(opposed.score).toBe(signal.score);
    expect(tradeSignal({ ...signalArgs, tsi: 5 }).summary).not.toContain("TSI");
    expect(tradeSignal({ ...signalArgs, tsi: null }).summary).not.toContain("TSI");
    expect(signal.summary).not.toContain("TSI");
    // TRIX opposition warning (CN+CO + CP+CQ replication,
    // 2026-12-13): a buy call with negative TRIX warns in the
    // summary without changing score or verdict; agreeing or
    // missing TRIX stays silent.
    const trixOpposed = tradeSignal({ ...signalArgs, trix: -0.123 });
    expect(trixOpposed.summary).toContain("TRIX -0.123");
    expect(trixOpposed.summary).toContain("삼중 평활 모멘텀이 제안과 반대");
    expect(trixOpposed.verdict).toBe(signal.verdict);
    expect(trixOpposed.score).toBe(signal.score);
    expect(tradeSignal({ ...signalArgs, trix: 0.05 }).summary).not.toContain("TRIX");
    expect(tradeSignal({ ...signalArgs, trix: null }).summary).not.toContain("TRIX");
    expect(signal.summary).not.toContain("TRIX");
    // RVI opposition warning (DB+DC + DD+DE replication,
    // 2026-12-13): a buy call with negative RVI warns in the
    // summary without changing score or verdict; agreeing or
    // missing RVI stays silent.
    const rviOpposed = tradeSignal({ ...signalArgs, rvi: -0.34 });
    expect(rviOpposed.summary).toContain("RVI -0.34");
    expect(rviOpposed.summary).toContain("봉 몸통 활력이 제안과 반대");
    expect(rviOpposed.verdict).toBe(signal.verdict);
    expect(rviOpposed.score).toBe(signal.score);
    expect(tradeSignal({ ...signalArgs, rvi: 0.21 }).summary).not.toContain("RVI");
    expect(tradeSignal({ ...signalArgs, rvi: null }).summary).not.toContain("RVI");
    expect(signal.summary).not.toContain("RVI");
    // DPO opposition warning (DN+DO + DP+DQ replication,
    // 2026-12-13): a buy call with negative DPO warns in the
    // summary without changing score or verdict; agreeing or
    // missing DPO stays silent.
    const dpoOpposed = tradeSignal({ ...signalArgs, dpo: -2.34 });
    expect(dpoOpposed.summary).toContain("DPO -2.3%");
    expect(dpoOpposed.summary).toContain("사이클 위치가 제안과 반대");
    expect(dpoOpposed.verdict).toBe(signal.verdict);
    expect(dpoOpposed.score).toBe(signal.score);
    expect(tradeSignal({ ...signalArgs, dpo: 1.2 }).summary).not.toContain("DPO");
    expect(tradeSignal({ ...signalArgs, dpo: null }).summary).not.toContain("DPO");
    expect(signal.summary).not.toContain("DPO");
  });

  test("agreeing reference count earns no extra vote, low fit earns no discount", () => {
    const bars = build(0, IMPULSE);
    const el = elliott(bars, "normal");
    expect(el).not.toBeNull();
    if (!el) return;
    const n = bars.length;
    const nulls = Array.from({ length: n }, () => null);
    const signalFor = (patch: Partial<typeof el>) =>
      tradeSignal({
        bars,
        band: { mid: nulls, sigma: nulls, z: nulls },
        vwap: nulls,
        rsiSeries: nulls,
        macdHist: nulls,
        ma20: nulls,
        ma60: nulls,
        // Pin the grade to partial-supported: the synthetic count
        // itself grades verified, which now boosts nested votes and
        // would confound the state comparisons below.
        elliott: {
          ...el,
          alternates: [],
          invalidation: null,
          subdivisionGrade: "partial" as const,
          subdivisionVerified: true,
          ...patch,
        },
        support: [],
        resistance: [],
      });
    const wave = (patch: Partial<typeof el>) =>
      signalFor(patch).factors.find((f) => f.label === "엘리엇 파동");
    const nestedInfo = {
      parentLabel: "기준 카운트",
      legLabel: "C",
      nested: true,
      structure: "주봉 큰 파동 · 전 시간봉 공통",
    };
    const free80 = wave({ score: 80, nested: null });
    expect(free80?.weight).not.toBe(0);
    // Low fit: no discount anywhere anymore. The standalone
    // fit<55 halving failed two frozen holdouts (+1.2/21, then
    // +0.6/24 as the best fit bucket), so it was removed.
    expect(wave({ score: 40, nested: null })?.weight).toBe(free80?.weight);
    expect(
      wave({ score: 40, nested: { ...nestedInfo, state: "nested" } })?.weight,
    ).toBe(free80?.weight);
    // Agreeing degree state: NO extra vote. The 125% boost rested
    // on the old eventual-hit baseline, which flattered agreeing
    // counts' nearer targets; under the finite-horizon baseline
    // agreeing matched plain nesting per sample (+3.6/53 vs
    // +8.8/126), and the symbol-holdout split had already failed
    // to replicate it, so the boost was removed.
    const agreeing = wave({
      score: 80,
      nested: { ...nestedInfo, state: "agreeing" },
    });
    const base = free80?.weight ?? 0;
    expect(agreeing?.weight).toBe(base);
    expect(agreeing?.detail).not.toContain("125%");
    // Standalone-conflict state gets no boost.
    expect(
      wave({ score: 80, nested: { ...nestedInfo, state: "standalone" } })
        ?.weight,
    ).toBe(base);
    // Strict subdivision-verified nested count no longer votes
    // extra: the 125% boost failed a frozen holdout on 20 unused
    // symbols (verified excess -1.6/43 vs partial +4.6/159) after
    // flipping across halves on the 46-symbol re-read. Verified
    // still escapes the partial 85% discount.
    const partialNested = wave({
      score: 80,
      nested: { ...nestedInfo, state: "nested" },
      subdivisionGrade: "partial",
      subdivisionVerified: true,
    });
    const verifiedNested = wave({
      score: 80,
      nested: { ...nestedInfo, state: "nested" },
      subdivisionGrade: "verified",
      subdivisionVerified: true,
    });
    const verifiedFree = wave({
      score: 80,
      nested: null,
      subdivisionGrade: "verified",
      subdivisionVerified: true,
    });
    expect(verifiedNested?.weight).toBe(verifiedFree?.weight);
    expect(Math.abs(verifiedFree?.weight ?? 0)).toBeGreaterThan(
      Math.abs(partialNested?.weight ?? 0),
    );
    expect(verifiedNested?.detail).not.toContain("125%");
  });

});

// Wave-point snapping: a pivot from another timeframe must land on
// the displayed candle that actually printed the swing extreme —
// not on the source bar's first candle at the source extreme price.
describe("snapWavePoint", () => {
  const DAY = 86_400;
  const T0 = 1_700_000_000; // realistic epoch (t=0 means "missing")
  const bar = (t: number, h: number, l: number): Bar => ({
    t, o: l, h, l, c: h, v: 1,
  });
  // Two weeks of daily bars; week 1 high (130) prints Thursday (day 3),
  // week 2 low (80) prints Wednesday (day 9).
  const daily: Bar[] = [
    bar(T0, 110, 100), bar(T0 + DAY, 115, 105), bar(T0 + 2 * DAY, 112, 102),
    bar(T0 + 3 * DAY, 130, 108), bar(T0 + 4 * DAY, 120, 110),
    bar(T0 + 7 * DAY, 118, 95), bar(T0 + 8 * DAY, 110, 90), bar(T0 + 9 * DAY, 105, 80),
    bar(T0 + 10 * DAY, 108, 92), bar(T0 + 11 * DAY, 112, 98),
  ];
  const weekly: Bar[] = [bar(T0, 130, 100), bar(T0 + 7 * DAY, 118, 80)];

  test("weekly high pivot snaps to Thursday's daily candle tip", () => {
    const s = snapWavePoint(daily, weekly, T0, 130, true);
    expect(s.idx).toBe(3);
    expect(s.price).toBe(130);
    expect(s.price).toBe(daily[s.idx]?.h);
  });

  test("weekly low pivot snaps to Wednesday's daily candle tip", () => {
    const s = snapWavePoint(daily, weekly, T0 + 7 * DAY, 80, false);
    expect(s.idx).toBe(7);
    expect(s.price).toBe(80);
    expect(s.price).toBe(daily[s.idx]?.l);
  });

  test("same timeframe: the bar itself, exact extreme", () => {
    const s = snapWavePoint(weekly, weekly, T0 + 7 * DAY, 118, true);
    expect(s.idx).toBe(1);
    expect(s.price).toBe(118);
  });

  test("coarser chart (monthly): fractional position, true pivot price", () => {
    // Snapping to the month candle's tip collapsed every weekly
    // pivot inside one month onto the same x at the month extreme
    // (BTC weekly A-B-C on the Nov monthly candle, B drawn at the
    // month high) and the wave read as broken. Coarser charts keep
    // the true price and spread pivots by time inside the candle.
    const monthly: Bar[] = [bar(T0, 140, 70), bar(T0 + 30 * DAY, 120, 90)];
    const a = snapWavePoint(monthly, weekly, T0, 100, false);
    const b = snapWavePoint(monthly, weekly, T0 + 7 * DAY, 80, false);
    expect(b.price).toBe(80);
    expect(b.idx).toBeGreaterThan(a.idx);
    expect(b.idx).toBeLessThan(1);
  });

  test("point outside displayed range keeps fractional position", () => {
    const s = snapWavePoint(daily, weekly, T0 - 30 * DAY, 50, false);
    expect(s.price).toBe(50);
    expect(s.idx).toBeLessThan(0);
  });

  test("wavePointIsHigh from neighbours", () => {
    const pts = [{ price: 100 }, { price: 130 }, { price: 110 }, { price: 150 }];
    expect(wavePointIsHigh(pts, 0)).toBe(false);
    expect(wavePointIsHigh(pts, 1)).toBe(true);
    expect(wavePointIsHigh(pts, 2)).toBe(false);
    expect(wavePointIsHigh(pts, 3)).toBe(true);
  });
});

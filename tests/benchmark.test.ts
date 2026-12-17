// Synthetic labeled-count benchmark (round 11, pre-registered in
// DATA-PLAN.md 2026-12-16). Textbook-subdivision structures with
// known truth pivots; measures count F1 and 12-bar repaint on dev
// seeds 11001-11120. This is synthetic truth only — it does not
// measure expert-label agreement or real-data repaint.
// Synthetic Elliott benchmark generator (round 11 dev check).
import { describe, expect, test } from "bun:test";
import { elliott, type Bar } from "../client/src/analysis";

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TruthPoint { label: string; idx: number; logPrice: number }
export interface SynthCase { bars: Bar[]; truth: TruthPoint[]; dir: 1 | -1; w1: number; endIdx: number }

const LABELS = ["0", "1", "2", "3", "4", "5", "A", "B", "C", "D", "E"];

export function genCase(seed: number): SynthCase {
  const rnd = mulberry32(seed);
  const U = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const dir: 1 | -1 = rnd() < 0.5 ? 1 : -1;
  const w1 = U(0.12, 0.35);
  const q: number[] = [0];
  q.push(w1); // 1
  q.push(w1 * (1 - U(0.3, 0.75))); // 2
  const w3 = w1 * (rnd() < 0.3 ? U(2.0, 3.0) : U(1.0, 2.0));
  q.push((q[2] ?? 0) + w3); // 3
  let q4 = (q[3] ?? 0) - w3 * U(0.2, 0.5);
  if (q4 <= w1 * 1.05) q4 = w1 * U(1.08, 1.3);
  q.push(q4); // 4
  const w5 = Math.max(w1 * U(0.6, 1.6), 0.05);
  q.push(q4 + w5); // 5
  const impulse = (q[5] ?? 0) - 0;
  const corrType = rnd();
  const legKinds: ("motive" | "corrective")[] = ["motive", "corrective", "motive", "corrective", "motive"];
  if (corrType < 0.45) {
    // zigzag
    const a = impulse * U(0.35, 0.65);
    q.push((q[5] ?? 0) - a);
    const b = a * U(0.35, 0.65);
    q.push((q[6] ?? 0) + b);
    q.push((q[7] ?? 0) - a * U(0.8, 1.6));
    legKinds.push("motive", "corrective", "motive");
  } else if (corrType < 0.75) {
    // flat
    const a = impulse * U(0.3, 0.5);
    q.push((q[5] ?? 0) - a);
    const b = a * U(0.85, 1.05);
    q.push((q[6] ?? 0) + b);
    q.push((q[7] ?? 0) - a * U(1.0, 1.4));
    legKinds.push("corrective", "corrective", "motive");
  } else {
    // contracting triangle A-E
    let leg = impulse * U(0.3, 0.5);
    let cur = q[5] ?? 0;
    for (let i = 0; i < 5; i++) {
      cur += (i % 2 === 0 ? -1 : 1) * leg;
      q.push(cur);
      leg *= U(0.55, 0.85);
      legKinds.push("corrective");
    }
  }
  // Build sub-pivot path in dir-normalized log space.
  const path: { q: number; bars: number; mainLabel?: string }[] = [{ q: 0, bars: 0, mainLabel: "0" }];
  for (let leg = 0; leg < q.length - 1; leg++) {
    const a = q[leg] ?? 0, b = q[leg + 1] ?? 0;
    const kind = legKinds[leg] ?? "corrective";
    const dur = Math.round(U(16, 36));
    let fracs: number[];
    if (kind === "motive") {
      const f1 = U(0.22, 0.4), f2 = f1 * U(0.45, 0.75), f3 = U(0.68, 0.9), f4 = f3 - U(0.08, 0.2);
      fracs = [f1, f2, f3, Math.max(f4, f2 + 0.05), 1];
    } else {
      const f1 = U(0.45, 0.7), f2 = f1 * U(0.4, 0.7);
      fracs = [f1, f2, 1];
    }
    let prevF = 0;
    fracs.forEach((f, i) => {
      const segBars = Math.max(3, Math.round(dur * (f - prevF) * U(0.7, 1.4)));
      path.push({
        q: a + (b - a) * f,
        bars: segBars,
        mainLabel: i === fracs.length - 1 ? LABELS[leg + 1] : undefined,
      });
      prevF = f;
    });
  }
  // Bars: 60 prefix sideways, then path, then short suffix.
  const bars: Bar[] = [];
  const truth: TruthPoint[] = [];
  let t = 946684800;
  const noise = () => (rnd() - 0.5) * 2 * 0.004;
  let prevClose = 100 * Math.exp(dir * 0 + noise());
  const pushBar = (logP: number) => {
    const c = 100 * Math.exp(dir * logP + noise());
    const o = prevClose;
    bars.push({ t, o, h: Math.max(o, c) * (1 + rnd() * 0.004), l: Math.min(o, c) * (1 - rnd() * 0.004), c, v: 1000 });
    prevClose = c; t += 604800;
  };
  for (let k = 0; k < 60; k++) pushBar(noise() * 2);
  truth.push({ label: "0", idx: bars.length - 1, logPrice: Math.log(100) });
  let endIdx = bars.length - 1;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]?.q ?? 0, b = path[i]?.q ?? 0, n = path[i]?.bars ?? 5;
    for (let k = 1; k <= n; k++) pushBar(a + (b - a) * (k / n));
    if (path[i]?.mainLabel) {
      truth.push({ label: path[i]?.mainLabel ?? "?", idx: bars.length - 1, logPrice: Math.log(100) + dir * b });
      endIdx = bars.length - 1;
    }
  }
  // suffix: next leg begins (dir direction), short
  const lastQ = q[q.length - 1] ?? 0;
  const sufBars = Math.round(U(4, 10));
  const sufMove = w1 * U(0.15, 0.4);
  for (let k = 1; k <= sufBars; k++) pushBar(lastQ + sufMove * (k / sufBars));
  return { bars, truth, dir, w1, endIdx };
}

export function scoreCase(
  el: ReturnType<typeof elliott>,
  c: SynthCase,
): { f1: number; matched: number; pred: number; truth: number } {
  if (!el) return { f1: 0, matched: 0, pred: 0, truth: c.truth.length };
  const tol = Math.max(0.04, c.w1 * 0.3);
  let matched = 0;
  const used = new Set<number>();
  for (const p of el.points) {
    const ti = c.truth.findIndex(
      (tp, i) => !used.has(i) && tp.label === p.label &&
        Math.abs(Math.log(p.price) - tp.logPrice) <= tol &&
        Math.abs(p.idx - tp.idx) <= 25,
    );
    if (ti >= 0) { used.add(ti); matched++; }
  }
  const prec = el.points.length ? matched / el.points.length : 0;
  const rec = c.truth.length ? matched / c.truth.length : 0;
  const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
  return { f1, matched, pred: el.points.length, truth: c.truth.length };
}

export function repainted(
  a: ReturnType<typeof elliott>,
  b: ReturnType<typeof elliott>,
  tol: number,
): boolean {
  if (!a || !b) return a !== b;
  if (a.direction !== b.direction) return true;
  const oa = a.points[0], ob = b.points[0];
  if (!oa || !ob) return true;
  return Math.abs(Math.log(oa.price) - Math.log(ob.price)) > tol || Math.abs(oa.idx - ob.idx) > 25;
}


describe("synthetic labeled-count benchmark (dev seeds)", () => {
  const cases = Array.from({ length: 120 }, (_, i) => genCase(11001 + i));
  test("count F1 stays at or above the round-11 floor", () => {
    let f1Sum = 0;
    for (const c of cases) f1Sum += scoreCase(elliott(c.bars, "normal"), c).f1;
    // Round 11 measured 0.578; floor leaves room for platform noise
    // while still catching a ranking regression of the screened size.
    expect(f1Sum / cases.length).toBeGreaterThanOrEqual(0.54);
  }, 60_000);
  test("12-bar repaint stays at or below the round-11 ceiling", () => {
    let repaint = 0;
    for (const c of cases) {
      const el = elliott(c.bars, "normal");
      const elCut = elliott(c.bars.slice(0, c.bars.length - 12), "normal");
      if (repainted(elCut, el, Math.max(0.04, c.w1 * 0.3))) repaint++;
    }
    // Round 11 measured 20.8%.
    expect(repaint / cases.length).toBeLessThanOrEqual(0.26);
  }, 60_000);
});

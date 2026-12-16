// Synthetic Elliott ground-truth generator for the benchmark.
// Every series is built from a KNOWN count (primary 0-1-2-3-4-5-A-B-C,
// each primary leg subdivided one degree lower), so the "정답 카운트"
// is exact by construction. Proportions, durations, noise and
// direction are randomized within textbook rules, seeded for
// reproducibility. This is ground truth for the engine's labeling,
// NOT evidence about real markets.
import type { Bar } from "../client/src/analysis";

export interface TruthPivot { label: string; idx: number; q: number }
export interface TruthDegree { name: string; pivots: TruthPivot[] }
export interface SynthCase {
  seed: number;
  dir: 1 | -1;
  corr: "zigzag" | "flat";
  bars: Bar[];        // coarse bars (what the engine counts)
  fineBars: Bar[];    // 5 fine bars per coarse bar (subdivision checks)
  primary: TruthPivot[]; // coarse idx
  /** Sub-degree pivots per primary leg, keyed by the primary leg's end label. */
  sub: Record<string, TruthPivot[]>;
}

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const MOTIVE = new Set(["1", "3", "5", "A", "C"]);

export function makeCase(seed: number): SynthCase {
  const r = rng(seed * 2654435761);
  const U = (a: number, b: number) => a + (b - a) * r();
  const gauss = () => {
    const u = Math.max(1e-9, r()); const v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const dir: 1 | -1 = r() < 0.6 ? 1 : -1;
  const corr: "zigzag" | "flat" = r() < 0.65 ? "zigzag" : "flat";

  // Primary levels (log, up-direction frame).
  const w1 = U(0.15, 0.35);
  const p1 = w1;
  const p2 = p1 - U(0.382, 0.786) * w1;
  const w3 = U(1.0, 2.618) * w1;
  const p3 = p2 + w3;
  let p4 = p3 - U(0.236, 0.5) * w3;
  p4 = Math.max(p4, p1 + 0.04 * w1); // no overlap with wave 1
  const w5 = Math.min(U(0.618, 1.2) * w1, w3 * 0.95);
  const p5 = p4 + w5;
  const imp = p5;
  const A = U(0.3, 0.55) * imp;
  const pA = p5 - A;
  const pB = corr === "zigzag" ? pA + U(0.382, 0.786) * A : pA + U(0.85, 0.98) * A;
  const C = corr === "zigzag" ? U(0.8, 1.618) * A : U(1.0, 1.35) * A;
  const pC = pB - C;
  const levels = [0, p1, p2, p3, p4, p5, pA, pB, pC];
  const labels = ["0", "1", "2", "3", "4", "5", "A", "B", "C"];
  const durBase = U(16, 30);
  const durs = [
    0,
    durBase * U(0.8, 1.2), durBase * U(0.6, 1.3), durBase * U(1.2, 2.0),
    durBase * U(0.7, 1.5), durBase * U(0.8, 1.3),
    durBase * U(0.7, 1.2), durBase * U(0.6, 1.2), durBase * U(0.7, 1.3),
  ].map((d) => Math.max(10, Math.round(d)));
  // Benchmark v2 ("wide" timing, SYNTH_TIME=wide): v1 draws every leg
  // within 0.6x-2.0x of a common base, so same-degree legs never differ
  // by more than ~3x in time. Published counts do (Frost & Prechter,
  // S&P primary waves in Cycle III: 17 to 97 months, 5.7x). The wide
  // variant redraws only the timing from its own stream, so price
  // geometry is identical to v1 for the same seed (paired comparison).
  const wide = (globalThis as any).process?.env?.SYNTH_TIME === "wide";
  const r2 = rng(seed * 40503 + 7);
  const LU = (a: number, b: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * r2());
  if (wide) {
    const rg: [number, number][] = [[0, 0], [0.6, 1.6], [0.35, 2.2], [1.0, 4.0], [0.35, 2.8], [0.6, 2.6], [0.5, 2.0], [0.35, 2.2], [0.6, 2.6]];
    for (let i = 1; i < durs.length; i++) durs[i] = Math.max(10, Math.round(durBase * LU(rg[i]![0], rg[i]![1])));
  }

  // Sub-degree subdivision of each leg (in the same up frame).
  // Benchmark v4 (SYNTH_SUB=textbook): v1-v3 build every sub-degree
  // motive leg as a small 1-2-3-4 followed by a fifth wave covering
  // 60-75% of the leg, so the "5-wave" legs are really extended-fifth
  // shapes whose first four subwaves vanish under noise; the engine's
  // leg analysis read only 34% of them as motive (bench/subleg.ts).
  // v4 draws textbook proportions from its own stream: wave 3 extended
  // in 70% of legs (1.618-2.618 x wave 1), otherwise an extended fifth;
  // wave 2 retraces 38-79% of 1, wave 4 24-50% of 3 without overlap.
  const textbook = (globalThis as any).process?.env?.SYNTH_SUB === "textbook";
  const r4 = rng(seed * 2246822519 + 3);
  const U4 = (a: number, b: number) => a + (b - a) * r4();
  const subFr = (motive: boolean) => {
    if (motive && textbook) {
      const s1 = 1;
      const s2 = U4(0.382, 0.786) * s1;
      const ext5 = r4() < 0.3;
      const s3 = ext5 ? U4(1.0, 1.618) * s1 : U4(1.618, 2.618) * s1;
      let s4 = U4(0.236, 0.5) * s3;
      const top3 = s1 - s2 + s3;
      s4 = Math.min(s4, top3 - s1 - 0.05 * s1);
      const s5 = ext5 ? U4(1.272, 1.618) * s3 : Math.min(U4(0.618, 1.0) * s1, 0.95 * s3);
      const lv = [0, s1, s1 - s2, top3, top3 - s4, top3 - s4 + s5];
      const end = lv[5]!;
      return { fr: lv.map((x) => x / end), lab: ["0", "1", "2", "3", "4", "5"] };
    }
    if (motive) {
      const a1 = U(0.15, 0.3);
      const a2 = a1 - U(0.4, 0.7) * a1;
      const a3 = a2 + U(1.2, 2.0) * a1;
      const a4 = Math.max(a3 - U(0.25, 0.45) * (a3 - a2), a1 + 0.02);
      const raw = [0, a1, a2, a3, a4, 1];
      // rescale so the end is 1 while keeping order sensible
      const k = 1 / Math.max(1, a4 + 0.1 * a1);
      return { fr: raw.map((x, i) => (i === 5 ? 1 : x * k)), lab: ["0", "1", "2", "3", "4", "5"] };
    }
    const a = U(0.55, 0.9);
    const b = a - U(0.38, 0.75) * a;
    return { fr: [0, a, b, 1], lab: ["0", "A", "B", "C"] };
  };
  const timeFr = (n: number) => {
    const w = Array.from({ length: n }, () => (wide ? LU(0.35, 2.8) : U(0.6, 1.6)));
    const s = w.reduce((x, y) => x + y, 0);
    let acc = 0;
    return [0, ...w.map((x) => (acc += x / s))];
  };

  // Path of anchor points in coarse-bar time units.
  const FINE = 5;
  const prefixLen = 60;
  const anchors: { t: number; q: number }[] = [];
  // Prior decline into the origin so 0 is a genuine extreme.
  const pre = U(0.6, 1.0) * w1;
  // Benchmark v3 (SYNTH_PRIOR=1): v1/v2 start the chart 60 bars before
  // the labeled origin, so the oldest swing on the chart is almost
  // always the true wave 0 and any "prefer the older/larger origin"
  // rule scores as a win. v3 prepends 120-260 bars of earlier swings
  // (own random stream, price structure after the origin unchanged)
  // whose lows stay above the origin, so 0 remains the major low but
  // is no longer the chart's first pivot.
  const prior = (globalThis as any).process?.env?.SYNTH_PRIOR === "1";
  const r3 = rng(seed * 69069 + 11);
  const U3 = (a: number, b: number) => a + (b - a) * r3();
  const off = prior ? Math.round(U3(120, 260)) : 0;
  if (prior) {
    const nSw = Math.max(3, Math.round(off / U3(18, 40)));
    let q = pre + U3(0.2, 0.9) * w1;
    anchors.push({ t: 0, q });
    for (let k = 1; k < nSw; k++) {
      const up = k % 2 === 1 ? r3() < 0.5 : !(anchors[k - 1]!.q > (anchors[k - 2]?.q ?? 0));
      const mag = U3(0.3, 1.2) * w1;
      q = up ? q + mag : Math.max(0.25 * w1, q - mag);
      anchors.push({ t: (off * k) / nSw + U3(-0.2, 0.2) * (off / nSw), q });
    }
  }
  anchors.push({ t: off, q: pre });
  anchors.push({ t: off + prefixLen * 0.55, q: pre * 0.35 + U(0.05, 0.15) * w1 });
  anchors.push({ t: off + prefixLen * 0.75, q: pre * 0.45 });
  anchors.push({ t: off + prefixLen, q: 0 });
  // Benchmark v5 (SYNTH_DEPTH=2): v1-v4 have structure at two degrees
  // only (primary legs and their subwaves); below that is noise, so a
  // wrong-degree recount built from subwaves always shows legs whose
  // own subdivision "cannot be checked", which real (fractal) prices do
  // not. v5 subdivides every subwave once more (5 waves in textbook
  // proportions for motive subwaves 1/3/5/A/C, 3 for 2/4/B) from its
  // own stream. Price levels of the primary and sub degrees are
  // unchanged, the noise scale is still set by the sub-degree moves.
  const deep = (globalThis as any).process?.env?.SYNTH_DEPTH === "2";
  const r5 = rng(seed * 1597334677 + 5);
  const U5 = (a: number, b: number) => a + (b - a) * r5();
  const LU5 = (a: number, b: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * r5());
  const tb5 = (u: (a: number, b: number) => number) => {
    const s1 = 1, s2 = u(0.382, 0.786);
    const ext5 = u(0, 1) < 0.3;
    const s3 = ext5 ? u(1.0, 1.618) : u(1.618, 2.618);
    const top3 = s1 - s2 + s3;
    const s4 = Math.min(u(0.236, 0.5) * s3, top3 - 1.05);
    const s5 = ext5 ? u(1.272, 1.618) * s3 : Math.min(u(0.618, 1.0), 0.95 * s3);
    const lv = [0, s1, s1 - s2, top3, top3 - s4, top3 - s4 + s5];
    return lv.map((x) => x / lv[5]!);
  };
  const zz3 = (u: (a: number, b: number) => number) => {
    const a = u(0.55, 0.9);
    return [0, a, a - u(0.38, 0.75) * a, 1];
  };
  const deepAnchors: { t: number; q: number }[] = deep ? anchors.slice() : [];
  const primary: TruthPivot[] = [{ label: "0", idx: off + prefixLen, q: 0 }];
  const sub: Record<string, TruthPivot[]> = {};
  let t = off + prefixLen;
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i - 1]!; const b = levels[i]!;
    const lab = labels[i]!;
    const { fr, lab: sl } = subFr(MOTIVE.has(lab));
    const tf = timeFr(fr.length - 1);
    const subPiv: TruthPivot[] = [{ label: "0", idx: t, q: a }];
    for (let j = 1; j < fr.length; j++) {
      const tt = t + durs[i]! * tf[j]!;
      const q = a + (b - a) * fr[j]!;
      if (deep) {
        // Benchmark v5: subdivide this sub-degree leg once more.
        const prev = anchors[anchors.length - 1]!;
        const subMotive = MOTIVE.has(sl[j]!) || sl[j] === "A" || sl[j] === "C";
        const lv = subMotive ? tb5(U5) : zz3(U5);
        const tw = lv.slice(1).map(() => LU5(0.5, 2.0));
        const ts = tw.reduce((x, y) => x + y, 0);
        let acc = 0;
        for (let k = 1; k < lv.length - 1; k++) {
          acc += tw[k - 1]! / ts;
          deepAnchors.push({ t: prev.t + (tt - prev.t) * acc, q: prev.q + (q - prev.q) * lv[k]! });
        }
      }
      anchors.push({ t: tt, q });
      if (deep) deepAnchors.push({ t: tt, q });
      subPiv.push({ label: sl[j]!, idx: Math.round(tt), q });
    }
    t += durs[i]!;
    primary.push({ label: lab, idx: Math.round(t), q: b });
    sub[lab] = subPiv;
  }
  const total = Math.ceil(t);
  // Noise scale: a fraction of the smallest sub-leg move.
  let minMove = Infinity;
  for (let i = 1; i < anchors.length; i++) minMove = Math.min(minMove, Math.abs(anchors[i]!.q - anchors[i - 1]!.q));
  const noiseK = U(0.08, 0.3);
  const path = deep ? deepAnchors : anchors;
  const fineN = total * FINE;
  const fq: number[] = [];
  let seg = 1;
  // Brownian-bridge noise between anchors (zero at anchors).
  let bridge = 0;
  for (let k = 0; k <= fineN; k++) {
    const tc = k / FINE;
    while (seg < path.length - 1 && tc > path[seg]!.t) { seg++; bridge = 0; }
    const A0 = path[seg - 1]!; const A1 = path[seg]!;
    const u = Math.min(1, Math.max(0, (tc - A0.t) / Math.max(1e-9, A1.t - A0.t)));
    const segFine = Math.max(1, (A1.t - A0.t) * FINE);
    bridge += gauss() * (noiseK * minMove) / Math.sqrt(segFine);
    const damp = 4 * u * (1 - u); // pin to anchors
    fq.push(A0.q + (A1.q - A0.q) * u + bridge * damp);
  }
  const sgn = dir;
  const base = 100;
  const t0 = 946684800;
  const fineBars: Bar[] = [];
  let prevC = base * Math.exp(sgn * (fq[0] ?? 0));
  const wick = noiseK * minMove * 0.15;
  for (let k = 1; k < fq.length; k++) {
    const c = base * Math.exp(sgn * fq[k]!);
    const o = prevC;
    const hi = Math.max(o, c) * Math.exp(Math.abs(gauss()) * wick);
    const lo = Math.min(o, c) * Math.exp(-Math.abs(gauss()) * wick);
    fineBars.push({ t: t0 + (k - 1) * 86400, o, h: hi, l: lo, c, v: 1000 + Math.round(r() * 500) });
    prevC = c;
  }
  const bars: Bar[] = [];
  for (let i = 0; i + FINE <= fineBars.length; i += FINE) {
    const g = fineBars.slice(i, i + FINE);
    bars.push({
      t: g[0]!.t, o: g[0]!.o, c: g[g.length - 1]!.c,
      h: Math.max(...g.map((x) => x.h)), l: Math.min(...g.map((x) => x.l)),
      v: g.reduce((s, x) => s + x.v, 0),
    });
  }
  // Snap truth indices to the coarse bar holding the actual extreme
  // near the construction point (noise can move the extreme a bar).
  const snap = (p: TruthPivot, prevQ: number): TruthPivot => {
    const hi = (p.q > prevQ) === (sgn === 1);
    let best = Math.min(Math.max(0, p.idx), bars.length - 1);
    for (let k = Math.max(0, p.idx - 2); k <= Math.min(bars.length - 1, p.idx + 2); k++) {
      if (hi ? bars[k]!.h > bars[best]!.h : bars[k]!.l < bars[best]!.l) best = k;
    }
    return { ...p, idx: best };
  };
  const primS = primary.map((p, i) => snap(p, i === 0 ? pre : primary[i - 1]!.q));
  const subS: Record<string, TruthPivot[]> = {};
  for (const [k, v] of Object.entries(sub)) {
    const i = labels.indexOf(k);
    subS[k] = v.map((p, j) => (j === 0 ? { ...p, idx: primS[i - 1]!.idx } : j === v.length - 1 ? { ...p, idx: primS[i]!.idx } : snap(p, v[j - 1]!.q)));
  }
  return { seed, dir, corr, bars, fineBars, primary: primS, sub: subS };
}

// Rubric scorer (bench/RUBRIC.md). Usage: bun bench/score10.ts <realwf dir> <tag> <synth v5 summary json> <expert.json>
// expert.json: {"authors":n,"markets":n,"top3":[...per label set]}
import { readFileSync } from "node:fs";
const [dir, tag, synthF, expF] = process.argv.slice(2) as [string, string, string, string];
const lin = (x: number, t: number) => Math.max(0, Math.min(1, x / t));
let pairs = 0, prog = 0, rep = 0, just = 0, alt = 0, cn = 0, ca = 0, pprog = 0;
const bk: Record<string, { resolved: number; targetFirst: number; expectedTargetFirst: number }> = {};
for (const s of ["dja", "wti", "sp500", "brent", "btc"]) {
  const J = JSON.parse(readFileSync(`${dir}/${s}_${tag}.json`, "utf8"));
  pairs += J.pairs; prog += Math.round(J.progression12 * J.pairs);
  pprog += J.discipline.parentProgressions ?? 0; rep += J.discipline.repaints; just += Math.round(J.discipline.justifiedShare * J.discipline.repaints);
  alt += Math.round(J.discipline.altCoverShare * J.discipline.repaints);
  if (J.consistency != null) { const n = Math.floor(J.cuts / 4) * 2; cn += n; ca += J.consistency * n; }
  for (const b of J.buckets ?? []) { const g = (bk[b.label] ??= { resolved: 0, targetFirst: 0, expectedTargetFirst: 0 }); g.resolved += b.resolved; g.targetFirst += b.targetFirst; g.expectedTargetFirst += b.expectedTargetFirst; }
}
const D = (prog + pprog + just) / (prog + pprog + rep), U = (rep - just) / pairs, A = alt / rep, C = cn ? ca / cn : 0;
const order = ["적합 55 미만", "적합 55~69", "적합 70 이상"].map((l) => bk[l]);
const rate = (b?: { resolved: number; targetFirst: number; expectedTargetFirst: number }) => (b && b.resolved >= 10 ? (b.targetFirst - b.expectedTargetFirst) / b.resolved : null);
let mono = 0;
for (let i = 0; i < 2; i++) { const a = rate(order[i]), b = rate(order[i + 1]); if (a != null && b != null && b > a) mono++; }
const syn = JSON.parse(readFileSync(synthF, "utf8"));
const ex = JSON.parse(readFileSync(expF, "utf8"));
const E = ex.top3.reduce((x: number, y: number) => x + y, 0) / ex.top3.length;
const B = Math.min(1, (ex.authors / 3 + ex.markets / 5) / 2);
const items = {
  expert: +(2.5 * lin(E, 0.6) * B).toFixed(2),
  synthF1: +(1.5 * lin(syn.f1, 0.8)).toFixed(2),
  discipline: +(2.0 * lin(D, 0.8)).toFixed(2),
  unjustifiedRepaint: +(1.5 * Math.max(0, Math.min(1, (0.5 - U) / 0.4))).toFixed(2),
  altCover: +(1.0 * lin(A, 0.8)).toFixed(2),
  calibration: +(1.0 * (mono / 2)).toFixed(2),
  consistency: +(0.5 * lin(C, 0.9)).toFixed(2),
};
const total = +Object.values(items).reduce((a, b) => a + b, 0).toFixed(2);
console.log(JSON.stringify({ total, items, raw: { E: +E.toFixed(3), B: +B.toFixed(3), F1: syn.f1, D: +D.toFixed(3), U: +U.toFixed(3), A: +A.toFixed(3), calibRates: order.map((b) => (rate(b) == null ? null : +rate(b)!.toFixed(3))), C: +C.toFixed(3) } }, null, 1));

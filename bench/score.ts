// Benchmark scorer: engine count vs. ground-truth labels.
// Degree-aware: a count is graded against every truth degree that
// exists at the cutoff (primary count, and the sub-degree count of
// the primary leg in progress) and the best-fitting degree is kept,
// because labeling the in-progress leg one degree lower is a valid
// Elliott reading, not an error.
import type { ElliottResult } from "../client/src/analysis";

export interface TP { label: string; idx: number }
export interface CutScore {
  f1: number; precision: number; recall: number;
  exact: boolean; posCorrect: boolean; degree: string; hasCount: boolean;
}

const NEXT: Record<string, string> = { "0": "1", "1": "2", "2": "3", "3": "4", "4": "5", "5": "A", A: "B", B: "C", C: "D", D: "E", W: "X", X: "Y" };

export function engineInProgress(el: ElliottResult): string | null {
  const last = el.points[el.points.length - 1];
  if (!last) return null;
  return last.provisional ? last.label : (NEXT[last.label] ?? null);
}

function tolFor(pivots: TP[], i: number): number {
  const d1 = i > 0 ? pivots[i]!.idx - pivots[i - 1]!.idx : Infinity;
  const d2 = i < pivots.length - 1 ? pivots[i + 1]!.idx - pivots[i]!.idx : Infinity;
  const d = Math.min(d1, d2);
  return Math.max(2, Math.round(0.2 * (Number.isFinite(d) ? d : 10)));
}

/** degrees: full truth lists (all pivots, known or not), named. */
/** originAny: the truth's origin ("0") matches an engine pivot at that
 *  bar whatever its label. Expert labels mark only where a count starts;
 *  the label of that point belongs to the larger degree the expert did
 *  not state (a correction's start is the engine's "5" or "B"...). */
export function scoreCut(el: ElliottResult | null, degrees: { name: string; pivots: TP[] }[], cutoff: number, originAny = false): CutScore {
  const known = cutoff - 2;
  if (!el) return { f1: 0, precision: 0, recall: 0, exact: false, posCorrect: false, degree: "-", hasCount: false };
  const eng = el.points.filter((p) => !p.provisional);
  let best: CutScore | null = null;
  for (const deg of degrees) {
    const kIdx: number[] = [];
    deg.pivots.forEach((p, i) => { if (p.idx <= known) kIdx.push(i); });
    if (kIdx.length < 2) continue;
    let tp = 0;
    const used = new Set<number>();
    for (const i of kIdx) {
      const p = deg.pivots[i]!;
      const tol = tolFor(deg.pivots, i);
      const j = eng.findIndex((e, jj) => !used.has(jj) && (e.label === p.label || (originAny && i === 0)) && Math.abs(e.idx - p.idx) <= tol);
      if (j >= 0) { tp++; used.add(j); }
    }
    const precision = eng.length ? tp / eng.length : 0;
    const recall = tp / kIdx.length;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    const nextTruth = deg.pivots.find((p) => p.idx > known);
    const o = deg.pivots[0]!;
    const eo = el.points[0];
    const originOk = !!eo && eo.label === "0" && Math.abs(eo.idx - o.idx) <= tolFor(deg.pivots, 0);
    const posCorrect = !!nextTruth && originOk && engineInProgress(el) === nextTruth.label;
    const s: CutScore = { f1, precision, recall, exact: f1 === 1, posCorrect, degree: deg.name, hasCount: true };
    if (!best || s.f1 > best.f1 || (s.f1 === best.f1 && s.posCorrect && !best.posCorrect)) best = s;
  }
  return best ?? { f1: 0, precision: 0, recall: 0, exact: false, posCorrect: false, degree: "-", hasCount: true };
}

/** Repaint between consecutive cutoffs: origin moved beyond 2 bars or
 *  direction flipped (same definition as the app's walk-forward:
 *  기점 교체/방향 반전). Progression (new labels) is not repaint. */
export function isRepaint(a: ElliottResult | null, b: ElliottResult | null): boolean | null {
  if (!a || !b) return null;
  if (a.direction !== b.direction) return true;
  const ao = a.points[0]; const bo = b.points[0];
  if (!ao || !bo) return true;
  return Math.abs(ao.idx - bo.idx) > 2;
}

// Labeled-count benchmark guard (bench/). Synthetic structures with a
// KNOWN Elliott count (randomized proportions, durations and noise);
// seeds 2001-2012 are outside both the dev set (1-100) and the
// pre-registered holdout (1001-1300). Measured 2026-12-16: count F1
// 0.402 / step repaint 32.0% before the ranking calibration and
// merge-cap change, 0.498 / 23.2% after. The thresholds leave margin
// for small changes but fail on a regression back toward the old
// ranking. This is accuracy against constructed ground truth, NOT
// evidence of real-market accuracy.
import { describe, expect, test } from "bun:test";
import { elliott } from "../client/src/analysis";
import { makeCase } from "../bench/synth";
import { isRepaint, scoreCut } from "../bench/score";

describe("labeled-count benchmark", () => {
  test("scorer: exact truth scores F1 1, shifted labels score 0", () => {
    const truth = [
      { label: "0", idx: 10 }, { label: "1", idx: 30 }, { label: "2", idx: 50 }, { label: "3", idx: 80 },
    ];
    const mk = (labels: string[]) =>
      ({ points: truth.map((p, i) => ({ ...p, label: labels[i]!, provisional: false })), direction: 1 }) as never;
    expect(scoreCut(mk(["0", "1", "2", "3"]), [{ name: "p", pivots: truth }], 90).f1).toBe(1);
    expect(scoreCut(mk(["1", "2", "3", "4"]), [{ name: "p", pivots: truth }], 90).f1).toBe(0);
    expect(scoreCut(null, [{ name: "p", pivots: truth }], 90).f1).toBe(0);
  });

  test("synthetic ground truth: count F1 and repaint stay at the calibrated level", () => {
    let f = 0, n = 0, rp = 0, tr = 0;
    for (let seed = 2001; seed <= 2012; seed++) {
      const c = makeCase(seed);
      let prev: ReturnType<typeof elliott> = null;
      for (let cut = c.primary[2]!.idx + 3; cut < c.bars.length; cut += 6) {
        const el = elliott(c.bars.slice(0, cut + 1), "normal", { fineBars: c.fineBars.slice(0, (cut + 1) * 5) });
        const leg = c.primary.find((p) => p.idx > cut - 2);
        const degrees = [{ name: "primary", pivots: c.primary }];
        if (leg && c.sub[leg.label]) degrees.push({ name: "sub", pivots: c.sub[leg.label]! });
        f += scoreCut(el, degrees, cut).f1;
        n++;
        const r = isRepaint(prev, el);
        if (r !== null) { tr++; if (r) rp++; }
        prev = el;
      }
    }
    expect(f / n).toBeGreaterThan(0.47);
    expect(rp / tr).toBeLessThan(0.27);
  }, 120000);
});

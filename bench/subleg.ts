// Subdivision benchmark: the synthetic generator builds every primary
// leg from a known sub-degree structure (motive legs 1/3/5/A/C as 5
// waves, corrective legs 2/4/B as 3), so analyzeLeg's verdict on each
// completed truth leg can be scored directly.
// Usage: bun bench/subleg.ts from to   (env SYNTH_TIME / SYNTH_PRIOR as in run.ts)
import { analyzeLeg, makeCtx } from "../client/src/analysis";
import { makeCase } from "./synth";
(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const [from, to] = [Number(process.argv[2]), Number(process.argv[3])];
const MOT = new Set(["1", "3", "5", "A", "C"]);
const tally: Record<string, number> = {};
const add = (k: string) => (tally[k] = (tally[k] ?? 0) + 1);
for (let seed = from; seed <= to; seed++) {
  const c = makeCase(seed);
  const ctx = makeCtx(c.bars, 2, c.fineBars);
  const P = c.primary;
  for (let i = 1; i < P.length; i++) {
    const up = (P[i]!.q > P[i - 1]!.q) === (c.dir === 1);
    const px = (k: number, hi: boolean) => (hi ? c.bars[k]!.h : c.bars[k]!.l);
    const fromP = { idx: P[i - 1]!.idx, price: px(P[i - 1]!.idx, !up), provisional: false } as any;
    const toP = { idx: P[i]!.idx, price: px(P[i]!.idx, up), provisional: false } as any;
    const a = analyzeLeg(ctx, fromP, toP);
    const want = MOT.has(P[i]!.label) ? "motive" : "corrective";
    const got = a.legs == null ? "na" : a.motiveValid && !(a.correctiveValid || a.complexValid || a.triangleValid) ? "motive" : !a.motiveValid && (a.correctiveValid || a.complexValid || a.triangleValid) ? "corrective" : a.motiveValid ? "both" : "neither";
    add(`${want}->${got}`);
    add(`${want}:${P[i]!.label}->${got}`);
  }
}
console.log(JSON.stringify(tally, null, 0));

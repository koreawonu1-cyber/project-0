// Synthetic benchmark through the app's displayed path (referenceCountAt):
// coarse synthetic bars play the weekly role, fine bars (5 per coarse) the
// daily role, and 4 coarse bars make one parent ("monthly") bar.
// Usage: bun bench/synthref.ts <fromSeed> <toSeed> <out.json>  (same output shape as run.ts)
import { referenceCountAt, type Bar } from "../client/src/analysis";
import { makeCase } from "./synth";
import { scoreCut, isRepaint } from "./score";
import { writeFileSync } from "node:fs";

(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const [from, to, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]!];
const STEP = 3;
const agg = (bars: Bar[], k: number): Bar[] => {
  const r: Bar[] = [];
  for (let i = 0; i + k <= bars.length; i += k) {
    const g = bars.slice(i, i + k);
    r.push({ t: g[0]!.t, o: g[0]!.o, c: g[g.length - 1]!.c, h: Math.max(...g.map((b) => b.h)), l: Math.min(...g.map((b) => b.l)), v: g.reduce((s, b) => s + (b.v ?? 0), 0) } as Bar);
  }
  return r;
};
const rows: any[] = [];
for (let seed = from; seed <= to; seed++) {
  const c = makeCase(seed);
  const monthly = agg(c.bars, 4);
  const start = c.primary[2]!.idx + 3;
  let prev: any = null;
  const cuts: any[] = [];
  for (let cut = start; cut <= c.bars.length - 1; cut += STEP) {
    const el = referenceCountAt(c.bars, monthly, c.fineBars, cut, "normal").el;
    const leg = c.primary.find((p) => p.idx > cut - 2);
    const degrees = [{ name: "primary", pivots: c.primary }];
    if (leg && c.sub[leg.label]) degrees.push({ name: "sub", pivots: c.sub[leg.label]! });
    const s = scoreCut(el, degrees, cut);
    const rp = isRepaint(prev, el);
    cuts.push({ cut, f1: +s.f1.toFixed(4), exact: s.exact, pos: s.posCorrect, deg: s.degree, has: s.hasCount, rp, o: el?.points[0]?.idx ?? null, d: el?.direction ?? 0, lab: el ? el.points.map((p) => p.label + p.idx + (p.provisional ? "?" : "")).join(" ") : "" });
    prev = el;
  }
  rows.push({ seed, dir: c.dir, corr: c.corr, cuts });
}
writeFileSync(out, JSON.stringify(rows));

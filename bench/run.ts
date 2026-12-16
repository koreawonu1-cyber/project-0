// Usage: bun bench/run.ts <fromSeed> <toSeed> <out.json>
// Optional env EW_FLAGS='{"flag":value}' -> globalThis.__EW_FLAGS (A/B arms).
import { elliott } from "../client/src/analysis";
import { makeCase } from "./synth";
import { scoreCut, isRepaint } from "./score";
import { writeFileSync } from "node:fs";

(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const [from, to, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]!];
const sens = (process.env.EW_SENS ?? "normal") as "normal";
const useFine = process.env.EW_NOFINE ? false : true;
const STEP = 3;
const rows: any[] = [];
for (let seed = from; seed <= to; seed++) {
  const c = makeCase(seed);
  const start = c.primary[2]!.idx + 3;
  const end = c.bars.length - 1;
  let prev: ReturnType<typeof elliott> = null;
  const cuts: any[] = [];
  for (let cut = start; cut <= end; cut += STEP) {
    const el = elliott(c.bars.slice(0, cut + 1), sens, useFine ? { fineBars: c.fineBars.slice(0, (cut + 1) * 5) } : {});
    const leg = c.primary.find((p) => p.idx > cut - 2);
    const degrees = [{ name: "primary", pivots: c.primary }];
    if (leg && c.sub[leg.label]) degrees.push({ name: "sub", pivots: c.sub[leg.label]! });
    const s = scoreCut(el, degrees, cut);
    const rp = isRepaint(prev, el);
    cuts.push({ cut, f1: +s.f1.toFixed(4), exact: s.exact, pos: s.posCorrect, deg: s.degree, has: s.hasCount, rp, o: el?.points[0]?.idx ?? null, d: el?.direction ?? 0, lab: el ? el.points.map((p) => p.label + p.idx + (p.provisional ? '?' : '')).join(' ') : '' });
    prev = el;
  }
  rows.push({ seed, dir: c.dir, corr: c.corr, cuts });
}
writeFileSync(out, JSON.stringify(rows));

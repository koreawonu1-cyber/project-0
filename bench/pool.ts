// Root-cause decomposition: is the miss a ranking error (truth-like
// candidate exists but ranks lower) or a candidate-generation error
// (no candidate in the pool matches)? Usage: bun bench/pool.ts from to out.json
import { elliott } from "../client/src/analysis";
import { makeCase } from "./synth";
import { scoreCut } from "./score";
import { writeFileSync } from "node:fs";
(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const [from, to, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]!];
const rows: any[] = [];
for (let seed = from; seed <= to; seed++) {
  const c = makeCase(seed);
  for (let cut = c.primary[2]!.idx + 3; cut < c.bars.length; cut += Number(process.env.POOL_STEP ?? 6)) {
    const col: any[] = [];
    (globalThis as any).__EW_COLLECT = col;
    elliott(c.bars.slice(0, cut + 1), "normal", { fineBars: c.fineBars.slice(0, (cut + 1) * 5) });
    (globalThis as any).__EW_COLLECT = undefined;
    const pool = col[0] as any[] | undefined;
    if (!pool) { rows.push({ seed, cut, n: 0 }); continue; }
    const leg = c.primary.find((p) => p.idx > cut - 2);
    const degrees = [{ name: "primary", pivots: c.primary }];
    if (leg && c.sub[leg.label]) degrees.push({ name: "sub", pivots: c.sub[leg.label]! });
    const sc = pool.map((k) => scoreCut({ points: k.pts.map((p: any) => ({ ...p, provisional: p.prov })), direction: k.dir } as any, degrees, cut));
    const primOnly = pool.map((k) => scoreCut({ points: k.pts.map((p: any) => ({ ...p, provisional: p.prov })), direction: k.dir } as any, [degrees[0]!], cut).f1);
    let oi = 0; sc.forEach((s, i) => { if (s.f1 > sc[oi]!.f1) oi = i; });
    let pi = 0; primOnly.forEach((s, i) => { if (s > primOnly[pi]!) pi = i; });
    rows.push({ seed, cut, n: pool.length, chosen: sc[0]!.f1, chosenPrim: primOnly[0], oracle: sc[oi]!.f1, oracleRank: oi, oraclePrim: primOnly[pi], oraclePrimRank: pi,
      partsChosen: pool[0].parts, partsOracle: pool[pi].parts, lenChosen: pool[0].pts.length, lenOracle: pool[pi].pts.length,
      feats: pool.map((k, i) => ({ p: k.parts, f: sc[i]!.f1, fp: primOnly[i], L: k.pts.length, o: k.pts[0].idx, d: k.dir, du: k.pts.slice(1).map((q: any, j: number) => q.idx - k.pts[j].idx), pv: k.pts[k.pts.length - 1].prov ? 1 : 0 })) });
  }
}
writeFileSync(out, JSON.stringify(rows));

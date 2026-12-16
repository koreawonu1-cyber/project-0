// Root cause on expert labels: does the candidate pool hold a count
// that matches the expert (ranking miss) or not (generation miss)?
// Usage: [RL_DAILY=1] bun bench/expertpool.ts bench/labels/<f>.json <csv>
import { elliott, type Bar } from "../client/src/analysis";
import { scoreCut } from "./score";
import { readFileSync } from "node:fs";
(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const lab = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
const bars: Bar[] = []; const ym: string[] = [];
if (process.env.RL_DAILY) {
  for (const l of readFileSync(process.argv[3]!, "utf8").trim().split("\n")) {
    const [d, o, h, lo, c] = l.split(","); const m = d!.slice(0, 7);
    if (ym[ym.length - 1] !== m) { bars.push({ t: Date.parse(m + "-01T00:00:00Z") / 1000, o: +o!, h: +h!, l: +lo!, c: +c!, v: 1 }); ym.push(m); continue; }
    const b = bars[bars.length - 1]!; b.h = Math.max(b.h, +h!); b.l = Math.min(b.l, +lo!); b.c = +c!;
  }
} else {
  const rows = readFileSync(process.argv[3]!, "utf8").trim().split("\n").slice(1).map((l) => l.split(","));
  let prev = Number(rows[0]![1]);
  for (const r of rows) { const c = Number(r[1]); if (!c) continue; bars.push({ t: Date.parse(r[0]!) / 1000, o: prev, h: Math.max(prev, c), l: Math.min(prev, c), c, v: 1 }); ym.push(r[0]!.slice(0, 7)); prev = c; }
}
const at = (s: string) => ym.indexOf(s);
const degrees = lab.degrees.map((d: any) => ({ name: d.name, pivots: d.pivots.map(([label, m, side]: any) => {
  const k = at(m); let best = k; const hi = side ? side === "h" : ["1", "3", "5"].includes(label); const w = lab.snapMonths ?? 3;
  const v = (j: number) => (process.env.RL_DAILY ? (hi ? bars[j]!.h : bars[j]!.l) : bars[j]!.c);
  for (let j = k - w; j <= k + w; j++) if (bars[j] && (hi ? v(j) > v(best) : v(j) < v(best))) best = j;
  return { label, idx: best }; }) }));
const OA = process.env.RL_ORIGIN_ANY === "1";
const out: any[] = [];
for (let k = at(lab.cutoffs.from); k <= at(lab.cutoffs.to); k += lab.cutoffs.stepMonths) {
  const col: any[] = []; (globalThis as any).__EW_COLLECT = col;
  const el = elliott(bars.slice(0, k + 1), "normal");
  (globalThis as any).__EW_COLLECT = undefined;
  const pool = (col[col.length - 1] ?? []) as any[];
  const sc = pool.map((c) => scoreCut({ points: c.pts.map((p: any) => ({ ...p, provisional: p.prov })) } as any, degrees, k, OA).f1);
  let oi = 0; sc.forEach((s, i) => { if (s > sc[oi]!) oi = i; });
  const chosen = el ? scoreCut(el, degrees, k, OA).f1 : 0;
  const feat = (c: any) => { const o = c.pts[0].idx; const age = k - o; const lo = Math.max(0, o - age);
    const seg = bars.slice(lo, k + 1); const isHi = c.dir === -1; // down count starts at a high
    const px = isHi ? bars[o]!.h : bars[o]!.l;
    const ext = isHi ? seg.every((b) => b.h <= px * 1.0001) : seg.every((b) => b.l >= px * 0.9999);
    return { o: ym[o], age, L: c.pts.length, d: c.dir, ext }; };
  out.push({ cut: ym[k], n: pool.length, chosen: +chosen.toFixed(2), oracle: +(sc[oi] ?? 0).toFixed(2), rank: oi, of: pool[oi] ? feat(pool[oi]) : null, cf: pool[0] ? feat(pool[0]) : null });
}
const m = (f: (r: any) => number) => +(out.reduce((a, r) => a + f(r), 0) / out.length).toFixed(3);
console.log(JSON.stringify({ n: out.length, chosen: m((r) => r.chosen), oracle: m((r) => r.oracle), oracleTop50: m((r) => (r.rank < 50 ? 1 : 0)), oracleExt: m((r) => (r.of?.ext ? 1 : 0)), chosenExt: m((r) => (r.cf?.ext ? 1 : 0)), oracleAge: m((r) => r.of?.age ?? 0), chosenAge: m((r) => r.cf?.age ?? 0), oracleL: m((r) => r.of?.L ?? 0), chosenL: m((r) => r.cf?.L ?? 0) }));
if (process.env.VERBOSE) for (const r of out) console.log(JSON.stringify(r));

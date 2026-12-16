// Score the engine on a real chart against a published expert count.
// Usage: bun bench/real.ts bench/labels/<file>.json bench/data/<csv>
import { elliott, type Bar } from "../client/src/analysis";
import { scoreCut } from "./score";
import { readFileSync } from "node:fs";
(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const lab = JSON.parse(readFileSync(process.argv[2]!, "utf8"));
const bars: Bar[] = []; const ym: string[] = [];
if (process.env.RL_DAILY) {
  // Daily OHLC rows (bench/real-prep.sh output, no header) -> monthly
  // bars with true intramonth highs/lows.
  for (const l of readFileSync(process.argv[3]!, "utf8").trim().split("\n")) {
    const [d, o, h, lo, c] = l.split(",");
    const m = d!.slice(0, 7);
    if (ym[ym.length - 1] !== m) { bars.push({ t: Date.parse(m + "-01T00:00:00Z") / 1000, o: +o!, h: +h!, l: +lo!, c: +c!, v: 1 }); ym.push(m); continue; }
    const b = bars[bars.length - 1]!; b.h = Math.max(b.h, +h!); b.l = Math.min(b.l, +lo!); b.c = +c!;
  }
} else {
  const rows = readFileSync(process.argv[3]!, "utf8").trim().split("\n").slice(1).map((l) => l.split(","));
  let prev = Number(rows[0]![1]);
  for (const r of rows) {
    const c = Number(r[1]); if (!c) continue;
    bars.push({ t: Date.parse(r[0]!) / 1000, o: prev, h: Math.max(prev, c), l: Math.min(prev, c), c, v: 1 });
    ym.push(r[0]!.slice(0, 7)); prev = c;
  }
}
const at = (s: string) => ym.indexOf(s);
const degrees = lab.degrees.map((d: any) => {
  const ps = d.pivots.map(([label, m]: [string, string], i: number, arr: any[]) => {
    const k = at(m); let best = k;
    // snap: highs for odd labels in an up count, lows for even
    const hi = ["1", "3", "5"].includes(label);
    const v = (j: number) => (process.env.RL_DAILY ? (hi ? bars[j]!.h : bars[j]!.l) : bars[j]!.c);
    for (let j = k - 3; j <= k + 3; j++) if (bars[j] && (hi ? v(j) > v(best) : v(j) < v(best))) best = j;
    return { label, idx: best };
  });
  return { name: d.name, pivots: ps };
});
console.log(degrees.map((d: any) => d.name + ": " + d.pivots.map((p: any) => p.label + "=" + ym[p.idx]).join(" ")).join("\n"));
let n = 0, f = 0, pos = 0; const per: string[] = [];
for (let k = at(lab.cutoffs.from); k <= at(lab.cutoffs.to); k += lab.cutoffs.stepMonths) {
  const el = elliott(bars.slice(0, k + 1), "normal");
  const s = scoreCut(el, degrees, k);
  n++; f += s.f1; pos += s.posCorrect ? 1 : 0;
  per.push(ym[k] + " f1=" + s.f1.toFixed(2) + " " + s.degree + " | " + (el ? el.points.map((p) => p.label + "=" + ym[p.idx] + (p.provisional ? "?" : "")).join(" ") : "none"));
}
if (process.env.VERBOSE) console.log(per.join("\n"));
console.log(JSON.stringify({ cutoffs: n, f1: +(f / n).toFixed(3), position: +(pos / n).toFixed(3) }));

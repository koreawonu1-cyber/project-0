// Usage: bun bench/summarize.ts a.json [b.json]  (paired by seed if b given)
import { readFileSync } from "node:fs";
function load(p: string) { return JSON.parse(readFileSync(p, "utf8")) as any[]; }
export function summary(rows: any[]) {
  let n = 0, f1 = 0, exact = 0, pos = 0, has = 0, tr = 0, rp = 0, prim = 0;
  for (const r of rows) for (const c of r.cuts) {
    n++; f1 += c.f1; exact += c.exact ? 1 : 0; pos += c.pos ? 1 : 0; has += c.has ? 1 : 0; prim += c.deg === "primary" && c.f1 >= 0.5 ? 1 : 0;
    if (c.rp !== null) { tr++; rp += c.rp ? 1 : 0; }
  }
  // 12-bar-horizon repaint (comparable to the app's 4-week check)
  let tr12 = 0, rp12 = 0;
  for (const r of rows) for (let i = 0; i + 4 < r.cuts.length; i++) {
    const x = r.cuts[i], y = r.cuts[i + 4];
    if (x.o === null || y.o === null || x.o === undefined) continue;
    tr12++; if (x.d !== y.d || Math.abs(x.o - y.o) > 2) rp12++;
  }
  return { repaint12: tr12 ? rp12 / tr12 : 0, cases: rows.length, cutoffs: n, f1: f1 / n, exact: exact / n, position: pos / n, coverage: has / n, primaryDegreeShare: prim / n, repaint: rp / tr, transitions: tr };
}
const a = load(process.argv[2]!);
const sa = summary(a);
console.log("A", JSON.stringify(sa, (_, v) => (typeof v === "number" ? +v.toFixed(4) : v)));
if (process.argv[3]) {
  const b = load(process.argv[3]!);
  const sb = summary(b);
  console.log("B", JSON.stringify(sb, (_, v) => (typeof v === "number" ? +v.toFixed(4) : v)));
  // paired per-case differences + sign test / bootstrap CI on mean f1 and repaint
  const bySeed = new Map(b.map((r: any) => [r.seed, r]));
  const d1: number[] = [], d2: number[] = [], d3: number[] = [];
  for (const r of a) {
    const rb: any = bySeed.get(r.seed); if (!rb) continue;
    const m = (x: any[], f: (c: any) => number) => x.reduce((s, c) => s + f(c), 0) / x.length;
    d1.push(m(rb.cuts, (c) => c.f1) - m(r.cuts, (c) => c.f1));
    const rpm = (x: any[]) => { const t = x.filter((c) => c.rp !== null); return t.length ? t.filter((c) => c.rp).length / t.length : 0; };
    d2.push(rpm(rb.cuts) - rpm(r.cuts));
    const r12 = (x: any[]) => { let t = 0, k = 0; for (let i = 0; i + 4 < x.length; i++) { const p = x[i], q = x[i + 4]; if (p.o === null || q.o === null || p.o === undefined) continue; t++; if (p.d !== q.d || Math.abs(p.o - q.o) > 2) k++; } return t ? k / t : 0; };
    d3.push(r12(rb.cuts) - r12(r.cuts));
  }
  const ci = (d: number[]) => {
    const mean = d.reduce((s, x) => s + x, 0) / d.length;
    let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const bs: number[] = [];
    for (let k = 0; k < 2000; k++) { let s = 0; for (let i = 0; i < d.length; i++) s += d[Math.floor(rnd() * d.length)]!; bs.push(s / d.length); }
    bs.sort((x, y) => x - y);
    return { mean: +mean.toFixed(4), lo: +bs[50]!.toFixed(4), hi: +bs[1949]!.toFixed(4) };
  };
  console.log("paired dF1", JSON.stringify(ci(d1)), "dRepaint", JSON.stringify(ci(d2)), "dRepaint12", JSON.stringify(ci(d3)));
}

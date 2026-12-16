// Paired comparison of two realwf.ts ref-mode outputs per series.
// Usage: node bench/realcmp.cjs A1.json B1.json [A2.json B2.json ...]
// True repaint12 (progression excluded), pooled over series, with a
// block bootstrap (blocks of 13 consecutive cut pairs within series).
const fs = require("fs");
const args = process.argv.slice(2);
const lagOf = (r) => Math.round(12 / 4);
function ind(c, lag) {
  const out = [];
  for (let i = 0; i + lag < c.length; i++) {
    const a = c[i], b = c[i + lag];
    if (a.o == null || b.o == null) { out.push(null); continue; }
    const r = a.d !== b.d || Math.abs(a.o - b.o) > 2;
    const prog = r && a.pts.slice(1).some((x) => Math.abs(x - b.o) <= 2);
    out.push(r && !prog ? 1 : 0);
  }
  return out;
}
const series = [];
for (let k = 0; k < args.length; k += 2) {
  const A = JSON.parse(fs.readFileSync(args[k])), B = JSON.parse(fs.readFileSync(args[k + 1]));
  const lag = lagOf(A);
  series.push({ name: args[k], a: ind(A.series, lag), b: ind(B.series, lag), A, B });
}
const rate = (xs) => { let s = 0, n = 0; for (const x of xs) if (x != null) { s += x; n++; } return [s, n]; };
let rng = 12345; const rnd = () => ((rng = (rng * 1103515245 + 12345) % 2147483648) / 2147483648);
const BL = 13, NB = 2000, diffs = [];
for (let it = 0; it < NB; it++) {
  let sa = 0, na = 0, sb = 0, nb = 0;
  for (const s of series) {
    const n = s.a.length, nbk = Math.ceil(n / BL);
    for (let j = 0; j < nbk; j++) {
      const st = Math.floor(rnd() * Math.max(1, n - BL + 1));
      for (let i = st; i < Math.min(n, st + BL); i++) {
        if (s.a[i] != null) { sa += s.a[i]; na++; }
        if (s.b[i] != null) { sb += s.b[i]; nb++; }
      }
    }
  }
  diffs.push(sb / nb - sa / na);
}
diffs.sort((x, y) => x - y);
let SA = 0, NA = 0, SB = 0, NBB = 0, ordA = [0, 0, 0], ordB = [0, 0, 0];
for (const s of series) {
  const [x, y] = rate(s.a), [u, v] = rate(s.b);
  SA += x; NA += y; SB += u; NBB += v;
  const o = (r, acc) => { if (r.ordering) { acc[0] += r.ordering.targetFirst; acc[1] += r.ordering.expected; acc[2] += r.ordering.var; } };
  o(s.A, ordA); o(s.B, ordB);
  console.log(s.name.split("/").pop(), "A", (x / y * 100).toFixed(1) + "%", "B", (u / v * 100).toFixed(1) + "%", "pairs", y, v,
    "nullsA", s.A.series.filter((c) => c.o == null).length, "nullsB", s.B.series.filter((c) => c.o == null).length, "secA", s.A.sec, "secB", s.B.sec,
    "ordA", s.A.ordering ? (s.A.ordering.targetFirst - s.A.ordering.expected).toFixed(2) : "-",
    "ordB", s.B.ordering ? (s.B.ordering.targetFirst - s.B.ordering.expected).toFixed(2) : "-");
}
const z = (a) => a[2] > 0 ? (a[0] - a[1]) / Math.sqrt(a[2]) : NaN;
console.log("POOLED repaint A", (SA / NA * 100).toFixed(2) + "%", "B", (SB / NBB * 100).toFixed(2) + "%",
  "diff", ((SB / NBB - SA / NA) * 100).toFixed(2) + "%p", "CI", (diffs[Math.floor(NB * 0.025)] * 100).toFixed(2), (diffs[Math.floor(NB * 0.975)] * 100).toFixed(2));
console.log("POOLED ordering excess A", (ordA[0] - ordA[1]).toFixed(2), "z", z(ordA).toFixed(2), "| B", (ordB[0] - ordB[1]).toFixed(2), "z", z(ordB).toFixed(2));

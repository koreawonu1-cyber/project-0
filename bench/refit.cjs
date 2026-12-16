// Offline re-ranking of the collected candidate pool under alternative
// weights on NON-rejected ranking terms (rule, recency, completeness).
const rows = require(process.argv[2]).filter((x) => x.n > 0);
const seedsFit = (s) => s <= 70, seedsVal = (s) => s > 70;
function evalW(w, pick) {
  const rs = rows.filter((x) => pick(x.seed));
  let f = 0, fp = 0, n = 0; const top = new Map();
  for (const x of rs) {
    let bi = 0, bt = -1e9;
    x.feats.forEach((c, i) => {
      const t = c.p.total + (w.r - 1) * c.p.rule + (w.c - 1) * c.p.recency + (w.k - 1) * c.p.completeness;
      if (t > bt) { bt = t; bi = i; }
    });
    const c = x.feats[bi]; f += c.f; fp += c.fp; n++;
    if (!top.has(x.seed)) top.set(x.seed, []); top.get(x.seed).push({ o: c.o, d: c.d });
  }
  let tr = 0, rp = 0;
  for (const arr of top.values()) for (let i = 0; i + 4 < arr.length; i++) { tr++; if (arr[i].d !== arr[i + 4].d || Math.abs(arr[i].o - arr[i + 4].o) > 2) rp++; }
  return { f: f / n, fp: fp / n, rp12: rp / tr };
}
const base = { r: 1, c: 1, k: 1 };
console.log("base fit", evalW(base, seedsFit), "val", evalW(base, seedsVal));
const res = [];
for (const r of [0.5, 0.75, 1, 1.25, 1.5, 2]) for (const c of [0, 0.25, 0.5, 0.75, 1, 1.25]) for (const k of [0, 1, 2, 4, 6]) {
  const e = evalW({ r, c, k }, seedsFit); res.push({ r, c, k, ...e });
}
res.sort((a, b) => b.f - a.f);
for (const x of res.slice(0, 12)) console.log(JSON.stringify(x), "val", JSON.stringify(evalW(x, seedsVal)));

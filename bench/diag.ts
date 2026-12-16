import { readFileSync } from "node:fs";
import { makeCase } from "./synth";
const rows = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as any[];
const ORD = ["0","1","2","3","4","5","A","B","C"];
const phase: Record<string, { n: number; f1: number; pos: number; dirWrong: number; originEarly: number; originLate: number; originOk: number; shift: Record<string, number> }> = {};
for (const r of rows) {
  const c = makeCase(r.seed);
  for (const k of r.cuts) {
    const leg = c.primary.find((p) => p.idx > k.cut - 2)!;
    const ph = leg.label;
    const P = (phase[ph] ??= { n: 0, f1: 0, pos: 0, dirWrong: 0, originEarly: 0, originLate: 0, originOk: 0, shift: {} });
    P.n++; P.f1 += k.f1; P.pos += k.pos ? 1 : 0;
    if (k.d !== c.dir) P.dirWrong++;
    else {
      const o = c.primary[0]!.idx;
      // origin relative to truth primary pivots
      const near = c.primary.find((p) => Math.abs(p.idx - k.o) <= 2);
      if (near && near.label === "0") P.originOk++;
      else if (k.o < o - 2) P.originEarly++;
      else P.originLate++;
      // label shift: engine confirmed points at truth primary pivot locations
      const pts = (k.lab as string).split(" ").filter(Boolean).map((s: string) => ({ l: s.match(/^[0-9A-Z]/)![0], i: parseInt(s.slice(1)), prov: s.endsWith("?") }));
      for (const tp of c.primary) {
        const e = pts.find((p: any) => !p.prov && Math.abs(p.i - tp.idx) <= 2);
        if (e) { const sh = ORD.indexOf(e.l) - ORD.indexOf(tp.label); P.shift[sh] = (P.shift[sh] ?? 0) + 1; }
      }
    }
  }
}
for (const [k, P] of Object.entries(phase).sort((a, b) => ORD.indexOf(a[0]) - ORD.indexOf(b[0])))
  console.log(k, "n", P.n, "f1", (P.f1 / P.n).toFixed(3), "pos", (P.pos / P.n).toFixed(3), "dirWrong", (P.dirWrong / P.n).toFixed(2), "originOk", (P.originOk / P.n).toFixed(2), "early", (P.originEarly / P.n).toFixed(2), "late", (P.originLate / P.n).toFixed(2), "shift", JSON.stringify(P.shift));

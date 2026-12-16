// Real-chart walk-forward (no labels): count stability (repaint) and
// target-vs-invalidation ordering on public daily price histories.
// Usage: bun bench/realwf.ts <daily.csv> <out.json>
//   daily.csv rows: date(YYYY-MM-DD or unix seconds),o,h,l,c,v
// The weekly master count is what the app shows; each cutoff feeds the
// last WIN weekly bars with the daily bars of the same span as fine
// bars, like the app (about ten years of history per request).
// repaint12: count at cutoff vs. 12 weeks later — origin moved more
// than 2 weeks or direction flipped (bench/score.ts isRepaint).
// ordering: walkForwardReference on consecutive windows (weekly nested
// in monthly, daily fine replay), summed excess target-first.
import { elliott, walkForwardReference, referenceCountAt, type Bar } from "../client/src/analysis";
import { readFileSync, writeFileSync } from "node:fs";
(globalThis as any).__EW_FLAGS = JSON.parse(process.env.EW_FLAGS ?? "{}");
const [file, out] = [process.argv[2]!, process.argv[3]!];
const WIN = Number(process.env.RW_WIN ?? 520);
const STEP = Number(process.env.RW_STEP ?? 4);
const daily: Bar[] = readFileSync(file, "utf8").trim().split("\n").map((ln) => {
  const [d, o, h, l, c, v] = ln.split(",");
  const t = /^\d+$/.test(d!) ? Number(d) : Date.parse(d! + "T00:00:00Z") / 1000;
  return { t, o: +o!, h: Math.max(+h!, +o!, +c!), l: Math.min(+l!, +o!, +c!), c: +c!, v: +(v ?? 0) };
}).filter((b) => Number.isFinite(b.c) && b.c > 0);
const group = (key: (t: number) => number): Bar[] => {
  const outB: Bar[] = [];
  let k = NaN;
  for (const b of daily) {
    const kk = key(b.t);
    if (kk !== k) { outB.push({ ...b, t: kk }); k = kk; continue; }
    const g = outB[outB.length - 1]!;
    g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v;
  }
  return outB;
};
const weekKey = (t: number) => { const day = Math.floor(t / 86400); const dow = (day + 3) % 7; return (day - dow) * 86400; }; // Monday
const monthKey = (t: number) => { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; };
const weekly = group(weekKey);
const monthly = group(monthKey);
const dIdx = (t: number) => { let lo = 0, hi = daily.length; while (lo < hi) { const m = (lo + hi) >> 1; if (daily[m]!.t < t) lo = m + 1; else hi = m; } return lo; };
// --- stability
const cuts: { cut: number; o: number | null; d: number; lab: string }[] = [];
const t0 = Date.now();
const cons = { n: 0, agree: 0 };
let violatedShown = 0;
const bk: Record<string, { label: string; resolved: number; targetFirst: number; expectedTargetFirst: number }> = {};
const START = Number(process.env.RW_START ?? WIN);
for (let cut = START; cut < weekly.length; cut += STEP) {
  const s = Math.max(0, cut + 1 - WIN);
  const wk = weekly.slice(s, cut + 1);
  const fine = daily.slice(dIdx(wk[0]!.t), dIdx((weekly[cut + 1]?.t ?? Infinity)));
  // RW_MODE=ref: the DISPLAYED 기준 카운트 (weekly nested in the
  // completed-month monthly count, daily fine bars for the last ten
  // years), replayed exactly as the app's own stability check does.
  let el;
  if (process.env.RW_MODE === "ref") {
    const mo = monthly.filter((m) => m.t >= wk[0]!.t - 86400 * 31);
    const tEnd = weekly[cut + 1]?.t ?? Infinity;
    const dl = daily.slice(dIdx(Math.max(wk[0]!.t, tEnd - 3653 * 86400)), dIdx(tEnd));
    const rc = referenceCountAt(wk, mo, dl, wk.length - 1, "normal");
    el = rc.el;
    (globalThis as any).__ppts = rc.parent ? rc.parent.points.map((p) => p.t) : [];
    if (process.env.RW_DIAG) {
      const cutoffT = wk[wk.length - 1]!.t;
      const mS = mo.filter((_, i) => { const nx = mo[i + 1]; return nx != null && nx.t <= cutoffT + 7 * 86400; });
      const par = mS.length >= 24 ? elliott(mS, "normal", { fineBars: wk }) : null;
      (globalThis as any).__par = par ? { po: par.points[0]?.t ?? 0, pd: par.direction, pl: par.points.map((p) => p.label).join(""), pts: par.points.map((p) => p.t) } : null;
      (globalThis as any).__elInfo = el ? { lab: el.points.map((p) => p.label).join(""), st: el.nested?.state ?? (el.nested ? "nested?" : "none"), leg: el.nested?.legLabel ?? null, struct: el.nested?.structure ?? null, pt: el.points.map((p) => p.t), sc: el.score, tot: el.scoreParts.total } : null;
    }
    // Rubric item 7 (timeframe/sensitivity consistency): the same
    // reference count read at coarse and fine sensitivity, every 4th
    // cutoff, compared on direction.
    if (process.env.RW_CONS && ((cut - START) / STEP) % 4 === 0 && el) {
      for (const sv of ["coarse", "fine"] as const) {
        const o2 = referenceCountAt(wk, mo, dl, wk.length - 1, sv).el;
        cons.n++; if (o2 && o2.direction === el.direction) cons.agree++;
      }
    }
  } else el = elliott(wk, "normal", { fineBars: fine });
  if (el?.invalidation?.kind === "invalidation" && el.invalidation.violated) violatedShown++;
  cuts.push({ cut, ot: el?.points[0]?.t ?? null, o: el?.points[0] ? s + el.points[0].idx : null, d: el?.direction ?? 0, lab: el ? el.points.map((p) => p.label).join("") : "", pts: el ? el.points.map((p) => s + p.idx) : [], par: (globalThis as any).__par ?? null, info: (globalThis as any).__elInfo ?? null,
    inv: el?.invalidation && el.invalidation.kind === "invalidation" ? { p: el.invalidation.price, bd: el.invalidation.breakDir } : null,
    alts: el ? el.alternates.map((a) => ({ t: a.originT, d: a.direction })) : [], ppts: (globalThis as any).__ppts ?? [] } as any);
}
let rp = 0, n = 0, progN = 0;
const lag = Math.round(12 / STEP);
for (let i = 0; i + lag < cuts.length; i++) {
  const a = cuts[i]!, b = cuts[i + lag]!;
  if (a.o == null || b.o == null) continue;
  n++;
  if (a.d !== b.d || Math.abs(a.o - b.o) > 2) {
    // Progression, not repaint: the new origin is a pivot the earlier
    // count already had (its later leg became the new count's start).
    const prog = ((a as any).pts as number[]).slice(1).some((x) => Math.abs(x - b.o!) <= 2);
    if (prog) progN++; else rp++;
  }
}
// Change discipline (bench/RESULTS.md, 10-point rubric): of the true
// repaints, how many followed a breach of the earlier count's own
// invalidation line (a justified change), and how many landed on a
// count the earlier cutoff already showed as an alternate.
const wIdx = (t: number) => { let lo = 0, hi = weekly.length; while (lo < hi) { const m = (lo + hi) >> 1; if (weekly[m]!.t < t) lo = m + 1; else hi = m; } return lo; };
let justified = 0, altHit = 0, rpAll = 0, parentProg = 0;
const s0 = 0;
for (let i = 0; i + lag < cuts.length; i++) {
  const a = cuts[i] as any, b = cuts[i + lag] as any;
  if (a.o == null || b.o == null) continue;
  if (!(a.d !== b.d || Math.abs(a.o - b.o) > 2)) continue;
  if ((a.pts as number[]).slice(1).some((x) => Math.abs(x - b.o) <= 2)) continue;
  // Parent-degree progression: the child count restarted at a pivot the
  // monthly parent count newly confirmed (the higher-degree wave moved
  // to its next leg). Elliott-wise this is progression, not repaint.
  const bot = weekly[s0 + b.o]?.t ?? 0;
  if ((b.ppts as number[]).some((t) => !(a.ppts as number[]).includes(t) && Math.abs(t - bot) <= 31 * 86400)) { parentProg++; continue; }
  rpAll++;
  if (a.inv) {
    let hit = false;
    for (let k = a.cut + 1; k <= b.cut && k < weekly.length; k++) {
      const w = weekly[k]!;
      if (a.inv.bd > 0 ? w.h > a.inv.p : w.l < a.inv.p) { hit = true; break; }
    }
    if (hit) justified++;
  }
  if ((a.alts as { t: number; d: number }[]).some((x) => x.d === b.d && Math.abs(wIdx(x.t) - b.o) <= 2)) altHit++;
}
const discipline = { parentProgressions: parentProg, repaints: rpAll, justifiedShare: rpAll ? +(justified / rpAll).toFixed(4) : null, altCoverShare: rpAll ? +(altHit / rpAll).toFixed(4) : null };
console.error(JSON.stringify({ discipline }));
if (process.env.RW_NOORD) { const res = { file, discipline, mode: process.env.RW_MODE ?? "free", weeks: weekly.length, cuts: cuts.length, repaint12: n ? +(rp / n).toFixed(4) : null, progression12: n ? +(progN / n).toFixed(4) : null, pairs: n, nulls: cuts.filter((c) => c.o == null).length, sec: Math.round((Date.now() - t0) / 1000), series: cuts }; writeFileSync(out, JSON.stringify(res)); const { series, ...sm } = res; console.log(JSON.stringify(sm)); process.exit(0); }
// --- ordering (walkForwardReference over consecutive windows)
const ord = { evaluated: 0, resolved: 0, targetFirst: 0, expected: 0, var: 0 };
const OW = Number(process.env.RW_OWIN ?? 700);
for (let s = 0; s + OW <= weekly.length; s += OW - 200) {
  const wk = weekly.slice(s, s + OW);
  const mo = monthly.filter((m) => m.t >= wk[0]!.t - 86400 * 40 && m.t <= wk[wk.length - 1]!.t);
  const dl = daily.slice(dIdx(wk[0]!.t), dIdx(weekly[s + OW]?.t ?? Infinity));
  const r = walkForwardReference(wk, mo, "normal", dl);
  if (!r) continue;
  ord.evaluated += r.evaluated;
  ord.resolved += r.targetFirst + r.invalidationFirst;
  ord.targetFirst += r.targetFirst;
  ord.expected += r.expectedTargetFirst;
  ord.var += r.expectedSd * r.expectedSd;
  for (const b of r.buckets) {
    const g = (bk[b.label] ??= { label: b.label, resolved: 0, targetFirst: 0, expectedTargetFirst: 0 });
    g.resolved += b.resolved; g.targetFirst += b.targetFirst; g.expectedTargetFirst += b.expectedTargetFirst;
  }
}
const res = { file, discipline, weeks: weekly.length, cuts: cuts.length, repaint12: n ? +(rp / n).toFixed(4) : null, progression12: n ? +(progN / n).toFixed(4) : null, pairs: n,
  ordering: { ...ord, excess: +(ord.targetFirst - ord.expected).toFixed(2), z: ord.var > 0 ? +((ord.targetFirst - ord.expected) / Math.sqrt(ord.var)).toFixed(2) : null },
  violatedShown, buckets: Object.values(bk), consistency: cons.n ? +(cons.agree / cons.n).toFixed(4) : null,
  sec: Math.round((Date.now() - t0) / 1000), series: cuts };
writeFileSync(out, JSON.stringify(res));
const { series, ...summary } = res;
console.log(JSON.stringify(summary));

// Election calendar overlaid on the price chart as restrained vertical
// markers. US presidential elections are computed (first Tuesday after
// the first Monday of November, every 4 years). Korean dates are the
// actual election days; upcoming ones follow the Public Official
// Election Act schedule (지방 2026-06-03, 총선 2028-04-12,
// 대선 2030-03-27, 지방 2030-06-12 — the 2030 local date shifts a week
// because the statutory Wednesday is followed by Memorial Day).

export type ElectionKind = "us-pres" | "kr-pres" | "kr-assembly" | "kr-local";

export interface ElectionEvent {
  /** Unix seconds (UTC midnight of election day). */
  t: number;
  kind: ElectionKind;
  year: number;
  upcoming: boolean;
}

export const ELECTION_STYLE: Record<
  ElectionKind,
  { color: string; label: string; short: string; row: number }
> = {
  "us-pres": { color: "#f59e0b", label: "미국 대선", short: "미대선", row: 0 },
  "kr-pres": { color: "#34d399", label: "한국 대선", short: "대선", row: 1 },
  "kr-assembly": { color: "#a78bfa", label: "총선", short: "총선", row: 2 },
  "kr-local": { color: "#94a3b8", label: "지방선거", short: "지방", row: 3 },
};

function sec(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / 1000);
}

function usPresidential(): ElectionEvent[] {
  const out: ElectionEvent[] = [];
  const now = Date.now() / 1000;
  for (let y = 1972; y <= 2032; y += 4) {
    // First Monday of November, then +1 day = election Tuesday.
    const nov1Dow = new Date(Date.UTC(y, 10, 1)).getUTCDay();
    const firstMonday = 1 + ((8 - nov1Dow) % 7);
    const t = sec(y, 11, firstMonday + 1);
    out.push({ t, kind: "us-pres", year: y, upcoming: t > now });
  }
  return out;
}

const KR_PRES: [number, number, number][] = [
  [1992, 12, 18], [1997, 12, 18], [2002, 12, 19], [2007, 12, 19],
  [2012, 12, 19], [2017, 5, 9], [2022, 3, 9], [2025, 6, 3],
  [2030, 3, 27],
];
const KR_ASSEMBLY: [number, number, number][] = [
  [1992, 3, 24], [1996, 4, 11], [2000, 4, 13], [2004, 4, 15],
  [2008, 4, 9], [2012, 4, 11], [2016, 4, 13], [2020, 4, 15],
  [2024, 4, 10], [2028, 4, 12],
];
const KR_LOCAL: [number, number, number][] = [
  [1995, 6, 27], [1998, 6, 4], [2002, 6, 13], [2006, 5, 31],
  [2010, 6, 2], [2014, 6, 4], [2018, 6, 13], [2022, 6, 1],
  [2026, 6, 3], [2030, 6, 12],
];

function krEvents(kind: ElectionKind, dates: [number, number, number][]): ElectionEvent[] {
  const now = Date.now() / 1000;
  return dates.map(([y, m, d]) => {
    const t = sec(y, m, d);
    return { t, kind, year: y, upcoming: t > now };
  });
}

export const ELECTIONS: ElectionEvent[] = [
  ...usPresidential(),
  ...krEvents("kr-pres", KR_PRES),
  ...krEvents("kr-assembly", KR_ASSEMBLY),
  ...krEvents("kr-local", KR_LOCAL),
].sort((a, b) => a.t - b.t);

/** Next election of each kind from now, for the 지표 panel summary. */
export function nextElections(): ElectionEvent[] {
  const now = Date.now() / 1000;
  const kinds: ElectionKind[] = ["kr-local", "kr-assembly", "us-pres", "kr-pres"];
  return kinds
    .map((k) => ELECTIONS.find((e) => e.kind === k && e.t > now))
    .filter((e): e is ElectionEvent => e != null)
    .sort((a, b) => a.t - b.t);
}

export function fmtElectionDate(t: number): string {
  const d = new Date(t * 1000);
  return `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
}

/** Weekly macro series from the getMacro action ($ trillions / %). */
export interface MacroPoint {
  t: number;
  fed: number | null;
  rrp: number | null;
  tga: number | null;
  net: number | null;
  effr: number | null;
  target: number | null;
  tenYear: number | null;
}

export type RateRegimeKind = "hiking" | "cutting" | "flat";

export interface RateRegime {
  startT: number;
  endT: number;
  kind: RateRegimeKind;
  startEffr: number;
  endEffr: number;
}

/**
 * Policy-rate regimes from the EFFR trend: a zigzag on the 5-week
 * smoothed EFFR with a 0.30pp reversal threshold, so weekly noise
 * and one-off 25bp moves do not flicker the strip. Segments whose
 * total move stays under the threshold read as flat (동결기).
 * Rendered as a separate strip below the chart — never as shading
 * over the candles (readability first).
 */
export function rateRegimes(points: MacroPoint[]): RateRegime[] {
  const raw = points.filter(
    (p): p is MacroPoint & { effr: number } => p.effr != null,
  );
  if (raw.length < 10) return [];
  const smooth = raw.map((p, i) => {
    const win = raw.slice(Math.max(0, i - 4), i + 1);
    return {
      t: p.t,
      v: win.reduce((a, w) => a + w.effr, 0) / win.length,
    };
  });
  const THRESHOLD = 0.3;
  const turns: { t: number; v: number }[] = [];
  let extreme = smooth[0] as { t: number; v: number };
  let dir = 0; // 1 rising, -1 falling, 0 undecided
  let anchor = extreme;
  for (let i = 1; i < smooth.length; i++) {
    const p = smooth[i] as { t: number; v: number };
    if (dir === 0) {
      if (p.v - anchor.v >= THRESHOLD) {
        turns.push(anchor);
        dir = 1;
        extreme = p;
      } else if (anchor.v - p.v >= THRESHOLD) {
        turns.push(anchor);
        dir = -1;
        extreme = p;
      } else if (Math.abs(p.v - anchor.v) > Math.abs(extreme.v - anchor.v)) {
        extreme = p;
      }
    } else if (dir === 1) {
      if (p.v >= extreme.v) extreme = p;
      else if (extreme.v - p.v >= THRESHOLD) {
        turns.push(extreme);
        dir = -1;
        extreme = p;
      }
    } else {
      if (p.v <= extreme.v) extreme = p;
      else if (p.v - extreme.v >= THRESHOLD) {
        turns.push(extreme);
        dir = 1;
        extreme = p;
      }
    }
  }
  const last = smooth[smooth.length - 1] as { t: number; v: number };
  const bounds = [...turns, last];
  // Leading flat stretch before the first confirmed turn.
  const regimes: RateRegime[] = [];
  const first = smooth[0] as { t: number; v: number };
  if (bounds[0] && bounds[0].t > first.t) {
    regimes.push({
      startT: first.t,
      endT: bounds[0].t,
      kind: "flat",
      startEffr: first.v,
      endEffr: bounds[0].v,
    });
  }
  for (let i = 1; i < bounds.length; i++) {
    const a = bounds[i - 1] as { t: number; v: number };
    const b = bounds[i] as { t: number; v: number };
    const delta = b.v - a.v;
    regimes.push({
      startT: a.t,
      endT: b.t,
      kind: delta >= THRESHOLD ? "hiking" : delta <= -THRESHOLD ? "cutting" : "flat",
      startEffr: a.v,
      endEffr: b.v,
    });
  }
  // Merge adjacent same-kind segments.
  const merged: RateRegime[] = [];
  for (const r of regimes) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === r.kind) {
      prev.endT = r.endT;
      prev.endEffr = r.endEffr;
    } else {
      merged.push({ ...r });
    }
  }
  return merged;
}

export interface MacroData {
  points: MacroPoint[];
  latest: {
    t: number;
    fed: number | null;
    rrp: number | null;
    tga: number | null;
    net: number | null;
    netChange13w: number | null;
    effr: number | null;
    target: number | null;
    tenYear: number | null;
  };
  fetchedAt: number;
  stale: boolean;
}

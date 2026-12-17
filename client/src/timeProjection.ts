// Elliott wave time projection (기간 추정): when the in-progress wave
// might END, estimated from wave-duration equality and Fibonacci time
// ratios. This is an auxiliary guide only — Elliott time analysis is
// materially less reliable than price targets (waves extend/truncate),
// so the result is always a RANGE, never a single date, and the UI
// labels it 보조 지표 next to every rendering.
//
// Method:
//  1. Duration equality (기간 동등성): each completed wave of the same
//     function in the count (motive 1/3/5 vs corrective 2/4/A~E/W~Z —
//     e.g. for a forming Y, the W and X legs, not the preceding
//     impulse's multi-year legs) has its duration added to the current
//     wave's start. When no same-function wave exists yet (wave 2),
//     all prior legs are used.
//  2. Fibonacci time (피보나치 시간): the immediately preceding wave's
//     duration x 0.618 / 1.0 / 1.618 from the current wave's start.
//  The headline "핵심 구간" is the interquartile range of the central
//  estimates (every equality date + the fib 1.0 date), so one very
//  short/long earlier wave cannot stretch the range by itself. The
//  "확장 구간" additionally spans the fib 0.618 and 1.618 dates.
//  Example (BTC monthly W-X-Y): W ~6mo, X ~7mo, Y from 2026-09 ->
//  equality 2027-03 / 2027-04, fib x1.0 2027-04 -> core 2027년 3~4월,
//  extended 2027년 1~8월.

export interface WavePointLike {
  label: string;
  /** Pivot bar start, epoch seconds. */
  t: number;
}

export type ProjectionGranularity = "month" | "day" | "hour";

export interface TimeProjection {
  /** Label of the in-progress wave, e.g. "Y". */
  waveLabel: string;
  /** Start of the in-progress wave (previous pivot time), epoch sec. */
  startT: number;
  /** Headline expected-end window (interquartile of central estimates). */
  coreStartT: number;
  coreEndT: number;
  /** Wider window including fib 0.618 / 1.618. */
  extStartT: number;
  extEndT: number;
  /** One equality projection per completed prior wave, in count order. */
  equality: { label: string; durationSec: number; endT: number }[];
  /** Fibonacci-time projections off the immediately preceding wave. */
  fib: { ratio: number; endT: number }[];
  prevLabel: string;
  prevDurationSec: number;
  /** Seconds from wave start to `nowSec` (negative if start is future). */
  elapsedSec: number;
  /** Where "now" sits relative to the core window. */
  state: "before" | "in" | "overdue";
  /** Display precision matched to the wave's own timescale, so a
   *  monthly count never prints a false-precision day. */
  granularity: ProjectionGranularity;
}

/** True when the count's current wave is still forming. A completed
 *  wave (완료 · 전환 대기) or a stale previous structure (직전 구조)
 *  has no end left to project. */
export function waveInProgress(currentWave: string): boolean {
  return currentWave.includes("진행 중") && !currentWave.includes("직전 구조");
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 1) return sorted[0] ?? 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (pos - lo);
}

/**
 * Project the end window of the last (in-progress) wave in `points`.
 * Returns null when there is no completed prior wave to measure
 * (fewer than 3 points: origin, one completed wave end, current end)
 * or the pivot times are not usable.
 */
export function projectWaveEnd(
  points: WavePointLike[],
  nowSec: number = Math.floor(Date.now() / 1000),
): TimeProjection | null {
  const L = points.length;
  if (L < 3) return null;
  const current = points[L - 1];
  const startPt = points[L - 2];
  if (!current || !startPt || current.label === "0") return null;
  if (!(startPt.t > 0) || !Number.isFinite(startPt.t)) return null;

  const allLegs: TimeProjection["equality"] = [];
  for (let i = 1; i <= L - 2; i++) {
    const from = points[i - 1];
    const to = points[i];
    if (!from || !to) return null;
    const durationSec = to.t - from.t;
    if (!(durationSec > 0) || !Number.isFinite(durationSec)) return null;
    allLegs.push({
      label: to.label,
      durationSec,
      endT: startPt.t + durationSec,
    });
  }
  const prevLeg = allLegs[allLegs.length - 1];
  if (!prevLeg) return null;
  // Same-group waves only: a forming Y measures against W/X, not
  // against the impulse legs (or its short 2/4 corrections) before
  // them — those durations are a different timescale and would swamp
  // the window. Groups: motive 1/3/5, impulse corrections 2/4,
  // correction A~E, combination W~Z. Fallbacks when the group has no
  // completed wave yet (first A/W after an impulse, wave 2): same
  // function (motive vs corrective), then all prior legs.
  const groupOf = (label: string): string =>
    label === "1" || label === "3" || label === "5"
      ? "motive"
      : label === "2" || label === "4"
        ? "impulse-correction"
        : "WXYZ".includes(label)
          ? "combination"
          : "correction";
  const sameGroup = allLegs.filter(
    (leg) => groupOf(leg.label) === groupOf(current.label),
  );
  const sameFunction = allLegs.filter(
    (leg) =>
      (groupOf(leg.label) === "motive") ===
      (groupOf(current.label) === "motive"),
  );
  const equality =
    sameGroup.length > 0
      ? sameGroup
      : sameFunction.length > 0
        ? sameFunction
        : allLegs;
  const prev = {
    label: prevLeg.label,
    durationSec: prevLeg.durationSec,
  };

  const fib = [0.618, 1, 1.618].map((ratio) => ({
    ratio,
    endT: startPt.t + prev.durationSec * ratio,
  }));
  const fib1 = fib[1]?.endT ?? startPt.t + prev.durationSec;

  // Central estimates: every equality date plus fib 1.0 (which is the
  // preceding wave's equality date, so the most recent wave weighs
  // double — recency is the better guide for the next leg's duration).
  const central = [...equality.map((e) => e.endT), fib1].sort((a, b) => a - b);
  let coreStartT = quantile(central, 0.25);
  let coreEndT = quantile(central, 0.75);
  if (coreEndT - coreStartT < 1) {
    // Single prior wave (or identical durations): widen to the
    // 0.618..1.0 fib span around the estimate instead of a fake point.
    const half = prev.durationSec * 0.191;
    const mid = (coreStartT + coreEndT) / 2;
    coreStartT = mid - half;
    coreEndT = mid + half;
  }
  const extStartT = Math.min(coreStartT, fib[0]?.endT ?? coreStartT);
  const extEndT = Math.max(coreEndT, fib[2]?.endT ?? coreEndT);

  return {
    waveLabel: current.label,
    startT: startPt.t,
    coreStartT,
    coreEndT,
    extStartT,
    extEndT,
    equality,
    fib,
    prevLabel: prev.label,
    prevDurationSec: prev.durationSec,
    elapsedSec: nowSec - startPt.t,
    state: nowSec < coreStartT ? "before" : nowSec > coreEndT ? "overdue" : "in",
    granularity:
      prev.durationSec >= 45 * 86_400
        ? "month"
        : prev.durationSec >= 2 * 86_400
          ? "day"
          : "hour",
  };
}

// ------------------------------------------------------------ formatting
// KST has no DST, so fixed +9h UTC getters are exact and deterministic.

interface KstParts {
  y: number;
  m: number;
  d: number;
  h: number;
}

function kstParts(tSec: number): KstParts {
  const dt = new Date((tSec + 9 * 3600) * 1000);
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
    h: dt.getUTCHours(),
  };
}

/** Single projected date at the projection's own precision. */
export function fmtProjectionDate(
  tSec: number,
  granularity: ProjectionGranularity,
): string {
  const p = kstParts(tSec);
  if (granularity === "month") return `${p.y}년 ${p.m}월`;
  if (granularity === "day") return `${p.y}년 ${p.m}월 ${p.d}일`;
  return `${p.y}년 ${p.m}월 ${p.d}일 ${p.h}시`;
}

/** Projected window, e.g. "2027년 3~4월" / "2027년 3월 5~12일". */
export function fmtProjectionRange(
  startT: number,
  endT: number,
  granularity: ProjectionGranularity,
): string {
  const a = kstParts(startT);
  const b = kstParts(endT);
  if (granularity === "month") {
    if (a.y === b.y && a.m === b.m) return `${a.y}년 ${a.m}월`;
    if (a.y === b.y) return `${a.y}년 ${a.m}~${b.m}월`;
    return `${a.y}년 ${a.m}월~${b.y}년 ${b.m}월`;
  }
  if (granularity === "day") {
    if (a.y === b.y && a.m === b.m && a.d === b.d)
      return `${a.y}년 ${a.m}월 ${a.d}일`;
    if (a.y === b.y && a.m === b.m) return `${a.y}년 ${a.m}월 ${a.d}~${b.d}일`;
    if (a.y === b.y) return `${a.y}년 ${a.m}월 ${a.d}일~${b.m}월 ${b.d}일`;
    return `${a.y}년 ${a.m}월 ${a.d}일~${b.y}년 ${b.m}월 ${b.d}일`;
  }
  if (a.y === b.y && a.m === b.m && a.d === b.d)
    return `${a.y}년 ${a.m}월 ${a.d}일 ${a.h}~${b.h}시`;
  if (a.y === b.y && a.m === b.m)
    return `${a.y}년 ${a.m}월 ${a.d}일 ${a.h}시~${b.d}일 ${b.h}시`;
  if (a.y === b.y)
    return `${a.y}년 ${a.m}월 ${a.d}일 ${a.h}시~${b.m}월 ${b.d}일 ${b.h}시`;
  return `${a.y}년 ${a.m}월 ${a.d}일 ${a.h}시~${b.y}년 ${b.m}월 ${b.d}일 ${b.h}시`;
}

/** Human duration for a wave leg, e.g. "약 6개월" / "약 3주" / "약 9시간". */
export function fmtWaveDuration(durationSec: number): string {
  const trim = (v: number) => {
    const s = v.toFixed(1);
    return s.endsWith(".0") ? s.slice(0, -2) : s;
  };
  const days = durationSec / 86_400;
  if (days >= 45) return `약 ${trim(days / 30.44)}개월`;
  if (days >= 14) return `약 ${trim(days / 7)}주`;
  if (days >= 1.5) return `약 ${trim(days)}일`;
  const hours = durationSec / 3600;
  if (hours >= 1.5) return `약 ${trim(hours)}시간`;
  return `약 ${Math.max(1, Math.round(durationSec / 60))}분`;
}

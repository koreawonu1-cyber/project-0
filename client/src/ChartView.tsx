import { useEffect, useMemo, useRef, useState } from "react";
import type { Bar, ElliottResult, Series } from "./analysis";
import { fmtBarTime, fmtPrice, fmtVolume, type Timeframe } from "./format";
import { ELECTIONS, ELECTION_STYLE, rateRegimes, type MacroData, type MacroPoint } from "./macro";
import {
  estimateTextWidth,
  layoutWaveLabels,
  offViewArrow,
  type WaveLabelBox,
} from "./waveLabels";
import {
  fmtProjectionRange,
  projectWaveEnd,
  waveInProgress,
  type TimeProjection,
} from "./timeProjection";

export interface IndicatorBundle {
  bandMid: Series;
  bandSigma: Series;
  bandZ: Series;
  vwma20: Series;
  ma20: Series;
  ma60: Series;
  ma120: Series;
  ema20: Series;
  ema50: Series;
  bbUpper: Series;
  bbLower: Series;
  bbMid: Series;
  vwap: Series;
  vwapLabel: string;
  rsiSeries: Series;
  macdLine: Series;
  macdSignal: Series;
  macdHist: Series;
  stochK: Series;
  stochD: Series;
}

export interface ChartSettings {
  chartType: "candle" | "line" | "area" | "bar";
  vwmaPeriod: number;
  vwmaShortPeriod: number;
  maPeriods: [number, number, number];
  emaPeriods: [number, number];
  bbPeriod: number;
  bbMult: number;
  rsiPeriod: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  stochPeriod: number;
  logScale: boolean;
  logScaleAuto: boolean;
  showBand: boolean;
  showVwma20: boolean;
  showMa: boolean;
  showEma: boolean;
  showBb: boolean;
  showVwap: boolean;
  showVolume: boolean;
  showRsi: boolean;
  showMacd: boolean;
  showStoch: boolean;
  showElliott: boolean;
  showTargets: boolean;
  /** Macro overlay (restrained): net-liquidity background line, Fed
   *  assets, policy rate / 10Y small auxiliary lines, election markers. */
  showNetLiq: boolean;
  showFedAssets: boolean;
  showRate: boolean;
  showTenYear: boolean;
  /** EFFR hiking/cutting regime strip below the chart (separate
   *  panel, never shading over candles). */
  showRateRegime: boolean;
  showUsElection: boolean;
  showKrElection: boolean;
}

export interface Drawing {
  id: string;
  type: "trend" | "hline" | "fib" | "rect" | "text";
  aIdx: number;
  aPrice: number;
  bIdx?: number;
  bPrice?: number;
  /** Anchor timestamps: drawings stay put across timeframe switches
   *  and as new bars arrive (bar indices alone drift). Older saved
   *  drawings without timestamps fall back to their indices. */
  aT?: number;
  bT?: number;
  text?: string;
}

export type DrawTool = "none" | "trend" | "hline" | "fib" | "rect" | "text";

const UP = "#f6465d";
const DOWN = "#3b82f6";
const GRID = "#1f1f1f";
const AXIS_TEXT = "#a8a8a8";

/** A wave count from another timeframe, drawn over this chart. Points
 *  arrive pre-snapped to this chart's candles (idx = the candle that
 *  printed the swing extreme, price = that candle's high/low). */
export interface OverlayWave {
  id: string;
  caption: string;
  color: string;
  labelDy: number;
  /** Empty label = vertex only (past-cycle chain), no dot/text.
   *  breakBefore = start a new polyline segment here: past-cycle
   *  chain gaps (no complete cycle found between two cycles) must
   *  not be drawn as a straight leg across years of price action. */
  points: {
    t: number;
    price: number;
    label: string;
    idx?: number;
    breakBefore?: boolean;
  }[];
  dashed?: boolean;
  opacity?: number;
  /** 기간 추정 window for this overlay's in-progress wave, shaded
   *  vertically in the overlay color (e.g. 월봉 배경 Y파). */
  projection?: TimeProjection;
}

interface Props {
  bars: Bar[];
  tf: Timeframe;
  tz: string;
  currency: string;
  symbolLabel: string;
  ind: IndicatorBundle;
  elliott: ElliottResult | null;
  overlayWaves?: OverlayWave[];
  settings: ChartSettings;
  drawings: Drawing[];
  tool: DrawTool;
  onAddDrawing: (d: Drawing) => void;
  onTextPlace: (idx: number, price: number, t: number) => void;
  /** Bump to jump the view: "all" = whole history from the first bar. */
  fitNonce?: number;
  fitMode?: "all" | "recent";
  /** Weekly net-liquidity / rates series; null while loading or on error. */
  macro?: MacroData | null;
  macroError?: boolean;
}

/** Phone-width target label: just the Fibonacci ratio (labels like
 *  "4파 되돌림 0.382" start with a digit, so stripping a non-digit
 *  prefix never shortened them and they overlapped wave badges). */
function mobileTargetLabel(label: string): string {
  const extreme = label.includes("(극단 확장)") ? " 극단" : "";
  const clean = label.replace(/\s*\(극단 확장\)/, "");
  const ratio = clean.match(/(\d+(?:\.\d+)?)\s*$/);
  if (ratio) return `${ratio[1]}${extreme}`;
  const pct = clean.match(/(\d+(?:\.\d+)?%)/);
  if (pct) return `${pct[1]}${extreme}`;
  return `목표${extreme}`;
}

export function ChartView(props: Props) {
  const { bars, tf, tz, currency, ind, elliott: el, settings: s } = props;
  // Wave dots/lines draw at the displayed candle's own extreme
  // (dispPrice, set when the count comes from another timeframe);
  // the true pivot price stays in `price` for panels/signals.
  const dispPriceOf = (p: { price: number; dispPrice?: number }) =>
    p.dispPrice ?? p.price;
  const wrapRef = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const [legendSize, setLegendSize] = useState({ w: 0, h: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  // TradingView-style viewport: fractional slot coordinates. Slot i spans
  // [i, i+1) with its center at i+0.5; `start` is the slot coordinate at
  // the left edge and `count` the (fractional) number of visible slots.
  // The default view leaves ~12% empty future space right of the last
  // candle, and panning/zooming can travel far into that future region
  // (drawings included). null = default view for the current bars.
  const [view, setView] = useState<{ start: number; count: number } | null>(null);
  const [domainOverride, setDomainOverride] = useState<{ lo: number; hi: number } | null>(null);
  const [hover, setHover] = useState<{ idx: number; y: number } | null>(null);
  const [pending, setPending] = useState<{ idx: number; price: number; t: number } | null>(null);
  const dragRef = useRef<{
    pointers: Map<number, { x: number; y: number }>;
    mode: "pan" | "priceAxis" | "timeAxis" | "pinch" | null;
    startX: number;
    startY: number;
    startView: { start: number; count: number };
    startDomain: { lo: number; hi: number };
    pinchDist: number;
    pinchAnchorFrac: number;
    moved: boolean;
    lastTap: { t: number; x: number; y: number } | null;
  }>({
    pointers: new Map(),
    mode: null,
    startX: 0,
    startY: 0,
    startView: { start: 0, count: 150 },
    startDomain: { lo: 0, hi: 1 },
    pinchDist: 0,
    pinchAnchorFrac: 0,
    moved: false,
    lastTap: null,
  });

  useEffect(() => {
    const elDiv = wrapRef.current;
    if (!elDiv) return;
    const ro = new ResizeObserver(() => {
      const r = elDiv.getBoundingClientRect();
      setSize({ w: Math.max(300, r.width), h: Math.max(280, r.height) });
    });
    ro.observe(elDiv);
    return () => ro.disconnect();
  }, []);

  const n = bars.length;
  const fitNonce = props.fitNonce ?? 0;
  useEffect(() => {
    if (fitNonce === 0) return;
    setDomainOverride(null);
    if (props.fitMode === "all") {
      // Whole history plus a small future margin on the right.
      setView({ start: -Math.max(4, n * 0.015), count: Math.max(30, n * 1.06) });
    } else {
      setView(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce]);

  const FUTURE_RATIO = 0.12;
  const defaultCount = Math.max(30, Math.min(150, n > 0 ? n : 150));
  const clampCount = (c: number) =>
    Math.max(12, Math.min(Math.max(800, n * 1.25), c));
  const clampView = (start: number, count: number) => {
    const c = clampCount(count);
    // Left: some empty space before the first bar. Right: the last
    // candle can be dragged to near the left edge, opening a wide
    // future region (up to a full screen of empty slots).
    const minStart = -Math.max(40, c * 0.4);
    const maxStart = Math.max(minStart, Math.min(n - 4, n + Math.max(80, c) - c));
    return { start: Math.max(minStart, Math.min(maxStart, start)), count: c };
  };
  const defaultStartFor = (count: number) => n + count * FUTURE_RATIO - count;
  const viewCount = view?.count ?? defaultCount;
  const viewStart = view?.start ?? defaultStartFor(viewCount);
  const viewEnd = viewStart + viewCount;
  // Integer bar range actually present in the data (loops/slices).
  const start = Math.max(0, Math.floor(viewStart));
  const end = Math.min(n, Math.ceil(viewEnd));
  const setViewClamped = (start: number, count: number) =>
    setView(clampView(start, count));
  const resetView = () => {
    setView(null);
    setDomainOverride(null);
  };

  // Price-axis width follows the tick label length: sub-cent coins
  // print 0.00000318 (10 chars) and overflowed the fixed 56px
  // mobile axis off the right edge of the screen.
  const axisLabelLen = fmtPrice(bars[n - 1]?.c, currency).length + 2;
  const axisW = Math.max(
    size.w < 480 ? 56 : 66,
    Math.min(96, Math.ceil(axisLabelLen * 6.8) + 10),
  );
  const timeH = 24;
  const plotW = size.w - axisW;
  const compact = size.w > 0 && size.w < 640;
  const volFrac = compact ? 0.08 : 0.11;
  const subFrac = compact ? 0.1 : 0.13;
  const subH =
    (s.showVolume ? volFrac : 0) + (s.showRsi ? subFrac : 0) +
    (s.showMacd ? subFrac : 0) + (s.showStoch ? subFrac : 0);
  const regimeEligible = tf !== "1m" && tf !== "5m" && tf !== "15m" && tf !== "30m";
  const regimeH = s.showRateRegime && regimeEligible ? 20 : 0;
  const availH = size.h - timeH - regimeH;
  const plotH = availH * (1 - subH);
  const volH = s.showVolume ? availH * volFrac : 0;
  const rsiH = s.showRsi ? availH * subFrac : 0;
  const macdH = s.showMacd ? availH * subFrac : 0;
  const stochH = s.showStoch ? availH * subFrac : 0;

  const slotW = plotW / viewCount;
  const x = (idx: number) => (idx + 0.5 - viewStart) * slotW;
  const barW = Math.max(1, slotW * 0.68);
  /** Slot coordinate under a pixel (fractional; future slots > n). */
  const fracAtX = (px: number) => viewStart + (px / Math.max(1, plotW)) * viewCount;
  const zoomAt = (px: number, factor: number) => {
    const anchor = fracAtX(px);
    const c = clampCount(viewCount * factor);
    setViewClamped(anchor - (px / Math.max(1, plotW)) * c, c);
  };

  const autoDomain = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    const eat = (v: number | null | undefined) => {
      if (v != null && Number.isFinite(v) && v > 0) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    };
    for (let i = start; i < end; i++) {
      const b = bars[i];
      if (!b) continue;
      eat(b.h);
      eat(b.l);
    }
    // Band/BB extremes may widen the domain only near the price range:
    // a weekly VWMA100 -2σ can sit near zero and would otherwise squash
    // the candles into the top sliver of a log chart.
    const eatNear = (v: number | null | undefined) => {
      if (
        v != null &&
        Number.isFinite(v) &&
        v > lo * 0.45 &&
        v < hi * 2.2
      ) {
        eat(v);
      }
    };
    for (let i = start; i < end; i++) {
      if (s.showBand) {
        const m = ind.bandMid[i];
        const sg = ind.bandSigma[i];
        if (m != null && sg != null) {
          eatNear(m + 2 * sg);
          eatNear(m - 2 * sg);
        }
      }
      if (s.showBb) {
        eatNear(ind.bbUpper[i]);
        eatNear(ind.bbLower[i]);
      }
    }
    if (s.showElliott && el) {
      for (const p of el.points) if (p.idx >= start && p.idx < end) eat(dispPriceOf(p));
      // A far-away invalidation line must not squash the visible
      // price action; only expand the domain when it is near.
      if (
        el.invalidation &&
        Number.isFinite(lo) &&
        el.invalidation.price > lo * 0.75 &&
        el.invalidation.price < hi * 1.35
      ) {
        eat(el.invalidation.price);
      }
    }
    for (const ow of props.overlayWaves ?? []) {
      for (const p of ow.points) {
        if (p.t >= (bars[start]?.t ?? 0) && p.t <= (bars[end - 1]?.t ?? Infinity)) {
          eat(p.price);
        }
      }
    }
    if (!Number.isFinite(lo)) return { lo: 0, hi: 1 };
    if (s.logScale && lo > 0 && hi > lo) {
      // Pad in log space. The linear pad clamped lo to 0 whenever
      // hi/lo exceeded ~15 (every fit-all / long-history view), and
      // y() then silently fell back to a linear scale — the log
      // toggle read ON while the chart drew linear, squashing all
      // early history into the bottom sliver.
      const padLog = Math.log(hi / lo) * 0.07 || 0.05;
      return { lo: lo * Math.exp(-padLog), hi: hi * Math.exp(padLog) };
    }
    const pad = (hi - lo) * 0.07 || hi * 0.05;
    return { lo: Math.max(0, lo - pad), hi: hi + pad };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, start, end, s.showBand, s.showBb, s.showElliott, s.logScale, el, ind, props.overlayWaves]);

  // Manual price scale (price-axis drag / vertical drag) wins over auto.
  const domain = domainOverride ?? autoDomain;

  const y = (price: number) => {
    if (s.logScale && price > 0 && domain.lo > 0) {
      const t =
        (Math.log(price) - Math.log(domain.lo)) /
        (Math.log(domain.hi) - Math.log(domain.lo));
      return plotH * (1 - t);
    }
    return plotH * (1 - (price - domain.lo) / (domain.hi - domain.lo));
  };
  const priceAtY = (yy: number) => {
    const t = 1 - yy / plotH;
    if (s.logScale && domain.lo > 0) {
      return Math.exp(Math.log(domain.lo) + t * (Math.log(domain.hi) - Math.log(domain.lo)));
    }
    return domain.lo + t * (domain.hi - domain.lo);
  };

  const ticks = useMemo(() => {
    if (s.logScale && domain.lo > 0 && domain.hi > domain.lo) {
      // Log-spaced 1/2/5-per-decade ticks, thinned to ~7 labels.
      // Linear ticks bunch into the top of a log axis and leave the
      // lower decades unlabeled.
      const all: number[] = [];
      const k0 = Math.floor(Math.log10(domain.lo));
      const k1 = Math.ceil(Math.log10(domain.hi));
      for (let k = k0; k <= k1; k++) {
        for (const m of [1, 2, 5]) {
          const v = m * Math.pow(10, k);
          if (v >= domain.lo && v <= domain.hi) all.push(v);
        }
      }
      if (all.length <= 7) return all;
      const stride = Math.ceil(all.length / 7);
      return all.filter((_, i) => i % stride === 0);
    }
    const raw = (domain.hi - domain.lo) / 6;
    const mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) ?? mag * 10;
    const out: number[] = [];
    for (let v = Math.ceil(domain.lo / step) * step; v <= domain.hi; v += step) out.push(v);
    return out;
  }, [domain, s.logScale]);

  const linePath = (series: Series) => {
    let d = "";
    let pen = false;
    for (let i = start; i < end; i++) {
      const v = series[i];
      if (v == null) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
      pen = true;
    }
    return d;
  };

  // VWMA100 cloud band, segmented by overbought/oversold regime.
  const cloudPaths = useMemo(() => {
    if (!s.showBand) return [];
    const paths: { d: string; fill: string }[] = [];
    let segStart = -1;
    let segRegime = "";
    const regime = (i: number) => {
      const z = ind.bandZ[i];
      if (z == null) return "";
      return z >= 1 ? "hot" : z <= -1 ? "cold" : "mid";
    };
    const flush = (segEnd: number) => {
      if (segStart < 0 || segEnd - segStart < 1) return;
      let d = "";
      for (let i = segStart; i <= segEnd; i++) {
        const m = ind.bandMid[i];
        const sg = ind.bandSigma[i];
        if (m == null || sg == null) continue;
        d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(m + 2 * sg).toFixed(1)} `;
      }
      for (let i = segEnd; i >= segStart; i--) {
        const m = ind.bandMid[i];
        const sg = ind.bandSigma[i];
        if (m == null || sg == null) continue;
        d += `L${x(i).toFixed(1)},${y(m - 2 * sg).toFixed(1)} `;
      }
      if (d) {
        paths.push({
          d: d + "Z",
          fill:
            segRegime === "hot"
              ? "rgba(246,70,93,0.18)"
              : segRegime === "cold"
                ? "rgba(59,130,246,0.18)"
                : "rgba(255,255,255,0.04)",
        });
      }
    };
    for (let i = start; i < end; i++) {
      const r = regime(i);
      if (r !== segRegime) {
        flush(i - 1);
        segStart = r ? i : -1;
        segRegime = r;
      }
    }
    flush(end - 1);
    return paths;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, start, end, s.showBand, ind, size, domain, s.logScale]);

  const stageMarkers = useMemo(() => {
    if (!s.showBand) return [];
    const out: { idx: number; stage: number; hot: boolean }[] = [];
    for (let i = Math.max(start, 1); i < end; i++) {
      const z = ind.bandZ[i];
      const zp = ind.bandZ[i - 1];
      if (z == null || zp == null) continue;
      if (zp < 2 && z >= 2) out.push({ idx: i, stage: 2, hot: true });
      else if (zp < 1 && z >= 1) out.push({ idx: i, stage: 1, hot: true });
      else if (zp > -2 && z <= -2) out.push({ idx: i, stage: 2, hot: false });
      else if (zp > -1 && z <= -1) out.push({ idx: i, stage: 1, hot: false });
    }
    const cooled = out.filter(
      (m, i) => i === 0 || m.idx - (out[i - 1]?.idx ?? -99) > 8 || m.hot !== out[i - 1]?.hot,
    );
    // Phones: stage-2 markers only, so labels don't pile over wave marks.
    if (size.w > 0 && size.w < 480) return cooled.filter((m) => m.stage === 2);
    return cooled.length > 14 ? cooled.filter((m) => m.stage === 2) : cooled;
  }, [start, end, s.showBand, ind, size.w]);

  const last = bars[n - 1];
  const prev = bars[n - 2];
  const lastUp = last && prev ? last.c >= prev.c : true;
  const legendIdx =
    hover && hover.idx >= 0 && hover.idx < n ? hover.idx : n - 1;
  const legendBar = bars[legendIdx];

  const idxAtX = (px: number) => Math.round(fracAtX(px) - 0.5);

  // Median bar spacing, used to extrapolate dates into the future
  // region (and before the first bar) for labels and drawings.
  const intervalSec = useMemo(() => {
    const diffs: number[] = [];
    for (let i = Math.max(1, n - 40); i < n; i++) {
      const a = bars[i - 1]?.t;
      const b = bars[i]?.t;
      if (a != null && b != null && b > a) diffs.push(b - a);
    }
    if (diffs.length === 0) return 86_400;
    diffs.sort((a, b) => a - b);
    return diffs[Math.floor(diffs.length / 2)] ?? 86_400;
  }, [bars, n]);

  /** Timestamp of a (possibly future / pre-history) bar index. */
  const timeAtIdx = (idx: number): number => {
    if (n === 0) return Math.floor(Date.now() / 1000);
    if (idx >= 0 && idx < n) return bars[idx]?.t ?? 0;
    if (idx >= n) return (bars[n - 1]?.t ?? 0) + (idx - (n - 1)) * intervalSec;
    return (bars[0]?.t ?? 0) + idx * intervalSec;
  };

  // Map a timestamp onto this chart's fractional bar index, extrapolating
  // past both ends so future drawings/election lines land correctly.
  const idxAtTimeFloat = (t: number): number => {
    if (n === 0) return 0;
    const first = bars[0]?.t ?? 0;
    const lastT = bars[n - 1]?.t ?? 0;
    if (t <= first) return (t - first) / intervalSec;
    if (t >= lastT) return n - 1 + (t - lastT) / intervalSec;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((bars[mid]?.t ?? 0) < t) lo = mid + 1;
      else hi = mid;
    }
    const before = bars[lo - 1];
    const after = bars[lo];
    if (!before || !after || after.t === before.t) return lo;
    return lo - 1 + (t - before.t) / (after.t - before.t);
  };
  const idxAtTime = (t: number) => Math.round(idxAtTimeFloat(t));

  const resolveIdx = (t: number | undefined, idx: number) =>
    t != null && t > 0 ? idxAtTime(t) : idx;

  // ---- macro overlay (net liquidity / Fed assets / rates / elections) --
  // Weekly series: shown on 1h-and-up charts (below that the window is
  // days long and the lines are flat). Net liquidity stays a thin
  // background line; the two rate lines are bold by user request and
  // drawn above the candles but below the Elliott labels. Actual
  // values live in the legend.
  const macroEligible = tf !== "1m" && tf !== "5m" && tf !== "15m" && tf !== "30m";
  const macroOn = macroEligible && props.macro != null;
  const macroVisible = useMemo(() => {
    if (!macroOn || !props.macro) return [];
    const t0 = timeAtIdx(Math.floor(viewStart)) - 45 * 86_400;
    const t1 = timeAtIdx(Math.ceil(viewEnd));
    return props.macro.points.filter((p) => p.t >= t0 && p.t <= t1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [macroOn, props.macro, viewStart, viewEnd, bars, intervalSec]);
  const macroPath = (
    pick: (p: MacroPoint) => number | null,
    yOf: (v: number, min: number, max: number) => number,
    opts?: { shared?: { min: number; max: number }; smooth?: number; minRange?: number },
  ): string => {
    // Optional trailing smoothing: weekly TGA swings would otherwise
    // zigzag across the whole chart on short windows.
    const raw = macroVisible.map(pick);
    const smooth = opts?.smooth ?? 1;
    const series = raw.map((v, i) => {
      if (v == null || smooth <= 1) return v;
      const win = raw
        .slice(Math.max(0, i - smooth + 1), i + 1)
        .filter((w): w is number => w != null && Number.isFinite(w));
      return win.length ? win.reduce((a, b) => a + b, 0) / win.length : v;
    });
    const vals = series.filter(
      (v): v is number => v != null && Number.isFinite(v),
    );
    if (vals.length < 2) return "";
    let min = opts?.shared?.min ?? Math.min(...vals);
    let max = opts?.shared?.max ?? Math.max(...vals);
    // A minimum scale width keeps small liquidity wiggles from filling
    // the chart height; only era-sized moves use the full height.
    const minRange = opts?.minRange ?? 0;
    if (max - min < minRange) {
      const mid = (min + max) / 2;
      min = mid - minRange / 2;
      max = mid + minRange / 2;
    }
    let d = "";
    let pen = false;
    macroVisible.forEach((p, i) => {
      const v = series[i];
      if (v == null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(idxAtTimeFloat(p.t)).toFixed(1)},${yOf(v, min, max).toFixed(1)} `;
      pen = true;
    });
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  };
  const normY = (top: number, bottom: number) => (v: number, min: number, max: number) =>
    plotH * (bottom - (bottom - top) * ((v - min) / Math.max(1e-9, max - min)));
  const rateRange = useMemo(() => {
    const vals: number[] = [];
    for (const p of macroVisible) {
      if (s.showRate && p.effr != null) vals.push(p.effr);
      if (s.showTenYear && p.tenYear != null) vals.push(p.tenYear);
    }
    if (vals.length < 2) return null;
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max(0.15, (max - min) * 0.12);
    return { min: min - pad, max: max + pad };
  }, [macroVisible, s.showRate, s.showTenYear]);
  const netLiqPath = macroOn && s.showNetLiq ? macroPath((p) => p.net, normY(0.12, 0.92), { smooth: 4, minRange: 1.6 }) : "";
  const fedPath = macroOn && s.showFedAssets ? macroPath((p) => p.fed, normY(0.12, 0.92), { smooth: 4, minRange: 2 }) : "";
  const ratePath =
    macroOn && s.showRate && rateRange
      ? macroPath((p) => p.effr, normY(0.58, 0.95), { shared: rateRange })
      : "";
  const tenYearPath =
    macroOn && s.showTenYear && rateRange
      ? macroPath((p) => p.tenYear, normY(0.58, 0.95), { shared: rateRange })
      : "";
  // Macro values at the hovered date (or latest) for the legend.
  const macroAtHover: MacroPoint | null = useMemo(() => {
    if (!props.macro) return null;
    const t = hover ? timeAtIdx(hover.idx) : Infinity;
    let ans: MacroPoint | null = null;
    for (const p of props.macro.points) {
      if (p.t <= t) ans = p;
      else break;
    }
    return ans ?? props.macro.points[props.macro.points.length - 1] ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.macro, hover, bars, intervalSec]);
  const electionMarks = useMemo(() => {
    if (!macroEligible) return [];
    const t0 = timeAtIdx(Math.floor(viewStart));
    const t1 = timeAtIdx(Math.ceil(viewEnd));
    return ELECTIONS.filter(
      (e) =>
        e.t >= t0 &&
        e.t <= t1 &&
        (e.kind === "us-pres" ? s.showUsElection : s.showKrElection),
    ).map((e) => ({ ...e, px: x(idxAtTimeFloat(e.t)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tf, viewStart, viewEnd, bars, intervalSec, s.showUsElection, s.showKrElection, size]);


  const regimes = useMemo(
    () => (macroOn && s.showRateRegime && props.macro ? rateRegimes(props.macro.points) : []),
    [macroOn, s.showRateRegime, props.macro],
  );
  const currentRegime = regimes[regimes.length - 1] ?? null;

  // ---- TradingView-style navigation -------------------------------------
  // Drag plot: pan (horizontal always; vertical shifts the price scale
  // when the drag is clearly vertical). Drag price axis: vertical scale.
  // Drag time axis: horizontal scale. Wheel: zoom at cursor (trackpad
  // horizontal scroll pans). Pinch: zoom at the two-finger midpoint.
  // Double-click / double-tap: back to the default view.
  const shiftDomain = (base: { lo: number; hi: number }, dyPx: number) => {
    const frac = dyPx / Math.max(1, plotH);
    if (s.logScale && base.lo > 0) {
      const mult = Math.exp(frac * Math.log(base.hi / base.lo));
      return { lo: base.lo * mult, hi: base.hi * mult };
    }
    const shift = frac * (base.hi - base.lo);
    return { lo: base.lo + shift, hi: base.hi + shift };
  };
  const scaleDomain = (
    base: { lo: number; hi: number },
    anchorY: number,
    factor: number,
  ) => {
    const t = 1 - anchorY / Math.max(1, plotH);
    if (s.logScale && base.lo > 0) {
      const llo = Math.log(base.lo);
      const lhi = Math.log(base.hi);
      const anchor = llo + t * (lhi - llo);
      return {
        lo: Math.exp(anchor - (anchor - llo) * factor),
        hi: Math.exp(anchor + (lhi - anchor) * factor),
      };
    }
    const anchor = base.lo + t * (base.hi - base.lo);
    return {
      lo: anchor - (anchor - base.lo) * factor,
      hi: anchor + (base.hi - anchor) * factor,
    };
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    (e.currentTarget as SVGSVGElement).setPointerCapture?.(e.pointerId);
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const drag = dragRef.current;
    drag.pointers.set(e.pointerId, { x: px, y: py });
    if (drag.pointers.size === 2) {
      const pts = [...drag.pointers.values()];
      const midX = ((pts[0]?.x ?? 0) + (pts[1]?.x ?? 0)) / 2;
      drag.mode = "pinch";
      drag.pinchDist = Math.max(
        10,
        Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0)),
      );
      drag.pinchAnchorFrac = fracAtX(midX);
      drag.startView = { start: viewStart, count: viewCount };
      drag.moved = true;
    } else if (drag.pointers.size === 1) {
      drag.mode =
        px > plotW ? "priceAxis" : py > size.h - timeH ? "timeAxis" : "pan";
      drag.startX = px;
      drag.startY = py;
      drag.startView = { start: viewStart, count: viewCount };
      drag.startDomain = domain;
      drag.moved = false;
    }
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const drag = dragRef.current;
    if (drag.pointers.has(e.pointerId)) drag.pointers.set(e.pointerId, { x: px, y: py });
    if (drag.mode === "pinch" && drag.pointers.size === 2) {
      const pts = [...drag.pointers.values()];
      const dist = Math.max(
        10,
        Math.hypot((pts[0]?.x ?? 0) - (pts[1]?.x ?? 0), (pts[0]?.y ?? 0) - (pts[1]?.y ?? 0)),
      );
      const midX = ((pts[0]?.x ?? 0) + (pts[1]?.x ?? 0)) / 2;
      const c = clampCount(drag.startView.count * (drag.pinchDist / dist));
      setViewClamped(drag.pinchAnchorFrac - (midX / Math.max(1, plotW)) * c, c);
      drag.moved = true;
      return;
    }
    if (drag.pointers.size === 1 && e.buttons > 0 && drag.mode) {
      const dx = px - drag.startX;
      const dy = py - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        if (drag.mode === "priceAxis") {
          // Drag down = wider price range, up = narrower (TV behaviour).
          setDomainOverride(scaleDomain(drag.startDomain, drag.startY, Math.exp(dy * 0.004)));
        } else if (drag.mode === "timeAxis") {
          // Drag right = wider bars (zoom in), left = narrower.
          const c = clampCount(drag.startView.count * Math.exp(-dx * 0.004));
          const center = drag.startView.start + drag.startView.count / 2;
          setViewClamped(center - c / 2, c);
        } else if (props.tool === "none") {
          setViewClamped(
            drag.startView.start - (dx / Math.max(1, plotW)) * drag.startView.count,
            drag.startView.count,
          );
          if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 0.6) {
            setDomainOverride(shiftDomain(drag.startDomain, dy));
          }
        }
      }
    }
    if (px >= 0 && px <= plotW && py >= 0 && py <= size.h - timeH) {
      setHover({ idx: idxAtX(px), y: py });
    }
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const drag = dragRef.current;
    const wasPinch = drag.mode === "pinch";
    drag.pointers.delete(e.pointerId);
    if (drag.pointers.size === 0) drag.mode = null;
    if (wasPinch || drag.moved) return;
    if (props.tool !== "none" && px <= plotW && py <= plotH) {
      // Drawings may anchor in the future region: idx can exceed the
      // last bar and t is the extrapolated future timestamp.
      const idx = idxAtX(px);
      const price = priceAtY(py);
      const t = timeAtIdx(idx);
      if (props.tool === "hline") {
        props.onAddDrawing({ id: `d${Date.now()}`, type: "hline", aIdx: idx, aPrice: price, aT: t });
      } else if (props.tool === "text") {
        props.onTextPlace(idx, price, t);
      } else if (!pending) {
        setPending({ idx, price, t });
      } else {
        props.onAddDrawing({
          id: `d${Date.now()}`,
          type: props.tool === "fib" ? "fib" : props.tool === "rect" ? "rect" : "trend",
          aIdx: pending.idx,
          aPrice: pending.price,
          aT: pending.t,
          bIdx: idx,
          bPrice: price,
          bT: t,
        });
        setPending(null);
      }
      return;
    }
    if (props.tool === "none" && px <= plotW && py <= plotH) {
      const now = Date.now();
      const last = drag.lastTap;
      if (last && now - last.t < 350 && Math.hypot(px - last.x, py - last.y) < 48) {
        drag.lastTap = null;
        resetView();
      } else {
        drag.lastTap = { t: now, x: px, y: py };
      }
    }
  };
  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const unit = e.deltaMode === 1 ? 16 : 1;
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      setViewClamped(viewStart + ((e.deltaX * unit) / Math.max(1, plotW)) * viewCount, viewCount);
      return;
    }
    // Cursor-centred zoom; ctrl+wheel is trackpad pinch (finer deltas).
    const delta = e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0016);
    zoomAt(Math.max(0, Math.min(plotW, px)), Math.exp(delta));
  };
  const onKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowLeft") setViewClamped(viewStart - viewCount * 0.12, viewCount);
    else if (e.key === "ArrowRight") setViewClamped(viewStart + viewCount * 0.12, viewCount);
    else if (e.key === "+" || e.key === "=") zoomAt(plotW / 2, 0.8);
    else if (e.key === "-") zoomAt(plotW / 2, 1.25);
    else if (e.key === "Home" || e.key === "0") resetView();
    else return;
    e.preventDefault();
  };

  const timeTicks = useMemo(() => {
    const out: number[] = [];
    // Date labels are ~78px wide; fit count to plot width so labels
    // never overlap on a phone (4 requested ticks used to render 5).
    const maxTicks = Math.max(2, Math.floor(plotW / 96));
    const step = Math.max(1, Math.ceil(viewCount / maxTicks));
    const first = Math.ceil(viewStart / step) * step;
    for (let i = first; i < viewEnd; i += step) out.push(i);
    return out;
  }, [viewStart, viewEnd, viewCount, plotW]);

  const maxVol = useMemo(() => {
    let m = 0;
    for (let i = start; i < end; i++) m = Math.max(m, bars[i]?.v ?? 0);
    return m || 1;
  }, [bars, start, end]);

  const subPanel = (
    top: number,
    _height: number,
    label: string,
    content: React.ReactNode,
  ) => (
    <g key={label}>
      <line x1={0} x2={plotW} y1={top} y2={top} stroke={GRID} />
      <text x={6} y={top + 13} fill={AXIS_TEXT} fontSize={10}>
        {label}
      </text>
      {content}
    </g>
  );

  const rsiTop = plotH + volH;
  const macdTop = plotH + volH + rsiH;
  const stochTop = plotH + volH + rsiH + macdH;
  const macdMax = useMemo(() => {
    let m = 0;
    for (let i = start; i < end; i++) {
      m = Math.max(m, Math.abs(ind.macdHist[i] ?? 0), Math.abs(ind.macdLine[i] ?? 0));
    }
    return m || 1;
  }, [ind, start, end]);

  const legendItems: { label: string; value: string; color: string }[] = [];
  if (legendBar) {
    if (s.showBand && ind.bandMid[legendIdx] != null) {
      const z = ind.bandZ[legendIdx];
      legendItems.push({
        label: `VWMA${s.vwmaPeriod}`,
        value: `${fmtPrice(ind.bandMid[legendIdx], currency)}${z != null ? ` (${z >= 0 ? "+" : ""}${z.toFixed(1)}σ)` : ""}`,
        color: "#f5b544",
      });
    }
    if (s.showVwap && ind.vwap[legendIdx] != null) {
      legendItems.push({ label: ind.vwapLabel, value: fmtPrice(ind.vwap[legendIdx], currency), color: "#e2e8f0" });
    }
    if (s.showVwma20 && ind.vwma20[legendIdx] != null) {
      legendItems.push({ label: `VWMA${s.vwmaShortPeriod}`, value: fmtPrice(ind.vwma20[legendIdx], currency), color: "#a78bfa" });
    }
    if (s.showMa && ind.ma20[legendIdx] != null) {
      legendItems.push({ label: `MA${s.maPeriods[0]}`, value: fmtPrice(ind.ma20[legendIdx], currency), color: "#38bdf8" });
    }
    if (s.showRsi && ind.rsiSeries[legendIdx] != null) {
      legendItems.push({ label: "RSI", value: (ind.rsiSeries[legendIdx] ?? 0).toFixed(0), color: "#c084fc" });
    }
  }
  const macroLegendItems: { label: string; value: string; color: string; bold?: boolean }[] = [];
  if (macroOn && macroAtHover) {
    if (s.showNetLiq && macroAtHover.net != null) {
      macroLegendItems.push({
        label: "순유동성",
        value: `$${macroAtHover.net.toFixed(2)}T`,
        color: "#34d399",
      });
    }
    if (s.showFedAssets && macroAtHover.fed != null) {
      macroLegendItems.push({
        label: "연준자산",
        value: `$${macroAtHover.fed.toFixed(2)}T`,
        color: "#a78bfa",
      });
    }
    if (s.showRate && macroAtHover.effr != null) {
      macroLegendItems.push({
        label: "기준금리(EFFR)",
        value: `${macroAtHover.effr.toFixed(2)}%`,
        color: "#ff9100",
        bold: true,
      });
    }
    if (s.showRateRegime && currentRegime) {
      macroLegendItems.push({
        label:
          currentRegime.kind === "hiking"
            ? "금리 상승기"
            : currentRegime.kind === "cutting"
              ? "금리 하락기"
              : "금리 동결기",
        value: "(아래 띠)",
        color:
          currentRegime.kind === "hiking"
            ? "#f6465d"
            : currentRegime.kind === "cutting"
              ? "#3b82f6"
              : "#64748b",
      });
    }
    if (s.showTenYear && macroAtHover.tenYear != null) {
      macroLegendItems.push({
        label: "미국 10년물",
        value: `${macroAtHover.tenYear.toFixed(2)}%`,
        color: "#e879f9",
        bold: true,
      });
    }
  }

  // ---- live-extension geometry (shared by label obstacles below
  // and the dashed segment drawn further down) ----------------------
  // A count whose last pivot confirmed weeks ago drew its polyline
  // ending mid-air, detached from current price — the wave read as
  // 끊겼다. The unlabelled leg since that pivot is drawn dashed to
  // the extreme price has actually printed, then a faint dotted
  // tail to the last close. Display only: the count, its labels and
  // its stale/직전 구조 verdict do not change, and the tag says
  // 미확정/진행 중 so the segment is never read as a labeled wave.
  // The main count has no age cap (전 종목 검수 2026-12-18: VIX
  // 375일·구리 277일·IBIT 179일·달러엔 151일 된 마지막 피벗이
  // 150일 캡에 걸려 그대로 끊겨 보였다). Overlay counts keep a
  // 400일 cap so a long-dead parent (SOL monthly ending 2024-08)
  // does not sprout a two-year dashed leg across the whole chart.
  const extensionGeometry = (
    lastIdx: number,
    lastPrice: number,
    lastT: number,
    maxAgeDays = Infinity,
  ): { extIdx: number; extPrice: number; up: boolean } | null => {
    if (!bars.length || lastIdx >= n - 2) return null;
    const lastBar = bars[n - 1];
    if (!lastBar || lastBar.t - lastT > maxAgeDays * 86_400) return null;
    const from = Math.max(0, Math.floor(lastIdx));
    let hiIdx = from;
    let loIdx = from;
    for (let i = from; i < n; i++) {
      const b = bars[i];
      if (!b) continue;
      if (b.h >= (bars[hiIdx]?.h ?? -Infinity)) hiIdx = i;
      if (b.l <= (bars[loIdx]?.l ?? Infinity)) loIdx = i;
    }
    const up = lastBar.c >= lastPrice;
    const extIdx = up ? hiIdx : loIdx;
    const extPrice = up ? bars[extIdx]?.h : bars[extIdx]?.l;
    if (extPrice == null) return null;
    if (extIdx <= lastIdx + 0.5) {
      // The extreme in the direction of travel is the pivot candle
      // itself (price has not exceeded it since — 11 cases in the
      // 2026-12-18 sweep, e.g. NAVER 1h B파). The line still ended
      // at the dot, bars away from current price, so connect the
      // pivot straight to the last close as the 미확정 구간.
      return { extIdx: n - 1, extPrice: lastBar.c, up };
    }
    return { extIdx, extPrice, up };
  };
  const extensionTagPos = (
    geo: { extIdx: number; extPrice: number; up: boolean },
  ) => ({
    tx: Math.min(plotW - 4, x(geo.extIdx) + 6),
    ty: Math.max(
      12,
      Math.min(plotH - 4, y(geo.extPrice) + (geo.up ? -8 : 16)),
    ),
  });

  // ---- Elliott label placement -------------------------------------
  // Every wave label is placed through layoutWaveLabels: pivots
  // outside the viewport keep an edge tag with a direction arrow
  // (←A, (1)↑ …) instead of vanishing, and colliding tags shift
  // until their boxes clear each other. Dots stay exactly on the
  // candle extreme; only the tag moves (leader line when far).
  type WaveLabelSpec = WaveLabelBox & {
    kind: "main" | "overlay" | "caption" | "target";
    color: string;
    provisional?: boolean;
    owId?: string;
    targetPrice?: number;
  };
  const waveLabelSpecs: WaveLabelSpec[] = [];
  if (s.showElliott && plotW > 40 && plotH > 40) {
    if (el) {
      el.points.forEach((p, i) => {
        const dotX = x(p.idx);
        const dotY = y(dispPriceOf(p));
        const arrow = offViewArrow(dotX, dotY, plotW, plotH);
        const text = `${arrow.prefix}${p.label}${arrow.suffix}`;
        const prevP = el.points[i - 1];
        const nextP = el.points[i + 1];
        const isHigh =
          (prevP == null || p.price >= prevP.price) &&
          (nextP == null || p.price >= nextP.price);
        waveLabelSpecs.push({
          id: `main-${i}-${p.label}-${p.t}`,
          kind: "main",
          text,
          dotX,
          dotY,
          prefDy: isHigh ? -17 : 23,
          width: Math.max(22, estimateTextWidth(text, 11) + 13),
          height: 17,
          priority: 0,
          color: p.label === "0" ? "#a3a3a3" : "#22d3ee",
          provisional: p.provisional,
        });
      });
      if (s.showTargets) {
        el.targets.slice(0, size.w < 480 ? 1 : 4).forEach((t, i) => {
          const text =
            size.w < 480
              ? `${mobileTargetLabel(t.label)} · ${fmtPrice(t.price, currency)}`
              : `${t.label} ${fmtPrice(t.price, currency)}`;
          const width = estimateTextWidth(text, 10) + 8;
          waveLabelSpecs.push({
            id: `target-${i}-${t.label}`,
            kind: "target",
            text,
            dotX: plotW - 4 - width / 2,
            dotY: y(t.price),
            prefDy: -9,
            width,
            height: 14,
            priority: 6,
            color: "#67e8f9",
            targetPrice: t.price,
          });
        });
      }
    }
    for (const ow of props.overlayWaves ?? []) {
      const priority = ow.id.startsWith("parent")
        ? 1
        : ow.id.startsWith("child")
          ? 2
          : ow.id === "alternate"
            ? 3
            : 4;
      const pts = ow.points.map((p) => ({ ...p, idx: p.idx ?? idxAtTime(p.t) }));
      pts.forEach((p, i) => {
        if (!p.label) return;
        const dotX = x(p.idx);
        const dotY = y(p.price);
        const inView = dotX >= 0 && dotX <= plotW && dotY >= 0 && dotY <= plotH;
        // History chain: year tags only for pivots on screen — edge
        // tags for decades of cycles would flood the plot border.
        if (ow.id === "history" && !inView) return;
        const arrow = offViewArrow(dotX, dotY, plotW, plotH);
        const text = `${arrow.prefix}${p.label}${arrow.suffix}`;
        waveLabelSpecs.push({
          id: `overlay-${ow.id}-${i}-${p.t}`,
          kind: "overlay",
          owId: ow.id,
          text,
          dotX,
          dotY,
          prefDy: ow.labelDy,
          width: estimateTextWidth(text, 11) + 9,
          height: 15,
          priority,
          color: ow.color,
        });
      });
      if (size.w >= 480) {
        const inViewPts = pts.filter((p) => {
          const px = x(p.idx);
          const py = y(p.price);
          return px >= 0 && px <= plotW && py >= 0 && py <= plotH;
        });
        const anchor = inViewPts[inViewPts.length - 1];
        if (anchor) {
          waveLabelSpecs.push({
            id: `caption-${ow.id}`,
            kind: "caption",
            owId: ow.id,
            text: ow.caption,
            dotX: x(anchor.idx),
            dotY: y(anchor.price),
            prefDy: ow.labelDy >= 0 ? 48 : -44,
            width: estimateTextWidth(ow.caption, 10) + 9,
            height: 14,
            priority: 5,
            color: ow.color,
          });
        }
      }
    }
  }
  // 기간 추정 for the main count, computed here so its bottom label
  // can join the label obstacles (rendered further down).
  const mainProjection =
    s.showElliott && el && waveInProgress(el.currentWave)
      ? projectWaveEnd(el.points)
      : null;
  const projLabelText = (p: TimeProjection, labelPrefix: string) =>
    `${labelPrefix}예상 종료 ${fmtProjectionRange(p.coreStartT, p.coreEndT, p.granularity)}${p.state === "overdue" ? " · 구간 경과" : ""}`;
  const projLabelRect = (
    p: TimeProjection,
    labelPrefix: string,
    labelY: number,
  ) => {
    const coreX1 = x(idxAtTimeFloat(p.coreStartT));
    const coreX2 = x(idxAtTimeFloat(p.coreEndT));
    if (x(idxAtTimeFloat(p.extEndT)) < 0) return null;
    const label = projLabelText(p, labelPrefix);
    const w = estimateTextWidth(label, 10.5) + 8;
    if (coreX1 > plotW) {
      return { x: plotW - 6 - w, y: labelY - 12, width: w, height: 16 };
    }
    const clampX = (v: number) => Math.max(0, Math.min(plotW, v));
    const cx = Math.max(
      w / 2 + 2,
      Math.min(plotW - w / 2 - 2, (clampX(coreX1) + clampX(coreX2)) / 2),
    );
    return { x: cx - w / 2, y: labelY - 12, width: w, height: 16 };
  };
  // Fixed chart text that is not part of the placement pass — the
  // live-extension tag (진행 중/미확정 구간), the invalidation label
  // and the 기간 추정 labels — is an obstacle too: overlay captions
  // (월봉 최상위 배경) used to land exactly on 진행 중 and both
  // became unreadable.
  const fixedTextObstacles: { x: number; y: number; width: number; height: number }[] = [];
  if (s.showElliott && el && el.points.length > 0) {
    const lastPt = el.points[el.points.length - 1];
    if (lastPt) {
      const geo = extensionGeometry(lastPt.idx, dispPriceOf(lastPt), lastPt.t);
      if (geo) {
        const tag = el.provisionalLast ? "진행 중" : "미확정 구간";
        const { tx, ty } = extensionTagPos(geo);
        const w = estimateTextWidth(tag, 10.5) + 8;
        fixedTextObstacles.push({ x: tx - w, y: ty - 12, width: w, height: 16 });
      }
    }
    if (el.invalidation) {
      const iy = y(el.invalidation.price);
      const clampedY = Math.max(12, Math.min(plotH - 4, iy));
      const text = `${el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"} ${fmtPrice(el.invalidation.price, currency)}`;
      fixedTextObstacles.push({
        x: 2,
        y: (clampedY - 5 < 10 ? clampedY + 12 : clampedY - 5) - 12,
        width: estimateTextWidth(text, 11) + 16,
        height: 16,
      });
    }
    if (mainProjection) {
      const r = projLabelRect(mainProjection, "", plotH - 10);
      if (r) fixedTextObstacles.push(r);
    }
    for (const ow of props.overlayWaves ?? []) {
      if (ow.projection) {
        const r = projLabelRect(
          ow.projection,
          `(${ow.projection.waveLabel}) `,
          plotH - 24,
        );
        if (r) fixedTextObstacles.push(r);
      }
    }
  }
  // UI chrome over the plot corners (OHLC legend top-left, wave
  // toggle pills / 표시 button top-right) is an obstacle: edge tags
  // for off-view pivots used to clamp into exactly those corners
  // and hide under the legend.
  const labelObstacles = [
    ...fixedTextObstacles,
    {
      x: 0,
      y: 0,
      width:
        (legendSize.w > 0
          ? legendSize.w
          : Math.min(plotW - 92, size.w < 640 ? plotW : 400)) + 14,
      height: (legendSize.h > 0 ? legendSize.h : size.w < 640 ? 112 : 64) + 14,
    },
    size.w >= 640
      ? { x: plotW - 108, y: 0, width: 108, height: 122 }
      : { x: plotW - 72, y: 0, width: 72, height: 54 },
  ];
  const placedWaveLabels = layoutWaveLabels(
    waveLabelSpecs,
    plotW,
    plotH,
    labelObstacles,
  );
  const placedById = new Map(placedWaveLabels.map((l) => [l.id, l]));

  const renderWaveLabel = (spec: WaveLabelSpec) => {
    const placed = placedById.get(spec.id);
    if (!placed) return null;
    const dist = Math.hypot(placed.lx - spec.dotX, placed.ly - spec.dotY);
    const leader = placed.dotInView && dist > 27 && spec.kind !== "target";
    if (spec.kind === "main") {
      return (
        <g key={spec.id}>
          {leader && (
            <line
              x1={spec.dotX} y1={spec.dotY} x2={placed.lx} y2={placed.ly}
              stroke="rgba(34,211,238,0.55)" strokeWidth={1}
            />
          )}
          {placed.dotInView && (
            <circle
              cx={spec.dotX} cy={spec.dotY} r={3}
              fill={spec.provisional ? "transparent" : "#22d3ee"}
              stroke="#22d3ee" strokeWidth={1.5}
            />
          )}
          <rect
            x={placed.lx - spec.width / 2} y={placed.ly - spec.height / 2}
            width={spec.width} height={spec.height} rx={8}
            fill={spec.text.replace(/[←→↑↓]/g, "") === "0" ? "#404040" : "#0e7490"}
            stroke="#22d3ee" strokeWidth={0.7}
          />
          <text x={placed.lx} y={placed.ly + 4} fill="#ecfeff" fontSize={11} fontWeight={800} textAnchor="middle">
            {spec.text}
          </text>
        </g>
      );
    }
    if (spec.kind === "target") {
      const ty = y(spec.targetPrice ?? 0);
      const arrow = ty < 0 ? "↑ " : ty > plotH ? "↓ " : "";
      return (
        <g key={spec.id}>
          <line
            x1={plotW * 0.55} x2={plotW} y1={ty} y2={ty}
            stroke="rgba(34,211,238,0.4)" strokeDasharray="2 4"
          />
          <text
            x={placed.lx + spec.width / 2 - 2} y={placed.ly + 3.5}
            fill="#67e8f9" fontSize={10} textAnchor="end"
            stroke="#000000" strokeWidth={3} paintOrder="stroke"
          >
            {arrow}
            {spec.text}
          </text>
        </g>
      );
    }
    const isCaption = spec.kind === "caption";
    return (
      <g key={spec.id}>
        {leader && !isCaption && (
          <line
            x1={spec.dotX} y1={spec.dotY} x2={placed.lx} y2={placed.ly}
            stroke={spec.color} strokeWidth={1} opacity={0.5}
          />
        )}
        {!isCaption && placed.dotInView && (
          <circle cx={spec.dotX} cy={spec.dotY} r={2.4} fill={spec.color} />
        )}
        <text
          x={placed.lx} y={placed.ly + (isCaption ? 3.5 : 4)}
          fill={spec.color} fontSize={isCaption ? 10 : 11}
          fontWeight={isCaption ? 700 : 800} textAnchor="middle"
          stroke="#000000" strokeWidth={3} paintOrder="stroke"
        >
          {spec.text}
        </text>
      </g>
    );
  };

  // ---- live extension past the last pivot (geometry above) --------
  const liveExtension = (
    lastIdx: number,
    lastPrice: number,
    lastT: number,
    color: string,
    tag: string | null,
    key: string,
    maxAgeDays = Infinity,
  ) => {
    const geo = extensionGeometry(lastIdx, lastPrice, lastT, maxAgeDays);
    const lastBar = bars[n - 1];
    if (!geo || !lastBar) return null;
    const { extIdx, extPrice } = geo;
    const tagPos = extensionTagPos(geo);
    return (
      <g key={key} pointerEvents="none" clipPath="url(#wavePlotClip)">
        <line
          x1={x(lastIdx)} y1={y(lastPrice)} x2={x(extIdx)} y2={y(extPrice)}
          stroke={color} strokeWidth={1.4} strokeDasharray="3 4" opacity={0.75}
        />
        {extIdx < n - 1 && (
          <line
            x1={x(extIdx)} y1={y(extPrice)} x2={x(n - 1)} y2={y(lastBar.c)}
            stroke={color} strokeWidth={1} strokeDasharray="1 4" opacity={0.45}
          />
        )}
        {tag && (
          <text
            x={tagPos.tx}
            y={tagPos.ty}
            fill={color} fontSize={10.5} fontWeight={700} textAnchor="end"
            stroke="#000000" strokeWidth={3} paintOrder="stroke"
          >
            {tag}
          </text>
        )}
      </g>
    );
  };

  // ---- 기간 추정 shading -------------------------------------------
  // Expected-end window of the in-progress wave as a vertical band:
  // 확장 구간 (fib 0.618~1.618) faint, 핵심 구간 stronger with dashed
  // edges. Auxiliary guide only — the panel carries the arithmetic
  // and the reliability caveat. When the core window is off the right
  // edge (short timeframes), an edge tag points at it instead.
  // (mainProjection itself is computed with the label obstacles.)
  const renderProjection = (
    p: TimeProjection,
    color: string,
    labelPrefix: string,
    labelY: number,
    key: string,
  ) => {
    const coreX1 = x(idxAtTimeFloat(p.coreStartT));
    const coreX2 = x(idxAtTimeFloat(p.coreEndT));
    const extX1 = x(idxAtTimeFloat(p.extStartT));
    const extX2 = x(idxAtTimeFloat(p.extEndT));
    if (extX2 < 0) return null; // window entirely in the past of the view
    const range = fmtProjectionRange(p.coreStartT, p.coreEndT, p.granularity);
    if (coreX1 > plotW) {
      return (
        <text
          key={key}
          x={plotW - 6}
          y={labelY}
          fill={color}
          fontSize={10.5}
          fontWeight={700}
          textAnchor="end"
          stroke="#000000"
          strokeWidth={3}
          paintOrder="stroke"
          pointerEvents="none"
        >
          {labelPrefix}예상 종료 → {range}
          {p.state === "overdue" ? " · 구간 경과" : ""}
        </text>
      );
    }
    const clampX = (v: number) => Math.max(0, Math.min(plotW, v));
    const label = projLabelText(p, labelPrefix);
    const labelW = estimateTextWidth(label, 10.5);
    const labelX = Math.max(
      labelW / 2 + 2,
      Math.min(plotW - labelW / 2 - 2, (clampX(coreX1) + clampX(coreX2)) / 2),
    );
    return (
      <g key={key} pointerEvents="none">
        <rect
          x={clampX(extX1)}
          y={0}
          width={Math.max(0, clampX(extX2) - clampX(extX1))}
          height={plotH}
          fill={color}
          fillOpacity={0.05}
        />
        <rect
          x={clampX(coreX1)}
          y={0}
          width={Math.max(0, clampX(coreX2) - clampX(coreX1))}
          height={plotH}
          fill={color}
          fillOpacity={0.13}
        />
        {[coreX1, coreX2]
          .filter((v) => v >= 0 && v <= plotW)
          .map((v, i) => (
            <line
              key={i}
              x1={v}
              x2={v}
              y1={0}
              y2={plotH}
              stroke={color}
              strokeWidth={1}
              strokeDasharray="4 4"
              opacity={0.65}
            />
          ))}
        <text
          x={labelX}
          y={labelY}
          fill={color}
          fontSize={10.5}
          fontWeight={700}
          textAnchor="middle"
          stroke="#000000"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {label}
        </text>
      </g>
    );
  };

  return (
    <div ref={wrapRef} className="relative h-full w-full min-w-0 select-none overflow-hidden">
      {size.w > 0 && (
      <svg
        width={size.w}
        height={size.h}
        className="block cursor-grab touch-none outline-none focus:ring-1 focus:ring-cyan-800 active:cursor-grabbing"
        role="img"
        tabIndex={0}
        aria-label={`${props.symbolLabel} 차트. 현재가 ${last ? fmtPrice(last.c, currency) : "-"}. 드래그로 이동, 휠·핀치로 확대, 가격축·시간축 드래그로 스케일 조절, 더블클릭으로 기본 화면 복귀`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
        onWheel={onWheel}
        onDoubleClick={resetView}
        onKeyDown={onKeyDown}
      >
        <defs>
          <clipPath id="wavePlotClip">
            <rect x={0} y={0} width={plotW} height={plotH} />
          </clipPath>
        </defs>
        {/* grid + price axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeDasharray="2 4" />
            <text x={plotW + 6} y={y(t) + 4} fill={AXIS_TEXT} fontSize={11} fontFamily="ui-monospace, monospace">
              {fmtPrice(t, currency)}
            </text>
          </g>
        ))}
        {timeTicks.map((i) => (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y1={0} y2={size.h - timeH} stroke={GRID} strokeDasharray="2 6" opacity={0.6} />
            <text
              x={Math.max(42, Math.min(plotW - 42, x(i)))}
              y={size.h - 7}
              fill={AXIS_TEXT}
              fontSize={10}
              textAnchor="middle"
            >
              {fmtBarTime(timeAtIdx(i), tf, tz)}
            </text>
          </g>
        ))}

        {/* future region (right of the last candle): empty space the
            user can pan into and draw on */}
        {n > 0 && viewEnd > n && (
          <g pointerEvents="none">
            <rect
              x={Math.max(0, x(n - 1) + slotW / 2)}
              y={0}
              width={Math.max(0, plotW - Math.max(0, x(n - 1) + slotW / 2))}
              height={size.h - timeH}
              fill="rgba(255,255,255,0.025)"
            />
            <line
              x1={x(n - 1) + slotW / 2}
              x2={x(n - 1) + slotW / 2}
              y1={0}
              y2={size.h - timeH}
              stroke="rgba(226,232,240,0.28)"
              strokeDasharray="3 5"
            />
            {plotW - (x(n - 1) + slotW / 2) > 52 && (
              <text
                x={plotW - 6}
                y={size.h - timeH - 8}
                fill="#737373"
                fontSize={10}
                textAnchor="end"
              >
                미래 →
              </text>
            )}
          </g>
        )}

        {/* 기간 추정 windows (behind candles): main count cyan,
            monthly-background overlay in its own color below it */}
        {mainProjection &&
          renderProjection(mainProjection, "#22d3ee", "", plotH - 10, "proj-main")}
        {s.showElliott &&
          (props.overlayWaves ?? [])
            .filter((ow) => ow.projection)
            .map((ow) =>
              renderProjection(
                ow.projection as TimeProjection,
                ow.color,
                `(${ow.projection?.waveLabel ?? ""}) `,
                plotH - 24,
                `proj-${ow.id}`,
              ),
            )}

        {/* election markers (behind candles; labels drawn on top) */}
        {electionMarks.map((e) => (
          <line
            key={`${e.kind}-${e.year}`}
            x1={e.px}
            x2={e.px}
            y1={0}
            y2={size.h - timeH}
            stroke={ELECTION_STYLE[e.kind].color}
            strokeWidth={1}
            strokeDasharray={e.upcoming ? "2 3" : "3 6"}
            opacity={e.upcoming ? 0.75 : 0.45}
            pointerEvents="none"
          />
        ))}

        {/* macro overlay lines, behind the candles */}
        {netLiqPath && (
          <>
            <path
              d={`${netLiqPath} L${plotW},${plotH} L0,${plotH} Z`}
              fill="rgba(52,211,153,0.035)"
              stroke="none"
              pointerEvents="none"
            />
            <path
              d={netLiqPath}
              fill="none"
              stroke="rgba(52,211,153,0.5)"
              strokeWidth={1.1}
              pointerEvents="none"
            />
          </>
        )}
        {fedPath && (
          <path
            d={fedPath}
            fill="none"
            stroke="rgba(167,139,250,0.65)"
            strokeWidth={1.1}
            strokeDasharray="6 3"
            pointerEvents="none"
          />
        )}

        {/* VWMA100 cloud band */}
        {cloudPaths.map((p, i) => (
          <path key={i} d={p.d} fill={p.fill} stroke="none" />
        ))}
        {s.showBand && (
          <>
            <path
              d={linePath(bars.map((_, i) => {
                const m = ind.bandMid[i];
                const sg = ind.bandSigma[i];
                return m != null && sg != null ? m + 2 * sg : null;
              }))}
              fill="none" stroke="rgba(148,163,184,0.45)" strokeWidth={1}
            />
            <path
              d={linePath(bars.map((_, i) => {
                const m = ind.bandMid[i];
                const sg = ind.bandSigma[i];
                return m != null && sg != null ? m - 2 * sg : null;
              }))}
              fill="none" stroke="rgba(148,163,184,0.45)" strokeWidth={1}
            />
            <path d={linePath(ind.bandMid)} fill="none" stroke="#f5b544" strokeWidth={1.8} />
          </>
        )}

        {/* Bollinger */}
        {s.showBb && (
          <>
            <path d={linePath(ind.bbUpper)} fill="none" stroke="rgba(56,189,248,0.6)" strokeWidth={1} />
            <path d={linePath(ind.bbMid)} fill="none" stroke="rgba(56,189,248,0.35)" strokeWidth={1} strokeDasharray="4 3" />
            <path d={linePath(ind.bbLower)} fill="none" stroke="rgba(56,189,248,0.6)" strokeWidth={1} />
          </>
        )}

        {/* candles / line / area */}
        {s.chartType === "candle" &&
          bars.slice(start, end).map((b, k) => {
            const i = start + k;
            const up = b.c >= b.o;
            const color = up ? UP : DOWN;
            return (
              <g key={i}>
                <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} stroke={color} strokeWidth={1} />
                <rect
                  x={x(i) - barW / 2}
                  y={y(Math.max(b.o, b.c))}
                  width={barW}
                  height={Math.max(1, Math.abs(y(b.o) - y(b.c)))}
                  fill={color}
                />
              </g>
            );
          })}
        {s.chartType === "bar" &&
          bars.slice(start, end).map((b, k) => {
            const i = start + k;
            const color = b.c >= b.o ? UP : DOWN;
            const tick = Math.max(2, barW / 2);
            return (
              <g key={i} stroke={color} strokeWidth={1.2}>
                <line x1={x(i)} x2={x(i)} y1={y(b.h)} y2={y(b.l)} />
                <line x1={x(i) - tick} x2={x(i)} y1={y(b.o)} y2={y(b.o)} />
                <line x1={x(i)} x2={x(i) + tick} y1={y(b.c)} y2={y(b.c)} />
              </g>
            );
          })}
        {s.chartType !== "candle" && s.chartType !== "bar" && (
          <>
            {s.chartType === "area" && (
              <path
                d={`${linePath(bars.map((b) => b.c))} L${x(end - 1)},${plotH} L${x(start)},${plotH} Z`}
                fill="rgba(56,189,248,0.15)"
                stroke="none"
              />
            )}
            <path d={linePath(bars.map((b) => b.c))} fill="none" stroke="#38bdf8" strokeWidth={1.8} />
          </>
        )}

        {/* overlay lines */}
        {s.showVwma20 && <path d={linePath(ind.vwma20)} fill="none" stroke="#a78bfa" strokeWidth={1.3} />}
        {s.showMa && (
          <>
            <path d={linePath(ind.ma20)} fill="none" stroke="#38bdf8" strokeWidth={1.2} />
            <path d={linePath(ind.ma60)} fill="none" stroke="#fb923c" strokeWidth={1.2} />
            <path d={linePath(ind.ma120)} fill="none" stroke="#94a3b8" strokeWidth={1.2} />
          </>
        )}
        {s.showEma && (
          <>
            <path d={linePath(ind.ema20)} fill="none" stroke="#34d399" strokeWidth={1.2} />
            <path d={linePath(ind.ema50)} fill="none" stroke="#f472b6" strokeWidth={1.2} />
          </>
        )}
        {s.showVwap && <path d={linePath(ind.vwap)} fill="none" stroke="#e2e8f0" strokeWidth={1.5} />}

        {/* bold rate lines: above candles, below Elliott labels so
            wave tags stay readable; dark halo keeps contrast on
            candle bodies. 기준금리 orange, 미국 10년물 fuchsia —
            distinct from the cyan Elliott count and green liquidity. */}
        {tenYearPath && (
          <>
            <path d={tenYearPath} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={4.6} strokeLinejoin="round" pointerEvents="none" />
            <path d={tenYearPath} fill="none" stroke="#e879f9" strokeWidth={2.6} strokeLinejoin="round" pointerEvents="none" />
          </>
        )}
        {ratePath && (
          <>
            <path d={ratePath} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={5.2} strokeLinejoin="round" pointerEvents="none" />
            <path d={ratePath} fill="none" stroke="#ff9100" strokeWidth={3.2} strokeLinejoin="round" pointerEvents="none" />
          </>
        )}

        {/* stage markers — suppressed where they would land on a
            placed wave label (the wave tag wins; the marker is
            redundant with the band colour) */}
        {stageMarkers.map((m) => {
          const b = bars[m.idx];
          if (!b) return null;
          const yy = Math.max(12, Math.min(plotH - 4, m.hot ? y(b.h) - 10 : y(b.l) + 18));
          const cx = Math.max(38, Math.min(plotW - 38, x(m.idx)));
          const text = `${m.hot ? "▲" : "▼"} ${size.w < 480 ? `${m.hot ? "과매수" : "과매도"}${m.stage}` : `${m.hot ? "과매수" : "과매도"} ${m.stage}단계`}`;
          const w = estimateTextWidth(text, 10) + 6;
          const collides = placedWaveLabels.some(
            (l) =>
              Math.abs(l.lx - cx) < (l.width + w) / 2 &&
              Math.abs(l.ly - (yy - 4)) < (l.height + 14) / 2,
          );
          if (collides) return null;
          return (
            <g key={`${m.idx}-${m.stage}`}>
              <text x={cx} y={yy} fill={m.hot ? UP : DOWN} fontSize={10} fontWeight={700} textAnchor="middle" stroke="#000000" strokeWidth={3} paintOrder="stroke">
                {text}
              </text>
            </g>
          );
        })}

        {/* Elliott waves from other timeframes (큰 파동 / 작은 파동).
            The polyline keeps the bracketing off-view pivots so a leg
            crossing the viewport still draws; labels come from the
            shared placement pass, so off-view pivots keep edge tags
            instead of disappearing with the filtered points. */}
        {s.showElliott &&
          (props.overlayWaves ?? []).map((ow) => {
            const ptsAll = ow.points.map((p) => ({
              ...p,
              idx: p.idx ?? idxAtTime(p.t),
            }));
            const firstIn = ptsAll.findIndex((p) => p.idx >= viewStart - 2);
            let lastIn = -1;
            ptsAll.forEach((p, i) => {
              if (p.idx <= viewEnd + 2) lastIn = i;
            });
            const pts =
              firstIn >= 0 && lastIn >= firstIn
                ? ptsAll.slice(Math.max(0, firstIn - 1), Math.min(ptsAll.length, lastIn + 2))
                : [];
            // Split at breakBefore (past-cycle chain gaps): a
            // straight segment across a multi-year gap fabricates
            // a leg that was never counted.
            const segments: (typeof pts)[] = [];
            for (const p of pts) {
              if (p.breakBefore || segments.length === 0) segments.push([p]);
              else segments[segments.length - 1]?.push(p);
            }
            const lastPt = ptsAll[ptsAll.length - 1];
            return (
              <g key={ow.id} opacity={ow.opacity ?? 0.85}>
                {segments
                  .filter((seg) => seg.length >= 2)
                  .map((seg, si) => (
                    <polyline
                      key={si}
                      points={seg.map((p) => `${x(p.idx)},${y(p.price)}`).join(" ")}
                      fill="none"
                      stroke={ow.color}
                      strokeWidth={1.3}
                      strokeDasharray={ow.dashed === false ? undefined : "6 3"}
                      clipPath="url(#wavePlotClip)"
                    />
                  ))}
                {(ow.id.startsWith("child") || ow.id.startsWith("parent")) &&
                  lastPt &&
                  liveExtension(
                    lastPt.idx,
                    lastPt.price,
                    lastPt.t,
                    ow.color,
                    null,
                    `ext-${ow.id}`,
                    400,
                  )}
                {waveLabelSpecs
                  .filter((spec) => spec.owId === ow.id)
                  .map(renderWaveLabel)}
              </g>
            );
          })}

        {/* Elliott wave (main count): channel + connecting line
            clipped to the plot, then target tags, then the wave
            badges on top — all labels from the shared placement
            pass, so 0-1-2-3-4-5/A-E never drop out or overlap. */}
        {s.showElliott && el && (
          <g>
            {/* channel 1-3 / 2-4 */}
            {el.points.length >= 5 &&
              (() => {
                const p1 = el.points[1];
                const p3 = el.points[3];
                const p2 = el.points[2];
                if (!p1 || !p3 || !p2) return null;
                const extIdx = Math.ceil(viewEnd) - 1;
                // Channel lines follow the price scale: log slope on a
                // log chart, linear otherwise.
                const d1 = dispPriceOf(p1);
                const d2 = dispPriceOf(p2);
                const d3 = dispPriceOf(p3);
                const line1End = s.logScale
                  ? d1 * Math.exp(((Math.log(d3) - Math.log(d1)) / Math.max(1, p3.idx - p1.idx)) * (extIdx - p1.idx))
                  : d1 + ((d3 - d1) / Math.max(1, p3.idx - p1.idx)) * (extIdx - p1.idx);
                const line2End = s.logScale
                  ? d2 * Math.exp(((Math.log(d3) - Math.log(d1)) / Math.max(1, p3.idx - p1.idx)) * (extIdx - p2.idx))
                  : d2 + ((d3 - d1) / Math.max(1, p3.idx - p1.idx)) * (extIdx - p2.idx);
                return (
                  <g stroke="rgba(34,211,238,0.35)" strokeDasharray="5 4" clipPath="url(#wavePlotClip)">
                    <line x1={x(p1.idx)} y1={y(dispPriceOf(p1))} x2={x(extIdx)} y2={y(line1End)} />
                    <line x1={x(p2.idx)} y1={y(dispPriceOf(p2))} x2={x(extIdx)} y2={y(line2End)} />
                  </g>
                );
              })()}
            <polyline
              points={el.points.map((p) => `${x(p.idx)},${y(dispPriceOf(p))}`).join(" ")}
              fill="none"
              stroke="#22d3ee"
              strokeWidth={1.6}
              opacity={0.9}
              clipPath="url(#wavePlotClip)"
            />
            {(() => {
              const last = el.points[el.points.length - 1];
              if (!last) return null;
              return liveExtension(
                last.idx,
                dispPriceOf(last),
                last.t,
                "#22d3ee",
                el.provisionalLast ? "진행 중" : "미확정 구간",
                "main-live-ext",
              );
            })()}
            {el.invalidation &&
              (() => {
                // A far invalidation line is outside the plot domain;
                // clamp its label to the edge with a direction arrow
                // instead of drawing it invisibly off-chart.
                const iy = y(el.invalidation.price);
                const clampedY = Math.max(12, Math.min(plotH - 4, iy));
                const arrow = iy < 0 ? "↑ " : iy > plotH ? "↓ " : "";
                return (
                  <g>
                    <line
                      x1={0} x2={plotW}
                      y1={iy} y2={iy}
                      stroke="#f43f5e" strokeWidth={1.3} strokeDasharray="7 4"
                      clipPath="url(#wavePlotClip)"
                    />
                    <text x={6} y={clampedY - 5 < 10 ? clampedY + 12 : clampedY - 5} fill="#fb7185" fontSize={11} fontWeight={700}
                      stroke="#000000" strokeWidth={3} paintOrder="stroke">
                      {arrow}
                      {el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"} {fmtPrice(el.invalidation.price, currency)}
                      {el.invalidation.violated ? " (이탈!)" : ""}
                    </text>
                  </g>
                );
              })()}
            {waveLabelSpecs
              .filter((spec) => spec.kind === "target")
              .map(renderWaveLabel)}
            {waveLabelSpecs
              .filter((spec) => spec.kind === "main")
              .map(renderWaveLabel)}
          </g>
        )}

        {/* user drawings */}
        {props.drawings.map((d) =>
          d.type === "fib" ? (
            <g key={d.id}>
              {[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618].map((r) => {
                const price = d.aPrice + ((d.bPrice ?? d.aPrice) - d.aPrice) * r;
                const ai = resolveIdx(d.aT, d.aIdx);
                const bi = resolveIdx(d.bT, d.bIdx ?? d.aIdx);
                const x1 = x(Math.min(ai, bi));
                const x2 = x(Math.max(ai, bi));
                return (
                  <g key={r}>
                    <line x1={x1} x2={Math.max(x2, plotW * 0.92)} y1={y(price)} y2={y(price)} stroke="rgba(250,204,21,0.55)" strokeDasharray="4 3" />
                    <text x={x1 + 2} y={y(price) - 3} fill={r > 1 ? "#67e8f9" : "#fde68a"} fontSize={10}>
                      {(r * 100).toFixed(1)}%{r > 1 ? " 확장" : ""} {fmtPrice(price, currency)}
                    </text>
                  </g>
                );
              })}
            </g>
          ) : d.type === "rect" ? (
            <rect
              key={d.id}
              x={x(Math.min(resolveIdx(d.aT, d.aIdx), resolveIdx(d.bT, d.bIdx ?? d.aIdx)))}
              y={y(Math.max(d.aPrice, d.bPrice ?? d.aPrice))}
              width={Math.abs(x(resolveIdx(d.bT, d.bIdx ?? d.aIdx)) - x(resolveIdx(d.aT, d.aIdx)))}
              height={Math.abs(y(d.bPrice ?? d.aPrice) - y(d.aPrice))}
              fill="rgba(250,204,21,0.12)"
              stroke="#facc15"
              strokeWidth={1.2}
            />
          ) : d.type === "text" ? (
            <text key={d.id} x={x(resolveIdx(d.aT, d.aIdx))} y={y(d.aPrice)} fill="#fde68a" fontSize={13} fontWeight={700}>
              {d.text ?? ""}
            </text>
          ) : d.type === "hline" ? (
            <g key={d.id}>
              <line x1={0} x2={plotW} y1={y(d.aPrice)} y2={y(d.aPrice)} stroke="#facc15" strokeDasharray="6 3" />
              <text x={plotW + 4} y={y(d.aPrice) + 4} fill="#facc15" fontSize={10} fontFamily="ui-monospace, monospace">
                {fmtPrice(d.aPrice, currency)}
              </text>
            </g>
          ) : (
            <line
              key={d.id}
              x1={x(resolveIdx(d.aT, d.aIdx))} y1={y(d.aPrice)}
              x2={x(resolveIdx(d.bT, d.bIdx ?? d.aIdx))} y2={y(d.bPrice ?? d.aPrice)}
              stroke="#facc15" strokeWidth={1.5}
            />
          ),
        )}
        {pending && <circle cx={x(pending.idx)} cy={y(pending.price)} r={4} fill="#facc15" />}

        {/* last price line */}
        {last && (
          <g>
            <line
              x1={0} x2={plotW} y1={y(last.c)} y2={y(last.c)}
              stroke={lastUp ? UP : DOWN} strokeDasharray="3 4" opacity={0.7}
            />
            <rect x={plotW + 1} y={y(last.c) - 10} width={axisW - 2} height={20} rx={3} fill={lastUp ? UP : DOWN} />
            <text x={plotW + axisW / 2} y={y(last.c) + 4} fill="#fff" fontSize={11} fontWeight={700} textAnchor="middle" fontFamily="ui-monospace, monospace">
              {fmtPrice(last.c, currency)}
            </text>
          </g>
        )}

        {/* volume */}
        {s.showVolume &&
          subPanel(plotH, volH, `거래량 ${legendBar ? fmtVolume(legendBar.v) : ""}`, (
            <g>
              {bars.slice(start, end).map((b, k) => {
                const i = start + k;
                const h = (b.v / maxVol) * (volH - 16);
                return (
                  <rect
                    key={i}
                    x={x(i) - barW / 2}
                    y={plotH + volH - h}
                    width={barW}
                    height={h}
                    fill={b.c >= b.o ? UP : DOWN}
                    opacity={0.55}
                  />
                );
              })}
            </g>
          ))}

        {/* RSI */}
        {s.showRsi &&
          subPanel(rsiTop, rsiH, `RSI ${s.rsiPeriod} · ${ind.rsiSeries[legendIdx]?.toFixed(0) ?? "-"}`, (
            <g>
              {[70, 30].map((lv) => (
                <line
                  key={lv}
                  x1={0} x2={plotW}
                  y1={rsiTop + rsiH * (1 - lv / 100)}
                  y2={rsiTop + rsiH * (1 - lv / 100)}
                  stroke="rgba(192,132,252,0.35)" strokeDasharray="4 4"
                />
              ))}
              <polyline
                points={bars
                  .slice(start, end)
                  .map((_, k) => {
                    const i = start + k;
                    const v = ind.rsiSeries[i];
                    return v == null ? "" : `${x(i)},${rsiTop + rsiH * (1 - v / 100)}`;
                  })
                  .filter(Boolean)
                  .join(" ")}
                fill="none" stroke="#c084fc" strokeWidth={1.4}
              />
            </g>
          ))}

        {/* MACD */}
        {s.showMacd &&
          subPanel(macdTop, macdH, `MACD ${s.macdFast}·${s.macdSlow}·${s.macdSignal}`, (
            <g>
              <line x1={0} x2={plotW} y1={macdTop + macdH / 2} y2={macdTop + macdH / 2} stroke={GRID} />
              {bars.slice(start, end).map((_, k) => {
                const i = start + k;
                const v = ind.macdHist[i];
                if (v == null) return null;
                const h = (Math.abs(v) / macdMax) * (macdH / 2 - 4);
                return (
                  <rect
                    key={i}
                    x={x(i) - barW / 2}
                    y={v >= 0 ? macdTop + macdH / 2 - h : macdTop + macdH / 2}
                    width={barW}
                    height={h}
                    fill={v >= 0 ? UP : DOWN}
                    opacity={0.6}
                  />
                );
              })}
              <polyline
                points={bars.slice(start, end).map((_, k) => {
                  const i = start + k;
                  const v = ind.macdLine[i];
                  return v == null ? "" : `${x(i)},${macdTop + macdH / 2 - (v / macdMax) * (macdH / 2 - 4)}`;
                }).filter(Boolean).join(" ")}
                fill="none" stroke="#38bdf8" strokeWidth={1.2}
              />
              <polyline
                points={bars.slice(start, end).map((_, k) => {
                  const i = start + k;
                  const v = ind.macdSignal[i];
                  return v == null ? "" : `${x(i)},${macdTop + macdH / 2 - (v / macdMax) * (macdH / 2 - 4)}`;
                }).filter(Boolean).join(" ")}
                fill="none" stroke="#fb923c" strokeWidth={1.2}
              />
            </g>
          ))}

        {/* stochastic */}
        {s.showStoch &&
          subPanel(stochTop, stochH, `스토캐스틱 ${s.stochPeriod}·3·3`, (
            <g>
              {[80, 20].map((lv) => (
                <line
                  key={lv}
                  x1={0} x2={plotW}
                  y1={stochTop + stochH * (1 - lv / 100)}
                  y2={stochTop + stochH * (1 - lv / 100)}
                  stroke="rgba(52,211,153,0.35)" strokeDasharray="4 4"
                />
              ))}
              <polyline
                points={bars.slice(start, end).map((_, k) => {
                  const i = start + k;
                  const v = ind.stochK[i];
                  return v == null ? "" : `${x(i)},${stochTop + stochH * (1 - v / 100)}`;
                }).filter(Boolean).join(" ")}
                fill="none" stroke="#34d399" strokeWidth={1.3}
              />
              <polyline
                points={bars.slice(start, end).map((_, k) => {
                  const i = start + k;
                  const v = ind.stochD[i];
                  return v == null ? "" : `${x(i)},${stochTop + stochH * (1 - v / 100)}`;
                }).filter(Boolean).join(" ")}
                fill="none" stroke="#f472b6" strokeWidth={1.1}
              />
            </g>
          ))}

        {/* rate-regime strip: separate panel below the sub-panels,
            never shading over candles/labels/drawings */}
        {regimeH > 0 && regimes.length > 0 && (
          <g pointerEvents="none">
            <line x1={0} x2={plotW} y1={size.h - timeH - regimeH} y2={size.h - timeH - regimeH} stroke={GRID} />
            {regimes.map((r, i) => {
              const x1 = Math.max(0, x(idxAtTimeFloat(r.startT)));
              const x2 = Math.min(plotW, x(idxAtTimeFloat(r.endT)));
              if (x2 <= 0 || x1 >= plotW || x2 - x1 < 1) return null;
              const fill =
                r.kind === "hiking"
                  ? "rgba(246,70,93,0.5)"
                  : r.kind === "cutting"
                    ? "rgba(59,130,246,0.5)"
                    : "rgba(100,116,139,0.28)";
              const label =
                r.kind === "hiking" ? "금리 상승기" : r.kind === "cutting" ? "금리 하락기" : "동결기";
              return (
                <g key={i}>
                  <rect x={x1} y={size.h - timeH - regimeH + 2} width={x2 - x1} height={regimeH - 4} fill={fill} />
                  {x2 - x1 > 72 && (
                    <text
                      x={(x1 + x2) / 2}
                      y={size.h - timeH - regimeH / 2 + 3.5}
                      fill="#f5f5f5"
                      fontSize={10}
                      fontWeight={700}
                      textAnchor="middle"
                    >
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            <text x={plotW + 6} y={size.h - timeH - regimeH / 2 + 3.5} fill={AXIS_TEXT} fontSize={10}>
              금리구간
            </text>
          </g>
        )}

        {/* election labels: one small row per election kind, thinned
            so neighbouring labels never collide */}
        {(() => {
          const lastLabelX: Record<number, number> = {};
          return electionMarks.map((e) => {
            const style = ELECTION_STYLE[e.kind];
            const yy = 74 + style.row * 13;
            const label =
              size.w < 640
                ? `${style.short} ${String(e.year).slice(2)}${e.upcoming ? " 예정" : ""}`
                : `${style.label} ${e.year}${e.upcoming ? " 예정" : ""}`;
            const anchorEnd = e.px > plotW - 86;
            const lx = anchorEnd ? e.px - 4 : e.px + 4;
            const prevX = lastLabelX[style.row] ?? -Infinity;
            if (Math.abs(lx - prevX) < (size.w < 640 ? 58 : 92)) return null;
            lastLabelX[style.row] = lx;
            return (
              <text
                key={`lbl-${e.kind}-${e.year}`}
                x={lx}
                y={yy}
                fill={style.color}
                fontSize={size.w < 640 ? 9 : 10}
                fontWeight={700}
                textAnchor={anchorEnd ? "end" : "start"}
                stroke="#000000"
                strokeWidth={3}
                paintOrder="stroke"
                pointerEvents="none"
              >
                {label}
              </text>
            );
          });
        })()}

        {/* axis drag zones (price scale / time scale cursors) */}
        <rect x={plotW} y={0} width={axisW} height={size.h - timeH} fill="transparent" style={{ cursor: "ns-resize" }} />
        <rect x={0} y={size.h - timeH} width={plotW} height={timeH} fill="transparent" style={{ cursor: "ew-resize" }} />

        {/* crosshair */}
        {hover && (
          <g pointerEvents="none">
            <line x1={x(hover.idx)} x2={x(hover.idx)} y1={0} y2={size.h - timeH} stroke="rgba(226,232,240,0.5)" strokeDasharray="4 4" />
            {hover.y <= plotH && (
              <>
                <line x1={0} x2={plotW} y1={hover.y} y2={hover.y} stroke="rgba(226,232,240,0.5)" strokeDasharray="4 4" />
                <rect x={plotW + 1} y={hover.y - 10} width={axisW - 2} height={20} rx={3} fill="#262626" />
                <text x={plotW + axisW / 2} y={hover.y + 4} fill="#e2e8f0" fontSize={11} textAnchor="middle" fontFamily="ui-monospace, monospace">
                  {fmtPrice(priceAtY(hover.y), currency)}
                </text>
              </>
            )}
            <rect x={Math.max(0, x(hover.idx) - 52)} y={size.h - timeH + 2} width={104} height={18} rx={3} fill="#262626" />
            <text x={Math.max(52, x(hover.idx))} y={size.h - 6} fill="#e2e8f0" fontSize={10} textAnchor="middle">
              {fmtBarTime(timeAtIdx(hover.idx), tf, tz)}
              {hover.idx >= n ? " (미래)" : ""}
            </text>
          </g>
        )}
      </svg>
      )}

      {/* OHLC legend */}
      {legendBar && (
        <div
          ref={(node) => {
            legendRef.current = node;
            if (node) {
              const r = node.getBoundingClientRect();
              if (
                Math.abs(r.width - legendSize.w) > 2 ||
                Math.abs(r.height - legendSize.h) > 2
              ) {
                setLegendSize({ w: r.width, h: r.height });
              }
            }
          }}
          className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-92px)] rounded-md sm:max-w-[86%] bg-black/55 px-2.5 py-1.5 text-[11px] leading-5 text-neutral-200 backdrop-blur-sm sm:px-2.5 sm:py-1.5 sm:text-[11px] sm:leading-5"
        >
          <div className="font-mono">
            <span className="font-sans font-semibold text-white">{props.symbolLabel}</span>{" "}
            시 {fmtPrice(legendBar.o, currency)} 고 {fmtPrice(legendBar.h, currency)} 저{" "}
            {fmtPrice(legendBar.l, currency)} 종{" "}
            <span style={{ color: legendBar.c >= legendBar.o ? UP : DOWN }}>
              {fmtPrice(legendBar.c, currency)}
            </span>{" "}
            <span style={{ color: legendBar.c >= legendBar.o ? UP : DOWN }}>
              {legendBar.o ? `${(((legendBar.c - legendBar.o) / legendBar.o) * 100).toFixed(2)}%` : ""}
            </span>
          </div>
          {legendItems.length > 0 && (
            <div className="hidden flex-wrap gap-x-3 font-mono sm:flex">
              {legendItems.map((it) => (
                <span key={it.label}>
                  <span style={{ color: it.color }}>●</span> {it.label} {it.value}
                </span>
              ))}
            </div>
          )}
          {macroLegendItems.length > 0 ? (
            <div className="flex flex-wrap gap-x-3 font-mono">
              {macroLegendItems.map((it) => (
                <span key={it.label} className={it.bold ? "font-bold text-white" : undefined}>
                  <span style={{ color: it.color, fontWeight: 900 }}>{it.bold ? "━━" : "─"}</span>{" "}
                  {it.label} {it.value}
                </span>
              ))}
            </div>
          ) : macroEligible && (s.showRate || s.showTenYear) ? (
            <div className="font-mono text-neutral-300">
              <span style={{ color: "#ff9100", fontWeight: 900 }}>━━</span> 기준금리(EFFR) ·{" "}
              <span style={{ color: "#e879f9", fontWeight: 900 }}>━━</span> 미국 10년물{" "}
              {props.macroError ? "불러오기 실패 — 새로고침해 주세요" : "불러오는 중…"}
            </div>
          ) : null}
        </div>
      )}

      {/* zoom controls */}
      <div
        className="absolute right-[64px] flex gap-1.5 sm:right-[72px]"
        style={{ bottom: regimeH > 0 ? 64 : 36 }}
      >
        <button
          type="button"
          aria-label="차트 확대"
          className="h-11 w-11 rounded-lg border border-neutral-800 bg-black/85 text-xl text-neutral-100"
          onClick={() => zoomAt(plotW / 2, 0.75)}
        >
          +
        </button>
        <button
          type="button"
          aria-label="차트 축소"
          className="h-11 w-11 rounded-lg border border-neutral-800 bg-black/85 text-xl text-neutral-100"
          onClick={() => zoomAt(plotW / 2, 1.35)}
        >
          −
        </button>
        {(viewEnd < n - 1 || viewStart > defaultStartFor(viewCount) + viewCount * 0.35) && (
          <button
            type="button"
            aria-label="최신 구간으로 이동"
            className="h-11 rounded-lg bg-cyan-800/90 px-3 text-xs font-semibold text-white"
            onClick={() => { setViewClamped(defaultStartFor(viewCount), viewCount); setDomainOverride(null); }}
          >
            최신으로
          </button>
        )}
      </div>
      {props.tool !== "none" && (
        <div className="absolute left-1/2 top-2 -translate-x-1/2 rounded-full bg-yellow-500/90 px-3 py-1 text-xs font-semibold text-black">
          {props.tool === "hline"
            ? "수평선을 놓을 위치를 탭하세요"
            : props.tool === "text"
              ? "텍스트를 놓을 위치를 탭하세요"
              : pending
                ? "끝점을 탭하세요"
                : props.tool === "fib"
                  ? "피보나치 시작점(고점/저점)을 탭하세요"
                  : props.tool === "rect"
                    ? "사각형 첫 모서리를 탭하세요"
                    : "추세선 시작점을 탭하세요"}
        </div>
      )}
    </div>
  );
}

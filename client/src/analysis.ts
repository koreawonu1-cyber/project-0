// Indicators + automatic Elliott Wave labeling, computed deterministically
// from real OHLCV bars. The Elliott engine is a rule-scored heuristic over
// ZigZag pivots. Hard rules reject a count outright: wave 2 never retraces
// 100%+, wave 3 is never the shortest, and wave 4 never overlaps wave 1
// territory UNLESS the whole structure verifies as a diagonal triangle
// (converging trendlines, contracting motive waves, and 3-3-3-3-3 or
// 5-3-5-3-5 subdivision). Each leg's internal subdivision is checked
// against the 5-3-5-3-5 motive / 3-wave corrective structure on a finer
// ZigZag. Smaller timeframes can be constrained to nest inside the parent
// degree's current leg, and past cycles compose into higher degrees.
// Guidelines (Fibonacci ratios, alternation) score what survives; it is an
// estimate, labeled as such in the UI.

export interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type Series = (number | null)[];

/**
 * Repair bars that would poison log-price wave math, preserving length
 * and indices (pivot idx must keep mapping to the chart's bars):
 * Yahoo appends a placeholder bar with o/h/l = 0 for some yield
 * series (^TNX weekly/monthly — the zero low became a pivot at price
 * 0), and WTI futures printed negative prices in April 2020 (l=-40.3,
 * c=-37.6), where log ratios explode. Non-positive fields are
 * replaced from the bar's own positive fields (or the previous
 * close); h/l are clamped to contain o/c. Clean input is returned
 * as-is. The chart still shows the raw series; only analysis cleans.
 */
export function cleanBarsForAnalysis(bars: Bar[]): Bar[] {
  let dirty = false;
  for (const b of bars) {
    if (
      !(b.o > 0) ||
      !(b.h > 0) ||
      !(b.l > 0) ||
      !(b.c > 0) ||
      b.h < Math.max(b.o, b.c) ||
      b.l > Math.min(b.o, b.c)
    ) {
      dirty = true;
      break;
    }
  }
  if (!dirty) return bars;
  const out: Bar[] = [];
  let prevClose: number | null = null;
  for (const b of bars) {
    const ref: number =
      b.c > 0 ? b.c : b.o > 0 ? b.o : b.h > 0 ? b.h : (prevClose ?? 1);
    const o: number = b.o > 0 ? b.o : ref;
    const c: number = b.c > 0 ? b.c : ref;
    const h = b.h > 0 ? Math.max(b.h, o, c) : Math.max(o, c);
    const l = b.l > 0 ? Math.min(b.l, o, c) : Math.min(o, c);
    out.push({ ...b, o, h, l, c });
    prevClose = c;
  }
  return out;
}

export function sma(bars: Bar[], period: number): Series {
  const out: Series = new Array(bars.length).fill(null);
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i]?.c ?? 0;
    if (i >= period) sum -= bars[i - period]?.c ?? 0;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(bars: Bar[], period: number): Series {
  const out: Series = new Array(bars.length).fill(null);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < bars.length; i++) {
    const c = bars[i]?.c ?? 0;
    prev = prev == null ? c : c * k + prev * (1 - k);
    if (i >= period - 1) out[i] = prev;
  }
  return out;
}

/** Volume-weighted moving average of close. */
export function vwma(bars: Bar[], period: number): Series {
  const out: Series = new Array(bars.length).fill(null);
  let pv = 0;
  let vol = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    const w = b.v > 0 ? b.v : 1;
    pv += b.c * w;
    vol += w;
    if (i >= period) {
      const old = bars[i - period];
      if (old) {
        const ow = old.v > 0 ? old.v : 1;
        pv -= old.c * ow;
        vol -= ow;
      }
    }
    if (i >= period - 1 && vol > 0) out[i] = pv / vol;
  }
  return out;
}

/**
 * VWMA100 deviation band: volume-weighted standard deviation of close around
 * the VWMA over the same window. z = (close - vwma) / sigma drives the
 * overbought (red) / oversold (blue) cloud and stage markers.
 */
export function vwmaBand(
  bars: Bar[],
  period = 100,
): { mid: Series; sigma: Series; z: Series } {
  const mid = vwma(bars, period);
  const sigma: Series = new Array(bars.length).fill(null);
  const z: Series = new Array(bars.length).fill(null);
  for (let i = period - 1; i < bars.length; i++) {
    const m = mid[i];
    if (m == null) continue;
    let vol = 0;
    let acc = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const b = bars[j];
      if (!b) continue;
      const w = b.v > 0 ? b.v : 1;
      vol += w;
      acc += w * (b.c - m) * (b.c - m);
    }
    if (vol > 0) {
      const s = Math.sqrt(acc / vol);
      sigma[i] = s;
      z[i] = s > 0 ? ((bars[i]?.c ?? m) - m) / s : 0;
    }
  }
  return { mid, sigma, z };
}

/** Session VWAP: cumulative typical-price VWAP resetting each exchange day. */
export function sessionVwap(bars: Bar[], dayKey: (t: number) => string): Series {
  const out: Series = new Array(bars.length).fill(null);
  let pv = 0;
  let vol = 0;
  let curDay = "";
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    const day = dayKey(b.t);
    if (day !== curDay) {
      curDay = day;
      pv = 0;
      vol = 0;
    }
    const tp = (b.h + b.l + b.c) / 3;
    const w = b.v > 0 ? b.v : 1;
    pv += tp * w;
    vol += w;
    out[i] = vol > 0 ? pv / vol : null;
  }
  return out;
}

/** Anchored VWAP from a bar index (used on daily/weekly from wave start). */
export function anchoredVwap(bars: Bar[], anchorIdx: number): Series {
  const out: Series = new Array(bars.length).fill(null);
  let pv = 0;
  let vol = 0;
  for (let i = Math.max(0, anchorIdx); i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    const tp = (b.h + b.l + b.c) / 3;
    const w = b.v > 0 ? b.v : 1;
    pv += tp * w;
    vol += w;
    out[i] = vol > 0 ? pv / vol : null;
  }
  return out;
}

export function bollinger(
  bars: Bar[],
  period = 20,
  mult = 2,
): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(bars, period);
  const upper: Series = new Array(bars.length).fill(null);
  const lower: Series = new Array(bars.length).fill(null);
  for (let i = period - 1; i < bars.length; i++) {
    const m = mid[i];
    if (m == null) continue;
    let acc = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = (bars[j]?.c ?? m) - m;
      acc += d * d;
    }
    const s = Math.sqrt(acc / period);
    upper[i] = m + mult * s;
    lower[i] = m - mult * s;
  }
  return { mid, upper, lower };
}

export function rsi(bars: Bar[], period = 14): Series {
  const out: Series = new Array(bars.length).fill(null);
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < bars.length; i++) {
    const diff = (bars[i]?.c ?? 0) - (bars[i - 1]?.c ?? 0);
    const g = Math.max(diff, 0);
    const l = Math.max(-diff, 0);
    // Flat series (gain = loss = 0) is neutral 50, not overbought 100.
    const rsiValue = () =>
      loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
    if (i <= period) {
      gain += g / period;
      loss += l / period;
      if (i === period) out[i] = rsiValue();
    } else {
      gain = (gain * (period - 1) + g) / period;
      loss = (loss * (period - 1) + l) / period;
      out[i] = rsiValue();
    }
  }
  return out;
}

function emaOf(values: (number | null)[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev: number | null = null;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    prev = prev == null ? v : v * k + prev * (1 - k);
    count++;
    if (count >= period) out[i] = prev;
  }
  return out;
}

export function macd(bars: Bar[], fastP = 12, slowP = 26, signalP = 9): { macd: Series; signal: Series; hist: Series } {
  const fast = ema(bars, fastP);
  const slow = ema(bars, slowP);
  const line: Series = bars.map((_, i) => {
    const f = fast[i];
    const s = slow[i];
    return f != null && s != null ? f - s : null;
  });
  const signal = emaOf(line, signalP);
  const hist: Series = bars.map((_, i) => {
    const m = line[i];
    const s = signal[i];
    return m != null && s != null ? m - s : null;
  });
  return { macd: line, signal, hist };
}

/**
 * Wilder ADX (trend strength only, directionless): +DM/-DM/TR
 * Wilder-smoothed over `period`, DX from the DI spread, ADX the
 * Wilder average of DX. First value lands at bar 2*period-1.
 * A flat series reads 0, not NaN.
 */
export function adx(bars: Bar[], period = 14): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length < 2 * period) return out;
  let sTr = 0;
  let sPlus = 0;
  let sMinus = 0;
  let dxSum = 0;
  let dxCount = 0;
  let adxValue: number | null = null;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    const up = b.h - prev.h;
    const down = prev.l - b.l;
    const plusDm = up > down && up > 0 ? up : 0;
    const minusDm = down > up && down > 0 ? down : 0;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
    if (i <= period) {
      sTr += tr;
      sPlus += plusDm;
      sMinus += minusDm;
      if (i < period) continue;
    } else {
      sTr = sTr - sTr / period + tr;
      sPlus = sPlus - sPlus / period + plusDm;
      sMinus = sMinus - sMinus / period + minusDm;
    }
    const plusDi = sTr > 0 ? (100 * sPlus) / sTr : 0;
    const minusDi = sTr > 0 ? (100 * sMinus) / sTr : 0;
    const diSum = plusDi + minusDi;
    const dx = diSum > 0 ? (100 * Math.abs(plusDi - minusDi)) / diSum : 0;
    if (adxValue == null) {
      dxSum += dx;
      dxCount++;
      if (dxCount === period) {
        adxValue = dxSum / period;
        out[i] = adxValue;
      }
    } else {
      adxValue = (adxValue * (period - 1) + dx) / period;
      out[i] = adxValue;
    }
  }
  return out;
}

/**
 * Wilder DMI direction lines: +DI/-DI from the same Wilder
 * smoothing adx() uses, exposed separately because the ADX
 * axis measured strength only. First value lands at bar
 * `period`; a flat series reads 0/0 (no direction), not NaN.
 */
export function dmi(
  bars: Bar[],
  period = 14,
): { plus: Series; minus: Series } {
  const plus: Series = new Array(bars.length).fill(null);
  const minus: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return { plus, minus };
  let sTr = 0;
  let sPlus = 0;
  let sMinus = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    const up = b.h - prev.h;
    const down = prev.l - b.l;
    const plusDm = up > down && up > 0 ? up : 0;
    const minusDm = down > up && down > 0 ? down : 0;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
    if (i <= period) {
      sTr += tr;
      sPlus += plusDm;
      sMinus += minusDm;
      if (i < period) continue;
    } else {
      sTr = sTr - sTr / period + tr;
      sPlus = sPlus - sPlus / period + plusDm;
      sMinus = sMinus - sMinus / period + minusDm;
    }
    plus[i] = sTr > 0 ? (100 * sPlus) / sTr : 0;
    minus[i] = sTr > 0 ? (100 * sMinus) / sTr : 0;
  }
  return { plus, minus };
}

/**
 * Commodity Channel Index: typical price (H+L+C)/3 against its
 * `period`-bar simple average, scaled by 0.015 x mean deviation.
 * A flat window (mean deviation 0) reads null, not NaN.
 */
export function cci(bars: Bar[], period = 20): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1) return out;
  const tp = bars.map((b) => (b.h + b.l + b.c) / 3);
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += tp[j] ?? 0;
    const mean = sum / period;
    let dev = 0;
    for (let j = i - period + 1; j <= i; j++) {
      dev += Math.abs((tp[j] ?? mean) - mean);
    }
    const meanDev = dev / period;
    if (meanDev > 0) out[i] = ((tp[i] ?? mean) - mean) / (0.015 * meanDev);
  }
  return out;
}

/**
 * Money Flow Index: volume-weighted RSI over `period` bars —
 * typical price (H+L+C)/3 times volume, split into positive
 * and negative money flow by the typical-price direction.
 * First value lands at bar `period`. A window with no volume
 * or no money flow either way (FX series carry volume 0)
 * reads null, not NaN; one-sided flow reads 100 or 0.
 */
export function mfi(bars: Bar[], period = 14): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return out;
  const tp = bars.map((b) => (b.h + b.l + b.c) / 3);
  const pos: number[] = new Array(bars.length).fill(0);
  const neg: number[] = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const flow = (tp[i] ?? 0) * (bars[i]?.v ?? 0);
    if ((tp[i] ?? 0) > (tp[i - 1] ?? 0)) pos[i] = flow;
    else if ((tp[i] ?? 0) < (tp[i - 1] ?? 0)) neg[i] = flow;
  }
  let posSum = 0;
  let negSum = 0;
  for (let i = 1; i < bars.length; i++) {
    posSum += pos[i] ?? 0;
    negSum += neg[i] ?? 0;
    if (i > period) {
      posSum -= pos[i - period] ?? 0;
      negSum -= neg[i - period] ?? 0;
    }
    if (i >= period && posSum + negSum > 0) {
      out[i] = Math.min(100, Math.max(0, (100 * posSum) / (posSum + negSum)));
    }
  }
  return out;
}

/**
 * Aroon (Tushar Chande): how recently the trailing window made
 * its high / low, as a time-based trend-direction gauge —
 * Aroon Up = 100 x (period - bars since the highest high in the
 * last period+1 bars) / period, Down likewise on the lowest
 * low. First value lands at bar `period`. Ties resolve to the
 * most recent extreme. Flat bars read Up == Down == 100 (no
 * side), not NaN.
 */
export function aroon(
  bars: Bar[],
  period = 25,
): { up: Series; down: Series } {
  const up: Series = new Array(bars.length).fill(null);
  const down: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return { up, down };
  for (let i = period; i < bars.length; i++) {
    let hiIdx = i;
    let loIdx = i;
    for (let j = i - 1; j >= i - period; j--) {
      if ((bars[j]?.h ?? -Infinity) > (bars[hiIdx]?.h ?? -Infinity)) hiIdx = j;
      if ((bars[j]?.l ?? Infinity) < (bars[loIdx]?.l ?? Infinity)) loIdx = j;
    }
    up[i] = (100 * (period - (i - hiIdx))) / period;
    down[i] = (100 * (period - (i - loIdx))) / period;
  }
  return { up, down };
}

/**
 * Chaikin Money Flow: close location within each bar's range
 * (money-flow multiplier ((c-l)-(h-c))/(h-l), 0 on flat bars)
 * weighted by volume, summed over the trailing period and
 * divided by the period's volume sum. Bounded [-1, 1]; null
 * until `period` bars exist or when the window volume is 0
 * (FX series carry no volume).
 */
export function chaikinMoneyFlow(bars: Bar[], period = 20): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length < period) return out;
  let mfvSum = 0;
  let volSum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    const range = b.h - b.l;
    const mult = range > 0 ? (b.c - b.l - (b.h - b.c)) / range : 0;
    mfvSum += mult * b.v;
    volSum += b.v;
    if (i >= period) {
      const old = bars[i - period];
      if (old) {
        const oldRange = old.h - old.l;
        const oldMult =
          oldRange > 0 ? (old.c - old.l - (old.h - old.c)) / oldRange : 0;
        mfvSum -= oldMult * old.v;
        volSum -= old.v;
      }
    }
    if (i >= period - 1 && volSum > 0) {
      out[i] = Math.min(1, Math.max(-1, mfvSum / volSum));
    }
  }
  return out;
}

/**
 * Chaikin Oscillator: EMA(fast) - EMA(slow) of the
 * accumulation/distribution line (cumulative money-flow
 * volume: close-location multiplier × volume) — the momentum
 * of money flow, not its level (CMF) nor move-carried volume
 * (Force Index). Each EMA seeds with the SMA of its first
 * period of A/D values; null until the slow seed completes.
 * Zero-volume series (FX) read exactly 0, not null.
 */
export function chaikinOscillator(
  bars: Bar[],
  fastPeriod = 3,
  slowPeriod = 10,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (fastPeriod < 1 || slowPeriod < 1 || bars.length < slowPeriod) return out;
  const ad: number[] = new Array(bars.length).fill(0);
  let cum = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b) {
      const range = b.h - b.l;
      const mult = range > 0 ? (b.c - b.l - (b.h - b.c)) / range : 0;
      cum += mult * b.v;
    }
    ad[i] = cum;
  }
  const emaOf = (period: number): (number | null)[] => {
    const series: (number | null)[] = new Array(bars.length).fill(null);
    let seed = 0;
    for (let i = 0; i < period; i++) seed += ad[i] ?? 0;
    let ema = seed / period;
    series[period - 1] = ema;
    const k = 2 / (period + 1);
    for (let i = period; i < bars.length; i++) {
      ema = (ad[i] ?? 0) * k + ema * (1 - k);
      series[i] = ema;
    }
    return series;
  };
  const fast = emaOf(fastPeriod);
  const slow = emaOf(slowPeriod);
  for (let i = slowPeriod - 1; i < bars.length; i++) {
    const f = fast[i];
    const sl = slow[i];
    if (f != null && sl != null) out[i] = f - sl;
  }
  return out;
}

/**
 * Awesome Oscillator (Williams): SMA(fast) - SMA(slow) of the
 * median price (h+l)/2 — median-price momentum, neither the
 * close-based MACD/TSI smoothing nor any volume flow. Null
 * until `slowPeriod` bars exist.
 */
export function awesomeOscillator(
  bars: Bar[],
  fastPeriod = 5,
  slowPeriod = 34,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (fastPeriod < 1 || slowPeriod < 1 || bars.length < slowPeriod) return out;
  const median: number[] = bars.map((b) => (b.h + b.l) / 2);
  const sma = (period: number): (number | null)[] => {
    const series: (number | null)[] = new Array(bars.length).fill(null);
    let sum = 0;
    for (let i = 0; i < bars.length; i++) {
      sum += median[i] ?? 0;
      if (i >= period) sum -= median[i - period] ?? 0;
      if (i >= period - 1) series[i] = sum / period;
    }
    return series;
  };
  const fast = sma(fastPeriod);
  const slow = sma(slowPeriod);
  for (let i = slowPeriod - 1; i < bars.length; i++) {
    const f = fast[i];
    const sl = slow[i];
    if (f != null && sl != null) out[i] = f - sl;
  }
  return out;
}

/**
 * Vortex Indicator (Botes & Siepman): VI+ = sum of
 * |high - prev low| over `period` bars divided by the period
 * true-range sum, VI- = sum of |low - prev high| over the
 * same denominator — directional arrangement from cross-bar
 * extreme distances, neither Wilder-smoothed directional
 * movement (DMI) nor time since the extreme (Aroon). First
 * value lands at bar `period`; a zero true-range sum (flat
 * zero-range bars) reads null, not NaN.
 */
export function vortexIndicator(
  bars: Bar[],
  period = 14,
): { plus: Series; minus: Series } {
  const plus: Series = new Array(bars.length).fill(null);
  const minus: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return { plus, minus };
  const vmPlus: number[] = new Array(bars.length).fill(0);
  const vmMinus: number[] = new Array(bars.length).fill(0);
  const tr: number[] = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    vmPlus[i] = Math.abs(b.h - prev.l);
    vmMinus[i] = Math.abs(b.l - prev.h);
    tr[i] = Math.max(
      b.h - b.l,
      Math.abs(b.h - prev.c),
      Math.abs(b.l - prev.c),
    );
  }
  let sumPlus = 0;
  let sumMinus = 0;
  let sumTr = 0;
  for (let i = 1; i < bars.length; i++) {
    sumPlus += vmPlus[i] ?? 0;
    sumMinus += vmMinus[i] ?? 0;
    sumTr += tr[i] ?? 0;
    if (i > period) {
      sumPlus -= vmPlus[i - period] ?? 0;
      sumMinus -= vmMinus[i - period] ?? 0;
      sumTr -= tr[i - period] ?? 0;
    }
    if (i >= period && sumTr > 0) {
      plus[i] = sumPlus / sumTr;
      minus[i] = sumMinus / sumTr;
    }
  }
  return { plus, minus };
}

/**
 * On-Balance Volume (Granville) with its EMA signal line:
 * OBV starts at 0 and adds the bar's volume on an up close,
 * subtracts it on a down close, and holds on a flat close —
 * the cumulative signed-volume level, not a bounded flow
 * ratio (CMF) or a smoothed price-change×volume (Force Index
 * / Chaikin Oscillator). The signal EMA seeds with the SMA
 * of the first `emaPeriod` OBV values; null before that.
 * Zero-volume series (FX) keep OBV and signal at exactly 0,
 * so the spread reads 0, not null.
 */
export function onBalanceVolume(
  bars: Bar[],
  emaPeriod = 20,
): { obv: Series; signal: Series } {
  const obv: Series = new Array(bars.length).fill(null);
  const signal: Series = new Array(bars.length).fill(null);
  if (emaPeriod < 1 || bars.length === 0) return { obv, signal };
  let level = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (b && prev) {
      if (b.c > prev.c) level += b.v;
      else if (b.c < prev.c) level -= b.v;
    }
    obv[i] = level;
  }
  if (bars.length < emaPeriod) return { obv, signal };
  let seed = 0;
  for (let i = 0; i < emaPeriod; i++) seed += obv[i] ?? 0;
  let ema = seed / emaPeriod;
  signal[emaPeriod - 1] = ema;
  const k = 2 / (emaPeriod + 1);
  for (let i = emaPeriod; i < bars.length; i++) {
    ema = (obv[i] ?? 0) * k + ema * (1 - k);
    signal[i] = ema;
  }
  return { obv, signal };
}

/**
 * TRIX: 1-bar percent change of the close triple-smoothed
 * with `period`-bar EMAs — the direction of the triple-smoothed
 * level itself, not a two-EMA difference (MACD histogram), a
 * double-smoothed change ratio (TSI), or a median-price SMA
 * difference (Awesome Oscillator). Each EMA seeds with the SMA
 * of its first `period` inputs; null until the third seed and
 * one more bar exist, and where the previous triple-smoothed
 * value is 0. A flat series reads exactly 0, not null.
 */
export function trix(bars: Bar[], period = 15): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length === 0) return out;
  const emaOf = (input: Series): Series => {
    const series: Series = new Array(bars.length).fill(null);
    let seed = 0;
    let seen = 0;
    let ema: number | null = null;
    const k = 2 / (period + 1);
    for (let i = 0; i < bars.length; i++) {
      const v = input[i];
      if (v == null) continue;
      if (ema == null) {
        seed += v;
        seen++;
        if (seen === period) {
          ema = seed / period;
          series[i] = ema;
        }
      } else {
        ema = v * k + ema * (1 - k);
        series[i] = ema;
      }
    }
    return series;
  };
  const closes: Series = bars.map((b) => b.c);
  const triple = emaOf(emaOf(emaOf(closes)));
  for (let i = 1; i < bars.length; i++) {
    const now = triple[i];
    const prev = triple[i - 1];
    if (now != null && prev != null && prev !== 0) {
      out[i] = ((now - prev) / prev) * 100;
    }
  }
  return out;
}

/**
 * Ultimate Oscillator (Williams): buying pressure
 * (close - min(low, prevClose)) over true range
 * (max(high, prevClose) - min(low, prevClose)) summed over
 * 7/14/28 bars, weighted 4:2:1, x100 — three horizons of
 * buying-pressure share at once, not a single-period close
 * change ratio (RSI), a volume-weighted flow (MFI), or the
 * close's position in the high-low range (stochastic). Null
 * until 28 buying-pressure bars exist; a flat stretch (zero
 * true-range sum) reads the neutral 50, not null.
 */
export function ultimateOscillator(
  bars: Bar[],
  shortPeriod = 7,
  midPeriod = 14,
  longPeriod = 28,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (shortPeriod < 1 || midPeriod < 1 || longPeriod < 1) return out;
  const bp: number[] = new Array(bars.length).fill(0);
  const tr: number[] = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    const low = Math.min(b.l, prev.c);
    bp[i] = b.c - low;
    tr[i] = Math.max(b.h, prev.c) - low;
  }
  const avg = (end: number, period: number): number => {
    let bpSum = 0;
    let trSum = 0;
    for (let i = end - period + 1; i <= end; i++) {
      bpSum += bp[i] ?? 0;
      trSum += tr[i] ?? 0;
    }
    return trSum > 0 ? bpSum / trSum : 0.5;
  };
  for (let i = longPeriod; i < bars.length; i++) {
    out[i] =
      (100 *
        (4 * avg(i, shortPeriod) +
          2 * avg(i, midPeriod) +
          avg(i, longPeriod))) /
      7;
  }
  return out;
}

/**
 * Know Sure Thing (Pring): ROC(10/15/20/30) each smoothed
 * with an SMA (10/10/10/15), weighted 1:2:3:4 and summed —
 * four horizons of rate-of-change, each smoothed before the
 * longer ones get more weight, not a triple-EMA level change
 * (TRIX), a double-smoothed change ratio (TSI), a median-
 * price SMA difference (Awesome Oscillator), or buying-
 * pressure share (Ultimate Oscillator). Null until the
 * ROC30 SMA15 completes (bar 44); a flat series reads
 * exactly 0, not null.
 */
export function knowSureThing(bars: Bar[]): Series {
  const out: Series = new Array(bars.length).fill(null);
  const legs: [number, number, number][] = [
    [10, 10, 1],
    [15, 10, 2],
    [20, 10, 3],
    [30, 15, 4],
  ];
  const smoothed: Series[] = legs.map(([rocPeriod, smaPeriod]) => {
    const series: Series = new Array(bars.length).fill(null);
    let sum = 0;
    for (let i = rocPeriod; i < bars.length; i++) {
      const now = bars[i]?.c ?? 0;
      const then = bars[i - rocPeriod]?.c ?? 0;
      const roc = then !== 0 ? (now / then - 1) * 100 : 0;
      sum += roc;
      if (i - rocPeriod >= smaPeriod) {
        const outNow = bars[i - smaPeriod]?.c ?? 0;
        const outThen = bars[i - smaPeriod - rocPeriod]?.c ?? 0;
        sum -= outThen !== 0 ? (outNow / outThen - 1) * 100 : 0;
      }
      if (i - rocPeriod >= smaPeriod - 1) series[i] = sum / smaPeriod;
    }
    return series;
  });
  for (let i = 0; i < bars.length; i++) {
    let total = 0;
    let complete = true;
    for (let leg = 0; leg < legs.length; leg++) {
      const v = smoothed[leg]?.[i];
      if (v == null) {
        complete = false;
        break;
      }
      total += v * (legs[leg]?.[2] ?? 0);
    }
    if (complete) out[i] = total;
  }
  return out;
}

/**
 * Chande Momentum Oscillator: raw up/down balance of the
 * last `period` close changes, 100*(up-down)/(up+down) with
 * no smoothing at all — not Wilder-smoothed RSI, not the
 * double-smoothed change ratio of TSI, not a triple-EMA
 * level change (TRIX), and not a weighted sum of smoothed
 * ROCs (KST). Null until `period` changes exist; a flat
 * stretch (zero denominator) reads exactly 0, not null.
 */
export function chandeMomentumOscillator(
  bars: Bar[],
  period = 14,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return out;
  let up = 0;
  let down = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (b && prev) {
      const d = b.c - prev.c;
      if (d > 0) up += d;
      else down -= d;
    }
    if (i > period) {
      const outBar = bars[i - period];
      const outPrev = bars[i - period - 1];
      if (outBar && outPrev) {
        const d = outBar.c - outPrev.c;
        if (d > 0) up -= d;
        else down += d;
      }
    }
    if (i >= period) {
      const denom = up + down;
      out[i] = denom > 0 ? (100 * (up - down)) / denom : 0;
    }
  }
  return out;
}

/**
 * Relative Vigor Index: bar body (close-open) over bar range
 * (high-low), each 4-bar symmetric-weighted smoothed
 * ((x + 2x[-1] + 2x[-2] + x[-3]) / 6), then the ratio of the
 * last `period` smoothed bodies to smoothed ranges — the
 * vigor of the close versus the open, not a close-change
 * momentum (TSI/TRIX/KST/CMO) and not a close-position gauge
 * (Stochastic/Ultimate Oscillator). Null until `period`
 * smoothed values exist (bar period+2); a flat stretch (zero
 * denominator) reads exactly 0, not null.
 */
export function relativeVigorIndex(bars: Bar[], period = 10): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length < period + 3) return out;
  const smooth = (raw: number[]): Series => {
    const series: Series = new Array(bars.length).fill(null);
    for (let i = 3; i < bars.length; i++) {
      series[i] =
        ((raw[i] ?? 0) +
          2 * (raw[i - 1] ?? 0) +
          2 * (raw[i - 2] ?? 0) +
          (raw[i - 3] ?? 0)) /
        6;
    }
    return series;
  };
  const bodies = smooth(bars.map((b) => b.c - b.o));
  const ranges = smooth(bars.map((b) => b.h - b.l));
  let bodySum = 0;
  let rangeSum = 0;
  for (let i = 3; i < bars.length; i++) {
    bodySum += bodies[i] ?? 0;
    rangeSum += ranges[i] ?? 0;
    if (i - 3 >= period) {
      bodySum -= bodies[i - period] ?? 0;
      rangeSum -= ranges[i - period] ?? 0;
    }
    if (i - 3 >= period - 1) {
      out[i] = rangeSum > 0 ? bodySum / rangeSum : 0;
    }
  }
  return out;
}

/**
 * DeMarker: balance of high expansion (DeMax = max(high -
 * prev high, 0)) against low expansion (DeMin = max(prev low
 * - low, 0)), each SMA-smoothed over `period`, read as
 * DeMaxAvg / (DeMaxAvg + DeMinAvg) — above 0.5 highs are
 * expanding faster than lows, below 0.5 the reverse. It reads
 * neither close change (TSI/TRIX/KST/CMO) nor bar body (RVI)
 * nor volume. Null until `period` DeMax/DeMin values exist
 * (bar `period`); a flat stretch (zero denominator) reads
 * exactly 0.5, not null.
 */
export function deMarker(bars: Bar[], period = 14): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return out;
  let maxSum = 0;
  let minSum = 0;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (b && prev) {
      maxSum += Math.max(b.h - prev.h, 0);
      minSum += Math.max(prev.l - b.l, 0);
    }
    if (i > period) {
      const outBar = bars[i - period];
      const outPrev = bars[i - period - 1];
      if (outBar && outPrev) {
        maxSum -= Math.max(outBar.h - outPrev.h, 0);
        minSum -= Math.max(outPrev.l - outBar.l, 0);
      }
    }
    if (i >= period) {
      const denom = maxSum + minSum;
      out[i] = denom > 0 ? maxSum / denom : 0.5;
    }
  }
  return out;
}

/**
 * Elder Ray combined power: bull power (high - EMA13) plus
 * bear power (low - EMA13), halved and expressed as a percent
 * of the EMA — where the bar's high/low sit against the
 * 13-bar exponential consensus. It reads neither close change
 * (TSI/TRIX/KST/CMO) nor bar body (RVI) nor high/low
 * expansion (DeMarker) nor volume. Null until the EMA seeds
 * (bar period-1, the ema() convention); a flat series reads
 * exactly 0, not null.
 */
export function elderRayPower(bars: Bar[], period = 13): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1) return out;
  const consensus = ema(bars, period);
  for (let i = 0; i < bars.length; i++) {
    const e = consensus[i];
    const b = bars[i];
    if (e == null || !b || e === 0) continue;
    out[i] = (100 * ((b.h - e) + (b.l - e))) / (2 * e);
  }
  return out;
}

/**
 * Schaff Trend Cycle: MACD (EMA23 - EMA50) normalized by a
 * 10-bar stochastic, smoothed with factor 0.5, then normalized
 * by a second 10-bar stochastic and smoothed again — where
 * trend momentum sits in its own recent cycle, 0..100. It
 * reads neither the MACD histogram sign nor close change
 * itself nor bar body nor volume nor high/low expansion nor
 * high/low-versus-consensus. A zero stochastic range reads
 * 50, so a flat series reads exactly 50, not null. Null
 * until the second stochastic completes (bar 67 with the
 * default periods, following the ema() seeding convention).
 */
export function schaffTrendCycle(
  bars: Bar[],
  fastPeriod = 23,
  slowPeriod = 50,
  cyclePeriod = 10,
  smoothing = 0.5,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (
    fastPeriod < 1 ||
    slowPeriod < 1 ||
    cyclePeriod < 1 ||
    smoothing < 0 ||
    smoothing > 1
  ) {
    return out;
  }
  const fast = ema(bars, fastPeriod);
  const slow = ema(bars, slowPeriod);
  const macdLine: Series = bars.map((_, i) => {
    const f = fast[i];
    const s = slow[i];
    return f != null && s != null ? f - s : null;
  });
  const stochasticOf = (values: Series): Series => {
    const stoch: Series = new Array(values.length).fill(null);
    for (let i = cyclePeriod - 1; i < values.length; i++) {
      let lo = Infinity;
      let hi = -Infinity;
      let complete = true;
      for (let j = i - cyclePeriod + 1; j <= i; j++) {
        const v = values[j];
        if (v == null) {
          complete = false;
          break;
        }
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const now = values[i];
      if (!complete || now == null) continue;
      stoch[i] = hi > lo ? (100 * (now - lo)) / (hi - lo) : 50;
    }
    return stoch;
  };
  const smooth = (values: Series): Series => {
    const smoothed: Series = new Array(values.length).fill(null);
    let prev: number | null = null;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v == null) continue;
      prev = prev == null ? v : prev + smoothing * (v - prev);
      smoothed[i] = prev;
    }
    return smoothed;
  };
  const firstSmooth = smooth(stochasticOf(macdLine));
  const secondSmooth = smooth(stochasticOf(firstSmooth));
  for (let i = 0; i < bars.length; i++) out[i] = secondSmooth[i] ?? null;
  return out;
}

/**
 * Detrended Price Oscillator: close minus the SMA20 from
 * 11 bars ago (shift = period/2 + 1), expressed as a percent
 * of that SMA — where price sits in its own cycle once the
 * trend is removed. It reads neither close change itself
 * (TSI/TRIX/KST/CMO) nor bar body (RVI) nor volume nor
 * high/low expansion (DeMarker) nor MACD cycle position
 * (STC). Null until the shifted SMA exists (bar 30 with the
 * default period, following the sma() seeding convention);
 * a flat series reads exactly 0, not null.
 */
export function detrendedPriceOscillator(bars: Bar[], period = 20): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 2) return out;
  const shift = Math.floor(period / 2) + 1;
  const consensus = sma(bars, period);
  for (let i = shift; i < bars.length; i++) {
    const e = consensus[i - shift];
    const b = bars[i];
    if (e == null || !b || e === 0) continue;
    out[i] = (100 * (b.c - e)) / e;
  }
  return out;
}

/**
 * Supertrend (ATR period 10, multiplier 3): volatility bands
 * around the bar midpoint, ratcheted so the active band only
 * tightens until price closes through it and the trend flips.
 * Returns the signed distance from the line as % of close —
 * positive above the line (uptrend side), negative below.
 * ATR is Wilder-smoothed, seeded with the SMA of the first
 * `period` true ranges; null before that. A flat series
 * (ATR 0, line == midpoint) reads the close-vs-midpoint
 * distance, which is 0 when the close sits on the midpoint.
 */
export function supertrend(bars: Bar[], period = 10, multiplier = 3): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return out;
  const tr = (i: number): number => {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) return 0;
    return Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
  };
  let atr = 0;
  for (let i = 1; i <= period; i++) atr += tr(i);
  atr /= period;
  let prevUpper = 0;
  let prevLower = 0;
  let prevClose = 0;
  let uptrend = true;
  for (let i = period; i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    if (i > period) atr = (atr * (period - 1) + tr(i)) / period;
    const mid = (b.h + b.l) / 2;
    const basicUpper = mid + multiplier * atr;
    const basicLower = mid - multiplier * atr;
    const upper =
      i === period || basicUpper < prevUpper || prevClose > prevUpper
        ? basicUpper
        : prevUpper;
    const lower =
      i === period || basicLower > prevLower || prevClose < prevLower
        ? basicLower
        : prevLower;
    if (i === period) uptrend = b.c >= mid;
    else if (uptrend && b.c < lower) uptrend = false;
    else if (!uptrend && b.c > upper) uptrend = true;
    const line = uptrend ? lower : upper;
    out[i] = b.c !== 0 ? (100 * (b.c - line)) / b.c : 0;
    prevUpper = upper;
    prevLower = lower;
    prevClose = b.c;
  }
  return out;
}

/**
 * Stochastic Momentum Index (Blau, 13/25/2): the close's
 * distance from the midpoint of the 13-bar high/low range,
 * double-EMA smoothed (25, then 2), over the same double
 * smoothing of half that range, ×100 — where the close sits
 * inside its recent range, read as momentum rather than as
 * the stochastic's overbought/oversold extremes. It reads
 * neither close change itself (TSI/TRIX/KST/CMO) nor bar
 * body (RVI) nor volume nor detrended cycle position (DPO).
 * Null until both EMA seeds complete (bar 37 with the
 * default periods, following the emaOf seeding convention);
 * a flat series (zero range) reads exactly 0, not null.
 */
export function stochasticMomentumIndex(
  bars: Bar[],
  period = 13,
  smooth1 = 25,
  smooth2 = 2,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || smooth1 < 1 || smooth2 < 1) return out;
  const distance: Series = new Array(bars.length).fill(null);
  const halfRange: Series = new Array(bars.length).fill(null);
  for (let i = period - 1; i < bars.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      const b = bars[j];
      if (!b) continue;
      hi = Math.max(hi, b.h);
      lo = Math.min(lo, b.l);
    }
    const b = bars[i];
    if (!b || !Number.isFinite(hi) || !Number.isFinite(lo)) continue;
    distance[i] = b.c - (hi + lo) / 2;
    halfRange[i] = (hi - lo) / 2;
  }
  const numerator = emaOf(emaOf(distance, smooth1), smooth2);
  const denominator = emaOf(emaOf(halfRange, smooth1), smooth2);
  for (let i = 0; i < bars.length; i++) {
    const num = numerator[i];
    const den = denominator[i];
    if (num == null || den == null) continue;
    out[i] = den > 0 ? (100 * num) / den : 0;
  }
  return out;
}

/**
 * Ease of Movement (Arms, 14): midpoint travel divided by the
 * box ratio (volume/1e8 over range), 14-bar SMA — how easily
 * a unit of volume moved price. It reads neither close change
 * itself (TSI/TRIX/KST/CMO) nor bar body (RVI) nor range
 * position (SMI) nor detrended cycle position (DPO), and
 * unlike Force Index / CMF it divides by volume instead of
 * multiplying. Bars with zero volume or zero range read a
 * raw 0, so volume-less series (FX) read exactly 0 and enter
 * no opposition row. Null until 14 raw values exist (bar 14
 * with the default period).
 */
export function easeOfMovement(bars: Bar[], period = 14): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1) return out;
  const raw: number[] = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    const range = b.h - b.l;
    if (range <= 0 || b.v <= 0) continue;
    const distance = (b.h + b.l) / 2 - (prev.h + prev.l) / 2;
    const box = b.v / 1e8 / range;
    raw[i] = box !== 0 ? distance / box : 0;
  }
  let sum = 0;
  for (let i = 1; i < bars.length; i++) {
    sum += raw[i] ?? 0;
    if (i > period) sum -= raw[i - period] ?? 0;
    if (i >= period) out[i] = sum / period;
  }
  return out;
}

/**
 * Klinger Oscillator (Klinger, 34/55): volume force — volume
 * signed by the typical-price ((H+L+C)/3) trend and weighted
 * by |2·dm/cm − 1|, where dm is the bar range and cm the
 * range accumulated while the trend holds (reset to the last
 * two ranges on a trend flip) — read as EMA34 minus EMA55
 * of that force. It reads neither close change itself
 * (TSI/TRIX/KST/CMO) nor bar body (RVI) nor range position
 * (SMI) nor detrended cycle position (DPO), and unlike
 * Force Index / CMF / Chaikin / OBV it weights volume by
 * typical-price trend and accumulated-range share. A flat
 * bar (cm 0) or a volume-less series (FX) reads a raw 0, so
 * the oscillator reads exactly 0 and enters no opposition
 * row. Null until the EMA55 seed completes (bar 55 with the
 * default periods, following the emaOf seeding convention).
 */
export function klingerOscillator(
  bars: Bar[],
  fastPeriod = 34,
  slowPeriod = 55,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (fastPeriod < 1 || slowPeriod < 1 || bars.length < 2) return out;
  const force: Series = new Array(bars.length).fill(null);
  const first = bars[0];
  if (!first) return out;
  let prevTp = (first.h + first.l + first.c) / 3;
  let prevDm = first.h - first.l;
  let cm = prevDm;
  let trend = 1;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    const tp = (b.h + b.l + b.c) / 3;
    const dm = b.h - b.l;
    const nextTrend = tp > prevTp ? 1 : tp < prevTp ? -1 : trend;
    cm = nextTrend === trend ? cm + dm : prevDm + dm;
    trend = nextTrend;
    force[i] =
      cm > 0 ? b.v * Math.abs((2 * dm) / cm - 1) * trend * 100 : 0;
    prevTp = tp;
    prevDm = dm;
  }
  const fast = emaOf(force, fastPeriod);
  const slow = emaOf(force, slowPeriod);
  for (let i = 0; i < bars.length; i++) {
    const f = fast[i];
    const s = slow[i];
    if (f != null && s != null) out[i] = f - s;
  }
  return out;
}

/**
 * Fisher Transform (Ehlers, 10): where the bar midpoint
 * ((H+L)/2) sits inside its own 10-bar midpoint range,
 * smoothed (0.33) and stretched by the Gaussian transform
 * 0.5·ln((1+v)/(1−v)) so range extremes read as turning
 * points. It reads neither close change itself
 * (TSI/TRIX/KST/CMO) nor bar body (RVI) nor volume nor
 * detrended cycle position (DPO), and unlike SMI (close
 * distance from the range midpoint, double-smoothed) or the
 * stochastic (close position in range) it positions the
 * midpoint series within its own range, nonlinearly. A
 * zero range reads position 0.5, so a flat series reads
 * exactly 0, not null. Null until `period` midpoints exist
 * (bar period-1 with the default period).
 */
export function fisherTransform(bars: Bar[], period = 10): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1) return out;
  const mids = bars.map((b) => (b.h + b.l) / 2);
  let value = 0;
  let fisher = 0;
  for (let i = period - 1; i < bars.length; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      const m = mids[j];
      if (m == null) continue;
      lo = Math.min(lo, m);
      hi = Math.max(hi, m);
    }
    const mid = mids[i];
    if (mid == null || !Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    const pos = hi > lo ? (mid - lo) / (hi - lo) : 0.5;
    value = 0.33 * 2 * (pos - 0.5) + 0.67 * value;
    value = Math.max(-0.999, Math.min(0.999, value));
    fisher = 0.5 * Math.log((1 + value) / (1 - value)) + 0.5 * fisher;
    out[i] = fisher;
  }
  return out;
}

/**
 * WaveTrend WT1 (LazyBear, 10/21): typical price ((H+L+C)/3)
 * deviation from its own EMA10 (esa), normalized by 0.015×
 * the EMA10 of |ap − esa| (d) — a CCI-shaped deviation —
 * then smoothed again by EMA21. It reads neither close
 * change itself (TSI/TRIX/KST/CMO) nor bar body (RVI) nor
 * volume nor detrended cycle position (DPO), and unlike
 * SMI (close distance from the range midpoint,
 * double-smoothed) or the Fisher Transform (midpoint
 * position inside its own range) it normalizes the
 * typical-price deviation from its own average by mean
 * absolute deviation (CCI itself was only measured as an
 * overheat gauge, never as a sign-opposition split). A
 * zero d reads ci 0, so a flat series reads exactly 0, not
 * null. Following the emaOf seeding convention, esa starts
 * at bar 9, d/ci at bar 18, and WT1 at bar 38 with the
 * default periods.
 */
export function waveTrend(
  bars: Bar[],
  channelPeriod = 10,
  averagePeriod = 21,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (channelPeriod < 1 || averagePeriod < 1) return out;
  const ap = bars.map((b) => (b.h + b.l + b.c) / 3);
  const esa = emaOf(ap, channelPeriod);
  const deviation: Series = ap.map((v, i) => {
    const e = esa[i];
    return e == null ? null : Math.abs(v - e);
  });
  const d = emaOf(deviation, channelPeriod);
  const ci: Series = ap.map((v, i) => {
    const e = esa[i];
    const dd = d[i];
    if (e == null || dd == null) return null;
    return dd > 0 ? (v - e) / (0.015 * dd) : 0;
  });
  const wt = emaOf(ci, averagePeriod);
  for (let i = 0; i < bars.length; i++) {
    const v = wt[i];
    if (v != null) out[i] = v;
  }
  return out;
}

/**
 * Force Index (Elder): EMA of (close change × volume) — the
 * volume carried by the actual price move, signed. Seeded with
 * the SMA of the first `period` raw values; null before that.
 * Zero-volume series (FX) read exactly 0, not null.
 */
export function forceIndex(bars: Bar[], period = 13): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (period < 1 || bars.length <= period) return out;
  const raw: number[] = new Array(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (b && prev) raw[i] = (b.c - prev.c) * b.v;
  }
  let seed = 0;
  for (let i = 1; i <= period; i++) seed += raw[i] ?? 0;
  let ema = seed / period;
  out[period] = ema;
  const k = 2 / (period + 1);
  for (let i = period + 1; i < bars.length; i++) {
    ema = (raw[i] ?? 0) * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * True Strength Index: close change double-smoothed (EMA long,
 * then EMA short) over the same double smoothing of |close
 * change|, ×100. Each EMA seeds with the SMA of its first
 * period of inputs; null until both seeds complete. A flat
 * series (zero denominator) reads exactly 0, not null.
 */
export function trueStrengthIndex(
  bars: Bar[],
  longPeriod = 25,
  shortPeriod = 13,
): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (longPeriod < 1 || shortPeriod < 1) return out;
  const firstStart = longPeriod; // Δc index longPeriod completes the seed
  const secondStart = firstStart + shortPeriod - 1;
  if (bars.length <= secondStart) return out;
  const smooth = (abs: boolean): (number | null)[] => {
    const first: (number | null)[] = new Array(bars.length).fill(null);
    let seed = 0;
    for (let i = 1; i <= longPeriod; i++) {
      const b = bars[i];
      const prev = bars[i - 1];
      const d = b && prev ? b.c - prev.c : 0;
      seed += abs ? Math.abs(d) : d;
    }
    let ema = seed / longPeriod;
    first[firstStart] = ema;
    const k1 = 2 / (longPeriod + 1);
    for (let i = firstStart + 1; i < bars.length; i++) {
      const b = bars[i];
      const prev = bars[i - 1];
      const d = b && prev ? b.c - prev.c : 0;
      ema = (abs ? Math.abs(d) : d) * k1 + ema * (1 - k1);
      first[i] = ema;
    }
    const second: (number | null)[] = new Array(bars.length).fill(null);
    let seed2 = 0;
    for (let i = firstStart; i <= secondStart; i++) seed2 += first[i] ?? 0;
    let ema2 = seed2 / shortPeriod;
    second[secondStart] = ema2;
    const k2 = 2 / (shortPeriod + 1);
    for (let i = secondStart + 1; i < bars.length; i++) {
      ema2 = (first[i] ?? 0) * k2 + ema2 * (1 - k2);
      second[i] = ema2;
    }
    return second;
  };
  const num = smooth(false);
  const den = smooth(true);
  for (let i = secondStart; i < bars.length; i++) {
    const d = den[i] ?? 0;
    out[i] = d > 0 ? (100 * (num[i] ?? 0)) / d : 0;
  }
  return out;
}

/**
 * Parabolic SAR (Wilder): acceleration 0.02 stepping to a 0.2
 * cap, clamped so it never enters the prior two bars' range.
 * A flip bar's SAR is the prior trend's extreme point. Flat
 * bars read SAR == price (no side), not NaN.
 */
export function parabolicSar(bars: Bar[], step = 0.02, maxAf = 0.2): Series {
  const out: Series = new Array(bars.length).fill(null);
  if (bars.length < 2) return out;
  const first = bars[0];
  const second = bars[1];
  if (!first || !second) return out;
  let isLong = second.c >= first.c;
  let sar = isLong ? first.l : first.h;
  let ep = isLong ? first.h : first.l;
  let af = step;
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    sar = sar + af * (ep - sar);
    if (isLong) {
      sar = Math.min(sar, prev.l, bars[i - 2]?.l ?? prev.l);
      if (b.l < sar) {
        isLong = false;
        sar = ep;
        ep = b.l;
        af = step;
      } else if (b.h > ep) {
        ep = b.h;
        af = Math.min(maxAf, af + step);
      }
    } else {
      sar = Math.max(sar, prev.h, bars[i - 2]?.h ?? prev.h);
      if (b.h > sar) {
        isLong = true;
        sar = ep;
        ep = b.h;
        af = step;
      } else if (b.l < ep) {
        ep = b.l;
        af = Math.min(maxAf, af + step);
      }
    }
    out[i] = sar;
  }
  return out;
}

/**
 * Ichimoku cloud (senkou spans): span A is the tenkan(9)/
 * kijun(26) midpoint average, span B the 52-bar midpoint,
 * both plotted 26 bars ahead, so the cloud at bar i is the
 * pair computed at bar i-26. Top/bottom are the max/min of
 * the two spans; null until 52+26 bars exist.
 */
export function ichimokuCloud(bars: Bar[]): { top: Series; bottom: Series } {
  const top: Series = new Array(bars.length).fill(null);
  const bottom: Series = new Array(bars.length).fill(null);
  const midpoint = (end: number, period: number): number | null => {
    if (end - period + 1 < 0) return null;
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = end - period + 1; j <= end; j++) {
      const b = bars[j];
      if (!b) return null;
      if (b.h > hi) hi = b.h;
      if (b.l < lo) lo = b.l;
    }
    return (hi + lo) / 2;
  };
  for (let i = 26; i < bars.length; i++) {
    const at = i - 26;
    const tenkan = midpoint(at, 9);
    const kijun = midpoint(at, 26);
    const spanB = midpoint(at, 52);
    if (tenkan == null || kijun == null || spanB == null) continue;
    const spanA = (tenkan + kijun) / 2;
    top[i] = Math.max(spanA, spanB);
    bottom[i] = Math.min(spanA, spanB);
  }
  return { top, bottom };
}

export function atrPct(bars: Bar[], period = 14): number {
  if (bars.length < period + 1) return 1;
  const samples: number[] = [];
  for (let i = Math.max(1, bars.length - 250); i < bars.length; i++) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev) continue;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
    if (b.c > 0) samples.push((tr / b.c) * 100);
  }
  if (!samples.length) return 1;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)] ?? 1;
}

/**
 * Median true-range % sampled across the WHOLE series. Long-history wave
 * chaining must not inherit only the latest volatility regime (a wild
 * recent year would erase decades of smaller grand-degree pivots).
 */
export function atrPctAll(bars: Bar[]): number {
  if (bars.length < 20) return atrPct(bars);
  const step = Math.max(1, Math.floor(bars.length / 600));
  const samples: number[] = [];
  for (let i = 1; i < bars.length; i += step) {
    const b = bars[i];
    const prev = bars[i - 1];
    if (!b || !prev || b.c <= 0) continue;
    const tr = Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
    samples.push((tr / b.c) * 100);
  }
  if (!samples.length) return 1;
  samples.sort((a, b) => a - b);
  return samples[Math.floor(samples.length / 2)] ?? 1;
}

// ---------------------------------------------------------------- Elliott --
//
// Measurement is in LOG price space throughout: wave lengths, retracement
// and extension ratios, diagonal slopes and composed-degree ratios are
// all log differences, so moves are compared by ratio, not by absolute
// price distance. (Linear measurement called SOL's composed wave-2
// retracement 60.5%; log measurement says 16.5%.)
//
// Hard rules reject a count outright: wave 2 never retraces 100%+, wave 3
// is never the shortest, and wave 4 never overlaps wave 1 territory
// UNLESS the structure verifies as a diagonal triangle — converging
// trendlines, contracting waves, EVERY formed leg's subdivision verified
// (3-3-3-3-3 ending / 5-3-5-3-5 leading; "cannot verify" rejects), and
// a legal diagonal position (wave 1/5/A/C of the parent degree). Each
// leg's internal subdivision is recursively validated two levels deep:
// a motive leg must contain a hard-rule-valid 5-wave (or 9 with one
// extension, or a verified diagonal), a corrective leg a valid 3-wave,
// and the winning reading's own sub-legs must match their expected
// structure — a clean opposite sub-leg marks the leg contradicted.
// Correction form (zigzag/flat/triangle/complex) reconciles the B-wave
// retracement ratio with A/C subdivision (5-3-5 vs 3-3-5 vs 3-3-3);
// ratio alone never labels the form. Candidate ranking treats recency
// as a consistency filter scaled by rule fit, not a quality bonus, and
// alternates must be genuinely different interpretations. Smaller
// degrees nest inside the
// parent leg with structure-kind constraints (corrective parent legs
// subdivide as A-B-C / triangle / W-X-Y, not as impulses) plus origin
// and price-range containment. Past cycles are complete impulses only
// (1~5, +A~C, or +triangle A~E) and compose into higher degrees whose
// legs must be valid alternating segment patterns; composed scores
// include constituent cycle scores and connector-gap penalties.
//
// The displayed score is a RULE-FIT score, not a probability: recency
// and magnitude bonuses used only to rank candidates are reported
// separately. Runner-up alternate counts are returned alongside the
// primary so the estimate never reads as the only possible count.

export interface Pivot {
  idx: number;
  price: number;
  kind: "H" | "L";
  provisional: boolean;
}

export function zigzag(bars: Bar[], thresholdPct: number): Pivot[] {
  if (bars.length < 3) return [];
  // Log-symmetric threshold: a reversal must move by the same log amount
  // in either direction (multiply/divide by 1+thr), matching the log-space
  // measurement used everywhere else. (1-thr) would demand a larger log
  // move down than up.
  const f = 1 + thresholdPct / 100;
  const pivots: Pivot[] = [];
  let trend = 0; // 1 up (tracking high), -1 down (tracking low)
  // Seed from the first bar's high/low, not its close: seeding from the
  // close loses the first bar's extreme and invents a spurious first
  // pivot one bar later (which then pollutes subdivision leg counts).
  let extIdx = 0;
  let extPrice = bars[0]?.h ?? 0;
  let anchorIdx = 0;
  let anchorPrice = bars[0]?.l ?? 0;

  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    if (!b) continue;
    if (trend === 0) {
      if (b.h > extPrice) {
        extPrice = b.h;
        extIdx = i;
      }
      if (b.l < anchorPrice) {
        anchorPrice = b.l;
        anchorIdx = i;
      }
      if (extPrice >= anchorPrice * f && extIdx > anchorIdx) {
        pivots.push({ idx: anchorIdx, price: anchorPrice, kind: "L", provisional: false });
        trend = 1;
      } else if (anchorPrice <= extPrice / f && anchorIdx > extIdx) {
        pivots.push({ idx: extIdx, price: extPrice, kind: "H", provisional: false });
        trend = -1;
        extPrice = anchorPrice;
        extIdx = anchorIdx;
      } else if (extIdx === anchorIdx && extIdx < i) {
        // Both extremes sit in the same wide bar (IPO bar, or a
        // subdivision slice starting on the leg's extreme bar): their
        // order is unknowable, and the range test above can never fire
        // again, which used to collapse the whole series to one pivot.
        // Confirm whichever extreme price has since reversed from by
        // the threshold (larger log reversal wins), using only the
        // bars after the wide bar.
        const revFromHigh = b.l <= extPrice / f ? Math.log(extPrice / b.l) : 0;
        const revFromLow = b.h >= anchorPrice * f ? Math.log(b.h / anchorPrice) : 0;
        if (revFromHigh > 0 && revFromHigh >= revFromLow) {
          pivots.push({ idx: extIdx, price: extPrice, kind: "H", provisional: false });
          trend = -1;
          extPrice = b.l;
          extIdx = i;
        } else if (revFromLow > 0) {
          pivots.push({ idx: anchorIdx, price: anchorPrice, kind: "L", provisional: false });
          trend = 1;
          extPrice = b.h;
          extIdx = i;
        }
      }
    } else if (trend === 1) {
      if (b.h >= extPrice) {
        extPrice = b.h;
        extIdx = i;
      } else if (b.l <= extPrice / f) {
        pivots.push({ idx: extIdx, price: extPrice, kind: "H", provisional: false });
        trend = -1;
        extPrice = b.l;
        extIdx = i;
      }
    } else {
      if (b.l <= extPrice) {
        extPrice = b.l;
        extIdx = i;
      } else if (b.h >= extPrice * f) {
        pivots.push({ idx: extIdx, price: extPrice, kind: "L", provisional: false });
        trend = 1;
        extPrice = b.h;
        extIdx = i;
      }
    }
  }
  const last = pivots[pivots.length - 1];
  if (!last || extIdx !== last.idx) {
    pivots.push({
      idx: extIdx,
      price: extPrice,
      kind: trend === -1 ? "L" : "H",
      provisional: true,
    });
  } else {
    last.provisional = true;
  }
  return pivots;
}

/** Fractional bar index of a timestamp in `bars` (extrapolated at the
 *  ends), so the unified reference count's pivots land on the right
 *  candle on every timeframe. */
export function idxAtTimeInBars(bars: Bar[], t: number): number {
  if (!bars.length) return 0;
  const first = bars[0];
  const last = bars[bars.length - 1];
  if (!first || !last) return 0;
  const interval =
    bars.length > 1
      ? Math.max(60, (last.t - first.t) / (bars.length - 1))
      : 86_400;
  if (t <= first.t) return (t - first.t) / interval;
  if (t >= last.t) return bars.length - 1 + (t - last.t) / interval;
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((bars[mid]?.t ?? 0) < t) lo = mid + 1;
    else hi = mid;
  }
  const after = bars[lo];
  const before = bars[lo - 1];
  if (!before || !after || after.t === before.t) return lo;
  return lo - 1 + (t - before.t) / (after.t - before.t);
}

/** Whether point i of a wave sequence is a swing high (vs swing low),
 *  from its neighbours' prices. */
export function wavePointIsHigh(
  points: { price: number }[],
  i: number,
): boolean {
  const p = points[i];
  if (!p) return true;
  const prev = points[i - 1];
  const next = points[i + 1];
  return (
    (prev == null || p.price >= prev.price) &&
    (next == null || p.price >= next.price)
  );
}

/**
 * Snap a wave point from another timeframe onto the chart's own
 * candles. A pivot's timestamp is its source bar's START (e.g. the
 * Monday of the week whose high printed on Thursday), so mapping by
 * timestamp alone put the dot on the week's first candle at the
 * week's extreme price — floating in air, detached from any candle.
 * Instead, search the displayed bars overlapping the source bar's
 * span [t, next source bar) and pick the actual extreme candle:
 * highest high for a high pivot, lowest low for a low pivot. The
 * returned price is that candle's own high/low, so the dot lands
 * exactly on its tip on finer or equal timeframes.
 *
 * On a COARSER chart (weekly count on monthly bars, daily
 * subdivision on weekly bars) that rule collapses every pivot
 * inside one displayed candle onto the same x at that candle's
 * extreme — measured live 2026-12-18, BTC's weekly A-B-C all sat
 * on the November monthly candle with B drawn at the month high
 * (61,420) instead of its true pivot (51,023), so the wave read
 * as a broken vertical zigzag. There the pivot keeps its true
 * price and takes the fractional time position inside the
 * displayed candle, preserving pivot order along the leg.
 * Points outside the displayed range keep the fractional timestamp
 * position (they are off-screen anyway).
 */
export function snapWavePoint(
  bars: Bar[],
  sourceBars: Bar[] | undefined,
  t: number,
  price: number,
  isHigh: boolean,
): { idx: number; price: number } {
  if (!bars.length || t <= 0) return { idx: idxAtTimeInBars(bars, t), price };
  // Source bar span end: next source bar's start, else a nominal span
  // from the source series' median spacing (last/forming bar).
  let end = t + 7 * 86_400;
  if (sourceBars?.length) {
    let lo = 0;
    let hi = sourceBars.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const mt = sourceBars[mid]?.t ?? 0;
      if (mt === t) {
        found = mid;
        break;
      }
      if (mt < t) lo = mid + 1;
      else hi = mid - 1;
    }
    if (found >= 0) {
      const next = sourceBars[found + 1];
      const prev = sourceBars[found - 1];
      end = next ? next.t : t + (prev ? t - prev.t : 7 * 86_400);
    }
  }
  // Displayed bars overlapping [t, end): bar i spans [bars[i].t,
  // bars[i+1].t). Binary-search the first bar starting at/after t,
  // then walk back one (it may start before t and contain it).
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((bars[mid]?.t ?? 0) < t) lo = mid + 1;
    else hi = mid;
  }
  let best = -1;
  let bestPrice = isHigh ? -Infinity : Infinity;
  for (let i = Math.max(0, lo - 1); i < bars.length; i++) {
    const b = bars[i];
    if (!b || b.t >= end) break;
    const barEnd = bars[i + 1]?.t ?? Infinity;
    if (barEnd <= t) continue;
    const v = isHigh ? b.h : b.l;
    if (isHigh ? v > bestPrice : v < bestPrice) {
      bestPrice = v;
      best = i;
    }
  }
  if (best < 0) return { idx: idxAtTimeInBars(bars, t), price };
  // Coarser displayed bars than the source span: fractional time
  // position + true pivot price (see header). Spacing is the mean
  // bar interval, which also absorbs weekend/holiday gaps on
  // daily series (mean ~1.4d, still far below a weekly span).
  const sourceSpan = Math.max(1, end - t);
  const spacing =
    bars.length > 1
      ? ((bars[bars.length - 1]?.t ?? t) - (bars[0]?.t ?? t)) /
        (bars.length - 1)
      : sourceSpan;
  if (spacing > sourceSpan * 1.5) {
    return { idx: idxAtTimeInBars(bars, t), price };
  }
  return { idx: best, price: bestPrice };
}

export type Sensitivity = "coarse" | "normal" | "fine";

export interface ElliottRule {
  label: string;
  status: "pass" | "warn" | "fail" | "na";
  detail: string;
  group: "hard" | "guide";
}

/** Internal subdivision of one leg, recursively validated on finer ZigZags. */
export interface SubdivisionInfo {
  label: string;
  /** "5파동" motive, "3파동" corrective, "3·5파동" for A/C. */
  expected: string;
  /** Legs found inside, or null when the leg is too short/small to tell. */
  legs: number | null;
  status: "pass" | "warn" | "fail" | "na";
  detail: string;
  /** Diagonal reading of this leg: verified ending/leading, or
   *  geometry-only ("geometry", sub-legs unresolved). Diagonals are
   *  position-bound (leading in 1/A, ending in 5/C), so the verdict
   *  and flags need the kind, not just the detail string. */
  diagonal?: "ending" | "leading" | "geometry" | null;
  /** Expanding (diverging-boundary) diagonal rather than contracting. */
  diagonalExpanding?: boolean;
  /** Actual internal form when it can be classified from the leg's
   *  own subdivision: zigzag/flat/triangle/complex for corrective
   *  legs, impulse/diagonal for motive legs. Alternation and the
   *  wave-2 triangle prohibition use this, not a depth proxy. */
  formKind?:
    | "zigzag"
    | "flat"
    | "triangle"
    | "complex"
    | "impulse"
    | "diagonal"
    | null;
  formLabel?: string | null;
}

/** Whether this count was forced to nest inside a parent degree's leg. */
export interface NestedInfo {
  parentLabel: string;
  legLabel: string;
  /** true: origin+direction+structure constrained inside the parent leg.
   *  false: no rule-satisfying nested count existed; shown standalone. */
  nested: boolean;
  /** Structure the child was counted as, e.g. "조정 A-B-C". */
  structure: string;
  /** "agreeing": not nested inside the parent leg, but the free count
   *  is the SAME impulse+correction structure as the parent at a
   *  finer resolution (shared pivot prices) — degree agreement, not
   *  the conflict "standalone" warns about. */
  state?: "nested" | "standalone" | "parent-complete" | "agreeing";
}

/** Runner-up count shown next to the primary (Elliott practice). */
export interface AlternateCount {
  direction: 1 | -1;
  /** Next-wave direction bias of this alternate (+1 up / -1 down /
   *  0 none), by the same label rules wavePhase applies to the
   *  primary. Used by the walk-forward next-wave direction test. */
  bias: 1 | 0 | -1;
  currentWave: string;
  score: number;
  /** Ranking value (rule + recency + magnitude + completeness). An
   *  alternate can beat the primary on rule fit yet rank below it
   *  because it is stale or tiny — without this the panel reads as
   *  "the worse count was chosen" with no explanation. */
  total: number;
  parts: ElliottResult["scoreParts"];
  staleBars: number;
  unexplainedMovePct: number;
  points: { label: string; t: number; price: number }[];
  originT: number;
  originPrice: number;
  invalidation: {
    price: number;
    label: string;
    kind: "invalidation" | "form";
    /** Direction price crosses the line to violate it. */
    breakDir: 1 | -1;
  } | null;
  /** Nearest Fibonacci target, computed with the same target
   *  formulas as the primary count so the walk-forward decomposition
   *  can score the alternate exactly like the primary (대안 카운트
   *  대조). Null when no unreached target exists. */
  target: { price: number; dir: 1 | -1 } | null;
}

export interface ElliottResult {
  /** "impulse" = 1~5(+A~E) count; "corrective" = A-B-C/triangle/W-X-Y
   *  subdividing a corrective parent leg. For corrective counts,
   *  `direction` is the PARENT impulse direction. */
  kind: "impulse" | "corrective";
  direction: 1 | -1;
  /** Labeled pivots: 0,1,2,3,4,5,A,B,C,D,E or 0,A,B,C(,D,E) / 0,W,X,Y.
   *  `price` is the true pivot price on the count's own timeframe.
   *  `dispPrice` is set only when the count is drawn on a different
   *  timeframe's bars: the displayed candle's own extreme (its high
   *  for a high pivot, its low for a low pivot), so the dot sits
   *  exactly on that candle's tip instead of floating at the source
   *  timeframe's extreme over the source bar's first candle. */
  points: {
    label: string;
    idx: number;
    t: number;
    price: number;
    provisional: boolean;
    dispPrice?: number;
  }[];
  currentWave: string;
  currentDetail: string;
  /** Rule-fit score 5..95. NOT a probability. */
  score: number;
  /** Ranking bonuses kept out of the rule-fit score, shown separately.
   *  `total` is the candidate ranking value (rule + effective recency
   *  + magnitude + completeness - weak-fit cliff). */
  scoreParts: {
    rule: number;
    /** Rule fit's contribution to the ranking total (rule x weight). */
    ruleRank: number;
    recency: number;
    magnitude: number;
    completeness: number;
    weakCliff: number;
    resolution: number;
    /** Pivot-merging penalty (merged candidates only). */
    merge: number;
    /** Internal-subdivision verification term (+8 all legs pass,
     *  -8 nothing checkable or all checked legs fail). */
    subdivision: number;
    total: number;
  };
  alternates: AlternateCount[];
  rules: ElliottRule[];
  flags: string[];
  correction: { type: string; detail: string } | null;
  fib: { label: string; value: string }[];
  /** Fibonacci target/retracement levels not yet reached. `dir` is the
   *  direction price travels to reach the level (+1 up, -1 down). */
  targets: { price: number; label: string; dir?: 1 | -1 }[];
  invalidation: {
    price: number;
    label: string;
    violated: boolean;
    /** "form" = morphology-confirmation line, not a true invalidation. */
    kind: "invalidation" | "form";
    /** Direction price crosses the line to violate it (+1 up, -1 down).
     *  Approaching/violating a line above price is bullish, below is
     *  bearish — the sign must not blindly follow the impulse direction. */
    breakDir: 1 | -1;
  } | null;
  thresholdPct: number;
  /** Wave 4 overlaps wave 1 and the structure verified as a diagonal. */
  diagonal: boolean;
  /** "종결 대각삼각형" (3-3-3-3-3) / "선행 대각삼각형" (5-3-5-3-5) / null. */
  diagonalType: string | null;
  subdivisions: SubdivisionInfo[];
  /** Internal support verdict: no contradicted leg and passes
   *  outnumber unresolved legs at >=60% coverage. This is NOT the
   *  displayed "세분 검증" badge — that is subdivisionGrade ===
   *  "verified" (every completed leg checked and passing). */
  subdivisionVerified: boolean;
  /** Display grade. "verified" only when at least two completed legs
   *  exist and EVERY completed leg was checked and passed; anything
   *  less is "partial" (some passes, no dominant contradiction),
   *  "unverified", or "unknown" (nothing checkable). */
  subdivisionGrade: "verified" | "partial" | "unverified" | "unknown";
  subdivisionPass: number;
  subdivisionWarn: number;
  subdivisionFail: number;
  /** Share of checkable completed legs that passed subdivision
   *  (0 when none were checkable). Grades the discount instead of a
   *  binary all-or-nothing verdict. */
  subdivisionPassRatio: number;
  /** Completed legs whose subdivision could actually be checked. When
   *  0, the pass ratio is meaningless and the UI must say 확인 불가,
   *  not 통과율 0% (which reads as "everything failed"). */
  subdivisionChecked: number;
  /** Completed legs the coverage ratio is measured over. */
  subdivisionCompleted: number;
  /** Checked / completed legs. A count whose impulse legs are all
   *  unverifiable (recount of one leg's sub-pivots) must not read as
   *  verified on the strength of its correction legs alone. */
  subdivisionCoverage: number;
  nested: NestedInfo | null;
  /** Last pivot is still forming; labels can repaint as price moves. */
  provisionalLast: boolean;
  /** Bars since the last pivot. A completed count whose last pivot is
   *  far behind current price describes the PREVIOUS structure, not
   *  the current position, however well it fits the rules. */
  staleBars: number;
  /** Log move (%) from the last pivot price to the current close —
   *  price action this count does not explain. Large values decay the
   *  count's ranking, its trade-signal weight, and its alignment bias. */
  unexplainedMovePct: number;
}

const LABELS = ["0", "1", "2", "3", "4", "5", "A", "B", "C", "D", "E"];
const FIB_RETRACE = [0.236, 0.382, 0.5, 0.618, 0.786];
const FIB_EXT = [0.618, 1, 1.618, 2.618];

const lp = (p: number) => Math.log(Math.max(p, 1e-12));

function fibCloseness(ratio: number, levels: number[]): number {
  let best = Infinity;
  for (const lv of levels) best = Math.min(best, Math.abs(ratio - lv));
  return Math.max(0, 1 - best / 0.18);
}

function pct(x: number): string {
  return `${(x * 100).toFixed(1)}%`;
}

function thresholdFor(bars: Bar[], sensitivity: Sensitivity, wholeSeries = false): number {
  const atr = wholeSeries ? atrPctAll(bars) : atrPct(bars);
  // Sensitivity scales the CAPPED base. Applying the factor before the
  // cap made the control dead exactly where it matters: with median ATR
  // above ~6% (most monthly/volatile series) coarse, normal and fine
  // all saturated at the 14% cap and scanned identically (measured:
  // sensitivity changed nothing in 23/52 symbol-timeframes). Below the
  // cap this is identical to the old atr*factor values.
  const base = Math.min(wholeSeries ? 12 : 14, Math.max(0.7, atr * 2.2));
  const factor = sensitivity === "coarse" ? 3.4 / 2.2 : sensitivity === "fine" ? 1.35 / 2.2 : 1;
  return base * factor;
}

/**
 * Hard cap on the effective ZigZag threshold for a timeframe, inferred
 * from the median bar interval. A daily count that only exists at a
 * 45% reversal threshold is a monthly-degree structure drawn on the
 * daily chart: it duplicates the parent degree, its origin sits years
 * before the parent leg (so nesting silently fails and a standalone
 * count is shown), and a 13% move since its last pivot still reads as
 * "not stale" against a 45% threshold. Measured before this cap:
 * winning thresholds of 26-60% in 11/52 symbol-timeframes.
 */
function thresholdCapPct(bars: Bar[]): number {
  if (bars.length < 10) return 36;
  const diffs: number[] = [];
  for (let i = Math.max(1, bars.length - 60); i < bars.length; i++) {
    const d = (bars[i]?.t ?? 0) - (bars[i - 1]?.t ?? 0);
    if (d > 0) diffs.push(d);
  }
  if (!diffs.length) return 36;
  diffs.sort((a, b) => a - b);
  const median = diffs[Math.floor(diffs.length / 2)] ?? 0;
  if (median <= 2 * 86400) return 16; // intraday / daily
  if (median <= 10 * 86400) return 24; // weekly
  return 36; // monthly
}

interface Resolution {
  mult: number;
  thresholdPct: number;
}

/**
 * The scan resolutions around the sensitivity base, capped per
 * timeframe and deduped: once the cap binds, coarser multipliers would
 * rescan the identical pivot set (wasted work on a phone, and the same
 * candidate re-entering under a coarser label). The grid steps ~1.24x
 * (was 1.32x over eight points): a count is visible only in the
 * threshold window between its largest internal retracement and its
 * smallest leg, and a textbook triangle's window (E leg ~5.7% vs
 * internal reversals ~5.0%) is narrower than the old step, so the
 * whole A-B-C-D-E count never entered the scan and a sub-impulse
 * recount inside the triangle won by default.
 */
function resolutionsFor(bars: Bar[], baseThreshold: number): Resolution[] {
  const cap = thresholdCapPct(bars);
  const out: Resolution[] = [];
  // The 5.9x point: an expanding triangle / triple combination is
  // only visible above its largest internal retracement, which can
  // sit beyond 4.8x base (synthetic expanding triangle window
  // 13-16% vs grid top 12.7%) — the whole count never entered the
  // scan and a sub-impulse recount inside it won. The coarse
  // resolution penalty (~12 ranking points) keeps it from
  // outranking the timeframe's own degree by construction.
  for (const mult of [0.55, 0.68, 0.85, 1.05, 1.3, 1.62, 2.0, 2.5, 3.1, 3.85, 4.8, 5.9]) {
    const thresholdPct = Math.min(baseThreshold * mult, cap);
    const prev = out[out.length - 1];
    if (prev && Math.abs(prev.thresholdPct - thresholdPct) < 1e-9) continue;
    out.push({ mult, thresholdPct });
  }
  return out;
}

/**
 * Ranking penalty for counts found only at coarse resolutions. The
 * multi-resolution scan exists so a count hidden by one extra internal
 * pivot is still visible, but without a penalty the grand-degree
 * reading (few pivots, huge legs, subdivision mostly uncheckable or
 * dodged) systematically outranks the timeframe's own degree and then
 * breaks nesting for every smaller degree. A coarse count must now
 * beat the finer reading by a real margin, not by construction.
 */
function resolutionPenalty(mult: number): number {
  return mult <= 1.05 ? 0 : 3.5 * Math.log2(mult / 1.05);
}

/**
 * Pivot-merging candidate generation. Consecutive-pivot slices at any
 * single ZigZag threshold cannot show a count whose smallest leg (an
 * X bounce, a triangle E leg) is smaller than the internal
 * retracements inside its motive legs: a threshold fine enough to
 * reveal the X leg also splits every motive leg into sub-pivots, and
 * a threshold coarse enough to keep the motive legs whole erases the
 * X leg — the whole structure is then recounted as a smaller one
 * (measured synthetic: impulse with ~14% internal retracements +
 * W-X-Y-X-Z with 3% X bounces read as a fresh down-impulse inside
 * the correction). Merging fixes this by letting one candidate leg
 * span 3 or 5 fine pivots (a 3-wave corrective or 5-wave motive
 * subdivision) while neighbouring legs stay single fine legs.
 *
 * A merged leg is only allowed when its skipped internal pivots stay
 * inside the leg's price range (40% of the leg as tolerance for a
 * truncated sub-5 or an expanded-flat sub-B overshoot): an internal
 * extreme far beyond the endpoint means the endpoint is not the leg
 * extreme at all. Leg signs must alternate in dir-normalized space
 * (legs 1,3,5,B,D up; 2,4,A,C,E down — corrective child counts
 * share the same alternation in legDir space), every leg's net move
 * must clear the fine threshold, and the caller's hard-rule prune
 * cuts branches scoreCandidate/scoreCorrective would reject anyway.
 * Only sequences with at least one merge are yielded; unmerged
 * sequences are the consecutive scan's job.
 */
interface MergedSeq {
  pivots: Pivot[];
  merges: number;
  /** Fine-pivot index of the last pivot (live-pivot detection). */
  endFine: number;
}

/** A merged leg claims its skipped pivots are a subdivision, so they
 *  must actually form one: a 3-subleg leg a corrective (or partial
 *  motive) A-B-C proportion, a 5-subleg leg a motive/diagonal impulse
 *  or a complex correction (triangle / triple / expanding). Random
 *  merges whose internal extremes wander are cut here instead of
 *  being scored — this is also what keeps the search tractable. */
function mergedLegStructureOk(
  pivots: Pivot[],
  fromFine: number,
  toFine: number,
  legDirSign: 1 | -1,
): boolean {
  const pts: number[] = [];
  for (let k = fromFine; k <= toFine; k++) {
    const p = pivots[k];
    if (!p) return false;
    pts.push(p.price);
  }
  const r = pts.map((p) => legDirSign * lp(p));
  if (pts.length === 4) {
    const a = (r[1] ?? 0) - (r[0] ?? 0);
    const b = (r[1] ?? 0) - (r[2] ?? 0);
    const c = (r[3] ?? 0) - (r[2] ?? 0);
    if (a <= 0 || b <= 0 || c <= 0) return false;
    const bRet = b / a;
    return bRet >= 0.05 && bRet <= 1.6 && c >= a * 0.25;
  }
  if (pts.length !== 6) return false;
  if (motivePointsOk(pts, legDirSign)) return true;
  const coords = pts.map((price, i) => ({
    idx: pivots[fromFine + i]?.idx ?? 0,
    price,
  }));
  if (diagonalGeometryOk(pts, coords, legDirSign)) return true;
  // Complex correction inside the leg, in leg-direction space
  // (A/W ends high, B/X low, C/Y high, D/X low, E/Z high).
  const l1 = (r[1] ?? 0) - (r[0] ?? 0);
  const l2 = (r[1] ?? 0) - (r[2] ?? 0);
  const l3 = (r[3] ?? 0) - (r[2] ?? 0);
  const l4 = (r[3] ?? 0) - (r[4] ?? 0);
  const l5 = (r[5] ?? 0) - (r[4] ?? 0);
  if (l1 <= 0 || l2 <= 0 || l3 <= 0 || l4 <= 0 || l5 <= 0) return false;
  const contracting =
    l2 < l1 * 1.15 &&
    l3 < l2 * 1.15 &&
    l4 < l3 * 1.15 &&
    l5 < l4 * 1.15 &&
    (r[3] ?? 0) < (r[1] ?? 0) &&
    (r[4] ?? 0) > (r[2] ?? 0);
  const running =
    (r[2] ?? 0) < (r[0] ?? 0) && l3 < l2 && l4 < l3 && l5 < l4;
  const expanding =
    l2 > l1 &&
    l3 > l2 &&
    l4 > l3 &&
    l5 > l4 &&
    l2 <= l1 * 1.9 &&
    l3 <= l2 * 1.9 &&
    l4 <= l3 * 1.9 &&
    l5 <= l4 * 1.9 &&
    (r[2] ?? 0) < (r[0] ?? 0) &&
    (r[3] ?? 0) > (r[1] ?? 0) &&
    (r[4] ?? 0) < (r[2] ?? 0) &&
    (r[5] ?? 0) > (r[3] ?? 0);
  const x1Ret = l2 / l1;
  const x2Ret = l4 / l3;
  const triple =
    x1Ret >= 0.1 &&
    x1Ret <= 0.9 &&
    x2Ret >= 0.1 &&
    x2Ret <= 0.9 &&
    ((r[3] ?? 0) > (r[1] ?? 0) || l3 >= l1 * 0.618) &&
    ((r[5] ?? 0) > (r[3] ?? 0) || l5 >= l3 * 0.618);
  return contracting || running || expanding || triple;
}

function mergedSequences(
  pivots: Pivot[],
  opts: {
    minLen: number;
    maxLen: number;
    /** Fixed first-leg direction (corrective child / nested impulse);
     *  null lets the first leg define the direction. */
    fixedDir: 1 | -1 | null;
    thresholdPct: number;
    /** Last pivot must sit at/after this bar index (recency gate). */
    minEndIdx: number;
    startOk: (p: Pivot) => boolean;
    /** Hard-rule prune on the partial sequence, q = dir*log(price). */
    prune: (q: number[], seq: Pivot[]) => boolean;
    /** History chains need sequences from EVERY era, not just recent
     *  origins: cap yields per origin so the global cap cannot be
     *  consumed by the most recent origins alone. */
    maxSeqsPerOrigin?: number;
    maxSeqs?: number;
  },
): MergedSeq[] {
  const out: MergedSeq[] = [];
  const thrLog = Math.log(1 + opts.thresholdPct / 100);
  const MAX_MERGES = 7;
  const MAX_SEQS = opts.maxSeqs ?? 1800;
  let seqsFromOrigin = 0;
  const seq: Pivot[] = [];
  const q: number[] = [];
  let firstRecent = pivots.findIndex((p) => p.idx >= opts.minEndIdx);
  if (firstRecent < 0) firstRecent = pivots.length;

  const dfs = (fineIdx: number, dir: 1 | -1, merges: number) => {
    if (out.length >= MAX_SEQS) return;
    if (
      opts.maxSeqsPerOrigin != null &&
      seqsFromOrigin >= opts.maxSeqsPerOrigin
    )
      return;
    // Branch cannot reach a recent end pivot even at max extension.
    if (fineIdx + (opts.maxLen - seq.length) * 5 < firstRecent) return;
    if (seq.length < opts.maxLen) {
      const legNo = seq.length; // next leg is leg `legNo` (1-based)
      const wantUp = legNo % 2 === 1;
      const from = seq[seq.length - 1];
      if (!from) return;
      for (const step of [1, 3, 5]) {
        const addMerges = (step - 1) / 2;
        if (merges + addMerges > MAX_MERGES) continue;
        const toFine = fineIdx + step;
        const to = pivots[toFine];
        if (!to) continue;
        const dq = dir * (lp(to.price) - lp(from.price));
        if (wantUp ? dq <= 0 : dq >= 0) continue;
        if (Math.abs(dq) < thrLog * 0.85) continue;
        if (step > 1) {
          const lo = Math.min(lp(from.price), lp(to.price)) - Math.abs(dq) * 0.4;
          const hi = Math.max(lp(from.price), lp(to.price)) + Math.abs(dq) * 0.4;
          let contained = true;
          for (let k = fineIdx + 1; k < toFine; k++) {
            const v = lp(pivots[k]?.price ?? 0);
            if (v < lo || v > hi) {
              contained = false;
              break;
            }
          }
          if (!contained) continue;
          const legDirSign: 1 | -1 = dq > 0 ? dir : ((dir * -1) as 1 | -1);
          if (!mergedLegStructureOk(pivots, fineIdx, toFine, legDirSign))
            continue;
        }
        seq.push(to);
        q.push(dir * lp(to.price));
        if (opts.prune(q, seq)) dfs(toFine, dir, merges + addMerges);
        seq.pop();
        q.pop();
        if (out.length >= MAX_SEQS) return;
      }
    }
    // Post-order yield: maximal sequences first, so the cap keeps
    // complete structures rather than their short prefixes.
    if (seq.length >= opts.minLen && merges >= 1) {
      const last = seq[seq.length - 1];
      if (last && last.idx >= opts.minEndIdx) {
        out.push({ pivots: [...seq], merges, endFine: fineIdx });
        seqsFromOrigin++;
      }
    }
  };

  // Only origins that can still reach a recent end pivot: a sequence
  // spans at most (maxLen-1)*5 fine pivots, so origins older than
  // that window before the first recent pivot can never yield a
  // current count (searching them dominated the runtime on long
  // daily series — 861 fine pivots for 10y of ^IXIC). Recent origins
  // first, so the sequence cap keeps current structures.
  const startFrom = Math.max(0, firstRecent - (opts.maxLen - 1) * 5);
  for (let s = pivots.length - 1; s >= startFrom; s--) {
    const origin = pivots[s];
    if (!origin || !opts.startOk(origin)) continue;
    // Direction is defined by the first leg; with a fixed direction
    // the origin kind must already match (up leg starts at a low).
    const dirs: (1 | -1)[] = opts.fixedDir ? [opts.fixedDir] : [1, -1];
    for (const dir of dirs) {
      if (dir === 1 && origin.kind !== "L") continue;
      if (dir === -1 && origin.kind !== "H") continue;
      seqsFromOrigin = 0;
      seq.length = 0;
      q.length = 0;
      seq.push(origin);
      q.push(dir * lp(origin.price));
      dfs(s, dir, 0);
      if (out.length >= MAX_SEQS) return out;
    }
  }
  return out;
}

/** Hard-rule prune for merged impulse sequences, q = dir*log(price):
 *  wave 2 holds origin, wave 3 passes wave 1, wave 4 holds wave 2,
 *  wave 3 is not the shortest, wave 5 passes wave 1, A/C hold the
 *  origin, B stays within twice A. Shared by the live scan and the
 *  history chain so both generate merged candidates under identical
 *  rules. */
function impulsePrune(q: number[], seq: Pivot[]): boolean {
  const L = q.length;
  if (L >= 3 && (q[2] ?? 0) <= (q[0] ?? 0)) return false;
  if (L >= 4 && (q[3] ?? 0) <= (q[1] ?? 0) && !seq[3]?.provisional)
    return false;
  if (L >= 5 && (q[4] ?? 0) <= (q[2] ?? 0)) return false;
  if (L >= 6) {
    const w1 = (q[1] ?? 0) - (q[0] ?? 0);
    const w3 = (q[3] ?? 0) - (q[2] ?? 0);
    const w5 = (q[5] ?? 0) - (q[4] ?? 0);
    if (w3 < w1 && w3 < w5) return false;
    if ((q[5] ?? 0) <= (q[1] ?? 0)) return false;
  }
  if (L >= 7 && (q[6] ?? 0) < (q[0] ?? 0)) return false;
  if (L >= 8) {
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    if (bLen > 2 * aLen) return false;
  }
  if (L >= 9 && (q[8] ?? 0) < (q[0] ?? 0)) return false;
  return true;
}

/** Resolutions for the merged pass. Fine points sit below the
 *  consecutive grid's 0.55 floor, because the leg that merging
 *  exists to reveal (X bounce, triangle E) can sit under half the
 *  base threshold. Intermediate points (1.62/2.5/3.85) cover the
 *  opposite shape: a full impulse+triangle whose motive legs still
 *  show sub-pivots at every consecutive threshold, so the true
 *  11-point count needs a few merges at a coarse resolution —
 *  at fine resolutions it needs 13 merges and the sequence cap
 *  fills with recent-origin recounts before its origin is reached
 *  (measured synthetic: contracting/running triangle and wave-3
 *  extension primaries were recounts inside wave 5 / wave 3 until
 *  these points were added). Only merged sequences are taken, so
 *  fine noise cannot enter as a standalone count, and coarse
 *  merged candidates still pay the resolution penalty. */
const MERGED_MULTS = [0.38, 0.55, 0.8, 1.05, 1.62, 2.5, 3.85];

/** Cheap pre-rank of merged sequences before full scoring (which
 *  pays subdivision analysis per leg): completeness and recency
 *  dominate the ranking total, so longer and more recent sequences
 *  are scored first and the tail is dropped. Measured on ^IXIC
 *  daily: ~10k merged sequences across resolutions, ~17% survive
 *  geometry — scoring all of them cost ~300ms per count. */
function rankMergedSeqs(
  items: { seq: MergedSeq; mult: number; live: boolean }[],
  barsLen: number,
  cap: number,
): { seq: MergedSeq; mult: number; live: boolean }[] {
  const key = (it: { seq: MergedSeq; live: boolean }) => {
    const last = it.seq.pivots[it.seq.pivots.length - 1];
    const barsAgo = barsLen - 1 - (last?.idx ?? 0);
    return (
      it.seq.pivots.length * 6 -
      barsAgo * 0.35 +
      it.seq.merges * 0.5 +
      (it.live ? 4 : 0)
    );
  };
  return items.sort((a, b) => key(b) - key(a)).slice(0, cap);
}

// ------------------------------------------------- subdivision validation --

type LegFormKind = NonNullable<SubdivisionInfo["formKind"]>;

/** Exported for synthetic regression tests. */
export interface LegAnalysis {
  legs: number | null;
  motiveValid: boolean;
  correctiveValid: boolean;
  complexValid: boolean;
  /** Verified A-B-C-D-E triangle subdivision (each leg corrective).
   *  A wave-4/B/X leg subdivides this way; without it such legs read
   *  as an unclear 5-wave structure and never passed subdivision. */
  triangleValid: boolean;
  /** Bars available to resolve subwaves (finer timeframe when present). */
  sliceBars: number;
  detail: string;
  /** Diagonal kind when the leg reads as a diagonal (see
   *  SubdivisionInfo.diagonal). */
  diagonal?: "ending" | "leading" | "geometry" | null;
  diagonalExpanding?: boolean;
  formKind?: LegFormKind | null;
  formLabel?: string | null;
  /** Winning reading's internal pivot endpoints (slice-relative idx),
   *  e.g. wave 3's internal wave-4 end for the depth guideline. */
  subPoints?: SlicePivot[];
  /** Depth-2 recursion: the winning reading's own sub-legs checked
   *  against their expected structure. "contradicted" = a sub-leg is
   *  a clean opposite structure, so the reading does not pass clean. */
  deep: "verified" | "partial" | "contradicted" | "unchecked";
}

interface ScanCtx {
  bars: Bar[];
  thresholdPct: number;
  legCache: Map<string, LegAnalysis>;
  volPrefix: number[];
  rsiSeries: Series;
  /** Finer-timeframe bars for subdivision validation: a weekly leg's
   *  internal 5-wave structure lives on daily bars, not weekly ones. */
  fineBars: Bar[] | null;
}

/** Exported for synthetic regression tests. */
export function makeCtx(
  bars: Bar[],
  thresholdPct: number,
  fineBars?: Bar[],
  sharedLegCache?: Map<string, LegAnalysis>,
): ScanCtx {
  bars = cleanBarsForAnalysis(bars);
  const volPrefix = [0];
  for (const b of bars) volPrefix.push((volPrefix[volPrefix.length - 1] ?? 0) + b.v);
  return {
    bars,
    thresholdPct,
    // Multi-resolution scans share the leg cache (finest threshold
    // first): subdivision analysis is threshold-independent except
    // for the too-small gate, which only gets stricter as threshold
    // grows, so cached results stay valid.
    legCache: sharedLegCache ?? new Map(),
    volPrefix,
    rsiSeries: rsi(bars, 14),
    fineBars:
      fineBars && fineBars.length > 0 ? cleanBarsForAnalysis(fineBars) : null,
  };
}

/** Hard-rule check of a 5-wave subdivision given 6 endpoint prices. */
function motivePointsOk(pts: number[], dirSign: 1 | -1): boolean {
  if (pts.length !== 6) return false;
  const q = pts.map((p) => dirSign * lp(p));
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const w3 = (q[3] ?? 0) - (q[2] ?? 0);
  const w5 = (q[5] ?? 0) - (q[4] ?? 0);
  if (w1 <= 0 || w3 <= 0 || w5 <= 0) return false;
  const r2 = ((q[1] ?? 0) - (q[2] ?? 0)) / w1;
  if (r2 <= 0.03 || r2 >= 1) return false;
  if ((q[3] ?? 0) <= (q[1] ?? 0)) return false;
  const r4 = ((q[3] ?? 0) - (q[4] ?? 0)) / w3;
  if (r4 <= 0.03 || r4 >= 1) return false;
  if ((q[4] ?? 0) <= (q[1] ?? 0)) return false; // no overlap inside a leg
  if (w3 < w1 && w3 < w5) return false;
  // Same floor the top-level scan enforces: a wave 5 ending at/below
  // the wave-1 end is not a motive subdivision, however clean the
  // internal proportions look. (Truncation vs wave 3 stays allowed.)
  if ((q[5] ?? 0) <= (q[1] ?? 0)) return false;
  return true;
}

/** Hard-rule check of a 3-wave subdivision given 4 endpoint prices.
 *  dirSign is the leg's overall direction (A and C move with it). */
function correctivePointsOk(pts: number[], dirSign: 1 | -1): boolean {
  if (pts.length !== 4) return false;
  const q = pts.map((p) => dirSign * lp(p));
  const a = (q[1] ?? 0) - (q[0] ?? 0);
  const b = (q[1] ?? 0) - (q[2] ?? 0);
  const c = (q[3] ?? 0) - (q[2] ?? 0);
  if (a <= 0 || b <= 0 || c <= 0) return false;
  const bRet = b / a;
  if (bRet < 0.15 || bRet > 1.45) return false;
  if (c < 0.3 * a) return false;
  return true;
}

/** Structure quality 0..1 from Fibonacci proportions, used to decide
 *  whether a leg is really 5-wave or 3-wave when both appear at
 *  different resolutions. (Scale alone misleads: a 5-wave leg with
 *  shallow sub-corrections collapses to a poor 3-wave at coarse
 *  thresholds, and vice versa.) */
function motiveQuality(pts: number[], dirSign: 1 | -1): number {
  const q = pts.map((p) => dirSign * lp(p));
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const w3 = (q[3] ?? 0) - (q[2] ?? 0);
  const w5 = (q[5] ?? 0) - (q[4] ?? 0);
  if (w1 <= 0 || w3 <= 0 || w5 <= 0) return 0;
  const r2 = ((q[1] ?? 0) - (q[2] ?? 0)) / w1;
  const r4 = ((q[3] ?? 0) - (q[4] ?? 0)) / w3;
  return (
    (fibCloseness(r2, [0.382, 0.5, 0.618]) +
      fibCloseness(r4, [0.236, 0.382, 0.5]) +
      fibCloseness(w3 / w1, [1, 1.618]) +
      fibCloseness(w5 / w1, [0.618, 1])) /
    4
  );
}

function correctiveQuality(pts: number[], dirSign: 1 | -1): number {
  const q = pts.map((p) => dirSign * lp(p));
  const a = (q[1] ?? 0) - (q[0] ?? 0);
  const b = (q[1] ?? 0) - (q[2] ?? 0);
  const c = (q[3] ?? 0) - (q[2] ?? 0);
  if (a <= 0 || b <= 0 || c <= 0) return 0;
  return (
    (Math.max(
      fibCloseness(b / a, [0.382, 0.5, 0.618, 0.786]),
      fibCloseness(b / a, [0.9, 1]),
    ) +
      fibCloseness(c / a, [0.618, 1, 1.618])) /
    2
  );
}

/**
 * Recursively validate one leg's internal structure. Several finer
 * ZigZag thresholds are tried; the leg is motive-valid only if some
 * resolution shows a hard-rule-valid 5-wave (or 9 with one extended
 * subwave, or a verified diagonal whose sub-legs are all 3-wave /
 * 5-3-5-3-5), corrective-valid only if some resolution shows a valid
 * 3-wave (or 7-leg W-X-Y). Counting pivots alone never passes.
 * When both structures appear at different resolutions, the one found
 * near the natural subwave scale (threshold ~12% of the leg) wins;
 * only a near-tie is ambiguous. A clean opposite structure only
 * CONTRADICTS the count when the leg has enough bars to resolve
 * subwaves — on a 9-bar leg, merged subwaves showing 3 legs is
 * unresolved, not a refutation.
 *
 * Depth-2 recursion: the winning reading's own sub-legs are analyzed
 * the same way (motive sub-legs must read 5-wave, corrective 3-wave).
 * A clean opposite sub-leg marks the leg "contradicted" so it cannot
 * pass subdivision clean on endpoints alone.
 */
type SlicePivot = { idx: number; price: number };

function deepGrade(
  slice: Bar[],
  pivots: SlicePivot[],
  expects: LegExpect[],
  parentMovePct: number,
  depth: number,
): LegAnalysis["deep"] {
  if (depth >= 1 || slice.length < 24 || pivots.length < 2) return "unchecked";
  const subCtx = makeCtx(slice, Math.max(0.1, parentMovePct * 0.1));
  let checked = 0;
  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (let i = 1; i < pivots.length; i++) {
    const from = pivots[i - 1];
    const to = pivots[i];
    if (!from || !to) continue;
    const a = analyzeLeg(
      subCtx,
      { idx: from.idx, price: from.price, kind: "L", provisional: false },
      { idx: to.idx, price: to.price, kind: "H", provisional: false },
      depth + 1,
    );
    if (a.legs == null) continue;
    checked++;
    const status = subdivisionStatus(a, expects[i - 1] ?? "either");
    if (status === "pass") pass++;
    else if (status === "fail") fail++;
    else warn++;
  }
  if (checked === 0) return "unchecked";
  if (fail > 0) return "contradicted";
  if (pass >= 2 && pass >= warn) return "verified";
  return "partial";
}

/** Diagonal geometry inside one leg (overlap present). Contracting:
 *  motive waves shrink and the 1-3/2-4 lines converge. Expanding:
 *  motive waves grow, corrective legs grow, and the lines diverge —
 *  the rarer diagonal the engine previously had no path for at all.
 *  Subdivision is verified separately; geometry alone never passes. */
function diagonalGeometryKind(
  pts: number[],
  coords: SlicePivot[],
  dirSign: 1 | -1,
): "contracting" | "expanding" | null {
  const q = pts.map((p) => dirSign * lp(p));
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const w2len = (q[1] ?? 0) - (q[2] ?? 0);
  const w3 = (q[3] ?? 0) - (q[2] ?? 0);
  const w4len = (q[3] ?? 0) - (q[4] ?? 0);
  const w5 = (q[5] ?? 0) - (q[4] ?? 0);
  if (w1 <= 0 || w3 <= 0 || w5 <= 0) return null;
  const r2 = w2len / w1;
  const r4 = w4len / w3;
  if (r2 <= 0.03 || r2 >= 1 || r4 <= 0.03 || r4 >= 1) return null;
  if ((q[3] ?? 0) <= (q[1] ?? 0)) return null;
  if ((q[4] ?? 0) > (q[1] ?? 0)) return null; // no overlap: normal motive
  if ((q[4] ?? 0) <= (q[2] ?? 0) || (q[4] ?? 0) <= (q[0] ?? 0)) return null;
  const i1 = coords[1]?.idx ?? 0;
  const i2 = coords[2]?.idx ?? 0;
  const i3 = coords[3]?.idx ?? 0;
  const i4 = coords[4]?.idx ?? 0;
  if (i3 <= i1 || i4 <= i2) return null;
  const slope13 = ((q[3] ?? 0) - (q[1] ?? 0)) / (i3 - i1);
  const slope24 = ((q[4] ?? 0) - (q[2] ?? 0)) / (i4 - i2);
  if (w3 < w1 && w5 < w3 && w4len <= w2len * 1.1 && slope24 > slope13) {
    return "contracting";
  }
  // Expanding diagonal: each motive wave longer than the last (bounded
  // growth so a plain extension is not absorbed), corrective legs
  // expanding too, boundaries diverging (2-4 line flatter than 1-3).
  if (
    w3 > w1 &&
    w5 > w3 &&
    w3 <= w1 * 1.9 &&
    w5 <= w3 * 1.9 &&
    w4len > w2len &&
    w4len <= w2len * 1.9 &&
    slope24 < slope13
  ) {
    return "expanding";
  }
  return null;
}

function diagonalGeometryOk(
  pts: number[],
  coords: SlicePivot[],
  dirSign: 1 | -1,
): boolean {
  return diagonalGeometryKind(pts, coords, dirSign) != null;
}

/** Triangle geometry inside one corrective leg (A-B-C-D-E endpoints,
 *  q-space along the leg direction): leg contraction/expansion AND
 *  boundary-line convergence/divergence are both required — leg
 *  lengths alone let a parallel channel read as a triangle. */
function triangleGeometryKind(
  pts: number[],
  coords: SlicePivot[],
  dirSign: 1 | -1,
): "contracting" | "running" | "barrier" | "expanding" | null {
  if (pts.length !== 6) return null;
  const q = pts.map((p) => dirSign * lp(p));
  const a = (q[1] ?? 0) - (q[0] ?? 0);
  const b = (q[1] ?? 0) - (q[2] ?? 0);
  const c = (q[3] ?? 0) - (q[2] ?? 0);
  const d = (q[3] ?? 0) - (q[4] ?? 0);
  const e = (q[5] ?? 0) - (q[4] ?? 0);
  if (a <= 0 || b <= 0 || c <= 0 || d <= 0 || e <= 0) return null;
  const i1 = coords[1]?.idx ?? 0;
  const i2 = coords[2]?.idx ?? 0;
  const i3 = coords[3]?.idx ?? 0;
  const i4 = coords[4]?.idx ?? 0;
  if (i3 <= i1 || i4 <= i2) return null;
  const slopeAC = ((q[3] ?? 0) - (q[1] ?? 0)) / (i3 - i1);
  const slopeBD = ((q[4] ?? 0) - (q[2] ?? 0)) / (i4 - i2);
  const converging = slopeAC < slopeBD;
  if (
    b < a && c < b && d < c && e < d &&
    (q[3] ?? 0) < (q[1] ?? 0) && (q[4] ?? 0) > (q[2] ?? 0) &&
    (q[5] ?? 0) < (q[3] ?? 0) && converging
  ) {
    return "contracting";
  }
  if (
    b > a && b <= a * 2 &&
    (q[2] ?? 0) < (q[0] ?? 0) && (q[0] ?? 0) - (q[2] ?? 0) <= a * 0.75 &&
    c < b && d < c && e < d && converging
  ) {
    return "running";
  }
  if (
    Math.abs((q[2] ?? 0) - (q[0] ?? 0)) <= a * 0.12 &&
    Math.abs((q[4] ?? 0) - (q[2] ?? 0)) <= b * 0.12 &&
    b <= a * 1.15 && c < b && d < c && e < d &&
    (q[3] ?? 0) < (q[1] ?? 0) && converging
  ) {
    return "barrier";
  }
  if (
    b > a && c > b && d > c && e > d &&
    b <= a * 1.9 && c <= b * 1.9 && d <= c * 1.9 && e <= d * 1.9 &&
    (q[2] ?? 0) < (q[0] ?? 0) && (q[3] ?? 0) > (q[1] ?? 0) &&
    (q[4] ?? 0) < (q[2] ?? 0) && (q[5] ?? 0) > (q[3] ?? 0) &&
    slopeAC > slopeBD
  ) {
    return "expanding";
  }
  return null;
}

/** Verify a triangle candidate's sub-legs: every leg corrective
 *  (zigzag/combination), none motive and none itself a triangle —
 *  triangle subwaves are zigzags, so a nested triangle contradicts. */
function triangleSubdivisionVerdict(
  slice: Bar[],
  pivots: SlicePivot[],
  parentMovePct: number,
): "verified" | "unverifiable" | null {
  const subCtx = makeCtx(slice, Math.max(0.1, parentMovePct * 0.1));
  const legs: LegAnalysis[] = [];
  for (let i = 1; i < pivots.length; i++) {
    const from = pivots[i - 1];
    const to = pivots[i];
    if (!from || !to) return null;
    legs.push(
      analyzeLeg(
        subCtx,
        { idx: from.idx, price: from.price, kind: "L", provisional: false },
        { idx: to.idx, price: to.price, kind: "H", provisional: false },
        1,
      ),
    );
  }
  if (legs.length !== 5) return null;
  if (legs.some((a) => a.motiveValid || a.triangleValid || a.formKind === "triangle")) {
    return null;
  }
  if (legs.every((a) => (a.correctiveValid || a.complexValid) && !a.motiveValid)) {
    return "verified";
  }
  return "unverifiable";
}

/** Verify a diagonal candidate's sub-legs: all 3-wave (ending) or
 *  5-3-5-3-5 (leading). Unverifiable subdivision rejects. */
function diagonalSubdivisionKind(
  slice: Bar[],
  pivots: SlicePivot[],
  parentMovePct: number,
): "ending" | "leading" | "unverifiable" | null {
  const subCtx = makeCtx(slice, Math.max(0.1, parentMovePct * 0.1));
  const legs: LegAnalysis[] = [];
  for (let i = 1; i < pivots.length; i++) {
    const from = pivots[i - 1];
    const to = pivots[i];
    if (!from || !to) return null;
    legs.push(
      analyzeLeg(
        subCtx,
        { idx: from.idx, price: from.price, kind: "L", provisional: false },
        { idx: to.idx, price: to.price, kind: "H", provisional: false },
        1,
      ),
    );
  }
  if (legs.length !== 5) return null;
  if (legs.every((a) => a.correctiveValid && !a.motiveValid)) return "ending";
  const leading = legs.every((a, i) =>
    i % 2 === 0
      ? a.motiveValid && !a.correctiveValid
      : a.correctiveValid && !a.motiveValid,
  );
  if (leading) return "leading";
  // Geometry fits a diagonal and no sub-leg cleanly contradicts
  // either diagonal pattern, but some sub-legs cannot be resolved:
  // unverifiable, not refuted. The caller must not let the coarse
  // A-B-C collapse reading of the same leg pass as a verified
  // corrective subdivision (synthetic leading-diagonal wave 1 read
  // as a contradicted 3-wave leg and capped its parent count).
  const endingPossible = legs.every((a) => !a.motiveValid || a.correctiveValid);
  const leadingPossible = legs.every((a, i) =>
    i % 2 === 0
      ? !a.correctiveValid || a.motiveValid
      : !a.motiveValid || a.correctiveValid,
  );
  return endingPossible || leadingPossible ? "unverifiable" : null;
}

/** Exported for synthetic regression tests. */
export function analyzeLeg(
  ctx: ScanCtx,
  from: Pivot,
  to: Pivot,
  depth = 0,
): LegAnalysis {
  // Prices in the key: the same bar pair can carry different pivot
  // prices at different resolutions (high vs low of a wide bar).
  const key = `${from.idx}:${from.price}:${to.idx}:${to.price}`;
  const cached = ctx.legCache.get(key);
  if (cached) return cached;
  const done = (r: LegAnalysis): LegAnalysis => {
    ctx.legCache.set(key, r);
    return r;
  };
  const dirSign: 1 | -1 = to.price > from.price ? 1 : -1;
  let dur = to.idx - from.idx;
  const moveLog = Math.abs(lp(to.price) - lp(from.price));
  const movePct = (Math.exp(moveLog) - 1) * 100;
  // Prefer finer-timeframe bars inside the leg when available.
  let slice: Bar[] | null = null;
  if (ctx.fineBars) {
    const t0 = ctx.bars[from.idx]?.t ?? 0;
    const t1 = ctx.bars[to.idx]?.t ?? 0;
    const mainSpan = dur > 0 ? (t1 - t0) / dur : 0;
    const fine = ctx.fineBars;
    let lo = 0;
    let hi = fine.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((fine[mid]?.t ?? 0) < t0) lo = mid + 1;
      else hi = mid;
    }
    let end = lo;
    while (end < fine.length && (fine[end]?.t ?? Infinity) < t1 + mainSpan) end++;
    if (end - lo >= 5) {
      slice = fine.slice(lo, end);
      // Trim to the bars that actually contain the leg's extremes: the
      // coarse bar at each end also holds price action from the
      // neighbouring legs, and those pivots pollute the leg count.
      const startExtreme = (b: Bar) =>
        dirSign === 1 ? b.l <= from.price * 1.002 : b.h >= from.price * 0.998;
      const endExtreme = (b: Bar) =>
        dirSign === 1 ? b.h >= to.price * 0.998 : b.l <= to.price * 1.002;
      let sIdx = slice.findIndex(startExtreme);
      let eIdx = -1;
      for (let i = slice.length - 1; i >= 0; i--) {
        const b = slice[i];
        if (b && endExtreme(b)) {
          eIdx = i;
          break;
        }
      }
      if (sIdx < 0) sIdx = 0;
      if (eIdx > sIdx && eIdx - sIdx >= 3) slice = slice.slice(sIdx, eIdx + 1);
      dur = slice.length - 1;
    }
  }
  if (!slice) slice = ctx.bars.slice(from.idx, to.idx + 1);
  const sliceBars = slice.length;
  if (dur < 4 || movePct < ctx.thresholdPct * 0.9) {
    return done({
      legs: null,
      motiveValid: false,
      correctiveValid: false,
      complexValid: false,
      triangleValid: false,
      sliceBars,
      detail: "구간이 짧아 세분 확인 불가",
      deep: "unchecked",
    });
  }
  let motiveLegs: number | null = null;
  let motiveFrac = 0;
  let motiveQual = 0;
  let motivePivots: SlicePivot[] | null = null;
  let motiveGrouped: SlicePivot[] | null = null;
  let motiveDeep: LegAnalysis["deep"] | null = null;
  // A 9/13-leg extension whose grouped sub-legs deep-verify must not
  // be replaced by the coarse 5-leg collapse of the same pivots just
  // because endpoint proportions score slightly higher.
  let motiveExtensionVerified = false;
  let correctiveLegs: number | null = null;
  let correctiveFrac = 0;
  let correctiveQual = 0;
  let correctivePivots: SlicePivot[] | null = null;
  let complex = false;
  let complexFrac = 0;
  let complexPivots: SlicePivot[] | null = null;
  let diagonalPivots: SlicePivot[] | null = null;
  let diagonalQual = 0;
  let diagonalFrac = 0;
  let diagonalExpanding = false;
  let trianglePivots: SlicePivot[] | null = null;
  let triangleQual = 0;
  let triangleKind: ReturnType<typeof triangleGeometryKind> = null;
  const counts: number[] = [];
  const consider = (
    pts: number[],
    coords: SlicePivot[],
    frac: number,
    qualityScale: number,
    diagonalOnly = false,
  ) => {
    const legs = pts.length - 1;
    if (legs === 5 && !diagonalOnly && motivePointsOk(pts, dirSign)) {
      const qual = motiveQuality(pts, dirSign) * qualityScale;
      const protectedExtension =
        motiveExtensionVerified && (motiveLegs === 9 || motiveLegs === 13);
      if (
        motiveLegs == null ||
        qual > motiveQual + (protectedExtension ? 10 : 0)
      ) {
        motiveExtensionVerified = false;
        motiveLegs = 5;
        motiveFrac = frac;
        motiveQual = qual;
        motivePivots = coords;
        motiveGrouped = null;
        motiveDeep = null;
      }
    } else if (
      legs === 5 &&
      depth < 1 &&
      diagonalGeometryKind(pts, coords, dirSign) != null
    ) {
      // Overlap inside the leg: only a verified diagonal (sub-legs
      // all 3-wave, or 5-3-5-3-5) may read as motive. Quality uses
      // diagonal proportions (contracting ~0.618-0.786 per motive
      // wave, expanding ~1.272-1.618): impulse quality expects
      // w3>=w1 and would always lose the ambiguity comparison
      // against a corrective reading.
      const kind = diagonalGeometryKind(pts, coords, dirSign);
      const q = pts.map((p) => dirSign * lp(p));
      const w1 = (q[1] ?? 0) - (q[0] ?? 0);
      const w3 = (q[3] ?? 0) - (q[2] ?? 0);
      const w5 = (q[5] ?? 0) - (q[4] ?? 0);
      const ratioLevels =
        kind === "expanding" ? [1.272, 1.618] : [0.618, 0.786];
      const qual =
        ((fibCloseness(((q[1] ?? 0) - (q[2] ?? 0)) / w1, [0.382, 0.5, 0.618]) +
          fibCloseness(((q[3] ?? 0) - (q[4] ?? 0)) / w3, [0.382, 0.5, 0.618]) +
          fibCloseness(w3 / w1, ratioLevels) +
          fibCloseness(w5 / w3, ratioLevels)) /
          4) *
        (kind === "expanding" ? 0.86 : 0.92) * qualityScale;
      if (diagonalPivots == null || qual > diagonalQual) {
        diagonalPivots = coords;
        diagonalQual = qual;
        diagonalFrac = frac;
        diagonalExpanding = kind === "expanding";
      }
    } else if (legs === 5 && triangleGeometryKind(pts, coords, dirSign) != null) {
      // A-B-C-D-E triangle subdivision of a corrective leg (wave 4 /
      // B / X). Geometry requires boundary convergence (or divergence
      // for expanding) plus leg contraction/expansion; every sub-leg
      // must still verify corrective before this passes.
      const kind = triangleGeometryKind(pts, coords, dirSign);
      const q = pts.map((p) => dirSign * lp(p));
      const lens = [1, 2, 3, 4, 5].map((i) =>
        Math.abs((q[i] ?? 0) - (q[i - 1] ?? 0)),
      );
      const ratioLevels =
        kind === "expanding" ? [1.272, 1.618] : [0.618, 0.786];
      let qual = 0;
      for (let i = 1; i < lens.length; i++) {
        const prev = lens[i - 1] ?? 0;
        if (prev > 0) qual += fibCloseness((lens[i] ?? 0) / prev, ratioLevels);
      }
      qual = (qual / 4) * 0.94 * qualityScale;
      if (trianglePivots == null || qual > triangleQual) {
        trianglePivots = coords;
        triangleQual = qual;
        triangleKind = kind;
      }
    } else if ((legs === 9 || legs === 13) && motiveLegs == null) {
      // Extended subwaves: 9 legs = one extension (wave 1/3/5),
      // 13 legs = double extension (two of 1/3/5 extended). Several
      // groupings can pass endpoint rules; the right one is the
      // grouping whose sub-legs also verify at depth 2, so grade
      // each instead of taking the first that fits endpoints.
      const groupings: number[][] =
        legs === 9
          ? [
              [0, 5, 6, 7, 8, 9],
              [0, 1, 2, 7, 8, 9],
              [0, 1, 2, 3, 4, 9],
            ]
          : [
              [0, 5, 6, 11, 12, 13],
              [0, 5, 6, 7, 8, 13],
              [0, 1, 2, 7, 8, 13],
            ];
      const deepRank = (d: LegAnalysis["deep"]) =>
        d === "verified" ? 3 : d === "partial" ? 2 : d === "unchecked" ? 1 : 0;
      let bestGrouping: {
        coords: SlicePivot[];
        qual: number;
        deep: LegAnalysis["deep"];
      } | null = null;
      for (const g of groupings) {
        const grouped = g.map((i) => pts[i] ?? 0);
        if (!motivePointsOk(grouped, dirSign)) continue;
        const gCoords = g
          .map((i) => coords[i])
          .filter((c): c is SlicePivot => c != null);
        const deep = deepGrade(
          slice,
          gCoords,
          ["motive", "corrective", "motive", "corrective", "motive"],
          movePct,
          depth,
        );
        const qual = motiveQuality(grouped, dirSign) * qualityScale;
        if (
          !bestGrouping ||
          deepRank(deep) > deepRank(bestGrouping.deep) ||
          (deepRank(deep) === deepRank(bestGrouping.deep) &&
            qual > bestGrouping.qual)
        ) {
          bestGrouping = { coords: gCoords, qual, deep };
        }
      }
      if (bestGrouping) {
        motiveLegs = legs;
        motiveFrac = frac;
        motiveQual = Math.max(motiveQual, bestGrouping.qual);
        motivePivots = coords;
        motiveGrouped = bestGrouping.coords;
        motiveDeep = bestGrouping.deep;
        motiveExtensionVerified = bestGrouping.deep === "verified";
      }
    }
    if (legs === 3 && correctivePointsOk(pts, dirSign)) {
      const qual = correctiveQuality(pts, dirSign) * qualityScale;
      if (correctiveLegs == null || qual > correctiveQual) {
        correctiveLegs = 3;
        correctiveFrac = frac;
        correctiveQual = qual;
        correctivePivots = coords;
      }
    } else if (legs === 7 && !complex) {
      // W-X-Y: W = legs 1-3, X = leg 4, Y = legs 5-7.
      const grouped = [pts[0] ?? 0, pts[3] ?? 0, pts[4] ?? 0, pts[7] ?? 0];
      if (correctivePointsOk(grouped, dirSign)) {
        complex = true;
        complexFrac = frac;
        complexPivots = coords;
      }
    }
  };
  // Threshold sweep in log space: fractions of the leg's log length.
  // (Linear % fractions explode on multi-hundred-% legs and find no
  // internal structure at all.) The grid is dense enough that the
  // leg count does not jump over 5 (or 3) between steps.
  for (const frac of [0.022, 0.028, 0.035, 0.043, 0.053, 0.065, 0.08, 0.098, 0.12, 0.147, 0.18, 0.22, 0.27, 0.33, 0.42]) {
    const thr = Math.max(0.12, (Math.exp(moveLog * frac) - 1) * 100);
    if (thr >= movePct * 0.9) continue;
    const piv = zigzag(slice, thr);
    const internal = piv.filter((p) => p.idx > 0 && p.idx < dur);
    const pts = [from.price, ...internal.map((p) => p.price), to.price];
    const coords: SlicePivot[] = [
      { idx: 0, price: from.price },
      ...internal.map((p) => ({ idx: p.idx, price: p.price })),
      { idx: dur, price: to.price },
    ];
    // Endpoint wick pivots: the slice's first bars often print a
    // marginal new extreme beyond the leg origin (and the last bars
    // beyond the leg end) before the leg actually travels. Those
    // pivots duplicate the endpoints; keeping them shifted the leg
    // count by one at every threshold and the direction guard below
    // then discarded the whole resolution — a textbook 5-wave leg
    // with deep subdivision read "세분 확인 불가" (synthetic wave 3,
    // legs 2/3/4 all unverifiable). Drop leading/trailing internal
    // pivots that sit at or beyond the endpoint they duplicate.
    while (
      pts.length > 2 &&
      dirSign * (lp(pts[1] ?? from.price) - lp(from.price)) <= 0
    ) {
      pts.splice(1, 1);
      coords.splice(1, 1);
    }
    while (
      pts.length > 2 &&
      dirSign * (lp(to.price) - lp(pts[pts.length - 2] ?? to.price)) <= 0
    ) {
      pts.splice(pts.length - 2, 1);
      coords.splice(coords.length - 2, 1);
    }
    const legs = pts.length - 1;
    if (legs < 2 || legs > 13) continue;
    // First sub-leg must move with the leg, not beyond its origin, and
    // the last sub-leg must arrive at the leg's end from the right side.
    if (dirSign * (lp(pts[1] ?? from.price) - lp(from.price)) <= 0) continue;
    if (dirSign * (lp(to.price) - lp(pts[legs - 1] ?? to.price)) <= 0) continue;
    counts.push(legs);
    consider(pts, coords, frac, 1);
    // Extra internal pivots can hide the structure at every grid
    // threshold (the visible window between the largest internal
    // retracement and the smallest leg can be narrower than the grid
    // step, e.g. a diagonal whose sub-leg B bounce nearly equals its
    // wave-4 reversal). Dropping one or two internal pivots — the
    // merged spans still have to verify as sub-legs at depth 2 —
    // recovers the 5-wave / 3-wave reading.
    if (legs === 6 || legs === 4) {
      for (let drop = 1; drop < pts.length - 1; drop++) {
        consider(
          pts.filter((_, i) => i !== drop),
          coords.filter((_, i) => i !== drop),
          frac,
          0.95,
        );
      }
    } else if (legs === 7) {
      // Drop-two only hunts diagonal geometry: unrestricted, it
      // manufactures 5-wave readings inside corrective legs (whose
      // sub-legs show 7 pivots at fine thresholds) and flips their
      // subdivision verdict. A diagonal still has to verify every
      // sub-leg as 3-wave / 5-3-5-3-5, which a forced reading cannot.
      for (let d1 = 1; d1 < pts.length - 1; d1++) {
        for (let d2 = d1 + 1; d2 < pts.length - 1; d2++) {
          consider(
            pts.filter((_, i) => i !== d1 && i !== d2),
            coords.filter((_, i) => i !== d1 && i !== d2),
            frac,
            0.9,
            true,
          );
        }
      }
    }
  }

  // A diagonal reading competes as the motive reading only when its
  // sub-legs verify; unverifiable overlap stays invalid.
  let motiveDiagonal: "ending" | "leading" | null = null;
  if (motiveLegs == null && diagonalPivots) {
    const kind = diagonalSubdivisionKind(slice, diagonalPivots, movePct);
    if (kind === "unverifiable") {
      // Diagonal geometry with no contradicting sub-leg, but the
      // sub-legs cannot be resolved at this degree: ambiguous. The
      // coarse A-B-C collapse of the same pivots must not pass as a
      // verified corrective leg (that capped textbook leading-
      // diagonal wave-1 counts as contradicted), and geometry alone
      // must not pass as verified motive either.
      return done({
        legs: 5,
        motiveValid: false,
        correctiveValid: false,
        complexValid: false,
        triangleValid: false,
        sliceBars,
        detail: `${diagonalExpanding ? "확장 " : ""}대각삼각형 기하 확인 · 하위 세분 미검증`,
        diagonal: "geometry",
        diagonalExpanding,
        formKind: "diagonal",
        formLabel: `${diagonalExpanding ? "확장 " : ""}대각삼각형 기하`,
        subPoints: diagonalPivots,
        deep: "unchecked",
      });
    }
    if (kind) {
      motiveLegs = 5;
      motiveFrac = diagonalFrac;
      motiveQual = diagonalQual;
      motivePivots = diagonalPivots;
      motiveDiagonal = kind;
    }
  }
  // Triangle subdivision of a corrective leg: verified only when
  // every A-E sub-leg is corrective. Geometry with unresolved
  // sub-legs is ambiguous (warn), never a pass, and the coarse A-B-C
  // collapse of the same pivots must not pass in its place.
  if (trianglePivots && depth < 1) {
    const verdict = triangleSubdivisionVerdict(slice, trianglePivots, movePct);
    const kindLabel =
      triangleKind === "running"
        ? "러닝 삼각형"
        : triangleKind === "barrier"
          ? "배리어 삼각형"
          : triangleKind === "expanding"
            ? "확장 삼각형"
            : "삼각형";
    if (
      verdict === "verified" &&
      (motiveLegs == null || triangleQual >= motiveQual - 0.05)
    ) {
      return done({
        legs: 5,
        motiveValid: false,
        correctiveValid: true,
        complexValid: false,
        triangleValid: true,
        sliceBars,
        detail: `5파동 ${kindLabel} 조정 검증 (A-B-C-D-E · 각 다리 3파동 · 경계선 ${triangleKind === "expanding" ? "발산" : "수렴"})`,
        formKind: "triangle",
        formLabel: kindLabel,
        subPoints: trianglePivots,
        deep: "verified",
      });
    }
    if (verdict === "unverifiable" && motiveLegs == null) {
      return done({
        legs: 5,
        motiveValid: false,
        correctiveValid: false,
        complexValid: false,
        triangleValid: false,
        sliceBars,
        detail: `${kindLabel} 기하 확인 · 하위 세분 미검증`,
        formKind: "triangle",
        formLabel: `${kindLabel} 기하`,
        subPoints: trianglePivots,
        deep: "unchecked",
      });
    }
  }
  const scaleScore = (frac: number) => -Math.abs(Math.log(frac / 0.12));
  if (motiveLegs != null && (correctiveLegs != null || complex)) {
    // Both structures appear at different resolutions. Compare
    // Fibonacci structure quality (with resolution scale as a minor
    // term): the collapsed/split reading has poor proportions.
    // Only a near-tie is ambiguous.
    const corrFrac = correctiveLegs != null ? correctiveFrac : complexFrac;
    const corrQual = correctiveLegs != null ? correctiveQual : 0.45;
    const diff =
      motiveQual + 0.08 * scaleScore(motiveFrac) -
      (corrQual + 0.08 * scaleScore(corrFrac));
    if (motiveDiagonal != null) {
      // A verified diagonal (every sub-leg checked 3-wave or
      // 5-3-5-3-5) is decisive: the corrective reading at a coarser
      // resolution is the diagonal's own collapse (3-3-3-3-3 reads
      // as one A-B-C), not a competing structure. Treating the
      // near-tie as ambiguous left textbook leading/ending diagonal
      // legs "확정 불가" and capped their parent counts.
      correctiveLegs = null;
      complex = false;
    } else if (diff > 0.12) {
      correctiveLegs = null;
      complex = false;
    } else if (diff < -0.12) {
      motiveLegs = null;
    } else if (
      // Tie zone: the two readings fit equally well at this degree, so
      // let the next degree down decide. A real motive leg subdivides
      // 5-3-5-3-5 and a real corrective leg 3-3-5 / 5-3-5; whichever
      // reading's own legs subdivide more consistently (depth-2 grade
      // verified > partial > unchecked > contradicted, and at least
      // partial) wins. Equal grades stay honestly undecided. Bench
      // round 4 (bench/PREREG.md): on the textbook-subdivision holdout
      // 4001-4300, F1 +0.033 (CI +0.022..+0.042), repaint12 -1.7%p.
      correctiveLegs != null &&
      correctivePivots &&
      depth < 1 &&
      (() => {
        const rk = (d: LegAnalysis["deep"]) =>
          d === "verified" ? 3 : d === "partial" ? 2 : d === "unchecked" ? 1 : 0;
        const dm = rk(
          motiveDeep ??
            deepGrade(
              slice,
              motiveGrouped ?? motivePivots ?? [],
              ["motive", "corrective", "motive", "corrective", "motive"],
              movePct,
              depth,
            ),
        );
        const dc = rk(
          deepGrade(slice, correctivePivots, ["either", "corrective", "motive"], movePct, depth),
        );
        if (dm > dc && dm >= 2) {
          correctiveLegs = null;
          complex = false;
          return true;
        }
        if (dc > dm && dc >= 2) {
          motiveLegs = null;
          return true;
        }
        return false;
      })()
    ) {
      // resolved by depth-2 subdivision consistency
    } else {
      return done({
        legs: motiveLegs,
        motiveValid: false,
        correctiveValid: false,
        complexValid: false,
        triangleValid: false,
        sliceBars,
        detail: "해상도마다 5파동/3파동이 갈려 확정 불가",
        deep: "unchecked",
      });
    }
  }
  const deepSuffix = (deep: LegAnalysis["deep"]) =>
    deep === "verified"
      ? " · 하위 세분까지 검증"
      : deep === "partial"
        ? " · 하위 세분 일부 확인"
        : deep === "contradicted"
          ? " · 하위 세분 모순"
          : "";
  if (motiveLegs != null) {
    const deep =
      motiveDiagonal != null
        ? "verified"
        : (motiveDeep ??
          deepGrade(
            slice,
            motiveGrouped ?? motivePivots ?? [],
            ["motive", "corrective", "motive", "corrective", "motive"],
            movePct,
            depth,
          ));
    const base =
      motiveDiagonal != null
        ? `5파동 검증 (${diagonalExpanding ? "확장 " : ""}${motiveDiagonal === "ending" ? "종결" : "선행"} 대각삼각형 세분)`
        : motiveLegs === 13
          ? "13파동 (이중 연장 포함) 검증"
          : motiveLegs === 9
            ? "9파동 (연장 포함) 검증"
            : "5파동 검증";
    return done({
      legs: motiveLegs,
      motiveValid: true,
      correctiveValid: false,
      complexValid: false,
      triangleValid: false,
      sliceBars,
      detail: base + deepSuffix(deep),
      diagonal: motiveDiagonal,
      diagonalExpanding: motiveDiagonal != null ? diagonalExpanding : false,
      formKind: motiveDiagonal != null ? "diagonal" : "impulse",
      formLabel:
        motiveDiagonal != null
          ? `${diagonalExpanding ? "확장 " : ""}${motiveDiagonal === "ending" ? "종결" : "선행"} 대각삼각형`
          : motiveLegs === 13
            ? "이중 연장 추진"
            : motiveLegs === 9
              ? "연장 추진"
              : "추진",
      subPoints: motiveGrouped ?? motivePivots ?? undefined,
      deep,
    });
  }
  if (correctiveLegs != null) {
    const deep = deepGrade(
      slice,
      correctivePivots ?? [],
      ["either", "corrective", "either"],
      movePct,
      depth,
    );
    // Actual correction form from A/C subdivision evidence (zigzag
    // 5-3-5 vs flat 3-3-5 vs complex), not the B-retracement proxy
    // alternation used before. Unknown stays unknown.
    let formKind: LegFormKind | null = complex ? "complex" : null;
    let formLabel: string | null = complex ? "복합 조정" : null;
    const cp = correctivePivots as SlicePivot[] | null;
    if (!complex && depth < 1 && cp && cp.length === 4) {
      const subCtx = makeCtx(slice, Math.max(0.1, movePct * 0.1));
      const subLeg = (i: number) => {
        const a = cp[i - 1];
        const b = cp[i];
        return a && b
          ? analyzeLeg(
              subCtx,
              { idx: a.idx, price: a.price, kind: "L", provisional: false },
              { idx: b.idx, price: b.price, kind: "H", provisional: false },
              depth + 1,
            )
          : undefined;
      };
      const q = cp.map((p) => dirSign * lp(p.price));
      const aLen = (q[1] ?? 0) - (q[0] ?? 0);
      const bLen = (q[1] ?? 0) - (q[2] ?? 0);
      const cLen = (q[3] ?? 0) - (q[2] ?? 0);
      if (aLen > 0) {
        const refined = refineCorrectionForm({
          bRet: bLen / aLen,
          cLenRatio: cLen / aLen,
          cBeyondAEnd: (q[3] ?? 0) > (q[1] ?? 0),
          contracting: bLen < aLen && cLen < bLen,
          ev: formEvidence(subLeg(1), subLeg(3)),
        });
        if (refined.label.startsWith("지그재그")) {
          formKind = "zigzag";
          formLabel = refined.label;
        } else if (
          refined.label.startsWith("플랫") ||
          refined.label.startsWith("확장 플랫") ||
          refined.label.startsWith("러닝 플랫") ||
          refined.label.startsWith("플랫형")
        ) {
          formKind = "flat";
          formLabel = refined.label;
        } else if (refined.label.startsWith("복합 조정 W-X-Y")) {
          formKind = "complex";
          formLabel = refined.label;
        }
      }
    }
    return done({
      legs: 3,
      motiveValid: false,
      correctiveValid: true,
      complexValid: complex,
      triangleValid: false,
      sliceBars,
      detail:
        "3파동 검증" +
        (formLabel ? ` (${formLabel})` : "") +
        deepSuffix(deep),
      formKind,
      formLabel,
      subPoints: correctivePivots ?? undefined,
      deep,
    });
  }
  if (complex) {
    const spans: SlicePivot[] = [];
    if (complexPivots) {
      for (const i of [0, 3, 4, 7]) {
        const c = complexPivots[i];
        if (c) spans.push(c);
      }
    }
    const deep = deepGrade(
      slice,
      spans,
      ["corrective", "corrective", "corrective"],
      movePct,
      depth,
    );
    return done({
      legs: 7,
      motiveValid: false,
      correctiveValid: false,
      complexValid: true,
      triangleValid: false,
      sliceBars,
      detail: "7파동 복합 조정 (W-X-Y) 검증" + deepSuffix(deep),
      formKind: "complex",
      formLabel: "복합 조정 W-X-Y",
      subPoints: spans,
      deep,
    });
  }
  const mode =
    counts.length > 0
      ? counts.sort(
          (a, b) =>
            counts.filter((x) => x === b).length - counts.filter((x) => x === a).length,
        )[0] ?? null
      : null;
  return done({
    legs: mode,
    motiveValid: false,
    correctiveValid: false,
    complexValid: false,
      triangleValid: false,
    sliceBars,
    detail:
      mode != null
        ? `내부 구조 불명확 (약 ${mode}파동으로 보임)`
        : "세분 구조 확인 불가",
    formKind: trianglePivots ? "triangle" : null,
    formLabel: trianglePivots ? "삼각형 기하" : null,
    subPoints: trianglePivots ?? undefined,
    deep: "unchecked",
  });
}

type LegExpect = "motive" | "corrective" | "either";

/** Subdivision summary over COMPLETED legs only (the provisional last
 *  leg can still repaint). Two verdicts are kept apart:
 *  - `verified` (internal support): no contradicted leg, passes
 *    outnumber unresolved legs, coverage >= 60%. The trade signal
 *    discounts by grade on top of this.
 *  - `grade === "verified"` (displayed badge): at least two completed
 *    legs and EVERY completed leg checked and passing. A 67% pass
 *    ratio or a single checked leg must never read "세분 검증" — that
 *    loose badge is what made the verdict untrustworthy. */
function subdivisionSummary(
  subdivisions: SubdivisionInfo[],
  provisionalLast: boolean,
): {
  verified: boolean;
  grade: ElliottResult["subdivisionGrade"];
  pass: number;
  warn: number;
  fail: number;
  passRatio: number;
  checked: number;
  completed: number;
  coverage: number;
} {
  const completed = provisionalLast ? subdivisions.slice(0, -1) : subdivisions;
  const checked = completed.filter((s) => s.legs != null);
  const pass = checked.filter((s) => s.status === "pass").length;
  const warn = checked.filter((s) => s.status === "warn").length;
  const fail = checked.filter((s) => s.status === "fail").length;
  const coverage =
    completed.length > 0 ? checked.length / completed.length : 0;
  return {
    // Coverage gate: passes among the CHECKABLE legs are not
    // verification when most completed legs could not be checked at
    // all. Measured live before this gate: 15/43 "verified" counts
    // had coverage under 60% (one at 25% — a single passing leg
    // beside three unverifiable ones), and synthetic triangle
    // recounts whose five impulse legs were all unverifiable read
    // as verified on their correction legs alone.
    verified:
      checked.length > 0 &&
      coverage >= 0.6 &&
      fail === 0 &&
      pass >= 1 &&
      (pass > warn || (pass >= 2 && pass >= warn)),
    grade:
      checked.length === 0
        ? "unknown"
        : completed.length >= 2 &&
            checked.length === completed.length &&
            pass === completed.length
          ? "verified"
          : pass >= 1 && pass >= fail
            ? "partial"
            : "unverified",
    pass,
    warn,
    fail,
    passRatio: checked.length > 0 ? pass / checked.length : 0,
    checked: checked.length,
    completed: completed.length,
    coverage,
  };
}

/** Rule-fit cap when one completed leg's subdivision cleanly
 *  contradicts the count. A flat 58 cap clustered a large share of
 *  live counts at exactly 58 (most monthly primaries, most history
 *  cycles), erasing the difference between one contradicted leg
 *  among seven verified ones and one among two checked. The cap now
 *  grades with the verified share: ~50 when nothing else passes,
 *  ~70 when every other checkable leg passes at full coverage —
 *  still below a fully verified count, so endpoint proportions
 *  cannot outscore a contradicted subdivision. */
function contradictedCap(summary: {
  passRatio: number;
  coverage: number;
}): number {
  return Math.round(50 + 20 * summary.passRatio * summary.coverage);
}

/**
 * Drop Fibonacci targets price has already passed. Targets are computed
 * from the last pivot, but by the time the count is displayed price has
 * often retraced past the first levels (measured: 17/155 targets, and
 * targets[0] — the one labeled 다음 목표 and drawn on mobile — in 6/52
 * counts). A passed level is not a next target. Extreme log extensions
 * (a 2.618 extension of a -76% wave 1 projects near zero) stay listed
 * but are labeled as such instead of reading as ordinary targets.
 */
function filterTargets(
  targets: ElliottResult["targets"],
  lastPivotPrice: number,
  close: number,
  invalidationPrice?: number | null,
): ElliottResult["targets"] {
  return targets
    .filter((t) => t.price > 0 && Number.isFinite(t.price))
    // A target sitting on the invalidation line reads as both
    // "reach this" and "count dead here" (measured: expanding
    // triangle thrust projected exactly onto the D endpoint).
    .filter(
      (t) =>
        invalidationPrice == null ||
        invalidationPrice <= 0 ||
        Math.abs(lp(t.price) - lp(invalidationPrice)) >= 0.0015,
    )
    // A level at the current price is not a target (measured: a
    // corrective A-wave "1.0 of parent leg" target exactly at close,
    // shown as 다음 목표).
    .filter((t) => Math.abs(lp(t.price) - lp(close)) >= 0.0015)
    .filter((t) => {
      const dirT =
        t.dir ?? Math.sign(lp(t.price) - lp(lastPivotPrice));
      if (dirT === 0) return false;
      // Already reached if the last pivot extreme itself is beyond the
      // level in the intended direction (e.g. a 5-wave 0.618 target
      // below the wave-5 high), or if close has crossed it since.
      const pivotBeyond =
        Math.sign(lp(lastPivotPrice) - lp(t.price)) === dirT;
      const closeCrossed =
        Math.sign(lp(close) - lp(t.price)) === dirT &&
        Math.abs(lp(close) - lp(lastPivotPrice)) >
          Math.abs(lp(t.price) - lp(lastPivotPrice));
      return !pivotBeyond && !closeCrossed;
    })
    .map((t) =>
      Math.abs(lp(t.price) - lp(close)) > 1.15
        ? { ...t, label: `${t.label} (극단 확장)` }
        : t,
    )
    // Nearest first, so targets[0] is genuinely the next level even
    // after passed levels are removed from the middle of the list.
    .sort(
      (a, b) =>
        Math.abs(lp(a.price) - lp(close)) -
        Math.abs(lp(b.price) - lp(close)),
    );
}

/** How stale a count is relative to current price: bars since its last
 *  pivot and the log move (%) from that pivot to the current close. */
function staleInfo(
  pivots: Pivot[],
  bars: Bar[],
): { staleBars: number; unexplainedMovePct: number } {
  const last = pivots[pivots.length - 1];
  const close = bars[bars.length - 1]?.c ?? 0;
  if (!last || close <= 0 || last.price <= 0) {
    return { staleBars: 0, unexplainedMovePct: 0 };
  }
  return {
    staleBars: Math.max(0, bars.length - 1 - last.idx),
    unexplainedMovePct: Math.abs(lp(close) - lp(last.price)) * 100,
  };
}

/**
 * Ranking penalty for price action a count does not explain. Time-based
 * staleness alone let a beautiful completed count (INJ monthly, C wave
 * ended 21 bars ago, price since fallen another 28%) outrank every
 * newer structure: the count was presented as the current position
 * while explaining none of the recent move. The penalty scales with
 * the unexplained log move relative to the sensitivity threshold.
 * History candidates are scored as of their end bar (barsAgo ~1), so
 * the barsAgo gate keeps past cycles unpenalized.
 */
function unexplainedPenalty(
  pivots: Pivot[],
  bars: Bar[],
  asOfIdx: number,
  baseThresholdPct: number,
  newCycleDir?: 1 | -1,
): number {
  const last = pivots[pivots.length - 1];
  const close = bars[asOfIdx]?.c ?? 0;
  if (!last || close <= 0 || last.price <= 0) return 0;
  if (asOfIdx - last.idx < 4) return 0;
  const signedMove = lp(close) - lp(last.price);
  const moveLog = Math.abs(signedMove);
  const thrLog = Math.log(1 + baseThresholdPct / 100);
  if (thrLog <= 0) return 0;
  const penalty = Math.min(36, Math.max(0, moveLog / thrLog - 1) * 14);
  // After a COMPLETED cycle, price moving in the new cycle's
  // direction is the next structure forming, not evidence against
  // the completed count (synthetic expanded flat: correction done,
  // bounce under way, yet the full penalty let a recount inside the
  // C leg flip the primary direction). Price running FURTHER in the
  // correction's direction still pays in full — that is the INJ
  // stale case this penalty exists for.
  if (newCycleDir != null && Math.sign(signedMove) === newCycleDir) {
    return penalty * 0.5;
  }
  return penalty;
}

/** Diagonals are position-bound: leading (5-3-5-3-5) subdivides
 *  wave 1 or A of a zigzag, ending (3-3-3-3-3) wave 5 or C. A
 *  verified diagonal in any other leg (3, 2, 4, B, D, E, W/X/Y/Z)
 *  contradicts the count however clean its sub-legs are — the leg
 *  reading was previously accepted as a plain motive pass anywhere,
 *  so a textbook wave-3 diagonal scored as a verified wave 3. */
function diagonalPositionOk(
  diagonal: LegAnalysis["diagonal"],
  label: string | undefined,
): boolean {
  if (!diagonal || diagonal === "geometry" || label == null) return true;
  return diagonal === "leading"
    ? label === "1" || label === "A"
    : label === "5" || label === "C";
}

/** Score adjustment + detail suffix for a diagonal leg reading.
 *  Verified diagonal in its legal position is the rarer structure
 *  (small penalty, like the whole-count diagonal's -6); geometry-only
 *  in a legal position is noted without extra penalty (the warn
 *  already charges); any diagonal reading in an illegal position —
 *  verified or geometry — costs more, because the alternative
 *  explanation is that the degree labels are wrong. */
function diagonalLegAdjustment(
  a: LegAnalysis,
  label: string,
): { penalty: number; note: string } {
  if (!a.diagonal) return { penalty: 0, note: "" };
  const legalPosition = ["1", "5", "A", "C"].includes(label);
  if (a.diagonal === "geometry") {
    return legalPosition
      ? { penalty: 0, note: " · 대각 허용 위치(1·5·A·C)" }
      : {
          penalty: 2,
          note: " · 대각 허용 위치(1·5·A·C)가 아님",
        };
  }
  if (!diagonalPositionOk(a.diagonal, label)) {
    return {
      penalty: 6,
      note: ` · ${a.diagonal === "leading" ? "선행" : "종결"} 대각 허용 위치가 아님`,
    };
  }
  return { penalty: 2, note: "" };
}

/** User-facing flags for diagonal leg readings: a legal-position
 *  diagonal is material information (leading diagonal wave 1 means
 *  wave 2 will be deep and wave 3 explosive; ending diagonal wave
 *  5/C means a sharp reversal follows), and an illegal-position one
 *  is a reason to distrust the labels. Previously both were buried
 *  in the subdivision detail line. */
function diagonalLegFlags(subdivisions: SubdivisionInfo[]): string[] {
  const flags: string[] = [];
  for (const s of subdivisions) {
    if (!s.diagonal) continue;
    const legalPosition = ["1", "5", "A", "C"].includes(s.label);
    if (s.diagonal === "geometry") {
      flags.push(
        legalPosition
          ? `${s.label}파 구간이 ${s.diagonalExpanding ? "확장 " : ""}대각삼각형 기하(겹침·${s.diagonalExpanding ? "발산" : "수렴"})를 보입니다 — 대각 허용 위치라 ${s.label === "1" || s.label === "A" ? "선행" : "종결"} 대각삼각형일 수 있으나 하위 세분은 미검증입니다.`
          : `${s.label}파 구간의 대각삼각형 기하는 허용 위치(1·5·A·C)가 아닙니다 — 등급 라벨이 어긋났을 가능성을 함께 보세요.`,
      );
    } else if (diagonalPositionOk(s.diagonal, s.label)) {
      flags.push(
        `${s.label}파가 ${s.diagonalExpanding ? "확장 " : ""}${s.diagonal === "leading" ? "선행" : "종결"} 대각삼각형으로 세분 검증됐습니다${s.diagonal === "leading" ? " — 이후 조정은 깊고 다음 추진은 강하게 나오는 전형입니다." : " — 종료 후 급격한 되돌림이 전형입니다."}`,
      );
    } else {
      flags.push(
        `${s.label}파 구간의 ${s.diagonal === "leading" ? "선행" : "종결"} 대각삼각형 세분은 허용 위치가 아닙니다 — 카운트 신뢰도를 낮춰 반영했습니다.`,
      );
    }
  }
  return flags;
}

function subdivisionStatus(
  a: LegAnalysis,
  expect: LegExpect,
  label?: string,
  parentTriangle = false,
): SubdivisionInfo["status"] {
  if (a.legs == null) return "na";
  if (!diagonalPositionOk(a.diagonal, label)) {
    return a.sliceBars >= 16 ? "fail" : "warn";
  }
  // Triangles are position-bound: wave 4, B, X, or the final Y/Z of a
  // combination. A verified triangle inside wave 2 (or A/C/D/E, or a
  // triangle's own leg) contradicts the labels however clean it is.
  if (
    a.triangleValid &&
    (parentTriangle ||
      (label != null && !["4", "B", "X", "Y", "Z"].includes(label)))
  ) {
    return a.sliceBars >= 16 ? "fail" : "warn";
  }
  const motiveOk = a.motiveValid;
  const correctiveOk = a.correctiveValid || a.complexValid || a.triangleValid;
  // A clean opposite structure contradicts the count only when the leg
  // had enough bars to resolve subwaves; on short legs the subwaves
  // merge and a 3-leg appearance is unresolved, not a refutation.
  const resolved = a.sliceBars >= 16;
  // A reading whose own sub-legs contradict it (depth-2 recursion)
  // does not pass clean on endpoints alone.
  const contradicted = a.deep === "contradicted";
  if (expect === "motive") {
    if (motiveOk) return contradicted ? "warn" : "pass";
    if (correctiveOk) return resolved ? "fail" : "warn";
    return "warn";
  }
  if (expect === "corrective") {
    if (correctiveOk) return contradicted ? "warn" : "pass";
    if (motiveOk) return resolved ? "fail" : "warn";
    return "warn";
  }
  return motiveOk || correctiveOk ? (contradicted ? "warn" : "pass") : "warn";
}

// ------------------------------------------- correction form consistency --

/**
 * Correction form (zigzag / flat / triangle / complex) is determined
 * by BOTH the B-wave retracement ratio AND the A/C subdivision:
 * zigzag = 5-3-5, flat = 3-3-5, triangle = 3-3-3-3-3. Labeling by
 * ratio alone called A·C both-3-wave structures "zigzag" and 5-wave-A
 * structures "flat". This reconciles the two: the label follows the
 * subdivision evidence when it is decisive, and the score adjusts for
 * agreement or conflict between ratio zone and internal structure.
 */
interface FormEvidence {
  aMotive: boolean;
  aCorr: boolean;
  cMotive: boolean;
  cCorr: boolean;
}

function formEvidence(a?: LegAnalysis, c?: LegAnalysis): FormEvidence {
  return {
    aMotive: a?.motiveValid ?? false,
    aCorr: (a?.correctiveValid || a?.complexValid) ?? false,
    cMotive: c?.motiveValid ?? false,
    cCorr: (c?.correctiveValid || c?.complexValid) ?? false,
  };
}

function refineCorrectionForm(args: {
  bRet: number;
  /** C length / A length, null when C not formed. */
  cLenRatio: number | null;
  /** C ended beyond A end (zigzag/flat completion), null when C is
   *  not formed or still provisional. */
  cBeyondAEnd: boolean | null;
  /** Legs contracting so far (B<A and C<B when formed). */
  contracting: boolean;
  ev: FormEvidence;
}): { label: string; adjust: number; note: string } {
  const { bRet, cLenRatio, cBeyondAEnd, contracting, ev } = args;
  const { aMotive, aCorr, cMotive, cCorr } = ev;
  if (bRet > 1.05) {
    if (aMotive && cMotive) {
      return {
        label: "복합 조정/새 추진 경합",
        adjust: -4,
        note: "A·C 모두 5파동 세분인데 B파가 A파를 크게 되돌려 단일 조정 형태와 맞지 않습니다. 새 추진파동 대안을 함께 보세요.",
      };
    }
    if (cLenRatio != null && cLenRatio > 1) {
      // A flat's C leg is motive (3-3-5). A 3-wave C contradicts the
      // expanded-flat reading — that geometry is an expanding
      // triangle / complex correction wearing flat endpoints
      // (synthetic expanding triangle read as 확장 플랫 on its C-D-E
      // legs because this branch charged nothing for the mismatch).
      if (cCorr && !cMotive) {
        return {
          label: "확장 플랫/복합 조정 경합 (C파 3파동)",
          adjust: -6,
          note: `B파 되돌림 ${pct(bRet)}·C파가 A파 종점을 넘어섰지만 C파가 3파동 세분이라 확장 플랫(3-3-5)이 아닙니다. 확장 삼각형/복합 조정 대안을 함께 보세요 (로그 기준).`,
        };
      }
      return {
        label: "확장 플랫",
        adjust: aCorr && cMotive ? 3 : 0,
        note: `B파가 A파의 ${pct(bRet)} 되돌리고 C파가 A파 종점을 넘어선 확장 플랫입니다 (로그 기준${aCorr && cMotive ? ", A 3파동·C 5파동 세분 일치" : ""}).`,
      };
    }
    if (cLenRatio != null && cBeyondAEnd !== true && aCorr && cMotive) {
      // Running flat: B overshoots the impulse end but C falls short
      // of the A end — strong-trend correction. Without this branch a
      // textbook running flat (A 3-wave, C 5-wave) read as 복합 조정
      // W-X-Y, the opposite implication (correction nearly done vs
      // complex correction still unfolding). cBeyondAEnd is null
      // while C is still provisional: it may yet extend into an
      // expanded flat, so the label says so instead of waiting for
      // confirmation that only arrives after the fact.
      return {
        label: cBeyondAEnd === false ? "러닝 플랫" : "러닝 플랫 (C파 진행 중)",
        adjust: cBeyondAEnd === false ? 2 : 1,
        note: `B파가 A파의 ${pct(bRet)} 되돌려 추진 종점을 넘어섰지만 C파가 A파 종점에 못 미치는 러닝 플랫입니다 (로그 기준, A 3파동·C 5파동 세분 일치${cBeyondAEnd === false ? "" : ", C파가 A파 종점을 넘어서면 확장 플랫으로 전환"}). 강한 추세 속 조정이라 종료 후 추세 재개가 빠른 편입니다.`,
      };
    }
    if (cLenRatio != null && cBeyondAEnd !== true && aCorr) {
      return {
        label: "러닝 플랫/복합 조정 경합",
        adjust: 0,
        note: `B파 되돌림 ${pct(bRet)}로 추진 종점을 넘어섰고 C파가 A파 종점에 못 미칩니다. A파 3파동 세분이라 러닝 플랫 가능성이 있으나 C파 세분 확인이 필요합니다 (로그 기준).`,
      };
    }
    if (cLenRatio == null && aCorr) {
      // C not formed yet: an expanded/running flat is still on the
      // table, so calling it W-X-Y already overstates the evidence.
      return {
        label: "확장 플랫/복합 조정 경합",
        adjust: 0,
        note: `B파 되돌림 ${pct(bRet)}로 A파를 넘어섰습니다. C파가 A파 종점을 넘어서면 확장 플랫, 못 미치면 러닝 플랫/복합 조정으로 갈립니다 (로그 기준).`,
      };
    }
    return {
      label: "복합 조정 W-X-Y 가능성",
      adjust: aCorr || cCorr ? 1 : -2,
      note: `B(X)파 되돌림 ${pct(bRet)}로 단일 조정 형태를 벗어납니다. 이중 지그재그(W-X-Y) 등 복합 조정을 염두에 두세요.`,
    };
  }
  if (bRet >= 0.9) {
    // Flat zone by ratio: A must be 3-wave, C 5-wave.
    if (aMotive && cMotive) {
      return {
        label: "지그재그 (깊은 B파)",
        adjust: -2,
        note: `B파 되돌림 ${pct(bRet)}로 깊지만 A·C 모두 5파동 세분이라 플랫이 아닌 깊은 B파 지그재그로 봅니다 (로그 기준).`,
      };
    }
    if (aMotive) {
      return {
        label: "복합 조정 가능성",
        adjust: -5,
        note: `A파가 5파동 세분이라 B파 되돌림 ${pct(bRet)}인 플랫 형태와 맞지 않습니다. 복합 조정 또는 새 추진을 염두에 두세요.`,
      };
    }
    if (aCorr && cCorr) {
      return {
        label: "삼각형/복합 조정 가능성",
        adjust: -2,
        note: "A·C 모두 3파동 세분이라 플랫(3-3-5)이 아닙니다. 삼각형 또는 복합 조정을 염두에 두세요.",
      };
    }
    return {
      // Without A-3/C-5 subdivision evidence this is a ratio-only
      // estimate; the label must say so like the zigzag branch does.
      label: aCorr && cMotive ? "플랫" : "플랫 (비율 추정)",
      adjust: aCorr && cMotive ? 4 : 0,
      note: `B파가 A파의 ${pct(bRet)} 되돌림 (로그 기준${aCorr && cMotive ? ", A 3파동·C 5파동 세분 일치" : ", A·C 세분 미확인이라 비율 기준 추정"}). 플랫은 B파가 추진 종점 부근까지 되돌리는 형태입니다.`,
    };
  }
  if (bRet >= 0.3) {
    // Zigzag zone by ratio: A and C must both be 5-wave.
    if (aMotive && cMotive) {
      if (cBeyondAEnd === false) {
        return {
          label: "지그재그 (C파 절단 주의)",
          adjust: 1,
          note: "A·C 모두 5파동 세분이지만 C파가 A파 종점을 넘지 못해 절단형입니다. 조정 종료 확인이 필요합니다.",
        };
      }
      return {
        label: "지그재그",
        adjust: 4,
        note: `B파가 A파의 ${pct(bRet)} 되돌림, A·C 모두 5파동 세분으로 지그재그 형태와 일치합니다 (로그 기준).`,
      };
    }
    if (aCorr && cCorr) {
      if (contracting) {
        return {
          label: "삼각형 가능성",
          adjust: 2,
          note: "A·C 모두 3파동 세분이고 다리가 수축 중이라 지그재그가 아닌 삼각형 조정 가능성이 큽니다. D·E파까지 나와야 확정됩니다.",
        };
      }
      if (
        cBeyondAEnd === true ||
        (cLenRatio != null && cLenRatio > 1)
      ) {
        // W and Y are themselves corrective structures (zigzag/flat/
        // triangle at the lower degree) joined by an X bounce: a
        // double combination. Labeling it A-B-C with a -4 "not a
        // zigzag" penalty hid the structure the subdivision evidence
        // actually shows (synthetic double zigzag: A/C both 3-wave
        // deep-verified, C beyond A, read as 복합 조정 가능성).
        return {
          label: "복합 조정 W-X-Y",
          adjust: 2,
          note: `W·Y 모두 3파동 세분이고 Y파가 W파 종점을 넘어선 이중 복합 조정입니다 (X파 되돌림 ${pct(bRet)}, 로그 기준). Y파 종료 후 상위 추세 재개를 봅니다.`,
        };
      }
      return {
        label: "복합 조정 가능성",
        adjust: -4,
        note: "A·C 모두 3파동 세분이라 지그재그(5-3-5)가 아닙니다. 복합 조정을 염두에 두세요.",
      };
    }
    if (aCorr && cMotive) {
      return {
        label: "플랫형 세분 (얕은 B파)",
        adjust: -2,
        note: `A 3파동·C 5파동 세분은 플랫 구조인데 B파 되돌림이 ${pct(bRet)}로 얕습니다. 얕은 B파 플랫 또는 복합 조정을 염두에 두세요.`,
      };
    }
    if (aMotive && cCorr) {
      return {
        label: "복합 조정 가능성 (C파 3파동)",
        adjust: -4,
        note: "C파가 3파동 세분이라 지그재그(5-3-5)가 아닙니다. 복합 조정을 염두에 두세요.",
      };
    }
    if (aCorr) {
      return {
        label: "조정 형태 경합 (A파 3파동)",
        adjust: -3,
        note: "A파가 3파동 세분이라 지그재그가 아닙니다. C파 세분으로 플랫/삼각형/복합이 갈립니다.",
      };
    }
    if (cCorr) {
      return {
        label: "조정 형태 경합 (C파 3파동)",
        adjust: -2,
        note: "C파가 3파동 세분이라 지그재그가 아닙니다. 삼각형/복합 조정을 염두에 두세요.",
      };
    }
    return {
      label: "지그재그",
      adjust: 0,
      note: `B파가 A파의 ${pct(bRet)} 되돌림 (로그 기준, A·C 세분 미확인이라 비율 기준 추정). 지그재그는 C파가 A파 종점을 넘어서는 형태입니다.`,
    };
  }
  // Shallow B: triangle or complex territory — unless both A and C
  // subdivide as motive waves, which is a shallow-B zigzag (B can
  // retrace as little as ~23.6% in a strong correction).
  if (aMotive && cMotive) {
    return {
      label: "지그재그 (얕은 B파)",
      adjust: 1,
      note: `B파 되돌림이 ${pct(bRet)}로 얕지만 A·C 모두 5파동 세분이라 지그재그로 봅니다 (로그 기준).`,
    };
  }
  if (aCorr && cCorr && contracting) {
    return {
      label: "삼각형 가능성",
      adjust: 2,
      note: "A·C 모두 3파동 세분이고 다리가 수축 중입니다. 삼각형은 D·E파까지 나와야 확정됩니다.",
    };
  }
  return {
    label: "복합 조정 가능성",
    adjust: -2,
    note: `B파 되돌림 ${pct(bRet)}로 전형적 형태에서 벗어납니다. 복합 조정을 염두에 두세요.`,
  };
}

/**
 * Diagonal-triangle verification for a wave-4/wave-1 overlap. Strict:
 * converging trendlines and contracting waves in log space, wave 4
 * holding above wave 2, wave-4 leg no longer than wave-2 leg, and EVERY
 * formed leg's subdivision verified — all 3-wave (ending) or
 * 5-3-5-3-5 (leading). Unverifiable subdivision rejects the overlap;
 * geometry alone never passes.
 */
export function verifyDiagonal(
  pivots: Pivot[],
  q: number[],
  legs: LegAnalysis[],
): { ok: boolean; type: string | null } {
  const L = pivots.length;
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const w2len = (q[1] ?? 0) - (q[2] ?? 0);
  const w3 = (q[3] ?? 0) - (q[2] ?? 0);
  const w4len = (q[3] ?? 0) - (q[4] ?? 0);
  const w5 = L >= 6 ? (q[5] ?? 0) - (q[4] ?? 0) : null;
  if ((q[4] ?? 0) <= (q[2] ?? 0)) return { ok: false, type: null };
  if ((q[4] ?? 0) <= (q[0] ?? 0)) return { ok: false, type: null };
  const i1 = pivots[1]?.idx ?? 0;
  const i2 = pivots[2]?.idx ?? 0;
  const i3 = pivots[3]?.idx ?? 0;
  const i4 = pivots[4]?.idx ?? 0;
  if (i3 <= i1 || i4 <= i2) return { ok: false, type: null };
  const slope13 = ((q[3] ?? 0) - (q[1] ?? 0)) / (i3 - i1);
  const slope24 = ((q[4] ?? 0) - (q[2] ?? 0)) / (i4 - i2);
  const contracting =
    w3 < w1 &&
    (w5 == null || (w5 < w3 && w5 < w1)) &&
    w4len <= w2len * 1.1 &&
    slope24 > slope13;
  const expanding =
    w3 > w1 &&
    w3 <= w1 * 1.9 &&
    (w5 == null || (w5 > w3 && w5 <= w3 * 1.9)) &&
    w4len > w2len &&
    w4len <= w2len * 1.9 &&
    slope24 < slope13;
  if (!contracting && !expanding) return { ok: false, type: null };
  const formed = Math.min(L - 1, 5);
  const formedLegs = legs.slice(0, formed);
  if (formedLegs.length < 4 || formedLegs.some((a) => a.legs == null)) {
    return { ok: false, type: null }; // unverifiable subdivision: no overlap
  }
  const suffix = L < 6 ? " (5파 형성 전)" : "";
  const prefix = expanding ? "확장 " : "";
  const allThree = formedLegs.every((a) => a.correctiveValid && !a.motiveValid);
  if (allThree) return { ok: true, type: `${prefix}종결 대각삼각형${suffix}` };
  const leading = formedLegs.every((a, i) =>
    i % 2 === 0
      ? a.motiveValid && !a.correctiveValid
      : a.correctiveValid && !a.motiveValid,
  );
  if (leading) return { ok: true, type: `${prefix}선행 대각삼각형${suffix}` };
  return { ok: false, type: null };
}

// ------------------------------------------------------------ guidelines --

interface GuidelineOut {
  score: number;
  items: ElliottRule[];
}

/** Guideline (non-hard-rule) checks: alternation form, channeling,
 *  equality/extension, depth, time proportion, volume, RSI divergence,
 *  truncation. Small score contributions; displayed in the wave panel. */
function guidelines(
  pivots: Pivot[],
  q: number[],
  ctx: ScanCtx,
  diagonal: boolean,
  legAnalyses: LegAnalysis[] = [],
): GuidelineOut {
  const L = pivots.length;
  const items: ElliottRule[] = [];
  let score = 0;
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const r2 = L >= 3 ? ((q[1] ?? 0) - (q[2] ?? 0)) / w1 : null;
  const w3 = L >= 4 ? (q[3] ?? 0) - (q[2] ?? 0) : null;
  const r4 = L >= 5 && w3 ? ((q[3] ?? 0) - (q[4] ?? 0)) / w3 : null;
  const w5 = L >= 6 ? (q[5] ?? 0) - (q[4] ?? 0) : null;
  const dur = (i: number) => (pivots[i]?.idx ?? 0) - (pivots[i - 1]?.idx ?? 0);
  const form = (r: number, dCorr: number, dPrev: number) =>
    r >= 0.5 && dCorr <= dPrev * 1.6 ? "급격형" : "횡보형";

  // Alternation: actual internal form when classified (zigzag =
  // sharp; flat/triangle/complex = sideways). The depth/duration
  // proxy is only a fallback and is labeled as an estimate.
  if (r2 != null && r4 != null) {
    const leg2 = legAnalyses[1];
    const leg4 = legAnalyses[3];
    const sharpSide = (a?: LegAnalysis) =>
      a?.formKind === "zigzag"
        ? "급격형"
        : a?.formKind === "flat" ||
            a?.formKind === "triangle" ||
            a?.formKind === "complex"
          ? "횡보형"
          : null;
    const s2 = sharpSide(leg2);
    const s4 = sharpSide(leg4);
    if (s2 && s4) {
      const differ = s2 !== s4;
      score += differ ? 5 : -3;
      items.push({
        label: "교대 법칙 (2파와 4파는 다른 형태)",
        status: differ ? "pass" : "warn",
        detail: `2파 ${leg2?.formLabel ?? s2}(${s2}) vs 4파 ${leg4?.formLabel ?? s4}(${s4}) · 실제 내부 형태 기준`,
        group: "guide",
      });
    } else {
      const f2 = form(r2, dur(2), dur(1));
      const f4 = form(r4, dur(4), dur(3));
      const differ = f2 !== f4;
      score += differ ? 3 : Math.abs(r2 - r4) > 0.15 ? 1 : -1;
      items.push({
        label: "교대 법칙 (2파와 4파는 다른 형태)",
        status: differ ? "pass" : "warn",
        detail: `2파 ${leg2?.formLabel ?? f2} (되돌림 ${pct(r2)}, ${dur(2)}봉) vs 4파 ${leg4?.formLabel ?? f4} (되돌림 ${pct(r4)}, ${dur(4)}봉) · 내부 형태 미확정이라 깊이·기간 추정`,
        group: "guide",
      });
    }
  } else {
    items.push({
      label: "교대 법칙 (2파와 4파는 다른 형태)",
      status: "na",
      detail: "2·4파 미완성",
      group: "guide",
    });
  }

  // Channeling: 1-3 and 2-4 trendlines roughly parallel; wave 5 ends
  // near the channel line through wave 3 parallel to 2-4.
  if (L >= 5 && w3) {
    const i1 = pivots[1]?.idx ?? 0;
    const i2 = pivots[2]?.idx ?? 0;
    const i3 = pivots[3]?.idx ?? 0;
    const i4 = pivots[4]?.idx ?? 0;
    const slope13 = i3 > i1 ? ((q[3] ?? 0) - (q[1] ?? 0)) / (i3 - i1) : 0;
    const slope24 = i4 > i2 ? ((q[4] ?? 0) - (q[2] ?? 0)) / (i4 - i2) : 0;
    const parallel =
      slope13 !== 0 && slope24 / slope13 >= 0.4 && slope24 / slope13 <= 2.5;
    let detail = `1-3선 기울기 대비 2-4선 ${slope13 !== 0 ? (slope24 / slope13).toFixed(2) : "-"}배`;
    let status: ElliottRule["status"] = parallel ? "pass" : "warn";
    if (parallel) score += 2;
    if (L >= 6) {
      const i5 = pivots[5]?.idx ?? 0;
      const channelQ = (q[3] ?? 0) + slope24 * (i5 - i3);
      const signedOff = (q[5] ?? 0) - channelQ;
      const tol = 0.18 * w1;
      const channelSide =
        (pivots[1]?.price ?? 0) > (pivots[0]?.price ?? 0) ? "상단" : "하단";
      if (Math.abs(signedOff) <= tol) {
        score += 3;
        detail += ` · 5파가 채널 ${channelSide} 부근에서 종료`;
        status = "pass";
      } else if (signedOff > tol) {
        const triangle4 = legAnalyses[3]?.formKind === "triangle";
        score += triangle4 ? 2 : -1;
        detail += triangle4
          ? " · 4파 삼각형 뒤 채널 throw-over (전형적)"
          : " · 채널 throw-over (과열 이탈)";
        status = triangle4 ? "pass" : "warn";
      } else {
        score -= 2;
        detail += " · 채널 throw-under (5파가 채널에 못 미침, 추진 약화)";
        status = "warn";
      }
    }
    items.push({ label: "채널링 (1-3선·2-4선 평행 채널)", status, detail, group: "guide" });
  } else {
    items.push({
      label: "채널링 (1-3선·2-4선 평행 채널)",
      status: "na",
      detail: "4파 미형성",
      group: "guide",
    });
  }

  // Extension position + equality (wave 5 ≈ wave 1 when wave 3 extends).
  const lens: [string, number][] = [["1파", w1]];
  if (w3 != null) lens.push(["3파", w3]);
  if (w5 != null) lens.push(["5파", w5]);
  const sorted = [...lens].sort((a, b) => b[1] - a[1]);
  const extended =
    sorted.length >= 2 && (sorted[0]?.[1] ?? 0) >= 1.618 * (sorted[1]?.[1] ?? Infinity)
      ? sorted[0]?.[0]
      : null;
  if (w5 != null && w3 != null) {
    const eq = w5 / w1;
    const equal = eq >= 0.8 && eq <= 1.25;
    if (extended === "3파" && equal) score += 3;
    else if (equal) score += 1.5;
    items.push({
      label: "균등성·연장 위치",
      status: equal || extended ? "pass" : "warn",
      detail: `${extended ? `${extended} 연장` : "연장 파동 없음"} · 5파/1파 ${eq.toFixed(2)}배${extended === "3파" ? " (3파 연장 시 5파≈1파가 전형)" : ""}`,
      group: "guide",
    });
  } else if (w3 != null) {
    items.push({
      label: "균등성·연장 위치",
      status: extended ? "pass" : "na",
      detail: `${extended ? `${extended} 연장 진행` : "연장 여부 미확정"} · 3파/1파 ${(w3 / w1).toFixed(2)}배`,
      group: "guide",
    });
  } else {
    items.push({
      label: "균등성·연장 위치",
      status: "na",
      detail: "3파 미형성",
      group: "guide",
    });
  }

  // Depth guideline: wave 4 typically retraces ~38.2% of wave 3 and
  // ends in the territory of the prior wave 4 (of one degree less).
  if (r4 != null) {
    const near = Math.abs(r4 - 0.382) <= 0.15;
    if (near) score += 2;
    // Depth territory: wave 4 typically ends in the price territory
    // of the prior wave 4 of one degree less (inside wave 3's
    // subdivision, subPoints[4] is that lower-degree wave-4 end).
    const w3sub = legAnalyses[2]?.subPoints;
    const prior4 = w3sub && w3sub.length >= 6 ? w3sub[4] : undefined;
    let territory = "";
    let territoryOk: boolean | null = null;
    if (prior4 && w3) {
      const dir = (pivots[1]?.price ?? 0) >= (pivots[0]?.price ?? 0) ? 1 : -1;
      const prior4Q = dir * Math.log(Math.max(1e-12, prior4.price));
      const gap = ((q[4] ?? 0) - prior4Q) / w3;
      territoryOk = Math.abs(gap) <= 0.18;
      if (territoryOk) score += 2;
      else if (gap < -0.3) score -= 2;
      territory = territoryOk
        ? " · 직전 하위 4파 영역에서 종료"
        : gap > 0.18
          ? " · 직전 하위 4파 영역보다 얕음"
          : " · 직전 하위 4파 영역보다 깊음";
    }
    items.push({
      label: "깊이 가이드라인 (4파는 3파의 38.2% 부근)",
      status: near || territoryOk ? "pass" : "warn",
      detail: `4파 되돌림 ${pct(r4)}${r2 != null ? ` · 2파 되돌림 ${pct(r2)}` : ""}${territory}`,
      group: "guide",
    });
  } else {
    items.push({
      label: "깊이 가이드라인 (4파는 3파의 38.2% 부근)",
      status: "na",
      detail: "4파 미형성",
      group: "guide",
    });
  }

  // Time proportion: wave durations within Fibonacci-ish bounds.
  if (L >= 4) {
    const ratio = dur(3) / Math.max(1, dur(1));
    const ok = ratio >= 0.3 && ratio <= 3.5;
    if (!ok) score -= 2;
    let detail = `3파 기간은 1파의 ${ratio.toFixed(2)}배 (${dur(1)}봉 → ${dur(3)}봉)`;
    if (L >= 9) {
      const impDur = (pivots[5]?.idx ?? 0) - (pivots[0]?.idx ?? 0);
      const corrDur = (pivots[8]?.idx ?? 0) - (pivots[5]?.idx ?? 0);
      detail += ` · 조정 기간은 추진의 ${(corrDur / Math.max(1, impDur)).toFixed(2)}배`;
      if (corrDur < impDur * 0.2) score -= 2;
    }
    items.push({
      label: "시간 비례",
      status: ok ? "pass" : "warn",
      detail,
      group: "guide",
    });
  } else {
    items.push({ label: "시간 비례", status: "na", detail: "3파 미형성", group: "guide" });
  }

  // Volume: wave 3 strongest, wave 5 weaker than wave 3.
  const avgVol = (i: number) => {
    const a = pivots[i - 1]?.idx ?? 0;
    const b = pivots[i]?.idx ?? 0;
    if (b <= a) return 0;
    return ((ctx.volPrefix[b] ?? 0) - (ctx.volPrefix[a] ?? 0)) / (b - a);
  };
  const v1 = avgVol(1);
  if (L >= 4 && v1 > 0) {
    const v3 = avgVol(3);
    let detail = `평균 거래량 3파는 1파의 ${(v3 / v1).toFixed(2)}배`;
    let status: ElliottRule["status"] = v3 > v1 ? "pass" : "warn";
    score += v3 > v1 ? 2 : -1;
    if (L >= 6 && v3 > 0) {
      const v5 = avgVol(5);
      detail += ` · 5파는 3파의 ${(v5 / v3).toFixed(2)}배`;
      if (v5 < v3) score += 1.5;
      else if (v5 > v3 * 1.3) {
        score -= 1.5;
        status = "warn";
      }
    }
    items.push({ label: "거래량 (3파 최대 · 5파 감소)", status, detail, group: "guide" });
  } else {
    items.push({
      label: "거래량 (3파 최대 · 5파 감소)",
      status: "na",
      detail: v1 <= 0 ? "거래량 데이터 없음 (지수 등)" : "3파 미형성",
      group: "guide",
    });
  }

  // RSI divergence at wave 5 vs wave 3. The sign follows the impulse
  // direction: in a DOWN impulse divergence is price making a lower
  // low while RSI makes a HIGHER low. (The old check always demanded
  // r5 < r3, rewarding momentum continuation as "divergence" in down
  // impulses and never detecting the real thing.)
  if (L >= 6) {
    const r3 = ctx.rsiSeries[pivots[3]?.idx ?? 0];
    const r5 = ctx.rsiSeries[pivots[5]?.idx ?? 0];
    if (r3 != null && r5 != null) {
      const dirSign = (pivots[1]?.price ?? 0) > (pivots[0]?.price ?? 0) ? 1 : -1;
      const div =
        (q[5] ?? 0) > (q[3] ?? 0) &&
        (dirSign === 1 ? r5 < r3 - 3 : r5 > r3 + 3);
      if (div) score += 1.5;
      items.push({
        label: "RSI 다이버전스 (5파 vs 3파)",
        status: div ? "pass" : "warn",
        detail: `RSI 3파 종점 ${r3.toFixed(0)} → 5파 종점 ${r5.toFixed(0)}${div ? (dirSign === 1 ? " · 가격은 높고 RSI는 낮음 (5파 성숙 신호)" : " · 가격은 낮고 RSI는 높음 (5파 성숙 신호)") : ""}`,
        group: "guide",
      });
    } else {
      items.push({
        label: "RSI 다이버전스 (5파 vs 3파)",
        status: "na",
        detail: "RSI 계산 구간 부족",
        group: "guide",
      });
    }
  } else {
    items.push({
      label: "RSI 다이버전스 (5파 vs 3파)",
      status: "na",
      detail: "5파 미형성",
      group: "guide",
    });
  }

  // Truncation.
  const truncation = L >= 6 && (q[5] ?? 0) <= (q[3] ?? 0);
  items.push({
    label: "5파 절단(truncation) 여부",
    status: L < 6 ? "na" : truncation ? "warn" : "pass",
    detail:
      L < 6
        ? "5파 미형성"
        : truncation
          ? "절단 발생 — 추세 약화"
          : "5파가 3파 종점 돌파",
    group: "guide",
  });
  if (diagonal) score -= 0; // diagonal penalty applied by caller
  return { score, items };
}

/**
 * Recency terms scaled by the count's own leg duration. A fixed
 * 40-bar decay treated a structure whose legs run 36 bars each as
 * stale one leg after its final pivot: a textbook impulse+zigzag
 * (rule 95, C ended 36 bars ago, small bounce since) lost to a
 * recount of its own C leg as a fresh impulse (rule 76) purely on
 * the +44 live-recency bonus, flipping the phase bias. Measured on
 * subdivided synthetic structures, every completed correction
 * (flat/triangle/zigzag) was recounted this way. Decay now spans
 * ~1.6 average legs (floored at the old 40 bars so short-leg counts
 * are unchanged, capped at 160 so ancient counts still decay), and
 * the per-bar / per-year stale penalties scale by the same factor.
 */
function recencyTerms(args: {
  pivots: Pivot[];
  barsAgo: number;
  elapsedYears: number;
  includesLivePivot: boolean;
  completeCycle: boolean;
  unexplained: number;
}): { pos: number; neg: number } {
  const { pivots, barsAgo, elapsedYears } = args;
  const first = pivots[0];
  const last = pivots[pivots.length - 1];
  const avgLegBars =
    first && last && pivots.length > 1
      ? (last.idx - first.idx) / (pivots.length - 1)
      : 25;
  const decay = Math.min(160, Math.max(40, avgLegBars * 1.6));
  const scale = 40 / decay;
  const pos =
    22 * Math.exp(-barsAgo / decay) +
    (args.includesLivePivot
      ? 14
      : args.completeCycle
        ? 14 * Math.exp(-barsAgo / decay)
        : 0);
  const neg =
    -barsAgo * 0.45 * scale -
    Math.max(0, barsAgo - decay * 1.5) * 0.25 * scale -
    Math.min(70, Math.max(0, elapsedYears) * 18 * scale) -
    args.unexplained;
  return { pos, neg };
}

/**
 * Magnitude ranking term. The old linear term saturated at 14 for
 * both a grand impulse (log 0.9) and a recount of its last leg
 * (log 0.29), so size never differentiated the two readings and
 * recency decided alone. Beyond the old saturation point the term
 * now grows logarithmically (+10 per doubling, capped at 32): a
 * structure explaining several times more price movement ranks
 * ahead of its own sub-leg recount, without letting grand-degree
 * counts run away (the resolution penalty still applies).
 * Slope 8->10 / cap 28->32 in round 11 (pre-registered 2026-12-16,
 * DATA-PLAN.md): dev seeds 11001-11120 count F1 +0.020, repaint12
 * -2.5%p; fresh holdout 12001-12300 F1 0.576 -> 0.586 (+0.010,
 * paired bootstrap 95% CI +0.001..+0.021, 6 wins / 0 losses /
 * 294 ties), repaint12 22.0% -> 21.7%. Synthetic truth only; the
 * effect is concentrated in a few degree-choice flips.
 */
function magnitudeTerm(moveLog: number, baseThresholdPct: number): number {
  const ratio =
    moveLog / Math.max(0.001, ((baseThresholdPct / 100) * 6));
  if (ratio <= 1) return 14 * Math.max(0, ratio);
  return Math.min(32, 14 + 10 * Math.log2(ratio));
}

/**
 * Ranking term for internal subdivision verification. Endpoint
 * proportions alone let a recount of one leg's sub-pivots (legs too
 * short to check, checked=0) outrank the verified parent structure
 * on recency; verified subdivision is the strongest evidence a
 * count is the real degree, so it ranks explicitly: +8 when every
 * checkable completed leg passes, -8 when none do, -8 when nothing
 * is checkable at all (a recount of sub-pivots whose legs are too
 * short to verify must not beat the verified parent on recency
 * alone; measured synthetic: unverifiable recounts inside the final
 * leg outranked textbook expanded-flat/double-zigzag counts).
 */
function subdivisionTerm(
  subdivisions: SubdivisionInfo[],
  provisionalLast: boolean,
): number {
  const summary = subdivisionSummary(subdivisions, provisionalLast);
  if (summary.checked === 0) return -8;
  // Scale by coverage and charge for the unverifiable share: a
  // recount whose impulse legs cannot be checked (coverage ~0.44,
  // every checkable leg passing) previously collected the same +8
  // as the fully verified parent structure and outranked it on
  // completeness. Full coverage + all pass stays +8; half coverage
  // + all pass is +1; low coverage is a net demerit.
  const base = (summary.passRatio * 2 - 1) * 8;
  return Math.round(base * summary.coverage - (1 - summary.coverage) * 6);
}

/**
 * Ranking weights calibrated against labeled counts (bench/, pre-
 * registered holdout A/B 2026-12-16, bench/PREREG.md). On 300
 * held-out synthetic structures with known counts, rule fit at full
 * weight plus the live-recency bonus and the per-point completeness
 * credit picked lower-degree recounts of the latest leg over the
 * correct count (the correct count was in the candidate pool at
 * 93% of cutoffs but ranked first far less often). Rule x0.5,
 * recency x0.25, completeness x0 raised count F1 0.417 -> 0.459
 * (paired 95% CI +0.035..+0.050) and cut 12-bar repaint 2.0%p.
 * Magnitude, resolution, weak-fit cliff, merge and subdivision
 * terms keep weight 1 (their earlier halving tests were rejected).
 */
const RANK_W_RULE = 0.5;
const RANK_W_RECENCY = 0.25;
/** Completeness x-0.25 (rounds 9-10, pre-registered holdouts
 *  2026-12-16): a per-point penalty, not a credit. Lower-degree
 *  recounts of the latest leg carry more legs and collect more
 *  rule-fit points, so each extra pivot pays ~0.3 ranking points.
 *  x-0.5 scored higher on its holdout (F1 +0.040) but broke the
 *  running-triangle textbook case, so x-0.25 was re-registered and
 *  confirmed on 300 fresh textbook-subdivision seeds (9001-9300):
 *  count F1 0.526 -> 0.550 (paired CI +0.021..+0.030), 12-bar
 *  repaint 29.6% -> 28.3%, together with the cap raise below;
 *  v1 guardrail F1 +0.011, repaint12 -0.3%p. Synthetic truth only. */
const RANK_W_COMPLETENESS = -0.25;

/** Merged-pivot candidates scored per scan. 1200 -> 3000 (pre-
 *  registered holdout A/B 2026-12-16): at 1200 a near-exact count
 *  was missing from the pool at 7% of cutoffs (2.6% at 3000+); 12-bar
 *  repaint 40.2% -> 34.9% (paired 95% CI -6.0..-4.2%p), count F1
 *  +0.006. Cost: +15% on the synthetic benchmark, +35% on S&P
 *  monthly windows, up to ~+50% on a 1600-bar random-walk
 *  walk-forward. 3000 -> 6000 in round 9 (same holdout as the
 *  completeness penalty above; combined runtime +~20%). */
const MERGED_SEQ_CAP = 6000;

/** Ranking total decomposition. Every component is exposed so the
 *  displayed 순위값 can be re-added by hand: ruleRank (rule fit x
 *  RANK_W_RULE) + recency + magnitude + completeness + weak-fit
 *  cliff + resolution penalty + merge + subdivision. recency and
 *  completeness are stored already weighted. `rule` stays the raw
 *  rule-fit score shown as 규칙 적합. */
function rankParts(
  ruleScore: number,
  recency: number,
  magnitude: number,
  pointCount: number,
  resolutionMult: number,
  merges = 0,
  subdivision = 0,
): ElliottResult["scoreParts"] {
  const parts = {
    rule: ruleScore,
    ruleRank: Math.round(ruleScore * RANK_W_RULE * 10) / 10,
    recency: Math.round(recency * RANK_W_RECENCY),
    magnitude: Math.round(magnitude),
    completeness:
      Math.round((pointCount - 2) * 1.25 * RANK_W_COMPLETENESS * 10) / 10,
    weakCliff: -Math.max(0, 35 - ruleScore) * 1.5,
    resolution: -Math.round(resolutionPenalty(resolutionMult) * 10) / 10,
    // Each merged leg is an extra interpretive step (skipped pivots
    // read as subdivision): a merged count must beat the plain
    // consecutive reading by a margin, not by construction. Without
    // it, simple textbook structures were over-merged (A-B-C read as
    // one merged A leg + live B) because the merged leg collects a
    // subdivision pass the plain legs cannot.
    merge: -Math.round(merges * 1.2 * 10) / 10,
    subdivision: Math.round(subdivision),
    total: 0,
  };
  parts.total = Math.round(
    parts.ruleRank +
      parts.recency +
      parts.magnitude +
      parts.completeness +
      parts.weakCliff +
      parts.resolution +
      parts.merge +
      parts.subdivision,
  );
  return parts;
}

// ------------------------------------------------------------- candidates --

interface Candidate {
  pivots: Pivot[];
  dir: 1 | -1;
  ruleScore: number;
  recency: number;
  magnitude: number;
  total: number;
  parts: ElliottResult["scoreParts"];
  diagonal: boolean;
  diagonalType: string | null;
  diagonalPositionKnown: boolean;
  /** Correction is a running triangle (B beyond the impulse end). */
  runningTriangle: boolean;
  /** Correction is a barrier triangle (B and D end at the same level). */
  barrierTriangle: boolean;
  /** Correction is an expanding triangle (legs grow, boundaries diverge). */
  expandingTriangle: boolean;
  /** Correction is a triple combination W-X-Y-X-Z (labels override). */
  combination: boolean;
  /** Correction is a double combination W-X-Y (labels override). */
  doubleCombination: boolean;
  /** Pivot labels; LABELS unless the correction is W-X-Y-X-Z. */
  labels: string[];
  subdivisions: SubdivisionInfo[];
  legAnalyses: LegAnalysis[];
}

interface ScoreOpts {
  asOfIdx: number;
  includesLivePivot: boolean;
  minImpulseMult: number;
  diagonalAllowed: boolean;
  diagonalPositionKnown: boolean;
  /** Parent leg this count subdivides, when known: a leading diagonal
   *  only fits wave 1/A, an ending diagonal only wave 5/C. */
  diagonalLegLabel?: string | null;
  /** Sensitivity-base threshold for magnitude ranking. */
  baseThresholdPct?: number;
  /** Scan resolution multiplier this candidate was found at; coarse
   *  resolutions pay a ranking penalty (see resolutionPenalty). */
  resolutionMult?: number;
  /** Pivot merges in this candidate (ranking penalty, see rankParts). */
  merges?: number;
}

function scoreCandidate(
  pivots: Pivot[],
  ctx: ScanCtx,
  opts: ScoreOpts,
): Candidate | null {
  const L = pivots.length;
  const p0 = pivots[0];
  const p1 = pivots[1];
  if (!p0 || !p1) return null;
  const dir: 1 | -1 = p1.price > p0.price ? 1 : -1;
  const q = pivots.map((p) => dir * lp(p.price));
  const lastPivot = pivots[L - 1];
  if (!lastPivot) return null;
  const barsAgo = opts.asOfIdx - lastPivot.idx;
  if (barsAgo > 240) return null;

  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  if (w1 <= 0) return null;
  const impulseLog = Math.max(...q.slice(0, Math.min(L, 6))) - (q[0] ?? 0);
  const impulsePct = (Math.exp(impulseLog) - 1) * 100;
  if (impulsePct < ctx.thresholdPct * opts.minImpulseMult) return null;

  // Stale penalty is uncapped and time-based: a beautiful monthly
  // count that completed three years ago must not outrank a modest
  // count that explains current price. (Bar counts alone treat 33
  // monthly bars like 33 daily bars.)
  const elapsedYears =
    ((ctx.bars[opts.asOfIdx]?.t ?? 0) - (ctx.bars[lastPivot.idx]?.t ?? 0)) /
    (365.25 * 86400);
  // A just-completed full cycle (A-B-C done at L=9, triangle/triple
  // done at L=11) is as current as a live provisional pivot: price
  // sitting just past its final confirmed pivot is the next structure
  // starting, not evidence the count is stale. Without this credit
  // the +18 live bonus alone let a weaker recount inside the
  // correction (rule 70, ending at the provisional bounce) outrank
  // the completed textbook count (rule 82, ended 8 bars earlier) and
  // flipped the phase bias. The credit decays with barsAgo and the
  // unexplained-move penalty still punishes price running away.
  const completeCycle = L === 9 || L === 11;
  const { pos: recencyPos, neg: recencyNeg } = recencyTerms({
    pivots,
    barsAgo,
    elapsedYears,
    includesLivePivot: opts.includesLivePivot,
    completeCycle,
    unexplained: unexplainedPenalty(
      pivots,
      ctx.bars,
      opts.asOfIdx,
      opts.baseThresholdPct ?? ctx.thresholdPct,
      completeCycle ? dir : undefined,
    ),
  });
  const magnitude = magnitudeTerm(
    impulseLog,
    opts.baseThresholdPct ?? ctx.thresholdPct,
  );

  let rule = 34 + Math.min(6, L - 2);
  let w3: number | null = null;
  let diagonal = false;
  let diagonalType: string | null = null;
  let runningTriangle = false;
  let barrierTriangle = false;
  let expandingTriangle = false;
  let combination = false;
  let doubleCombination = false;
  // Subdivision analysis is the expensive part and most candidates
  // die on geometry first (merged-pass candidates especially), so
  // compute leg analyses lazily on first use.
  let legAnalysesCache: LegAnalysis[] | null = null;
  const legAnalysesOf = (): LegAnalysis[] => {
    if (!legAnalysesCache) {
      legAnalysesCache = [];
      for (let i = 1; i < L; i++) {
        const from = pivots[i - 1];
        const to = pivots[i];
        if (from && to) legAnalysesCache.push(analyzeLeg(ctx, from, to));
      }
    }
    return legAnalysesCache;
  };

  if (L >= 3) {
    const r2 = ((q[1] ?? 0) - (q[2] ?? 0)) / w1;
    if (r2 >= 1) return null; // hard rule
    // A very shallow wave 2 is a guideline violation (strong-trend /
    // running-flat territory), not a hard rule: penalize, don't reject
    // and recount wave 3 as a new wave 1.
    if (r2 <= 0.05) rule -= 9;
    rule += 7 * fibCloseness(r2, FIB_RETRACE.slice(1));
    if (r2 > 0.786) rule -= 6;
  }
  if (L >= 4) {
    w3 = (q[3] ?? 0) - (q[2] ?? 0);
    if (w3 <= 0) return null;
    const p3Confirmed = !pivots[3]?.provisional;
    if (p3Confirmed && (q[3] ?? 0) <= (q[1] ?? 0)) return null;
    if ((q[3] ?? 0) <= (q[1] ?? 0)) rule -= 8;
    rule += 7 * fibCloseness(w3 / w1, FIB_EXT);
    if (w3 >= w1) rule += 4;
    if (w3 >= 1.618 * w1) rule += 3;
    if (w3 > 2.618 * w1) rule -= 7;
  }
  if (L >= 5) {
    if (w3 == null) return null;
    const r4 = ((q[3] ?? 0) - (q[4] ?? 0)) / w3;
    if (r4 >= 1) return null;
    if (r4 <= 0.03) rule -= 7; // shallow wave 4: guideline, not hard rule
    rule += 6 * fibCloseness(r4, FIB_RETRACE.slice(0, 4));
    if ((q[4] ?? 0) <= (q[1] ?? 0)) {
      if (!opts.diagonalAllowed) return null;
      const verdict = verifyDiagonal(pivots, q, legAnalysesOf());
      if (!verdict.ok) return null;
      // Type must fit the position: leading diagonal subdivides wave
      // 1/A, ending diagonal wave 5/C. The opposite pairing is not a
      // diagonal at all, however clean the geometry.
      const legLabel = opts.diagonalLegLabel ?? null;
      if (legLabel === "1" || legLabel === "A") {
        if (!(verdict.type ?? "").includes("선행")) return null;
      } else if (legLabel === "5" || legLabel === "C") {
        if (!(verdict.type ?? "").includes("종결")) return null;
      }
      diagonal = true;
      diagonalType = verdict.type;
      rule -= (verdict.type ?? "").startsWith("확장") ? 10 : 6;
      if (!opts.diagonalPositionKnown) rule -= 3;
    }
  }
  if (L >= 6) {
    if (w3 == null) return null;
    const w5 = (q[5] ?? 0) - (q[4] ?? 0);
    if (w5 <= 0) return null;
    if (w3 < w1 && w3 < w5) return null; // hard rule
    if ((q[5] ?? 0) <= (q[1] ?? 0)) return null; // 5파가 1파 종점에도 못 미침
    if (w3 >= w1 && w3 >= w5) rule += 5;
    rule += 6 * fibCloseness(w5 / w1, [0.618, 1, 1.618]);
    if ((q[5] ?? 0) <= (q[3] ?? 0)) rule -= 4; // truncation
  }
  if (L >= 7) {
    const impulse = (q[5] ?? 0) - (q[0] ?? 0);
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    if (aLen <= 0 || impulse <= 0) return null;
    if (aLen > impulse) return null; // A파가 추진을 100% 초과 되돌림 = 조정 아님
    rule += 5 * fibCloseness(aLen / impulse, FIB_RETRACE.slice(1));
  }
  if (L >= 8) {
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    if (bLen <= 0 || aLen <= 0) return null;
    const bRet = bLen / aLen;
    rule +=
      5 *
      Math.max(
        fibCloseness(bRet, [0.382, 0.5, 0.618]),
        fibCloseness(bRet, [0.9, 1, 1.05]),
      );
    // 단일 조정 형태를 벗어남 (복합 조정 영역). 단, D파까지 나온 러닝
    // 삼각형은 B파가 A파보다 길 수 있어 아래 삼각형 판정에서 거른다.
    if (bRet > 1.45 && L < 10) return null;
    // D파까지 형성된 경우 러닝 삼각형일 수 있어 감점을 절반으로.
    const bPenaltyScale = L >= 10 ? 0.5 : 1;
    if (bRet > 1.25) rule -= 10 * bPenaltyScale;
    else if (bRet > 1.05) rule -= 6 * bPenaltyScale; // 확장 플랫/복합 조정 영역은 감점
  }
  if (L >= 9) {
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    const cLen = (q[7] ?? 0) - (q[8] ?? 0);
    if (cLen <= 0 || aLen <= 0) return null;
    if ((q[8] ?? 0) < (q[0] ?? 0)) return null; // 조정 전체가 추진 시작점 아래 = 추세 반전
    rule += 6 * fibCloseness(cLen / aLen, [0.618, 1, 1.618]);
    // A C wave beyond 2.618x A is no longer a correction leg; it is
    // the next impulse being mislabeled as correction.
    if (cLen / aLen > 2.618) rule -= 8;
    else if (cLen / aLen > 1.9) rule -= 3;
    if (cLen < bLen && (q[8] ?? 0) > (q[6] ?? 0)) rule += 2;
  }
  if (L >= 8 && L < 10) {
    // Form consistency: B retracement zone vs A/C subdivision
    // (zigzag 5-3-5, flat 3-3-5, triangle 3-3-3). Per-leg checks
    // accept either structure for A/C; this cross-check is what
    // keeps a both-3-wave correction from scoring as a zigzag.
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    const cLen = L >= 9 ? (q[7] ?? 0) - (q[8] ?? 0) : null;
    if (aLen > 0) {
      const refined = refineCorrectionForm({
        bRet: bLen / aLen,
        cLenRatio: cLen != null ? cLen / aLen : null,
        cBeyondAEnd:
          L < 9
            ? null
            : (q[8] ?? 0) < (q[6] ?? 0)
              ? true
              : pivots[8]?.provisional
                ? null
                : false,
        contracting: bLen < aLen && (cLen == null || cLen < bLen),
        ev: formEvidence(legAnalysesOf()[5], legAnalysesOf()[7]),
      });
      rule += refined.adjust;
      if (L === 9 && refined.label === "복합 조정 W-X-Y") {
        doubleCombination = true;
        rule -= 2; // double combinations are uncommon
      }
    }
  }
  if (L >= 10) {
    // D wave exists only inside a triangle A-B-C-D-E: contracting
    // (each leg shorter, C holds above A end, D below B end) or
    // running (B overshoots the impulse end and is the longest leg,
    // then C/D/E contract and the A-C / B-D boundaries converge).
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    const cLen = (q[7] ?? 0) - (q[8] ?? 0);
    const dLen = (q[9] ?? 0) - (q[8] ?? 0);
    if (dLen <= 0) return null;
    const i6 = pivots[6]?.idx ?? 0;
    const i7 = pivots[7]?.idx ?? 0;
    const i8 = pivots[8]?.idx ?? 0;
    const i9 = pivots[9]?.idx ?? 0;
    const slopeAC = i8 > i6 ? ((q[8] ?? 0) - (q[6] ?? 0)) / (i8 - i6) : 0;
    const slopeBD = i9 > i7 ? ((q[9] ?? 0) - (q[7] ?? 0)) / (i9 - i7) : 0;
    const contracting =
      bLen < aLen &&
      cLen < bLen &&
      dLen < cLen &&
      (q[8] ?? 0) > (q[6] ?? 0) &&
      (q[9] ?? 0) < (q[7] ?? 0) &&
      slopeBD < slopeAC;
    // Running-triangle caps: B overshoots the impulse end only
    // modestly. Without a cap, any new impulse leg after a shallow A
    // was absorbed as a "running triangle B" — measured live: NVDA
    // 1999 B at 3.1x the wave-5 price (B/A 4.53, overshoot 3.53x A),
    // TSLA 2020 B/A 4.47, ^GSPC 2020 B/A 3.54, all labeled triangle
    // corrections inside tiny impulses. A genuine running B (AAPL
    // 2008: B/A 1.59, overshoot 0.59x A) stays inside these bounds.
    const running =
      bLen > aLen &&
      bLen <= aLen * 2 &&
      (q[7] ?? 0) > (q[5] ?? 0) &&
      (q[7] ?? 0) - (q[5] ?? 0) <= aLen * 0.75 &&
      cLen < bLen &&
      dLen < cLen &&
      slopeBD < slopeAC;
    // Barrier triangle: B ends at the impulse end and D ends at the
    // B level (the B-D boundary is flat), while A-C converges. It
    // fell between the two existing forms — bLen ~= aLen fails
    // contracting's bLen < aLen, and B not beyond the impulse end
    // fails running — so a textbook barrier triangle was rejected
    // at D and recounted as a fresh A wave inside the triangle.
    const barrier =
      Math.abs((q[7] ?? 0) - (q[5] ?? 0)) <= aLen * 0.12 &&
      Math.abs((q[9] ?? 0) - (q[7] ?? 0)) <= bLen * 0.12 &&
      bLen <= aLen * 1.15 &&
      cLen < bLen &&
      dLen < cLen &&
      (q[8] ?? 0) > (q[6] ?? 0) &&
      slopeBD < slopeAC;
    // Expanding triangle: every leg longer than the last and each
    // extreme beyond the previous same-side extreme (B beyond the
    // impulse end, C beyond A, D beyond B). The rarest triangle;
    // without it a textbook expanding triangle was recounted as a
    // fresh impulse starting inside the correction. Bounded leg
    // growth (<=1.9x) keeps a new impulse from being absorbed.
    const expanding =
      bLen > aLen &&
      cLen > bLen &&
      dLen > cLen &&
      bLen <= aLen * 1.9 &&
      cLen <= bLen * 1.9 &&
      dLen <= cLen * 1.9 &&
      (q[7] ?? 0) > (q[5] ?? 0) &&
      (q[8] ?? 0) < (q[6] ?? 0) &&
      (q[9] ?? 0) > (q[7] ?? 0) &&
      slopeBD > slopeAC;
    // Triple combination W-X-Y-X-Z: the A-B-C legs are W-X-Y, the
    // "D" leg is the second X (a countertrend bounce retracing
    // 10-90% of Y, not beyond Y's start) and "E" is Z. X waves
    // that retrace nearly all of W belong to flats/triangles, so
    // the first X must stay shallow; Y and Z each carry the
    // correction beyond the previous corrective extreme (or at
    // least 0.618 of it). Without this, a triple zigzag was
    // recounted as a new impulse inside Y.
    const x1Ret = aLen > 0 ? bLen / aLen : 0;
    const x2Ret = cLen > 0 ? dLen / cLen : 0;
    const triple =
      x1Ret >= 0.1 &&
      x1Ret <= 0.9 &&
      x2Ret >= 0.1 &&
      x2Ret <= 0.9 &&
      (q[9] ?? 0) < (q[7] ?? 0) &&
      ((q[8] ?? 0) < (q[6] ?? 0) || cLen >= aLen * 0.618);
    if (!contracting && !running && !barrier && !expanding && !triple) {
      return null;
    }
    runningTriangle = running && !contracting && !barrier;
    barrierTriangle = barrier && !contracting;
    expandingTriangle =
      expanding && !contracting && !running && !barrier;
    combination =
      triple && !contracting && !running && !barrier && !expanding;
    if (runningTriangle) rule -= 4; // rarer form
    if (barrierTriangle) rule -= 2;
    if (expandingTriangle) {
      rule -= 8; // rarest form; endpoints alone must not win easily
      rule += 4 * fibCloseness(dLen / cLen, [1.272, 1.618]);
    } else if (combination) {
      rule -= 6; // triple combinations are uncommon
      rule +=
        3 * fibCloseness(x2Ret, [0.382, 0.5, 0.618]) +
        3 * fibCloseness(cLen / aLen, [0.618, 1, 1.618]);
    } else {
      rule += 4 * fibCloseness(dLen / cLen, [0.618, 0.786]);
    }
  }
  if (L >= 11) {
    const dLen = (q[9] ?? 0) - (q[8] ?? 0);
    const eLen = (q[9] ?? 0) - (q[10] ?? 0);
    if (eLen <= 0) return null;
    if (combination) {
      // Z leg: beyond the Y extreme (or >=0.618 of Y) but the whole
      // correction still holds above the impulse origin.
      const yLen = (q[7] ?? 0) - (q[8] ?? 0);
      if ((q[10] ?? 0) < (q[0] ?? 0)) return null;
      if ((q[10] ?? 0) >= (q[8] ?? 0) && eLen < yLen * 0.618) return null;
      if (eLen > yLen * 2.618) rule -= 8;
      rule += 4 * fibCloseness(eLen / yLen, [0.618, 1, 1.618]);
    } else if (expandingTriangle) {
      if (eLen <= dLen) return null; // legs keep expanding
      if ((q[10] ?? 0) >= (q[8] ?? 0)) return null; // E beyond C
      if (eLen > dLen * 1.9) return null;
      rule += 4 * fibCloseness(eLen / dLen, [1.272, 1.618]);
    } else {
      if (eLen >= dLen) return null; // contracting/barrier/running legs keep contracting
      if (!runningTriangle && (q[10] ?? 0) <= (q[8] ?? 0)) {
        return null; // E holds above C in a contracting triangle
      }
      rule += 4 * fibCloseness(eLen / dLen, [0.618, 0.786]);
    }
  }
  for (let i = 1; i < L; i++) {
    const dur = (pivots[i]?.idx ?? 0) - (pivots[i - 1]?.idx ?? 0);
    const legMove = Math.abs((q[i] ?? 0) - (q[i - 1] ?? 0));
    // A 1-bar wave is noise only when the move is small; a 1-week 30%
    // crash leg is a real wave.
    if (dur < 2 && legMove < 2 * Math.log(1 + ctx.thresholdPct / 100)) {
      rule -= 1.5;
    }
  }

  // Subdivision: expectation depends on diagonal verdict and triangle.
  const endingDiagonal = diagonal && (diagonalType ?? "").includes("종결");
  const triangle = L >= 10;
  const labels = combination
    ? ["0", "1", "2", "3", "4", "5", "W", "X", "Y", "X", "Z"].slice(0, L)
    : doubleCombination
      ? ["0", "1", "2", "3", "4", "5", "W", "X", "Y"].slice(0, L)
      : LABELS.slice(0, L);
  const subdivisions: SubdivisionInfo[] = [];
  let subScore = 0;
  let failCount = 0;
  for (let i = 1; i < L; i++) {
    const label = labels[i] ?? "?";
    const a = legAnalysesOf()[i - 1];
    if (!a) continue;
    let expect: LegExpect;
    if (label === "1" || label === "3" || label === "5") {
      expect = endingDiagonal ? "corrective" : "motive";
    } else if (label === "A" || label === "C") {
      expect = triangle ? "corrective" : "either";
    } else {
      // B/D/E and every W/X/Y/Z leg subdivide correctively (W/Y/Z
      // are themselves zigzags/flats/triangles at the lower degree).
      expect = "corrective";
    }
    const status = subdivisionStatus(a, expect, label);
    const diagAdj = diagonalLegAdjustment(a, label);
    subScore -= diagAdj.penalty;
    subdivisions.push({
      label,
      expected:
        expect === "motive" ? "5파동" : expect === "corrective" ? "3파동" : "3·5파동",
      legs: a.legs,
      status,
      detail: a.detail + diagAdj.note,
      diagonal: a.diagonal ?? null,
      diagonalExpanding: a.diagonalExpanding ?? false,
      formKind: a.formKind ?? null,
      formLabel: a.formLabel ?? null,
    });
    if (status === "pass") subScore += a.deep === "verified" ? 3.5 : 2.5;
    else if (status === "warn") {
      // Unclear structure inside a COMPLETED leg is a real demerit;
      // the still-forming last leg gets the lighter penalty.
      const completedLeg = !(i === L - 1 && pivots[i]?.provisional);
      subScore -= completedLeg ? 3 : 1.25;
    } else if (status === "fail") {
      const completedLeg = !(i === L - 1 && pivots[i]?.provisional);
      // Triangle/diagonal claims are strict: one completed leg with
      // a clean opposite structure rejects the whole reading.
      if (completedLeg && ((triangle && !combination && i >= 6) || diagonal)) {
        return null;
      }
      // Elsewhere: heavy penalty, two contradicted legs reject.
      subScore -= 10;
      failCount++;
    } else {
      // Unverifiable completed leg: a leg long enough to resolve
      // subwaves that shows none is evidence this is a recount of a
      // larger leg's sub-pivots, not a degree leg. The old -0.5 let
      // five such legs hide behind a 95 cap.
      const dur = (pivots[i]?.idx ?? 0) - (pivots[i - 1]?.idx ?? 0);
      const completedLeg = !(i === L - 1 && pivots[i]?.provisional);
      if (completedLeg && dur >= 8) subScore -= 1.5;
      else if (completedLeg) subScore -= 0.5;
    }
  }
  if (failCount >= 2) return null;
  rule += Math.max(-28, Math.min(14, subScore));
  rule += guidelines(pivots, q, ctx, diagonal, legAnalysesOf()).score;

  // Collapsed-correction overshoot: the final corrective leg (2/4/A/
  // C/E/Y/Z) whose interior already traded beyond the leg's start
  // extreme has swallowed the next parent-level leg — an expanded
  // flat's B overshoot read as one merged A leg ("A파 진행 중" at
  // fit 92, synthetic), an expanding triangle's D peak inside a
  // W-X-Y Y leg, a wave-3 start inside a still-labeled wave 2. The
  // leg's own subdivision can still verify (an expanded flat inside
  // A is legal), so this is a rarity penalty, not a rejection: the
  // reading that labels the overshoot at this degree must win by
  // default, not lose to the collapse that dodges the form penalty.
  const lastLabel = labels[L - 1] ?? "";
  if (["2", "4", "A", "C", "E", "Y", "Z"].includes(lastLabel) && L >= 3) {
    const legStart = pivots[L - 2];
    const legEnd = pivots[L - 1];
    const startQ = q[L - 2] ?? 0;
    const legLen = Math.abs((q[L - 1] ?? 0) - startQ);
    if (legStart && legEnd && legLen > 0) {
      let overshoot = 0;
      for (let i = legStart.idx + 1; i < legEnd.idx; i++) {
        const b = ctx.bars[i];
        if (!b) continue;
        const extremeQ = dir * lp(dir === 1 ? b.h : b.l);
        overshoot = Math.max(overshoot, extremeQ - startQ);
      }
      if (overshoot > 0.015) {
        rule -= Math.min(16, 6 + 40 * (overshoot / legLen));
      }
    }
  }

  // One leg with a clean opposite internal structure caps the fit:
  // endpoint proportions cannot outscore a contradicted subdivision.
  // Low subdivision coverage caps it too: a structure most of whose
  // completed legs cannot be checked has not earned a top fit,
  // however clean its endpoint proportions are.
  const covSummary = subdivisionSummary(subdivisions, lastPivot.provisional);
  const coverageCap =
    covSummary.completed >= 6 && covSummary.coverage < 0.34
      ? 64
      : covSummary.completed >= 4 && covSummary.coverage < 0.5
        ? 74
        : 95;
  const ruleScore = Math.max(
    5,
    Math.min(failCount >= 1 ? contradictedCap(covSummary) : coverageCap, Math.round(rule)),
  );
  // Recency is a consistency filter (does the count explain current
  // price?), not a quality bonus: its positive part scales with rule
  // fit, so a weak live wiggle (fit 34) cannot outrank a strong
  // just-completed count (fit 70) on recency alone. The stale
  // penalty stays unscaled. Completeness: at the same end pivot, the
  // count explaining more waves wins over a truncated recount.
  const recency = recencyPos * Math.min(1, ruleScore / 55) + recencyNeg;
  const parts = rankParts(
    ruleScore,
    recency,
    magnitude,
    L,
    opts.resolutionMult ?? 1,
    opts.merges ?? 0,
    subdivisionTerm(subdivisions, lastPivot.provisional),
  );
  return {
    pivots,
    dir,
    ruleScore,
    recency: parts.recency,
    magnitude: parts.magnitude,
    total: parts.total,
    parts,
    diagonal,
    diagonalType,
    diagonalPositionKnown: opts.diagonalPositionKnown,
    runningTriangle,
    barrierTriangle,
    expandingTriangle,
    combination,
    doubleCombination,
    labels,
    subdivisions,
    legAnalyses: legAnalysesOf(),
  };
}

/** Invalidation/form line for an impulse candidate, in price terms. */
function impulseInvalidation(
  cand: Candidate,
  bars: Bar[],
): ElliottResult["invalidation"] {
  const pts = cand.pivots;
  const L = pts.length;
  const dir = cand.dir;
  const q = pts.map((p) => dir * lp(p.price));
  const price = (qv: number) => Math.exp(dir * qv);
  const lastClose = bars[bars.length - 1]?.c ?? 0;
  const lastQ = dir * lp(lastClose);
  const up = dir === 1;
  const lastLabel = cand.labels[L - 1] ?? "?";
  const mk = (
    qv: number,
    label: string,
    violated: boolean,
    kind: "invalidation" | "form" = "invalidation",
    withDir = false,
  ): ElliottResult["invalidation"] => ({
    price: price(qv),
    label,
    violated,
    kind,
    breakDir: (withDir ? dir : -dir) as 1 | -1,
  });
  switch (lastLabel) {
    case "1":
      return mk(q[0] ?? 0, "시작점 이탈 시 카운트 무효", lastQ < (q[0] ?? 0));
    case "2":
      return mk(q[0] ?? 0, "1파 100% 되돌림 시 무효", lastQ < (q[0] ?? 0));
    case "3":
      return mk(q[2] ?? 0, "2파 종점 이탈 시 무효", lastQ < (q[2] ?? 0));
    case "4":
      return cand.diagonal
        ? mk(q[2] ?? 0, "대각삼각형 — 2파 종점 이탈 시 무효", lastQ < (q[2] ?? 0))
        : mk(
            q[1] ?? 0,
            "1파 영역 진입 시 무효 (대각삼각형 제외)",
            lastQ < (q[1] ?? 0),
          );
    case "5":
      // Crossing the wave-4 end after a wave-5 extreme means wave 5
      // most likely ENDED (correction starting) — it does not break a
      // hard rule, so this is a form/confirmation line, not an
      // invalidation. (Labeling it 무효화선 overstates the rule.)
      return mk(
        q[4] ?? 0,
        "4파 종점 이탈 시 5파 종료 확인 (카운트 무효 아님)",
        lastQ < (q[4] ?? 0),
        "form",
      );
    case "A":
      return mk(
        q[5] ?? 0,
        `5파 ${up ? "고점" : "저점"} 돌파 시 조정 카운트 무효 (연장 가능)`,
        lastQ > (q[5] ?? 0),
        "invalidation",
        true,
      );
    case "B":
      return mk(
        q[6] ?? 0,
        "A파 종점 이탈 시 지그재그 형태 확정 (무효화선이 아님)",
        lastQ < (q[6] ?? 0),
        "form",
      );
    case "C":
      return mk(q[7] ?? 0, "B파 종점 돌파 시 C파 무효", lastQ > (q[7] ?? 0), "invalidation", true);
    case "D":
      // Expanding triangle: D must exceed B, so the break that kills
      // it is falling back through the C end, not crossing B.
      return cand.expandingTriangle
        ? mk(q[8] ?? 0, "C파 종점 이탈 시 확장 삼각형 무효", lastQ < (q[8] ?? 0))
        : mk(q[7] ?? 0, "B파 종점 돌파 시 삼각형 무효", lastQ > (q[7] ?? 0), "invalidation", true);
    case "E":
      return mk(
        q[9] ?? 0,
        cand.expandingTriangle
          ? "D파 종점 돌파 시 확장 삼각형 무효"
          : "D파 종점 돌파 시 삼각형 무효",
        lastQ > (q[9] ?? 0),
        "invalidation",
        true,
      );
    case "Y":
      return mk(q[7] ?? 0, "X파 종점 돌파 시 Y파 무효", lastQ > (q[7] ?? 0), "invalidation", true);
    case "X":
      // Second X of a triple combination: retracing beyond Y's
      // start means it is not an X wave.
      return mk(q[7] ?? 0, "Y파 시작점 돌파 시 X파 무효", lastQ > (q[7] ?? 0), "invalidation", true);
    case "Z":
      return mk(q[9] ?? 0, "X파 종점 돌파 시 Z파 무효", lastQ > (q[9] ?? 0), "invalidation", true);
    default:
      return null;
  }
}

/** A confirmed last pivot far behind current price: the count
 *  describes the previous structure. Same thresholds as the stale
 *  flag, so the wave name, the flag and the badge cannot disagree
 *  (TSLA weekly read "C파 진행 중" in the headline while its own
 *  flag said 직전 구조). */
function isStaleCount(
  pivots: Pivot[],
  bars: Bar[],
  thresholdPct: number,
): boolean {
  const last = pivots[pivots.length - 1];
  if (!last || last.provisional) return false;
  const stale = staleInfo(pivots, bars);
  return stale.staleBars >= 15 || stale.unexplainedMovePct > thresholdPct * 1.5;
}

function waveStateSuffix(
  pivots: Pivot[],
  bars: Bar[],
  thresholdPct?: number,
): string {
  const L = pivots.length;
  const last = pivots[L - 1];
  if (!last || last.provisional) return "진행 중";
  if (thresholdPct != null && isStaleCount(pivots, bars, thresholdPct)) {
    return "종료 · 새 구조 미확정";
  }
  // A confirmed pivot only means price reversed once by the threshold.
  // If close has since pushed beyond that endpoint in the leg's own
  // direction, the wave is extending again — calling it "완료" would
  // contradict the current price (SOL weekly A endpoint 65.20 with
  // price at 57.09 read as A complete).
  const prev = pivots[L - 2];
  const close = bars[bars.length - 1]?.c;
  if (prev && close != null) {
    const legDir = Math.sign(lp(last.price) - lp(prev.price));
    if (legDir !== 0 && Math.sign(lp(close) - lp(last.price)) === legDir) {
      return "진행 중";
    }
  }
  return "완료 · 전환 대기";
}

function impulseCurrentWave(
  cand: Candidate,
  bars: Bar[],
  thresholdPct?: number,
): string {
  const L = cand.pivots.length;
  const lastLabel = cand.labels[L - 1] ?? "?";
  const name = /^[1-5]$/.test(lastLabel) ? `${lastLabel}파` : `${lastLabel}파(조정)`;
  const stale =
    thresholdPct != null && isStaleCount(cand.pivots, bars, thresholdPct);
  return `${stale ? "직전 구조 · " : ""}${cand.dir === 1 ? "상승" : "하락"} 추진 · ${name} ${waveStateSuffix(cand.pivots, bars, thresholdPct)}`;
}

/** Next-wave bias of an impulse count from its last pivot label —
 *  the impulse branch of wavePhase, factored out for alternates
 *  (which carry no ElliottResult to run wavePhase on). */
function impulseLabelBias(dir: 1 | -1, lastLabel: string): 1 | 0 | -1 {
  if (lastLabel === "5") return 0;
  if (["A", "B", "W", "X"].includes(lastLabel)) return dir === 1 ? -1 : 1;
  return dir;
}

function toAlternate(
  cand: Candidate,
  bars: Bar[],
  thresholdPct: number,
): AlternateCount {
  const inv = impulseInvalidation(cand, bars);
  const origin = cand.pivots[0];
  const stale = staleInfo(cand.pivots, bars);
  // Alternates carry no flags list, so caveats the primary shows as
  // flags (wave 3 not yet beyond wave 1, truncation) ride on the
  // alternate's name instead of being silently dropped.
  const q = cand.pivots.map((p) => cand.dir * lp(p.price));
  let waveName = impulseCurrentWave(cand, bars, thresholdPct);
  if (cand.pivots.length >= 4 && (q[3] ?? 0) <= (q[1] ?? 0)) {
    waveName += ` · 3파 1파 ${cand.dir === 1 ? "고점" : "저점"} 미돌파`;
  } else if (cand.pivots.length >= 6 && (q[5] ?? 0) <= (q[3] ?? 0)) {
    waveName += " · 5파 절단";
  }
  return {
    direction: cand.dir,
    bias: impulseLabelBias(
      cand.dir,
      cand.labels[cand.labels.length - 1] ?? "?",
    ),
    currentWave: waveName,
    score: cand.ruleScore,
    total: Math.round(cand.total),
    parts: cand.parts,
    staleBars: stale.staleBars,
    unexplainedMovePct: stale.unexplainedMovePct,
    points: cand.pivots.map((pt, i) => ({
      label: cand.labels[i] ?? "?",
      t: bars[pt.idx]?.t ?? 0,
      price: pt.price,
    })),
    originT: origin ? (bars[origin.idx]?.t ?? 0) : 0,
    originPrice: origin?.price ?? 0,
    invalidation: inv
      ? { price: inv.price, label: inv.label, kind: inv.kind, breakDir: inv.breakDir }
      : null,
    target: nearestAlternateTarget(
      impulseTargetLevels(cand).targets,
      cand.pivots[cand.pivots.length - 1]?.price ?? 0,
      bars,
      inv?.price,
    ),
  };
}

/** Nearest unreached target of an alternate, filtered exactly like
 *  the primary's target list so both are scored on the same kind of
 *  level in the walk-forward decomposition. */
function nearestAlternateTarget(
  rawTargets: ElliottResult["targets"],
  lastPivotPrice: number,
  bars: Bar[],
  invalidationPrice?: number | null,
): AlternateCount["target"] {
  const close = bars[bars.length - 1]?.c ?? 0;
  const filtered = filterTargets(rawTargets, lastPivotPrice, close, invalidationPrice);
  const t = filtered[0];
  if (!t || t.dir == null) return null;
  return { price: t.price, dir: t.dir };
}

// ------------------------------------------------------------ result build --

/** Near-tie alternate warning. Measured live: 17/65 degree counts had
 *  an alternate within 6 ranking points of the primary — the primary
 *  is then a coin-flip that repaints on the next pivot (weak-fit
 *  counts flip direction within 1-5 bars), yet only the fit+15
 *  strong-alternate case warned. A same-direction, same-position
 *  alternate is the same reading at another origin and does not
 *  count as a competing interpretation. */
function closeAlternateFlag(
  alternates: AlternateCount[],
  primaryTotal: number,
  primaryDir: 1 | -1,
  primaryLastLabel: string,
  exclude: AlternateCount | null,
): string | null {
  const alt = alternates.find(
    (a) =>
      a !== exclude &&
      a.total >= primaryTotal - 6 &&
      (a.direction !== primaryDir ||
        (a.points[a.points.length - 1]?.label ?? "") !== primaryLastLabel),
  );
  if (!alt) return null;
  return `대안 카운트(${alt.currentWave})의 순위값 ${alt.total}가 선택 카운트 ${Math.round(primaryTotal)}와 근접합니다 — 어느 카운트가 맞는지는 다음 피벗 확정으로 갈릴 수 있으니 대안을 함께 보세요.`;
}

/**
 * Correction classification for an impulse candidate (log ratios;
 * triangle D/E and W-X-Y aware). Shared by the current count and by
 * past-cycle history so a completed cycle's form — including a
 * running triangle whose B/A exceeds the single-correction cap —
 * is labeled instead of appearing as an unexplained rule exception.
 */
function correctionOf(
  cand: Candidate,
): { type: string; detail: string } | null {
  const pts = cand.pivots;
  const L = pts.length;
  if (L < 7) return null;
  const q = pts.map((p) => cand.dir * lp(p.price));
  const impulse = (q[5] ?? 0) - (q[0] ?? 0);
  if (impulse <= 0) return null;
  const aLen = (q[5] ?? 0) - (q[6] ?? 0);
  const aRet = aLen / impulse;
  if (L >= 10) {
    if (cand.combination) {
      return {
        type:
          L >= 11
            ? "삼중 조정 W-X-Y-X-Z"
            : "삼중 조정 진행 중 (두 번째 X파)",
        detail:
          "W-X-Y 뒤에 두 번째 X파가 나와 삼중 조정(트리플 지그재그/쓰리)으로 이어지는 구조입니다. Z파 종료 후 상위 추세 재개를 봅니다.",
      };
    }
    if (cand.expandingTriangle) {
      return {
        type:
          L >= 11
            ? "확장 삼각형 조정 (A-B-C-D-E)"
            : "확장 삼각형 조정 진행 중 (D파)",
        detail:
          "다리가 점점 길어지고 경계선이 벌어지는 확장 삼각형입니다. 가장 드문 삼각형이라 새 추진파동 대안 카운트와 함께 보세요. E파 종료 후 상위 추세 방향 thrust가 나올 수 있습니다.",
      };
    }
    return cand.runningTriangle
      ? {
          type: L >= 11 ? "러닝 삼각형 조정 (A-B-C-D-E)" : "러닝 삼각형 조정 진행 중 (D파)",
          detail:
            "B파가 추진 종점을 넘어선 러닝 삼각형입니다. 이후 다리가 수축하고 경계선이 수렴해야 성립하며, E파 종료 후 상위 추세 방향 thrust가 나오는 경우가 많습니다.",
        }
      : cand.barrierTriangle
        ? {
            type: L >= 11 ? "배리어 삼각형 조정 (A-B-C-D-E)" : "배리어 삼각형 조정 진행 중 (D파)",
            detail:
              "B파와 D파가 같은 가격대에서 끝나는 배리어 삼각형입니다. B-D 경계선은 수평이고 A-C 경계선이 수렴합니다. E파 종료 후 상위 추세 방향 thrust가 나오는 경우가 많습니다.",
          }
        : {
          type: L >= 11 ? "삼각형 조정 (A-B-C-D-E)" : "삼각형 조정 진행 중 (D파)",
          detail:
            "A→B→C→D 다리가 수축하는 삼각형 조정입니다. E파 종료 후 상위 추세 방향으로 강한 움직임(thrust)이 나오는 경우가 많습니다.",
        };
  }
  if (cand.doubleCombination) {
    return {
      type: "복합 조정 W-X-Y",
      detail:
        "W·Y가 각각 지그재그/플랫/삼각형 세분을 가진 이중 복합 조정입니다. Y파 종료 후 상위 추세 재개를 보며, 두 번째 X파가 나오면 삼중 조정으로 이어집니다.",
    };
  }
  if (L === 7) {
    return {
      type: "A파 진행 중",
      detail: `추진파동의 ${pct(aRet)} 되돌림 (로그 기준). B파 반등 폭과 A파 세분(5파동이면 지그재그, 3파동이면 플랫/삼각형)으로 형태가 갈립니다.`,
    };
  }
  // Form label reconciles B retracement with A/C subdivision
  // evidence (zigzag 5-3-5, flat 3-3-5, triangle 3-3-3).
  const bLen = (q[7] ?? 0) - (q[6] ?? 0);
  const bRet = aLen > 0 ? bLen / aLen : 0;
  const cLen = L >= 9 ? (q[7] ?? 0) - (q[8] ?? 0) : null;
  const refined = refineCorrectionForm({
    bRet,
    cLenRatio: cLen != null && aLen > 0 ? cLen / aLen : null,
    cBeyondAEnd:
      L < 9
        ? null
        : (q[8] ?? 0) < (q[6] ?? 0)
          ? true
          : pts[8]?.provisional
            ? null
            : false,
    contracting: bLen < aLen && (cLen == null || cLen < bLen),
    ev: formEvidence(cand.legAnalyses[5], cand.legAnalyses[7]),
  });
  return {
    type: refined.label,
    detail:
      refined.note +
      (cLen != null && aLen > 0
        ? ` C파는 A파의 ${(cLen / aLen).toFixed(2)}배입니다.`
        : ""),
  };
}

/** Current-wave detail text + raw (unfiltered) Fibonacci target
 *  levels for an impulse candidate. Shared by the primary result
 *  builder and toAlternate so an alternate's nearest target is
 *  computed by exactly the same formulas as the primary's — the
 *  walk-forward decomposition scores alternates with the same
 *  target/invalidation ordering test as primaries. */
function impulseTargetLevels(cand: Candidate): {
  detail: string;
  targets: ElliottResult["targets"];
} {
  const { dir } = cand;
  const pts = cand.pivots;
  const L = pts.length;
  const q = pts.map((pt) => dir * lp(pt.price));
  const price = (qv: number) => Math.exp(dir * qv);
  const up = dir === 1;
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const w3 = L >= 4 ? (q[3] ?? 0) - (q[2] ?? 0) : null;
  const w5 = L >= 6 ? (q[5] ?? 0) - (q[4] ?? 0) : null;
  const impulse = L >= 6 ? (q[5] ?? 0) - (q[0] ?? 0) : null;
  const truncation = L >= 6 && (q[5] ?? 0) <= (q[3] ?? 0);
  const lens: [string, number][] = [["1파", w1]];
  if (w3 != null) lens.push(["3파", w3]);
  if (w5 != null) lens.push(["5파", w5]);
  const sortedLens = [...lens].sort((a, b) => b[1] - a[1]);
  const extendedWave =
    sortedLens.length >= 2 &&
    (sortedLens[0]?.[1] ?? 0) >= 1.618 * (sortedLens[1]?.[1] ?? Infinity)
      ? sortedLens[0]?.[0]
      : null;
  const lastLabel = cand.labels[L - 1] ?? "?";
  let currentDetail = "";
  const targets: ElliottResult["targets"] = [];
  const addTargets = (base: number, len: number, ratios: number[], what: string) => {
    for (const r of ratios) {
      targets.push({
        price: price(base + len * r),
        label: `${what} ${r}`,
        dir: (Math.sign(len) * dir) as 1 | -1,
      });
    }
  };
  if (lastLabel === "1") {
    currentDetail = `1파 ${up ? "상승" : "하락"} 후 2파 조정 진입 여부를 보는 구간입니다.`;
    addTargets(q[1] ?? 0, -w1, [0.382, 0.5, 0.618, 0.786], "2파 되돌림");
  } else if (lastLabel === "2") {
    currentDetail = `2파 조정 구간. 61.8% 되돌림 부근에서 ${up ? "반등" : "반락"}하면 3파 시작 신호입니다.`;
    addTargets(q[1] ?? 0, -w1, [0.5, 0.618, 0.786], "2파 되돌림");
  } else if (lastLabel === "3") {
    currentDetail =
      extendedWave === "3파"
        ? "3파 연장 구간. 연장 파동은 내부 5파 구조를 다시 만들 수 있습니다."
        : `3파 구간. 가장 강한 파동으로 1파 ${up ? "고점" : "저점"} 돌파가 확인 포인트입니다.`;
    addTargets(q[2] ?? 0, w1, [1.618, 2.618, 4.236], "3파 목표 (1파 대비)");
  } else if (lastLabel === "4") {
    currentDetail = cand.diagonal
      ? "대각삼각형 4파 구간. 겹침이 검증된 구조라 1파 영역 진입이 허용됩니다."
      : "4파 조정 구간. 38.2% 되돌림이 전형적이며 1파 영역과 겹치면 안 됩니다.";
    if (w3) addTargets(q[3] ?? 0, -w3, [0.236, 0.382, 0.5], "4파 되돌림");
  } else if (lastLabel === "5") {
    currentDetail = truncation
      ? "5파 절단 상태. 추세 약화 신호로 A파 조정 전환에 주의하세요."
      : "5파 구간. 다이버전스와 거래량 감소가 나오면 조정 전환 신호입니다.";
    addTargets(q[4] ?? 0, w1, [0.618, 1, 1.618], "5파 목표 (1파 대비)");
    // Wave 5 = 0.618 x the wave-0-to-3 distance, measured FROM the
    // wave-4 end (the standard extension when wave 3 extended). The
    // old formula divided by 0.618 from the origin — a 1.618x
    // projection of the whole 0-3 span labeled as 0.618, landing
    // far beyond any textbook target (synthetic: 248 vs 212).
    targets.push({
      price: price((q[4] ?? 0) + ((q[3] ?? 0) - (q[0] ?? 0)) * 0.618),
      label: "5파 목표 (0~3파 거리의 0.618, 4파 종점 기준)",
      dir,
    });
    if ((cand.diagonalType ?? "").includes("종결")) {
      targets.push({
        price: price(q[0] ?? 0),
        label: "종결 대각삼각형 급격 되돌림 목표 (대각 시작점)",
        dir: (dir === 1 ? -1 : 1) as 1 | -1,
      });
    }
  } else if (lastLabel === "A") {
    currentDetail = "추진 종료 후 A파 조정 구간입니다.";
    if (impulse) addTargets(q[5] ?? 0, -impulse, [0.382, 0.5, 0.618, 0.786], "조정 되돌림");
  } else if (lastLabel === "B") {
    currentDetail = `B파 ${up ? "반등" : "반락"} 구간. 되돌림 폭이 조정 형태를 결정합니다.`;
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    addTargets(q[6] ?? 0, aLen, [0.5, 0.618, 1, 1.272], "B파 되돌림");
  } else if (lastLabel === "C") {
    currentDetail = "C파 구간. 조정 마무리 구간으로, 종료 후 새 추진파동 시작을 봅니다.";
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    addTargets(q[7] ?? 0, -aLen, [0.618, 1, 1.618, 2.618], "C파 목표 (A파 대비)");
    if (impulse) {
      targets.push({
        price: price((q[5] ?? 0) - impulse * 0.618),
        label: "추진파동 61.8% 되돌림",
        dir: (dir === 1 ? -1 : 1) as 1 | -1,
      });
    }
  } else if (lastLabel === "D") {
    const cLen = (q[7] ?? 0) - (q[8] ?? 0);
    if (cand.expandingTriangle) {
      currentDetail =
        "확장 삼각형 조정 D파 구간. 다리가 길어지는 구조라 변동성 확대에 주의하세요.";
      addTargets(q[8] ?? 0, cLen, [1, 1.272, 1.618], "D파 목표 (C파 대비)");
    } else {
      currentDetail = "삼각형 조정 D파 구간. E파까지 수축이 이어지면 조정 마무리입니다.";
      addTargets(q[8] ?? 0, cLen, [0.618, 0.786], "D파 목표 (C파 대비)");
    }
  } else if (lastLabel === "E") {
    const dLen = (q[9] ?? 0) - (q[8] ?? 0);
    if (cand.expandingTriangle) {
      currentDetail =
        "확장 삼각형 조정 E파 구간. 종료 후 상위 추세 방향 thrust에 주의하세요.";
      addTargets(q[9] ?? 0, -dLen, [1, 1.272, 1.618], "E파 목표 (D파 대비)");
    } else {
      currentDetail =
        "삼각형 조정 E파 구간. 종료 후 상위 추세 방향 thrust에 주의하세요.";
      addTargets(q[9] ?? 0, -dLen, [0.618, 0.786], "E파 목표 (D파 대비)");
    }
    // Widest part of the triangle projected from the E terminus.
    // The E leg itself is excluded: when E is the widest leg
    // (expanding triangle) including it projects the thrust target
    // exactly back onto the D endpoint — the invalidation line.
    const widest = Math.max(
      Math.abs((q[6] ?? 0) - (q[5] ?? 0)),
      Math.abs((q[7] ?? 0) - (q[6] ?? 0)),
      Math.abs((q[8] ?? 0) - (q[7] ?? 0)),
      Math.abs((q[9] ?? 0) - (q[8] ?? 0)),
    );
    targets.push({
      price: price((q[10] ?? 0) + widest),
      label: "삼각형 thrust 목표 (최장 다리 투영)",
      dir,
    });
  } else if (lastLabel === "Y") {
    currentDetail =
      "복합 조정 Y파 구간. 조정 마무리 구간으로, 종료 후 새 추진파동 시작을 봅니다. 두 번째 X파가 나오면 삼중 조정으로 이어집니다.";
    const wLen = (q[5] ?? 0) - (q[6] ?? 0);
    addTargets(q[7] ?? 0, -wLen, [0.618, 1, 1.618], "Y파 목표 (W파 대비)");
  } else if (lastLabel === "X") {
    currentDetail = `삼중 조정 두 번째 X파 ${up ? "반등" : "반락"} 구간. 이후 Z파 조정 다리가 이어지는 것이 기본 시나리오입니다.`;
    const yLen = (q[7] ?? 0) - (q[8] ?? 0);
    addTargets(q[8] ?? 0, yLen, [0.382, 0.5, 0.618, 0.786], "X파 되돌림 (Y파 대비)");
  } else if (lastLabel === "Z") {
    currentDetail =
      "삼중 조정 Z파 구간. 조정 마무리 구간으로, 종료 후 새 추진파동 시작을 봅니다.";
    const yLen = (q[7] ?? 0) - (q[8] ?? 0);
    addTargets(q[9] ?? 0, -yLen, [0.618, 1, 1.618], "Z파 목표 (Y파 대비)");
  }
  return { detail: currentDetail, targets };
}

function buildImpulseResult(
  best: Candidate,
  alternates: AlternateCount[],
  bars: Bar[],
  ctx: ScanCtx,
): ElliottResult {
  const { dir } = best;
  const pts = best.pivots;
  const L = pts.length;
  const q = pts.map((p) => dir * lp(p.price));
  const up = dir === 1;

  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const r2 = L >= 3 ? ((q[1] ?? 0) - (q[2] ?? 0)) / w1 : null;
  const w3 = L >= 4 ? (q[3] ?? 0) - (q[2] ?? 0) : null;
  const r4 = L >= 5 && w3 ? ((q[3] ?? 0) - (q[4] ?? 0)) / w3 : null;
  const w5 = L >= 6 ? (q[5] ?? 0) - (q[4] ?? 0) : null;
  const impulse = L >= 6 ? (q[5] ?? 0) - (q[0] ?? 0) : null;
  const overlap = L >= 5 && (q[4] ?? 0) <= (q[1] ?? 0);
  const truncation = L >= 6 && (q[5] ?? 0) <= (q[3] ?? 0);
  const lens: [string, number][] = [["1파", w1]];
  if (w3 != null) lens.push(["3파", w3]);
  if (w5 != null) lens.push(["5파", w5]);
  const sortedLens = [...lens].sort((a, b) => b[1] - a[1]);
  const extendedWave =
    sortedLens.length >= 2 &&
    (sortedLens[0]?.[1] ?? 0) >= 1.618 * (sortedLens[1]?.[1] ?? Infinity)
      ? sortedLens[0]?.[0]
      : null;

  const flags: string[] = [];
  if (extendedWave) {
    const base = sortedLens[1]?.[1] ?? w1;
    // Extension is defined against both other motive waves; before
    // wave 5 exists it is a candidate, not a confirmed extension.
    flags.push(
      `${extendedWave} 연장${w5 == null ? " 후보 (5파 미형성)" : ""} (다음 긴 파동의 ${((sortedLens[0]?.[1] ?? 0) / base).toFixed(2)}배, 로그 기준)`,
    );
  }
  if (overlap && best.diagonal) {
    flags.push(
      `4파가 1파 영역과 겹침 — ${best.diagonalType ?? "대각삼각형"} 검증 통과 (수렴 추세선·파동 수축·전 구간 세분 검증)${
        best.diagonalPositionKnown
          ? ""
          : " · 대각은 상위 파동의 1·5·A·C 자리에서만 성립하므로 현재 위치 확인 필요"
      }`,
    );
  }
  if (truncation) {
    flags.push(`5파 절단(truncation) — 5파가 3파 ${up ? "고점" : "저점"}을 넘지 못함`);
  }
  flags.push(...diagonalLegFlags(best.subdivisions));
  const subSummary = subdivisionSummary(
    best.subdivisions,
    pts[L - 1]?.provisional ?? false,
  );
  const subdivisionVerified = subSummary.verified;
  if (subSummary.grade === "partial") {
    flags.push(
      `세분 부분 검증 — 완성 ${subSummary.completed}구간 중 ${subSummary.pass}구간 통과, ${subSummary.warn + subSummary.fail}구간은 미해결/모순입니다. 전 구간 검증이 아니므로 매매 제안 비중을 낮춰 반영합니다.`,
    );
  } else if (!subdivisionVerified) {
    flags.push(
      "세분 구조 미검증 — 완성 구간의 내부 구조가 기대(추진 5파동·조정 3파동)와 맞지 않거나 확인 불가라, 이 카운트는 매매 제안에서 축소·제외 반영됩니다.",
    );
  }
  if (L >= 4 && (q[3] ?? 0) <= (q[1] ?? 0)) {
    flags.push(`3파가 아직 1파 ${up ? "고점" : "저점"} 미돌파`);
  }
  if (L >= 8) {
    const aLenF = (q[5] ?? 0) - (q[6] ?? 0);
    const bRetF = aLenF > 0 ? ((q[7] ?? 0) - (q[6] ?? 0)) / aLenF : 0;
    // An expanded/running flat IS the single-correction form that
    // explains a >105% B retracement; flagging it as "단일 조정 형태를
    // 벗어납니다" contradicted the correction label directly above it.
    const formType = correctionOf(best)?.type ?? "";
    const flatForm =
      formType.startsWith("확장 플랫") || formType.startsWith("러닝 플랫");
    if (
      bRetF > 1.05 &&
      !flatForm &&
      !best.runningTriangle &&
      !best.barrierTriangle &&
      !best.expandingTriangle &&
      !best.combination &&
      !best.doubleCombination
    ) {
      flags.push(
        `B파가 A파를 ${pct(bRetF)} 되돌려 단일 조정 형태를 벗어납니다 — 확장 플랫/복합 조정 또는 새 추진파동 대안 카운트를 함께 보세요.`,
      );
    }
  }
  const provisionalLast = pts[L - 1]?.provisional ?? false;
  const stale = staleInfo(pts, bars);
  if (provisionalLast) {
    flags.push(
      "마지막 피벗은 진행 중입니다 — 가격이 움직이면 파동 라벨이 다시 그려질 수 있습니다 (repaint).",
    );
  } else if (
    stale.staleBars >= 15 ||
    stale.unexplainedMovePct > ctx.thresholdPct * 1.5
  ) {
    flags.push(
      `마지막 피벗이 ${stale.staleBars}봉 전이고 이후 가격이 ${stale.unexplainedMovePct.toFixed(1)}% 움직였습니다 — 그 구간은 아직 규칙을 만족하는 새 구조로 확정되지 않아, 이 카운트는 현재 위치가 아니라 직전 구조입니다.`,
    );
  }

  // Check EVERY alternate, not just the ranking runner-up: INJ
  // monthly's strongest alternate (fit 75 vs primary 34) sat in
  // second place by ranking total and the warning never fired.
  const strongAlt = alternates.reduce<AlternateCount | null>(
    (acc, a) => (acc == null || a.score > acc.score ? a : acc),
    null,
  );
  const strongAltFired = strongAlt != null && strongAlt.score >= best.ruleScore + 15;
  if (strongAlt && strongAltFired) {
    flags.push(
      `대안 카운트(${strongAlt.currentWave})의 규칙 적합 ${strongAlt.score}가 선택 카운트 ${best.ruleScore}보다 크게 높습니다 — 선택 카운트는 현재 구간 설명(순위값 ${Math.round(best.total)} vs 대안 ${strongAlt.total})을 우선한 것이니 대안을 함께 보세요.`,
    );
  }
  const closeFlag = closeAlternateFlag(
    alternates,
    best.total,
    dir,
    best.labels[L - 1] ?? "?",
    strongAltFired ? strongAlt : null,
  );
  if (closeFlag) flags.push(closeFlag);

  const correction = correctionOf(best);

  const { detail: targetDetail, targets } = impulseTargetLevels(best);
  let currentDetail = targetDetail;
  // Suffix must agree with the wave name's state: a confirmed pivot
  // that price has since extended beyond reads "진행 중" in the name,
  // so appending "다음 파동 미확정" there contradicted the headline.
  if (waveStateSuffix(pts, bars, ctx.thresholdPct) !== "진행 중") {
    currentDetail += " 다음 파동은 아직 규칙을 만족하는 구조로 확정되지 않았습니다.";
  }

  const subChecked = best.subdivisions.filter((s) => s.legs != null);
  const subBad = subChecked.filter((s) => s.status === "fail");
  const subWarn = subChecked.filter((s) => s.status === "warn");
  const rules: ElliottRule[] = [
    {
      label: "2파는 1파를 100% 이상 되돌리지 않음",
      status: r2 == null ? "na" : r2 < 1 ? "pass" : "fail",
      detail: r2 == null ? "2파 미형성" : `2파 되돌림 ${pct(r2)} (로그 기준)`,
      group: "hard",
    },
    {
      label: "3파는 1·3·5파 중 가장 짧지 않음",
      status:
        w3 == null || w5 == null ? "na" : w3 < w1 && w3 < w5 ? "fail" : "pass",
      detail:
        w3 == null
          ? "3파 미형성"
          : `길이 비율(로그) 1파 1.00 · 3파 ${(w3 / w1).toFixed(2)}${w5 != null ? ` · 5파 ${(w5 / w1).toFixed(2)}` : " · 5파 미형성"}`,
      group: "hard",
    },
    {
      label: "4파는 1파 가격 영역과 겹치지 않음",
      status: L < 5 ? "na" : overlap ? "warn" : "pass",
      detail:
        L < 5
          ? "4파 미형성"
          : overlap
            ? `겹침 발생 — ${best.diagonalType ?? "대각삼각형"} 전 구간 세분 검증 통과 시에만 허용 (미검증 겹침은 탈락)`
            : "겹침 없음",
      group: "hard",
    },
    {
      label: "내부 세분 구조 (추진 5파동 · 조정 3파동 재귀 검증)",
      // Two contradicted legs reject the candidate outright, so a
      // displayed count can carry at most one: that is a demotion
      // (warn), not a hard-rule fail on a count still presented as
      // current. (5/52 counts showed 하드 룰 fail in the checklist.)
      status:
        subChecked.length === 0
          ? "na"
          : subBad.length >= 2
            ? "fail"
            : subBad.length === 1 || subWarn.length > 0
              ? "warn"
              : "pass",
      detail:
        subChecked.length === 0
          ? "구간이 짧아 세분 구조 확인 불가 — 미검증으로 강등"
          : best.subdivisions
              .map((s) => `${s.label}파 ${s.detail} (기대 ${s.expected})`)
              .join(" · ") +
            (subWarn.length > 0 || subBad.length > 0
              ? " — 삼각형·대각 구간은 반대 구조 1개로 탈락, 그 외 구간은 2개 이상이면 탈락하고 1개는 감점 + 부분 검증 강등"
              : ""),
      group: "hard",
    },
    ...guidelines(pts, q, ctx, best.diagonal, best.legAnalyses).items,
  ];

  const fib: ElliottResult["fib"] = [];
  if (r2 != null) fib.push({ label: "2파 되돌림", value: pct(r2) });
  if (w3 != null) fib.push({ label: "3파 / 1파", value: `${(w3 / w1).toFixed(2)}배` });
  if (r4 != null) fib.push({ label: "4파 되돌림", value: pct(r4) });
  if (w5 != null) fib.push({ label: "5파 / 1파", value: `${(w5 / w1).toFixed(2)}배` });
  if (L >= 7 && impulse) {
    fib.push({ label: (best.combination || best.doubleCombination) ? "W파 / 추진파동" : "A파 / 추진파동", value: pct(((q[5] ?? 0) - (q[6] ?? 0)) / impulse) });
  }
  if (L >= 8) {
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    if (aLen > 0) fib.push({ label: (best.combination || best.doubleCombination) ? "X파 / W파" : "B파 / A파", value: pct(((q[7] ?? 0) - (q[6] ?? 0)) / aLen) });
  }
  if (L >= 9) {
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    if (aLen > 0) {
      fib.push({ label: (best.combination || best.doubleCombination) ? "Y파 / W파" : "C파 / A파", value: `${(((q[7] ?? 0) - (q[8] ?? 0)) / aLen).toFixed(2)}배` });
    }
  }

  return {
    kind: "impulse",
    direction: dir,
    points: pts.map((p, i) => ({
      label: best.labels[i] ?? "?",
      idx: p.idx,
      t: bars[p.idx]?.t ?? 0,
      price: p.price,
      provisional: p.provisional,
    })),
    currentWave: impulseCurrentWave(best, bars, ctx.thresholdPct),
    currentDetail,
    score: best.ruleScore,
    scoreParts: best.parts,
    alternates,
    rules,
    flags,
    correction,
    fib,
    targets: filterTargets(
      targets,
      pts[L - 1]?.price ?? 0,
      bars[bars.length - 1]?.c ?? 0,
      impulseInvalidation(best, bars)?.price,
    ),
    invalidation: impulseInvalidation(best, bars),
    thresholdPct: ctx.thresholdPct,
    diagonal: best.diagonal,
    diagonalType: best.diagonalType,
    subdivisions: best.subdivisions,
    subdivisionVerified,
    subdivisionGrade: subSummary.grade,
    subdivisionPass: subSummary.pass,
    subdivisionWarn: subSummary.warn,
    subdivisionFail: subSummary.fail,
    subdivisionPassRatio: subSummary.passRatio,
    subdivisionChecked: subSummary.checked,
    subdivisionCompleted: subSummary.completed,
    subdivisionCoverage: subSummary.coverage,
    nested: null,
    provisionalLast,
    staleBars: stale.staleBars,
    unexplainedMovePct: stale.unexplainedMovePct,
  };
}

// ---------------------------------------------------------------- nesting --

/** Parent degree's current leg, for structure-constrained nesting. */
export interface ParentLeg {
  label: string;
  startT: number;
  endT: number;
  startPrice: number;
  endPrice: number;
  parentDirection: 1 | -1;
  /** False when the parent leg already completed: nesting inside a
   *  finished leg is wrong, the child is a new structure after it. */
  provisional?: boolean;
  /** Parent bar span in seconds. Parent pivot timestamps are bar
   *  starts (month-start or month-end depending on exchange), so the
   *  child origin bar containing the same extreme can start up to one
   *  parent bar before startT. Without this, monthly->weekly nesting
   *  silently failed whenever the extreme sat in the prior week. */
  startToleranceSec?: number;
  /** Structure-kind override when the label alone is ambiguous: a C
   *  leg of a triangle correction subdivides as 3 waves, not 5. */
  structureKind?: "motive" | "corrective" | "either";
  /** True when this leg is the FORMING next leg after the parent
   *  count's last pivot already confirmed (the parent scan stopped
   *  at a confirmed pivot because extending it scored worse or broke
   *  a rule, but price has since moved into the next leg). The child
   *  subdivides that forming leg instead of recounting freely. */
  forming?: boolean;
  /** Label of the confirmed pivot the forming leg starts from. */
  formingFrom?: string;
}

export interface ElliottOptions {
  /** Nesting (legacy): origin pivot must start at/after this time. */
  originAfterT?: number;
  /** Nesting: impulse direction must match the parent leg's direction. */
  direction?: 1 | -1;
  /** Nesting with structure kind + containment (preferred). */
  parentLeg?: ParentLeg;
  /** Finer-timeframe bars used to validate leg subdivisions. */
  fineBars?: Bar[];
}

function legKind(label: string): "motive" | "corrective" | "either" {
  if (label === "1" || label === "3" || label === "5" || label === "C") return "motive";
  if (label === "A") return "either";
  return "corrective"; // 2, 4, B, D, E, W, X, Y, Z
}

/** Origin must sit at the parent leg's start (time or price) and the
 *  candidate's confirmed pivots must stay inside the leg's price range
 *  (generous tolerance for cross-timeframe pivot differences). */
function containedInLeg(
  candPivots: Pivot[],
  bars: Bar[],
  leg: ParentLeg,
): boolean {
  const origin = candPivots[0];
  if (!origin) return false;
  const legLog = Math.abs(lp(leg.endPrice) - lp(leg.startPrice));
  if (legLog <= 0) return false;
  const originT = bars[origin.idx]?.t ?? 0;
  if (originT < leg.startT - (leg.startToleranceSec ?? 3600)) return false;
  const legDur = Math.max(1, leg.endT - leg.startT);
  const nearStartTime = originT <= leg.startT + legDur * 0.3;
  // Floors: a young parent leg has a tiny legLog, but cross-timeframe
  // pivot prices legitimately differ by several percent.
  const nearStartPrice =
    Math.abs(lp(origin.price) - lp(leg.startPrice)) <=
    Math.max(legLog * 0.15, 0.04);
  if (!nearStartTime && !nearStartPrice) return false;
  // A subdivision of a parent wave starts where that wave starts.
  // Letting the child origin float anywhere in the first 30% of the
  // leg made the displayed weekly count re-anchor between cutoffs
  // while the monthly parent was unchanged: on public daily histories
  // (Dow, S&P, WTI, Brent, BTC) child counts starting >10 weeks after
  // the leg start repainted 35-68% of the time over 12 weeks vs 4-19%
  // at the start. Requiring the origin at the leg start (one parent
  // bar + a week, price within the existing tolerance) cut true
  // repaint12 of the reference count 45.5% -> 40.7% on the held-out
  // series (bench/PREREG.md round 6).
  const tolT = (leg.startToleranceSec ?? 3600) + 7 * 86400;
  if (originT > leg.startT + tolT || !nearStartPrice) return false;
  // 0.5x the leg: a running/expanding triangle child legitimately
  // overshoots the parent leg's start (B/D beyond it), and the
  // parent leg's endPrice is only the current provisional extreme,
  // so the child's range is wider than the leg's by construction.
  // At 0.35x a textbook expanding-triangle child was rejected by
  // containment before its geometry was ever scored.
  const tol = Math.max(legLog * 0.5, 0.08);
  const lo = Math.min(lp(leg.startPrice), lp(leg.endPrice)) - tol;
  const hi = Math.max(lp(leg.startPrice), lp(leg.endPrice)) + tol;
  for (const p of candPivots) {
    if (p.provisional) continue;
    const v = lp(p.price);
    if (v < lo || v > hi) return false;
  }
  return true;
}

function scanImpulse(
  bars: Bar[],
  sensitivity: Sensitivity,
  opts: ElliottOptions,
): ElliottResult | null {
  if (bars.length < 40) return null;
  const leg = opts.parentLeg;
  const legDir: 1 | -1 | null = leg
    ? leg.endPrice > leg.startPrice
      ? 1
      : -1
    : null;
  const wantDir = opts.direction ?? legDir;
  const diagonalAllowed = leg
    ? ["1", "5", "A", "C"].includes(leg.label)
    : true;
  const nested = leg != null || opts.originAfterT != null;
  const minL = nested ? 2 : 3;
  const baseThreshold = thresholdFor(bars, sensitivity);

  // Scan at eight ZigZag resolutions around the sensitivity base: at
  // a single threshold, a wave containing one extra internal pivot is
  // invisible because candidate pivots must be consecutive. The grid
  // steps ~1.32x: a count is visible only in the threshold window
  // between its largest internal retracement and its smallest wave
  // leg, and wider steps (the old 1.6x grid) skip narrow windows
  // entirely — a textbook zigzag whose B bounce sat between grid
  // points was counted as a single A leg. Coarse passes recover
  // grand-degree counts (and diagonals, whose legs each contain a
  // visible sub-correction). Merging resolutions (deduped by pivot
  // signature) recovers those counts.
  const found: { cand: Candidate; ctx: ScanCtx }[] = [];
  const seen = new Set<string>();
  const sharedLegCache = new Map<string, LegAnalysis>();
  for (const { mult, thresholdPct } of resolutionsFor(bars, baseThreshold)) {
    const pivots = zigzag(bars, thresholdPct);
    if (pivots.length < 2) continue;
    const ctx = makeCtx(bars, thresholdPct, opts.fineBars, sharedLegCache);
    for (let s = 0; s <= pivots.length - minL; s++) {
      const origin = pivots[s];
      if (!origin) continue;
      if (
        opts.originAfterT != null &&
        (bars[origin.idx]?.t ?? 0) < opts.originAfterT
      ) {
        continue;
      }
      if (leg && (bars[origin.idx]?.t ?? 0) < leg.startT - (leg.startToleranceSec ?? 3600)) continue;
      for (let L = minL; L <= 11 && s + L <= pivots.length; L++) {
        const slice = pivots.slice(s, s + L);
        if (leg && !containedInLeg(slice, bars, leg)) continue;
        const cand = scoreCandidate(slice, ctx, {
          asOfIdx: bars.length - 1,
          includesLivePivot: s + L === pivots.length,
          minImpulseMult: nested ? 1.2 : 2.2,
          diagonalAllowed,
          diagonalPositionKnown: leg != null,
          diagonalLegLabel: leg?.label ?? null,
          baseThresholdPct: baseThreshold,
          resolutionMult: mult,
        });
        if (!cand) continue;
        if (wantDir != null && cand.dir !== wantDir) continue;
        // A count whose invalidation line is already violated is dead:
        // it must not be presented as the current wave. (Form lines
        // are morphology markers, not invalidations.)
        const inv = impulseInvalidation(cand, bars);
        if (inv?.kind === "invalidation" && inv.violated) continue;
        const sig = slice.map((p) => p.idx).join(",");
        if (seen.has(sig)) continue;
        seen.add(sig);
        found.push({ cand, ctx });
      }
    }
  }
  // Pivot-merging pass: counts whose smallest leg is finer than the
  // internal retracements of their motive legs exist at no single
  // threshold (see mergedSequences). Scored with the base-threshold
  // ctx so the minimum-impulse gate, subdivision too-small gate and
  // staleness test stay at the timeframe's own degree, not the fine
  // generation threshold.
  {
    const ctx = makeCtx(bars, baseThreshold, opts.fineBars, sharedLegCache);
    const cap = thresholdCapPct(bars);
    const collected: { seq: MergedSeq; mult: number; live: boolean }[] = [];
    for (const mult of MERGED_MULTS) {
      const pivots = zigzag(bars, Math.min(baseThreshold * mult, cap));
      if (pivots.length < 3) continue;
      const seqs = mergedSequences(pivots, {
        minLen: minL,
        maxLen: 11,
        fixedDir: wantDir,
        thresholdPct: Math.min(baseThreshold * mult, cap),
        minEndIdx: bars.length - 1 - 240,
        startOk: (origin) =>
          (opts.originAfterT == null ||
            (bars[origin.idx]?.t ?? 0) >= opts.originAfterT) &&
          (!leg ||
            (bars[origin.idx]?.t ?? 0) >=
              leg.startT - (leg.startToleranceSec ?? 3600)),
        prune: impulsePrune,
      });
      for (const seq of seqs) {
        collected.push({
          seq,
          mult,
          live: seq.endFine === pivots.length - 1,
        });
      }
    }
    for (const { seq, mult, live } of rankMergedSeqs(
      collected,
      bars.length,
      MERGED_SEQ_CAP,
    )) {
      const slice = seq.pivots;
      {
        const sig = slice.map((p) => p.idx).join(",");
        if (seen.has(sig)) continue;
        if (leg && !containedInLeg(slice, bars, leg)) continue;
        const cand = scoreCandidate(slice, ctx, {
          asOfIdx: bars.length - 1,
          includesLivePivot: live,
          minImpulseMult: nested ? 1.2 : 2.2,
          diagonalAllowed,
          diagonalPositionKnown: leg != null,
          diagonalLegLabel: leg?.label ?? null,
          baseThresholdPct: baseThreshold,
          resolutionMult: mult,
          merges: seq.merges,
        });
        if (!cand) continue;
        if (wantDir != null && cand.dir !== wantDir) continue;
        const inv = impulseInvalidation(cand, bars);
        if (inv?.kind === "invalidation" && inv.violated) continue;
        seen.add(sig);
        found.push({ cand, ctx });
      }
    }
  }
  if (found.length === 0) return null;
  found.sort((a, b) => b.cand.total - a.cand.total);
  // Benchmark hook (bench/): collects the ranked candidate pool when
  // a harness sets globalThis.__EW_COLLECT. No effect in the app.
  const ewCollect = (globalThis as { __EW_COLLECT?: unknown[] }).__EW_COLLECT;
  if (Array.isArray(ewCollect)) {
    ewCollect.push(
      found.map(({ cand }) => ({
        dir: cand.dir,
        pts: cand.pivots.map((p, i) => ({ idx: p.idx, label: cand.labels[i] ?? "?", prov: p.provisional })),
        parts: cand.parts,
        sub: cand.subdivisions.map((x) => `${x.label}:${x.status}:${x.legs ?? "-"}:${x.detail}`),
      })),
    );
  }
  const bestEntry = found[0];
  if (!bestEntry) return null;
  const best = bestEntry.cand;
  // Alternates must be genuinely different interpretations, not
  // truncations/resolutions of the primary count: same origin +
  // direction + current wave label is the same reading. (Measured:
  // half the alternates were such variants.) Same origin with a
  // different wave position, or a different origin/direction, is a
  // real alternate.
  const alternates: AlternateCount[] = [];
  const altKeys: { dir: 1 | -1; originIdx: number; lastLabel: string }[] = [];
  const bestOriginIdx = best.pivots[0]?.idx ?? 0;
  const bestLastLabel = best.labels[best.pivots.length - 1] ?? "?";
  // Alternate slots (round 19, adopted): rank the remaining candidates
  // by total minus 6 per pivot, primary unchanged. Frost & Prechter 2.6
  // keep the preferred count plus the next-likeliest counts; expert
  // alternates are simpler (fewer pivots) than the engine's long fits.
  // Synthetic holdout top-3 F1 0.490 -> 0.621, expert labels 0.175 ->
  // 0.345, alt cover -1.65%p (user accepted, limit 2%p). bench/PREREG.md.
  const altLen = Number((globalThis as any).__EW_FLAGS?.altLen ?? 6);
  const altPool =
    altLen > 0
      ? found
          .slice(1)
          .map((e, i) => ({ e, i, k: e.cand.total - altLen * e.cand.pivots.length }))
          .sort((a, b) => b.k - a.k || a.i - b.i)
          .map((x) => x.e)
      : found.slice(1);
  for (const { cand, ctx: actx } of altPool) {
    if (alternates.length >= 2) break;
    const originIdx = cand.pivots[0]?.idx ?? 0;
    const lastLabel = cand.labels[cand.pivots.length - 1] ?? "?";
    if (
      cand.dir === best.dir &&
      Math.abs(originIdx - bestOriginIdx) <= 2 &&
      lastLabel === bestLastLabel
    ) {
      continue;
    }
    // A near-prefix of the primary count (same origin, pivots
    // coinciding within a couple of bars except possibly the last
    // boundary) is its earlier stage / same structure family, not an
    // alternate interpretation.
    if (
      cand.dir === best.dir &&
      cand.pivots.length < best.pivots.length &&
      Math.abs(originIdx - bestOriginIdx) <= 2 &&
      cand.pivots.filter(
        (p, i) => Math.abs(p.idx - (best.pivots[i]?.idx ?? -99)) <= 2,
      ).length >=
        cand.pivots.length - 1
    ) {
      continue;
    }
    if (
      altKeys.some(
        (k) =>
          k.dir === cand.dir &&
          Math.abs(k.originIdx - originIdx) <= 4 &&
          k.lastLabel === lastLabel,
      )
    ) {
      continue;
    }
    altKeys.push({ dir: cand.dir, originIdx, lastLabel });
    alternates.push(toAlternate(cand, bars, actx.thresholdPct));
  }
  return buildImpulseResult(best, alternates, bars, bestEntry.ctx);
}

// ------------------------------------------------- corrective child count --

interface CorrectiveCandidate {
  pivots: Pivot[];
  labels: string[];
  legDir: 1 | -1;
  ruleScore: number;
  recency: number;
  magnitude: number;
  total: number;
  parts: ElliottResult["scoreParts"];
  form: string;
  expandingTriangle: boolean;
  combination: boolean;
  doubleCombination: boolean;
  subdivisions: SubdivisionInfo[];
  legAnalyses: LegAnalysis[];
}

function scoreCorrective(
  pivots: Pivot[],
  ctx: ScanCtx,
  legDir: 1 | -1,
  asOfIdx: number,
  includesLivePivot: boolean,
  baseThresholdPct: number,
  parentLegLog: number,
  resolutionMult = 1,
  merges = 0,
  parentLabel?: string,
): CorrectiveCandidate | null {
  const L = pivots.length; // 2..6 points: 0,A[,B[,C[,D[,E]]]]
  const q = pivots.map((p) => legDir * lp(p.price));
  const aLen = (q[1] ?? 0) - (q[0] ?? 0);
  if (aLen <= 0) return null;
  // A completed A leg (B already formed) that is a small fraction of
  // the parent leg is a wiggle inside the correction, not its first
  // leg: impulse counts have a minimum impulse size, corrective
  // counts had none, so tiny A-B-C wiggles could win the nesting.
  if (
    L >= 3 &&
    aLen < parentLegLog * 0.22 &&
    aLen < Math.log(1 + baseThresholdPct / 100) * 1.2
  ) {
    return null;
  }
  const lastPivot = pivots[L - 1];
  if (!lastPivot) return null;
  const barsAgo = asOfIdx - lastPivot.idx;
  if (barsAgo > 240) return null;
  const elapsedYears =
    ((ctx.bars[asOfIdx]?.t ?? 0) - (ctx.bars[lastPivot.idx]?.t ?? 0)) /
    (365.25 * 86400);
  // Completed-correction credit, same rationale as scoreCandidate:
  // A-B-C done (L=4) or triangle/triple done (L=6) just before the
  // live pivot is current, not stale.
  const completeCorrection = L === 4 || L === 6;
  const { pos: recencyPos, neg: recencyNeg } = recencyTerms({
    pivots,
    barsAgo,
    elapsedYears,
    includesLivePivot,
    completeCycle: completeCorrection,
    unexplained: unexplainedPenalty(
      pivots,
      ctx.bars,
      asOfIdx,
      baseThresholdPct,
      completeCorrection ? ((-legDir) as 1 | -1) : undefined,
    ),
  });
  // Magnitude ranks against the sensitivity-base threshold, not the
  // resolution this candidate was found at (same as impulse counts).
  const magnitude = magnitudeTerm(aLen, baseThresholdPct);
  // Leg subdivision (lazy, geometry rejects first): the correction
  // form label must reconcile B retracement with A/C internal
  // structure, not ratio alone.
  let legAnalysesCache: LegAnalysis[] | null = null;
  const legAnalysesOf = (): LegAnalysis[] => {
    if (!legAnalysesCache) {
      legAnalysesCache = [];
      for (let i = 1; i < L; i++) {
        const from = pivots[i - 1];
        const to = pivots[i];
        if (from && to) legAnalysesCache.push(analyzeLeg(ctx, from, to));
      }
    }
    return legAnalysesCache;
  };
  let rule = 34 + Math.min(6, (L - 1) * 1.5);
  let labels = ["0", "A", "B", "C", "D", "E"].slice(0, L);
  let form = "A파 진행 중";
  let bRet: number | null = null;
  if (L >= 3) {
    const bLen = (q[1] ?? 0) - (q[2] ?? 0);
    if (bLen <= 0) return null;
    bRet = bLen / aLen;
    // 러닝 삼각형(D파까지 형성)은 B파가 A파보다 길 수 있다. 그 외에는
    // 추진 카운트의 조정과 같은 상한(1.45)을 쓴다 — 자식 카운트만
    // 1.6까지 허용하면 같은 구조가 등급마다 다르게 판정된다.
    if ((bRet > 1.45 && L < 5) || bRet < 0.1) return null;
    rule +=
      6 *
      Math.max(
        fibCloseness(bRet, [0.382, 0.5, 0.618]),
        fibCloseness(bRet, [0.9, 1, 1.05]),
      );
    if (bRet > 1.05) {
      // D파까지 형성된 경우 러닝 삼각형일 수 있어 감점을 절반으로.
      rule -= (bRet > 1.25 ? 8 : 5) * (L >= 5 ? 0.5 : 1);
    }
  }
  if (L >= 4) {
    const cLen = (q[3] ?? 0) - (q[2] ?? 0);
    if (cLen <= 0) return null;
    rule += 6 * fibCloseness(cLen / aLen, [0.618, 1, 1.618]);
    if (cLen / aLen > 2.618) rule -= 8;
    else if (cLen / aLen > 1.9) rule -= 3;
  }
  if (L >= 3 && L < 5 && bRet != null) {
    const bLen = (q[1] ?? 0) - (q[2] ?? 0);
    const cLen = L >= 4 ? (q[3] ?? 0) - (q[2] ?? 0) : null;
    const refined = refineCorrectionForm({
      bRet,
      cLenRatio: cLen != null ? cLen / aLen : null,
      cBeyondAEnd:
        L < 4
          ? null
          : (q[3] ?? 0) > (q[1] ?? 0)
            ? true
            : pivots[3]?.provisional
              ? null
              : false,
      contracting: bLen < aLen && (cLen == null || cLen < bLen),
      ev: formEvidence(legAnalysesOf()[0], legAnalysesOf()[2]),
    });
    form = refined.label;
    rule += refined.adjust;
    if (L === 4 && form.startsWith("복합 조정 W-X-Y")) {
      labels = ["0", "W", "X", "Y"];
      form = "복합 조정 W-X-Y";
    }
  }
  let runningTriangle = false;
  let expandingTriangle = false;
  let combination = false;
  if (L >= 5) {
    // D leg: only inside a triangle. In legDir q-space A ends high
    // (q1), B low (q2), C high (q3), D low (q4): a contracting
    // triangle keeps C inside A end (q3<q1) and D inside B end
    // (q4>q2) with legs shrinking. A running triangle has B beyond
    // the A origin (q2<q0) as the longest leg, then C/D contract
    // and the A-C / B-D boundaries converge.
    const bLen = (q[1] ?? 0) - (q[2] ?? 0);
    const cLen = (q[3] ?? 0) - (q[2] ?? 0);
    const dLen = (q[3] ?? 0) - (q[4] ?? 0);
    if (dLen <= 0) return null;
    const i1 = pivots[1]?.idx ?? 0;
    const i2 = pivots[2]?.idx ?? 0;
    const i3 = pivots[3]?.idx ?? 0;
    const i4 = pivots[4]?.idx ?? 0;
    const slopeAC = i3 > i1 ? ((q[3] ?? 0) - (q[1] ?? 0)) / (i3 - i1) : 0;
    const slopeBD = i4 > i2 ? ((q[4] ?? 0) - (q[2] ?? 0)) / (i4 - i2) : 0;
    const contracting =
      bLen < aLen &&
      cLen < bLen &&
      dLen < cLen &&
      (q[3] ?? 0) < (q[1] ?? 0) &&
      (q[4] ?? 0) > (q[2] ?? 0) &&
      slopeAC < slopeBD;
    // Same running-triangle caps as impulse counts: B beyond the A
    // origin only modestly, else it is a new impulse leg being
    // absorbed into the correction, not a running triangle.
    const running =
      bLen > aLen &&
      bLen <= aLen * 2 &&
      (q[2] ?? 0) < (q[0] ?? 0) &&
      (q[0] ?? 0) - (q[2] ?? 0) <= aLen * 0.75 &&
      cLen < bLen &&
      dLen < cLen &&
      slopeAC < slopeBD;
    // Barrier triangle: B ends at the A origin and D ends at the B
    // level (flat B-D boundary), A-C converging. Same gap between
    // contracting (bLen < aLen) and running (B beyond the origin)
    // as in impulse counts.
    const barrier =
      Math.abs((q[2] ?? 0) - (q[0] ?? 0)) <= aLen * 0.12 &&
      Math.abs((q[4] ?? 0) - (q[2] ?? 0)) <= bLen * 0.12 &&
      bLen <= aLen * 1.15 &&
      cLen < bLen &&
      dLen < cLen &&
      (q[3] ?? 0) < (q[1] ?? 0) &&
      slopeAC < slopeBD;
    // Expanding triangle and triple combination W-X-Y-X-Z, same
    // geometry as impulse counts mirrored into legDir q-space
    // (A/W ends high, B/X low, C/Y high, D/X low, E/Z high).
    const expanding =
      bLen > aLen &&
      cLen > bLen &&
      dLen > cLen &&
      bLen <= aLen * 1.9 &&
      cLen <= bLen * 1.9 &&
      dLen <= cLen * 1.9 &&
      (q[2] ?? 0) < (q[0] ?? 0) &&
      (q[3] ?? 0) > (q[1] ?? 0) &&
      (q[4] ?? 0) < (q[2] ?? 0) &&
      slopeAC > slopeBD;
    const x1Ret = aLen > 0 ? bLen / aLen : 0;
    const x2Ret = cLen > 0 ? dLen / cLen : 0;
    const triple =
      x1Ret >= 0.1 &&
      x1Ret <= 0.9 &&
      x2Ret >= 0.1 &&
      x2Ret <= 0.9 &&
      (q[4] ?? 0) > (q[2] ?? 0) &&
      ((q[3] ?? 0) > (q[1] ?? 0) || cLen >= aLen * 0.618);
    if (!contracting && !running && !barrier && !expanding && !triple) {
      return null;
    }
    runningTriangle = running && !contracting && !barrier;
    const barrierTriangle = barrier && !contracting;
    expandingTriangle =
      expanding && !contracting && !running && !barrier;
    combination =
      triple && !contracting && !running && !barrier && !expanding;
    if (runningTriangle) rule -= 4;
    if (barrierTriangle) rule -= 2;
    if (expandingTriangle) {
      rule -= 8;
      rule += 4 * fibCloseness(dLen / cLen, [1.272, 1.618]);
    } else if (combination) {
      rule -= 6;
      rule +=
        3 * fibCloseness(x2Ret, [0.382, 0.5, 0.618]) +
        3 * fibCloseness(cLen / aLen, [0.618, 1, 1.618]);
    } else {
      rule += 4 * fibCloseness(dLen / cLen, [0.618, 0.786]);
    }
    form = combination
      ? L >= 6
        ? "삼중 조정 W-X-Y-X-Z"
        : "삼중 조정 진행 중 (두 번째 X파)"
      : expandingTriangle
        ? "확장 삼각형 조정"
        : runningTriangle
          ? "러닝 삼각형 조정"
          : barrierTriangle
            ? "배리어 삼각형 조정"
            : "삼각형 조정";
    labels = combination
      ? ["0", "W", "X", "Y", "X", "Z"].slice(0, L)
      : ["0", "A", "B", "C", "D", "E"].slice(0, L);
    // Triangles are position-bound too: they subdivide wave 4, B, or
    // X (and may close a combination as its final component, kept
    // above). A triangle child inside wave 2 / A / C / D / E is not
    // a legal subdivision — wave 2 is a zigzag/flat/combination, A
    // and C are 5- or 3-wave legs, D/E are single triangle legs.
    // The child scan previously labeled any contracting A-B-C-D-E
    // a triangle regardless of the parent leg it subdivided.
    if (
      !combination &&
      parentLabel != null &&
      ["2", "A", "C", "D", "E"].includes(parentLabel)
    ) {
      return null;
    }
  }
  if (L >= 6) {
    const dLen = (q[3] ?? 0) - (q[4] ?? 0);
    const eLen = (q[5] ?? 0) - (q[4] ?? 0);
    if (eLen <= 0) return null;
    if (combination) {
      const yLen = (q[3] ?? 0) - (q[2] ?? 0);
      if ((q[5] ?? 0) <= (q[3] ?? 0) && eLen < yLen * 0.618) return null;
      if (eLen > yLen * 2.618) rule -= 8;
      rule += 4 * fibCloseness(eLen / yLen, [0.618, 1, 1.618]);
    } else if (expandingTriangle) {
      if (eLen <= dLen) return null; // legs keep expanding
      if ((q[5] ?? 0) <= (q[3] ?? 0)) return null; // E beyond C
      if (eLen > dLen * 1.9) return null;
      rule += 4 * fibCloseness(eLen / dLen, [1.272, 1.618]);
    } else {
      if (eLen >= dLen) return null; // contracting/barrier/running legs keep contracting
      if (!runningTriangle && (q[5] ?? 0) >= (q[3] ?? 0)) {
        return null; // E holds inside C in a contracting triangle
      }
      rule += 4 * fibCloseness(eLen / dLen, [0.618, 0.786]);
    }
  }
  // Subdivision: A either, B corrective, C motive (zigzag/flat) or
  // corrective (triangle), D/E corrective. W and Y are themselves
  // corrective structures, X is corrective.
  const triangle = L >= 5;
  const subdivisions: SubdivisionInfo[] = [];
  let subScore = 0;
  let failCount = 0;
  for (let i = 1; i < L; i++) {
    const a = legAnalysesOf()[i - 1];
    if (!a) continue;
    const label = labels[i] ?? "?";
    const expect: LegExpect =
      label === "A"
        ? "either"
        : label === "C"
          ? triangle
            ? "corrective"
            : "either"
          : "corrective";
    const status = subdivisionStatus(a, expect, label);
    const diagAdj = diagonalLegAdjustment(a, label);
    subScore -= diagAdj.penalty;
    subdivisions.push({
      label,
      expected: expect === "corrective" ? "3파동" : "3·5파동",
      legs: a.legs,
      status,
      detail: a.detail + diagAdj.note,
      diagonal: a.diagonal ?? null,
      diagonalExpanding: a.diagonalExpanding ?? false,
      formKind: a.formKind ?? null,
      formLabel: a.formLabel ?? null,
    });
    if (status === "pass") subScore += a.deep === "verified" ? 3.5 : 2.5;
    else if (status === "warn") {
      const completedLeg = !(i === L - 1 && pivots[i]?.provisional);
      subScore -= completedLeg ? 3 : 1.25;
    } else if (status === "fail") {
      const completedLeg = !(i === L - 1 && pivots[i]?.provisional);
      if (completedLeg && triangle && !combination) return null;
      subScore -= 10;
      failCount++;
    } else {
      // Unverifiable completed leg, same demerit as impulse counts.
      const dur = (pivots[i]?.idx ?? 0) - (pivots[i - 1]?.idx ?? 0);
      const completedLeg = !(i === L - 1 && pivots[i]?.provisional);
      if (completedLeg && dur >= 8) subScore -= 1.5;
      else if (completedLeg) subScore -= 0.5;
    }
  }
  // Same rejection rule as impulse counts: two legs with a clean
  // opposite structure contradict the count outright.
  if (failCount >= 2) return null;
  rule += Math.max(-16, Math.min(12, subScore));
  const covSummary = subdivisionSummary(subdivisions, lastPivot.provisional);
  const coverageCap =
    covSummary.completed >= 4 && covSummary.coverage < 0.5 ? 74 : 95;
  const ruleScore = Math.max(
    5,
    Math.min(failCount >= 1 ? contradictedCap(covSummary) : coverageCap, Math.round(rule)),
  );
  const recency = recencyPos * Math.min(1, ruleScore / 55) + recencyNeg;
  const parts = rankParts(
    ruleScore,
    recency,
    magnitude,
    L,
    resolutionMult,
    merges,
    subdivisionTerm(subdivisions, lastPivot.provisional),
  );
  return {
    pivots,
    labels,
    legDir,
    ruleScore,
    recency: parts.recency,
    magnitude: parts.magnitude,
    total: parts.total,
    parts,
    form,
    expandingTriangle,
    combination,
    doubleCombination: form.startsWith("복합 조정 W-X-Y"),
    subdivisions,
    legAnalyses: legAnalysesOf(),
  };
}

function correctiveCurrentWave(
  cand: CorrectiveCandidate,
  parentLabel: string,
  bars: Bar[],
  thresholdPct?: number,
): string {
  const lastLabel = cand.labels[cand.labels.length - 1] ?? "?";
  const stale =
    thresholdPct != null && isStaleCount(cand.pivots, bars, thresholdPct);
  return `${stale ? "직전 구조 · " : ""}조정 ${lastLabel}파 ${waveStateSuffix(cand.pivots, bars, thresholdPct)} (상위 ${parentLabel}파 구간)`;
}

/** Invalidation/form line for a corrective candidate, in price terms. */
function correctiveInvalidation(
  cand: CorrectiveCandidate,
  bars: Bar[],
): ElliottResult["invalidation"] {
  const pts = cand.pivots;
  const L = pts.length;
  const legDir = cand.legDir;
  const q = pts.map((p) => legDir * lp(p.price));
  const price = (qv: number) => Math.exp(legDir * qv);
  const lastClose = bars[bars.length - 1]?.c ?? 0;
  const lastQ = legDir * lp(lastClose);
  const lastLabel = cand.labels[L - 1] ?? "?";
  const mk = (
    qv: number,
    label: string,
    violated: boolean,
    kind: "invalidation" | "form" = "invalidation",
    withLegDir = false,
  ): ElliottResult["invalidation"] => ({
    price: price(qv),
    label,
    violated,
    kind,
    breakDir: (withLegDir ? legDir : -legDir) as 1 | -1,
  });
  switch (lastLabel) {
    case "A":
    case "W":
      return mk(
        q[0] ?? 0,
        `${lastLabel}파 시작점 돌파 시 조정 카운트 무효`,
        lastQ < (q[0] ?? 0),
      );
    case "B":
      return mk(
        q[1] ?? 0,
        "A파 종점 이탈 시 형태 확정 (무효화선이 아님)",
        lastQ > (q[1] ?? 0),
        "form",
        true,
      );
    case "X":
      // First X (L=3, double combination forming) vs second X
      // (L=5, triple): the second X must not retrace beyond Y's start.
      return L >= 5
        ? mk(q[2] ?? 0, "Y파 시작점 돌파 시 X파 무효", lastQ < (q[2] ?? 0))
        : mk(
            q[1] ?? 0,
            "W파 종점 이탈 시 형태 확정 (무효화선이 아님)",
            lastQ > (q[1] ?? 0),
            "form",
            true,
          );
    case "C":
    case "Y":
      return mk(
        q[2] ?? 0,
        `${lastLabel === "C" ? "B" : "X"}파 종점 돌파 시 ${lastLabel}파 무효`,
        lastQ < (q[2] ?? 0),
      );
    case "Z":
      return mk(q[4] ?? 0, "X파 종점 돌파 시 Z파 무효", lastQ < (q[4] ?? 0));
    case "D":
      return cand.expandingTriangle
        ? mk(
            q[3] ?? 0,
            "C파 종점 돌파 시 확장 삼각형 무효",
            lastQ > (q[3] ?? 0),
            "invalidation",
            true,
          )
        : mk(q[2] ?? 0, "B파 종점 돌파 시 삼각형 무효", lastQ < (q[2] ?? 0));
    case "E":
      return cand.expandingTriangle
        ? mk(q[4] ?? 0, "D파 종점 이탈 시 확장 삼각형 무효", lastQ < (q[4] ?? 0))
        : mk(
            q[3] ?? 0,
            "C파 종점 돌파 시 삼각형 무효",
            lastQ > (q[3] ?? 0),
            "invalidation",
            true,
          );
    default:
      return null;
  }
}

function scanCorrective(
  bars: Bar[],
  sensitivity: Sensitivity,
  leg: ParentLeg,
  fineBars?: Bar[],
): ElliottResult | null {
  if (bars.length < 40) return null;
  const legDir: 1 | -1 = leg.endPrice > leg.startPrice ? 1 : -1;
  const baseThreshold = thresholdFor(bars, sensitivity);
  // Same multi-resolution scan as the impulse count.
  const found: { cand: CorrectiveCandidate; ctx: ScanCtx }[] = [];
  const seen = new Set<string>();
  const sharedLegCache = new Map<string, LegAnalysis>();
  for (const { mult, thresholdPct } of resolutionsFor(bars, baseThreshold)) {
    const pivots = zigzag(bars, thresholdPct);
    if (pivots.length < 2) continue;
    const ctx = makeCtx(bars, thresholdPct, fineBars, sharedLegCache);
    for (let s = 0; s <= pivots.length - 2; s++) {
      const origin = pivots[s];
      if (!origin) continue;
      if ((bars[origin.idx]?.t ?? 0) < leg.startT - (leg.startToleranceSec ?? 3600)) continue;
      for (let L = 2; L <= 6 && s + L <= pivots.length; L++) {
        const slice = pivots.slice(s, s + L);
        if (!containedInLeg(slice, bars, leg)) continue;
        const cand = scoreCorrective(
          slice,
          ctx,
          legDir,
          bars.length - 1,
          s + L === pivots.length,
          baseThreshold,
          Math.abs(lp(leg.endPrice) - lp(leg.startPrice)),
          mult,
          0,
          leg.label,
        );
        if (!cand) continue;
        const inv = correctiveInvalidation(cand, bars);
        if (inv?.kind === "invalidation" && inv.violated) continue;
        const sig = slice.map((p) => p.idx).join(",");
        if (seen.has(sig)) continue;
        seen.add(sig);
        found.push({ cand, ctx });
      }
    }
  }
  // Pivot-merging pass, same rationale as scanImpulse: a triple
  // combination / expanding triangle child whose X legs are finer
  // than the internal retracements of its W/Y legs exists at no
  // single threshold. Base-threshold ctx for scoring gates.
  {
    const ctx = makeCtx(bars, baseThreshold, fineBars, sharedLegCache);
    const cap = thresholdCapPct(bars);
    const parentLegLog = Math.abs(lp(leg.endPrice) - lp(leg.startPrice));
    const collected: { seq: MergedSeq; mult: number; live: boolean }[] = [];
    for (const mult of MERGED_MULTS) {
      const thresholdPct = Math.min(baseThreshold * mult, cap);
      const pivots = zigzag(bars, thresholdPct);
      if (pivots.length < 3) continue;
      const seqs = mergedSequences(pivots, {
        minLen: 2,
        maxLen: 6,
        fixedDir: legDir,
        thresholdPct,
        minEndIdx: bars.length - 1 - 240,
        startOk: (origin) =>
          (bars[origin.idx]?.t ?? 0) >=
          leg.startT - (leg.startToleranceSec ?? 3600),
        prune: (q) => {
          if (q.length >= 3) {
            const aLen = (q[1] ?? 0) - (q[0] ?? 0);
            const bLen = (q[1] ?? 0) - (q[2] ?? 0);
            if (aLen <= 0 || bLen < aLen * 0.1 || bLen > aLen * 2)
              return false;
          }
          return true;
        },
      });
      for (const seq of seqs) {
        collected.push({
          seq,
          mult,
          live: seq.endFine === pivots.length - 1,
        });
      }
    }
    for (const { seq, mult, live } of rankMergedSeqs(
      collected,
      bars.length,
      800,
    )) {
      const slice = seq.pivots;
      {
        const sig = slice.map((p) => p.idx).join(",");
        if (seen.has(sig)) continue;
        if (!containedInLeg(slice, bars, leg)) continue;
        const cand = scoreCorrective(
          slice,
          ctx,
          legDir,
          bars.length - 1,
          live,
          baseThreshold,
          parentLegLog,
          mult,
          seq.merges,
          leg.label,
        );
        if (!cand) continue;
        const inv = correctiveInvalidation(cand, bars);
        if (inv?.kind === "invalidation" && inv.violated) continue;
        seen.add(sig);
        found.push({ cand, ctx });
      }
    }
  }
  if (found.length === 0) return null;
  found.sort((a, b) => b.cand.total - a.cand.total);
  const bestEntry = found[0];
  if (!bestEntry) return null;
  const best = bestEntry.cand;
  const alternates: AlternateCount[] = [];
  const altKeys: { originIdx: number; lastLabel: string }[] = [];
  const bestOriginIdx = best.pivots[0]?.idx ?? 0;
  const bestLastLabel = best.labels[best.labels.length - 1] ?? "?";
  for (const { cand, ctx: actx } of found.slice(1)) {
    if (alternates.length >= 2) break;
    const originIdx = cand.pivots[0]?.idx ?? 0;
    const lastLabel = cand.labels[cand.labels.length - 1] ?? "?";
    // Same origin + same current leg = same reading at another
    // resolution, not an alternate interpretation.
    if (Math.abs(originIdx - bestOriginIdx) <= 2 && lastLabel === bestLastLabel) {
      continue;
    }
    if (
      cand.pivots.length < best.pivots.length &&
      Math.abs(originIdx - bestOriginIdx) <= 2 &&
      cand.pivots.filter(
        (p, i) => Math.abs(p.idx - (best.pivots[i]?.idx ?? -99)) <= 2,
      ).length >=
        cand.pivots.length - 1
    ) {
      continue;
    }
    if (
      altKeys.some(
        (k) => Math.abs(k.originIdx - originIdx) <= 4 && k.lastLabel === lastLabel,
      )
    ) {
      continue;
    }
    altKeys.push({ originIdx, lastLabel });
    const origin = cand.pivots[0];
    const inv = correctiveInvalidation(cand, bars);
    const altStale = staleInfo(cand.pivots, bars);
    alternates.push({
      direction: leg.parentDirection,
      // Same parent-leg rule as wavePhase's corrective branch.
      bias: ["A", "B", "W", "X", "Y"].includes(leg.label)
        ? leg.parentDirection === 1
          ? -1
          : 1
        : leg.parentDirection,
      currentWave: correctiveCurrentWave(cand, leg.label, bars, actx.thresholdPct),
      score: cand.ruleScore,
      total: Math.round(cand.total),
      parts: cand.parts,
      staleBars: altStale.staleBars,
      unexplainedMovePct: altStale.unexplainedMovePct,
      points: cand.pivots.map((pt, i) => ({
        label: cand.labels[i] ?? "?",
        t: bars[pt.idx]?.t ?? 0,
        price: pt.price,
      })),
      originT: origin ? (bars[origin.idx]?.t ?? 0) : 0,
      originPrice: origin?.price ?? 0,
      invalidation: inv
        ? { price: inv.price, label: inv.label, kind: inv.kind, breakDir: inv.breakDir }
        : null,
      target: nearestAlternateTarget(
        correctiveTargetLevels(cand, leg).targets,
        cand.pivots[cand.pivots.length - 1]?.price ?? 0,
        bars,
        inv?.price,
      ),
    });
  }
  return buildCorrectiveResult(best, alternates, bars, bestEntry.ctx, leg);
}

/** Guideline checks for a corrective (A-B-C / triangle / W-X-Y) count:
 *  B retracement form, A·C equality, time proportion, channeling,
 *  volume and RSI divergence between A and C ends. */
function correctiveGuidelines(
  pts: Pivot[],
  q: number[],
  ctx: ScanCtx,
  form: string,
): ElliottRule[] {
  const items: ElliottRule[] = [];
  const aLen = Math.abs((q[1] ?? 0) - (q[0] ?? 0));
  const bLen = q.length >= 3 ? Math.abs((q[2] ?? 0) - (q[1] ?? 0)) : null;
  const cLen = q.length >= 4 ? Math.abs((q[3] ?? 0) - (q[2] ?? 0)) : null;
  const bRet = bLen != null && aLen > 0 ? bLen / aLen : null;
  items.push({
    label: "B파 되돌림 가이드 (형태별 전형 범위)",
    status:
      bRet == null
        ? "na"
        : form.includes("플랫")
          ? bRet >= 0.85
            ? "pass"
            : "warn"
          : bRet >= 0.382 && bRet <= 0.786
            ? "pass"
            : "warn",
    detail:
      bRet == null
        ? "B파 미형성"
        : `B파 되돌림 ${pct(bRet)} (로그) · 지그재그 전형 38.2~78.6%, 플랫 90% 내외`,
    group: "guide",
  });
  items.push({
    label: "A·C 균등성 (C ≈ A 또는 1.618A)",
    status:
      cLen == null || aLen === 0
        ? "na"
        : Math.abs(cLen / aLen - 1) <= 0.2 || Math.abs(cLen / aLen - 1.618) <= 0.25
          ? "pass"
          : "warn",
    detail:
      cLen == null || aLen === 0
        ? "C파 미형성"
        : `C파/A파 ${(cLen / aLen).toFixed(2)}배 (로그)`,
    group: "guide",
  });
  const durA = (pts[1]?.idx ?? 0) - (pts[0]?.idx ?? 0);
  const durB = pts.length >= 3 ? (pts[2]?.idx ?? 0) - (pts[1]?.idx ?? 0) : null;
  items.push({
    label: "시간 비례 (A·B 기간)",
    status:
      durB == null || durA <= 0
        ? "na"
        : durB / durA >= 0.382 && durB / durA <= 2.618
          ? "pass"
          : "warn",
    detail:
      durB == null || durA <= 0
        ? "B파 미형성"
        : `A파 ${durA}봉 · B파 ${durB}봉 (비율 ${(durB / durA).toFixed(2)})`,
    group: "guide",
  });
  // Actual leg contraction, not just "a D leg exists": dLen >= cLen
  // is penalized in scoring, so the guideline must not claim 수축
  // 확인 for the same count.
  const dLenG = q.length >= 5 ? Math.abs((q[4] ?? 0) - (q[3] ?? 0)) : null;
  const eLenG = q.length >= 6 ? Math.abs((q[5] ?? 0) - (q[4] ?? 0)) : null;
  const contractingLegs =
    dLenG != null &&
    cLen != null &&
    dLenG < cLen &&
    (eLenG == null || eLenG < dLenG);
  const expandingLegs =
    dLenG != null &&
    cLen != null &&
    bLen != null &&
    bLen > aLen &&
    cLen > bLen &&
    dLenG > cLen &&
    (eLenG == null || eLenG > dLenG);
  items.push({
    label: form.includes("확장")
      ? "확장 삼각형 다리 확장 (다리 길이 증가)"
      : "삼각형 수축 (다리 길이 감소)",
    status:
      q.length >= 5 && !form.includes("삼중")
        ? form.includes("확장")
          ? expandingLegs
            ? "pass"
            : "warn"
          : contractingLegs
            ? "pass"
            : "warn"
        : "na",
    detail:
      q.length >= 5 && !form.includes("삼중")
        ? form.includes("확장")
          ? expandingLegs
            ? "확장 삼각형 — A→B→C→D 다리가 길어지고 경계선이 벌어짐"
            : "다리가 길어지지 않아 확장 삼각형 형태가 약합니다"
          : contractingLegs
            ? form.includes("러닝")
              ? "러닝 삼각형 — B파가 가장 길고 이후 C→D 다리 수축 확인"
              : form.includes("배리어")
                ? "배리어 삼각형 — B·D 종점이 같은 가격대이고 C→D 다리 수축 확인"
                : "A→B→C→D 다리 수축 확인"
            : "D파 이후 다리가 수축하지 않아 삼각형 형태가 약합니다"
        : form.includes("삼중")
          ? "삼중 조정 — 삼각형 아님"
          : "삼각형 아님/미확정",
    group: "guide",
  });
  // Volume: C leg typically lighter than A leg in a maturing correction.
  const volOf = (from?: Pivot, to?: Pivot): number | null => {
    if (!from || !to || to.idx <= from.idx) return null;
    const a = ctx.volPrefix[to.idx] ?? 0;
    const b = ctx.volPrefix[from.idx] ?? 0;
    return (a - b) / Math.max(1, to.idx - from.idx);
  };
  const volA = volOf(pts[0], pts[1]);
  const volC = pts.length >= 4 ? volOf(pts[2], pts[3]) : null;
  items.push({
    label: "거래량 (C파 < A파면 조정 마무리 신호)",
    status:
      volA == null || volC == null || volA <= 0
        ? "na"
        : volC < volA
          ? "pass"
          : "warn",
    detail:
      volA == null || volC == null || volA <= 0
        ? "C파 미형성 또는 거래량 없음"
        : `봉당 평균 거래량 A파 대비 C파 ${((volC / volA) * 100).toFixed(0)}%`,
    group: "guide",
  });
  // RSI divergence between A end and C end (price extreme vs RSI).
  const rsiA = pts[1] ? (ctx.rsiSeries[pts[1].idx] ?? null) : null;
  const rsiC = pts[3] ? (ctx.rsiSeries[pts[3].idx] ?? null) : null;
  const priceExtreme =
    pts[1] && pts[3]
      ? Math.sign(pts[3].price - pts[1].price) ===
        Math.sign(pts[1].price - (pts[0]?.price ?? pts[1].price))
      : false;
  items.push({
    label: "RSI 다이버전스 (A 종점 vs C 종점)",
    status:
      rsiA == null || rsiC == null
        ? "na"
        : priceExtreme &&
            Math.sign(rsiC - rsiA) !== Math.sign(pts[3]!.price - pts[1]!.price)
          ? "pass"
          : "warn",
    detail:
      rsiA == null || rsiC == null
        ? "C파 미형성"
        : `A 종점 RSI ${rsiA.toFixed(0)} · C 종점 RSI ${rsiC.toFixed(0)}${priceExtreme ? " · 가격은 A 종점 경신" : " · 가격 경신 없음"}`,
    group: "guide",
  });
  return items;
}

/** Current-leg detail text + raw Fibonacci target levels for a
 *  corrective candidate. Shared by the primary result builder and
 *  the alternate construction, same rationale as
 *  impulseTargetLevels. */
function correctiveTargetLevels(
  cand: CorrectiveCandidate,
  leg: ParentLeg,
): { detail: string; targets: ElliottResult["targets"]; nextAfterChild: string } {
  const pts = cand.pivots;
  const L = pts.length;
  const legDir = cand.legDir;
  const q = pts.map((pt) => legDir * lp(pt.price));
  const price = (qv: number) => Math.exp(legDir * qv);
  const lastLabel = cand.labels[L - 1] ?? "?";
  const aLen = (q[1] ?? 0) - (q[0] ?? 0);
  const cLen = L >= 4 ? (q[3] ?? 0) - (q[2] ?? 0) : null;
  const targets: ElliottResult["targets"] = [];
  const addTargets = (base: number, len: number, ratios: number[], what: string) => {
    for (const r of ratios) {
      targets.push({
        price: price(base + len * r),
        label: `${what} ${r}`,
        dir: (Math.sign(len) * legDir) as 1 | -1,
      });
    }
  };
  let currentDetail = "";
  // What follows when this child correction finishes depends on the
  // parent leg: A -> B rebound, B -> C correction leg, D -> E leg;
  // only a 2/4 pullback or a finishing C/E leg resumes the parent
  // trend. (The old text promised 상위 추세 재개 inside a B leg,
  // where the next parent leg is the C decline.)
  const nextAfterChild =
    leg.label === "A"
      ? "상위 B파 되돌림 구간"
      : leg.label === "B"
        ? "상위 C파 조정 구간"
        : leg.label === "D"
          ? "상위 E파 구간"
          : leg.label === "W"
            ? "상위 X파 되돌림 구간"
            : leg.label === "X"
              ? "상위 Y/Z파 조정 구간"
              : leg.label === "Y"
                ? "상위 X파 되돌림 또는 추세 재개"
                : "상위 추세 재개";
  if (lastLabel === "A" || lastLabel === "W") {
    currentDetail = `상위 ${leg.label}파 구간의 첫 다리(${lastLabel}파) 구간입니다. 다음 되돌림 폭이 조정 형태를 결정합니다.`;
    const legLog = Math.abs(lp(leg.endPrice) - lp(leg.startPrice));
    addTargets(q[0] ?? 0, legLog, [0.618, 1, 1.618, 2.618], `${lastLabel}파 목표 (상위 구간 대비)`);
  } else if (lastLabel === "B" || lastLabel === "X") {
    if (cand.combination && L >= 5) {
      currentDetail =
        "삼중 조정 두 번째 X파 되돌림 구간입니다. 이후 Z파 조정 다리가 이어지는 것이 기본 시나리오입니다.";
      if (cLen) {
        addTargets(q[3] ?? 0, -cLen, [0.382, 0.5, 0.618, 0.786], "X파 되돌림 (Y파 대비)");
      }
    } else {
      currentDetail = `${lastLabel}파 되돌림 구간입니다. 되돌림 폭이 조정 형태(지그재그/플랫/삼각형)를 결정합니다.`;
      addTargets(q[1] ?? 0, -aLen, [0.382, 0.5, 0.618, 1, 1.272], `${lastLabel}파 되돌림`);
    }
  } else if (lastLabel === "C" || lastLabel === "Y") {
    currentDetail = `${lastLabel}파 구간 — 상위 ${leg.label}파 구간의 세분 조정 마무리 구간입니다. 종료 후 ${nextAfterChild}를 봅니다.`;
    addTargets(q[2] ?? 0, aLen, [0.618, 1, 1.618, 2.618], `${lastLabel}파 목표 (${lastLabel === "Y" ? "W" : "A"}파 대비)`);
  } else if (lastLabel === "Z") {
    currentDetail = `삼중 조정 Z파 구간 — 상위 ${leg.label}파 구간의 세분 조정 마무리 구간입니다. 종료 후 ${nextAfterChild}를 봅니다.`;
    if (cLen) addTargets(q[4] ?? 0, cLen, [0.618, 1, 1.618], "Z파 목표 (Y파 대비)");
  } else if (lastLabel === "D") {
    if (cand.expandingTriangle) {
      currentDetail =
        "확장 삼각형 조정 D파 구간. 다리가 길어지는 구조라 변동성 확대에 주의하세요.";
      if (cLen) addTargets(q[3] ?? 0, -cLen, [1, 1.272, 1.618], "D파 목표 (C파 대비)");
    } else {
      currentDetail = "삼각형 조정 D파 구간. E파까지 수축이 이어지면 조정 마무리입니다.";
      if (cLen) addTargets(q[3] ?? 0, -cLen, [0.618, 0.786], "D파 목표 (C파 대비)");
    }
  } else if (lastLabel === "E") {
    const dLen = (q[3] ?? 0) - (q[4] ?? 0);
    if (cand.expandingTriangle) {
      currentDetail = `확장 삼각형 조정 E파 구간. 종료 후 ${nextAfterChild === "상위 추세 재개" ? "상위 추세 방향 thrust" : nextAfterChild}에 주의하세요.`;
      addTargets(q[4] ?? 0, dLen, [1, 1.272, 1.618], "E파 목표 (D파 대비)");
    } else {
      currentDetail = `삼각형 조정 E파 구간. 종료 후 ${nextAfterChild === "상위 추세 재개" ? "상위 추세 방향 thrust" : nextAfterChild}에 주의하세요.`;
      addTargets(q[4] ?? 0, dLen, [0.618, 0.786], "E파 목표 (D파 대비)");
    }
    // E leg excluded — see the impulse thrust projection.
    const widest = Math.max(
      Math.abs((q[1] ?? 0) - (q[0] ?? 0)),
      Math.abs((q[2] ?? 0) - (q[1] ?? 0)),
      Math.abs((q[3] ?? 0) - (q[2] ?? 0)),
      Math.abs((q[4] ?? 0) - (q[3] ?? 0)),
    );
    targets.push({
      price: price((q[5] ?? 0) - widest),
      label: "삼각형 thrust 목표 (최장 다리 투영)",
      dir: (-legDir) as 1 | -1,
    });
  }
  return { detail: currentDetail, targets, nextAfterChild };
}

function buildCorrectiveResult(
  best: CorrectiveCandidate,
  alternates: AlternateCount[],
  bars: Bar[],
  ctx: ScanCtx,
  leg: ParentLeg,
): ElliottResult {
  const pts = best.pivots;
  const L = pts.length;
  const legDir = best.legDir;
  const q = pts.map((p) => legDir * lp(p.price));
  const lastLabel = best.labels[L - 1] ?? "?";
  const provisionalLast = pts[L - 1]?.provisional ?? false;
  const aLen = (q[1] ?? 0) - (q[0] ?? 0);
  const bRet = L >= 3 && aLen > 0 ? ((q[1] ?? 0) - (q[2] ?? 0)) / aLen : null;
  const cLen = L >= 4 ? (q[3] ?? 0) - (q[2] ?? 0) : null;

  const { detail: targetDetail, targets, nextAfterChild } =
    correctiveTargetLevels(best, leg);
  let currentDetail = targetDetail;
  const invalidation = correctiveInvalidation(best, bars);
  if (waveStateSuffix(pts, bars, ctx.thresholdPct) !== "진행 중") {
    currentDetail += " 다음 다리는 아직 규칙을 만족하는 구조로 확정되지 않았습니다.";
  }

  const flags: string[] = [...diagonalLegFlags(best.subdivisions)];
  const stale = staleInfo(pts, bars);
  if (provisionalLast) {
    flags.push(
      "마지막 피벗은 진행 중입니다 — 가격이 움직이면 파동 라벨이 다시 그려질 수 있습니다 (repaint).",
    );
  } else if (
    stale.staleBars >= 15 ||
    stale.unexplainedMovePct > ctx.thresholdPct * 1.5
  ) {
    flags.push(
      `마지막 피벗이 ${stale.staleBars}봉 전이고 이후 가격이 ${stale.unexplainedMovePct.toFixed(1)}% 움직였습니다 — 그 구간은 아직 규칙을 만족하는 새 구조로 확정되지 않아, 이 카운트는 현재 위치가 아니라 직전 구조입니다.`,
    );
  }
  // Check EVERY alternate, not just the ranking runner-up: INJ
  // monthly's strongest alternate (fit 75 vs primary 34) sat in
  // second place by ranking total and the warning never fired.
  const strongAlt = alternates.reduce<AlternateCount | null>(
    (acc, a) => (acc == null || a.score > acc.score ? a : acc),
    null,
  );
  const strongAltFired = strongAlt != null && strongAlt.score >= best.ruleScore + 15;
  if (strongAlt && strongAltFired) {
    flags.push(
      `대안 카운트(${strongAlt.currentWave})의 규칙 적합 ${strongAlt.score}가 선택 카운트 ${best.ruleScore}보다 크게 높습니다 — 선택 카운트는 현재 구간 설명(순위값 ${Math.round(best.total)} vs 대안 ${strongAlt.total})을 우선한 것이니 대안을 함께 보세요.`,
    );
  }
  const closeFlag = closeAlternateFlag(
    alternates,
    best.total,
    leg.parentDirection,
    lastLabel,
    strongAltFired ? strongAlt : null,
  );
  if (closeFlag) flags.push(closeFlag);
  const subSummary = subdivisionSummary(best.subdivisions, provisionalLast);
  const subdivisionVerified = subSummary.verified;
  if (subSummary.grade === "partial") {
    flags.push(
      `세분 부분 검증 — 완성 ${subSummary.completed}구간 중 ${subSummary.pass}구간 통과, ${subSummary.warn + subSummary.fail}구간은 미해결/모순입니다. 전 구간 검증이 아니므로 매매 제안 비중을 낮춰 반영합니다.`,
    );
  } else if (!subdivisionVerified) {
    flags.push(
      "세분 구조 미검증 — 완성 구간의 내부 구조가 기대(A/C 3·5파동·B 3파동)와 맞지 않거나 확인 불가라, 이 카운트는 매매 제안에서 축소·제외 반영됩니다.",
    );
  }
  const subChecked = best.subdivisions.filter((s) => s.legs != null);
  const rules: ElliottRule[] = [
    {
      label: "조정 구간 중첩 (상위 구간 시작점·가격 범위 안)",
      status: "pass",
      detail: `상위 ${leg.label}파 구간 안에서 A-B-C 구조로 세분`,
      group: "hard",
    },
    {
      label: "B파 되돌림 형태 범위",
      status: bRet == null ? "na" : bRet <= 1.45 ? "pass" : "warn",
      detail:
        bRet == null
          ? "B파 미형성"
          : `B파 되돌림 ${pct(bRet)} (로그 기준) · 형태 ${best.form}`,
      group: "hard",
    },
    {
      label: "내부 세분 구조 (A/C 3·5파동 · B 3파동 재귀 검증)",
      status:
        subChecked.length === 0
          ? "na"
          : subChecked.filter((s) => s.status === "fail").length >= 2
            ? "fail"
            : subChecked.some((s) => s.status !== "pass")
              ? "warn"
              : "pass",
      detail:
        subChecked.length === 0
          ? "구간이 짧아 세분 구조 확인 불가 — 미검증으로 강등"
          : best.subdivisions
              .map((s) => `${s.label}파 ${s.detail} (기대 ${s.expected})`)
              .join(" · ") +
            (subChecked.some((s) => s.status !== "pass")
              ? " — 삼각형·대각 구간은 반대 구조 1개로 탈락, 그 외 구간은 2개 이상이면 탈락하고 1개는 감점 + 부분 검증 강등"
              : ""),
      group: "hard",
    },
    ...correctiveGuidelines(pts, q, ctx, best.form),
  ];
  const fib: ElliottResult["fib"] = [];
  if (bRet != null) fib.push({ label: (best.combination || best.doubleCombination) ? "X파 / W파" : "B파 / A파", value: pct(bRet) });
  if (cLen != null && aLen > 0) {
    fib.push({ label: (best.combination || best.doubleCombination) ? "Y파 / W파" : "C파 / A파", value: `${(cLen / aLen).toFixed(2)}배` });
  }
  return {
    kind: "corrective",
    direction: leg.parentDirection,
    points: pts.map((p, i) => ({
      label: best.labels[i] ?? "?",
      idx: p.idx,
      t: bars[p.idx]?.t ?? 0,
      price: p.price,
      provisional: p.provisional,
    })),
    currentWave: correctiveCurrentWave(best, leg.label, bars, ctx.thresholdPct),
    currentDetail,
    score: best.ruleScore,
    scoreParts: best.parts,
    alternates,
    rules,
    flags,
    correction: {
      type: best.form,
      detail: `상위 ${leg.label}파 구간의 세분 구조입니다. 이 세분이 끝나면 ${nextAfterChild}가 이어지는 것이 기본 시나리오입니다.`,
    },
    fib,
    targets: filterTargets(
      targets,
      pts[L - 1]?.price ?? 0,
      bars[bars.length - 1]?.c ?? 0,
      invalidation?.price,
    ),
    invalidation,
    thresholdPct: ctx.thresholdPct,
    diagonal: false,
    diagonalType: null,
    subdivisions: best.subdivisions,
    subdivisionVerified,
    subdivisionGrade: subSummary.grade,
    subdivisionPass: subSummary.pass,
    subdivisionWarn: subSummary.warn,
    subdivisionFail: subSummary.fail,
    subdivisionPassRatio: subSummary.passRatio,
    subdivisionChecked: subSummary.checked,
    subdivisionCompleted: subSummary.completed,
    subdivisionCoverage: subSummary.coverage,
    nested: null,
    provisionalLast,
    staleBars: stale.staleBars,
    unexplainedMovePct: stale.unexplainedMovePct,
  };
}

/**
 * Automatic Elliott count. With a parent leg, the child count must
 * subdivide that leg with the right structure kind: motive legs (1/3/5/C)
 * take an impulse child, corrective legs (2/4/B/D/E) take an A-B-C /
 * triangle / W-X-Y child, and an A leg takes either. Origin and price
 * containment inside the leg are enforced; when nothing satisfies the
 * rules this returns null and the caller shows a standalone count
 * labeled as such instead of pretending to nest.
 */
export function elliott(
  bars: Bar[],
  sensitivity: Sensitivity,
  opts: ElliottOptions = {},
): ElliottResult | null {
  bars = cleanBarsForAnalysis(bars);
  if (opts.fineBars) opts = { ...opts, fineBars: cleanBarsForAnalysis(opts.fineBars) };
  const leg =
    opts.parentLeg && opts.parentLeg.startPrice > 0 && opts.parentLeg.endPrice > 0
      ? opts.parentLeg
      : undefined;
  if (opts.parentLeg && !leg) opts = { ...opts, parentLeg: undefined };
  if (leg) {
    if (leg.provisional === false) return null;
    const kind = leg.structureKind ?? legKind(leg.label);
    if (kind === "corrective") return scanCorrective(bars, sensitivity, leg, opts.fineBars);
    if (kind === "either") {
      // A leg subdivides as 5 waves (zigzag) or 3 (flat/triangle):
      // count both ways and keep the better-fitting structure instead
      // of always preferring the impulse reading.
      const imp = scanImpulse(bars, sensitivity, opts);
      const cor = scanCorrective(bars, sensitivity, leg, opts.fineBars);
      if (!imp) return cor;
      if (!cor) return imp;
      // Same ranking value the scans use (includes completeness and
      // the weak-fit cliff), so impulse-vs-corrective choice cannot
      // diverge from candidate ranking inside each scan.
      return cor.scoreParts.total > imp.scoreParts.total ? cor : imp;
    }
  }
  return scanImpulse(bars, sensitivity, opts);
}

// ------------------------------------------------------- walk-forward --

/**
 * Empirical check of the count engine on this symbol's own history.
 * At sampled past cutoffs the engine counts ONLY the bars available
 * then (no lookahead, no fine bars, no degree nesting — the
 * standalone count), and we record whether price reached the
 * count's nearest target before crossing its invalidation line
 * within the horizon. The comparison baseline is a driftless
 * random walk with FINITE horizon: with log distances dT (to
 * target) and dI (to invalidation) and trailing per-bar volatility
 * estimated only from bars up to the cutoff (Yang-Zhang, so gaps
 * and intraday range count), reflection-principle first-passage
 * probabilities give P(target first by horizon) and
 * P(invalidation first by horizon); the expectation over resolved
 * samples uses their ratio. The eventual-hit ratio dI/(dI+dT) is
 * only the infinite-horizon limit — conditioning on resolution
 * inside a finite horizon favors the nearer line, so the old
 * distance-only baseline systematically understated the expected
 * target-first count when targets sat closer than invalidations
 * (and overstated it when they sat farther). A raw hit rate above
 * 50% still proves nothing when targets sit closer.
 * Consecutive samples with the identical count (same origin, labels,
 * invalidation) are counted once. This measures target/invalidation
 * ordering of past standalone counts — it is not a probability for
 * the current count and not a labeled-count accuracy study.
 */
export interface WalkForwardBreakdown {
  label: string;
  resolved: number;
  targetFirst: number;
  expectedTargetFirst: number;
  /** Sum of p(1-p) over resolved samples in the row — the row's
   *  baseline variance, for a per-row z. Samples overlap in time,
   *  so z overstates significance (see WalkForwardResult.zScore). */
  variance: number;
}

/**
 * Pre-registered decomposition test (2026-12-13, fixed in
 * DATA-PLAN.md before any aggregate was measured; do not retune
 * bins or verdict thresholds to the outcome). Purpose: before any
 * weight tuning, locate WHERE the walk-forward excess is negative
 * — one segment only, uniformly, or in the measurement itself
 * (placebo also negative). Same evaluated samples and same
 * driftless finite-horizon baseline as the headline excess.
 * Dimensions: last-pivot wave label, count direction,
 * target/invalidation log-distance ratio (bins <0.5 / 0.5-1 / 1-2 /
 * >=2), and current-leg progress toward the target
 * traveled/(|traveled|+dT) (bins <0 / 0-1/3 / 1/3-2/3 / 2/3-0.85 /
 * >=0.85; traveled is the log distance from the current leg's
 * start — previous pivot if the last pivot is provisional, else
 * the last pivot — to the cutoff close, signed toward the target).
 * Contrasts on the same cutoffs: the strongest alternate count
 * scored identically, a random-orientation placebo with identical
 * barrier distances (20 draws/sample, fixed seed), a
 * drift-included baseline (trailing <=120-bar mean log return,
 * capped at 0.5 sigma/bar, no lookahead), and a next-wave
 * direction test (wavePhase bias vs the sign of the horizon-end
 * log return, baseline Phi(mu*H/(sigma*sqrt(H)))).
 */
export interface AlternateContrast {
  /** Evaluated primary cutoffs where the strongest alternate was
   *  itself testable under the same rules. */
  evaluated: number;
  resolved: number;
  targetFirst: number;
  expectedTargetFirst: number;
  excess: number;
  zScore: number | null;
  exclusions: { label: string; count: number }[];
  /** Cutoffs where BOTH primary and alternate resolved: the paired
   *  comparison, free of differing sample sets. */
  paired: {
    resolved: number;
    primaryTargetFirst: number;
    primaryExpected: number;
    altTargetFirst: number;
    altExpected: number;
  };
}

export interface PlaceboContrast {
  draws: number;
  meanResolved: number;
  meanTargetFirst: number;
  meanExpected: number;
  /** Mean over draws of (targetFirst - expected). A systematically
   *  negative placebo indicts the baseline/touch accounting, not
   *  the wave labels, because orientation is a coin flip. */
  meanExcess: number;
  sdExcess: number;
  excessPerResolved: number | null;
  /** Share of draws whose per-resolved excess is at or below the
   *  primary's — how ordinary the primary result is under random
   *  orientation. Null when either side has no resolved samples. */
  shareDrawsAtOrBelowPrimary: number | null;
  /** Per-draw excess/resolved, kept so multi-symbol pooling sums
   *  draw k across symbols (draws are independent across symbols). */
  drawExcesses: number[];
  drawResolved: number[];
}

export interface DriftBaselineContrast {
  /** Expected target-first over resolved samples when the baseline
   *  includes trailing drift. Compare excess/z with the driftless
   *  headline: if drift inclusion flips the sign, the negative
   *  excess was partly a baseline omission. */
  expectedTargetFirst: number;
  excess: number;
  zScore: number | null;
  /** Mean trailing drift toward the target, in sigma/bar units,
   *  over evaluated samples. Positive means targets mostly sat
   *  with the trailing trend. */
  meanMuTowardTargetSigma: number | null;
}

export interface NextWaveDirectionContrast {
  evaluated: number;
  correct: number;
  /** Expected correct under the drift-included baseline. */
  expectedCorrect: number;
  excess: number;
  zScore: number | null;
  /** Evaluated samples whose phase bias was 0 (no direction call). */
  excludedNoBias: number;
  alternate: {
    evaluated: number;
    correct: number;
    expectedCorrect: number;
    excess: number;
  };
}

export interface ScenarioContrast {
  /** Sampled cutoffs excluded from the headline test ONLY because
   *  the count carried a form line instead of a true invalidation
   *  (wave 5 / B states) or its target and invalidation sat in the
   *  same direction (2/4/D/X states), that still passed every other
   *  testability rule and were scored against a scenario line.
   *  Pre-registered 2026-12-13 (DATA-PLAN.md) after the
   *  decomposition showed those label cells empty: the trade signal
   *  votes in exactly those states (5파 -9, B파 -7, 4파 +6, 2파 +10)
   *  yet no walk-forward sample had ever checked them. The scenario
   *  line is the form line itself, or for same-direction states the
   *  current leg's start pivot crossed against the target (2파: wave-1
   *  end = wave 3 starting; 4파: wave-3 end = wave 5 starting; D파:
   *  C end = E leg/breakdown; X파: Y end = Z starting). Scored with
   *  the same finite-horizon baseline, reported separately, and
   *  NEVER merged into the headline excess — a form line is not an
   *  invalidation, so this measures scenario ordering, not count
   *  survival. Measured 2026-12-13 (daily standalone, normal
   *  sensitivity): decomposition universe excess +8.9 over 264
   *  resolved (5파 +0.071/46, B파 +0.054/69, same-direction
   *  +0.012/149); fresh 31-symbol universe -1.4 over 248 (5파
   *  -0.079/28, B파 -0.001/73, same-direction +0.005/147). No row
   *  met the pre-registered discount criterion (both universes
   *  <= -0.05/resolved at >= 30 resolved), so no vote weight
   *  changed; the wave-5 row flips sign across universes and stays
   *  observation-only. The same fresh universe failed to replicate
   *  the decomposition's direction split (up -0.017/195, down
   *  -0.023/139 vs up -0.027 / down +0.048), closing that
   *  adjustment idea. */
  evaluated: number;
  resolved: number;
  targetFirst: number;
  expectedTargetFirst: number;
  excess: number;
  zScore: number | null;
  /** Rows: 5파 형태선 / B파 형태선 / 같은 방향 (2·4·D·X 등) /
   *  기타 형태선. Partition the scenario resolved samples. */
  rows: WalkForwardBreakdown[];
  exclusions: { label: string; count: number }[];
}

export interface DecompositionResult {
  waveLabels: WalkForwardBreakdown[];
  directions: WalkForwardBreakdown[];
  distanceRatios: WalkForwardBreakdown[];
  legProgress: WalkForwardBreakdown[];
  alternate: AlternateContrast;
  placebo: PlaceboContrast;
  drift: DriftBaselineContrast;
  nextWave: NextWaveDirectionContrast;
  scenario: ScenarioContrast;
}

export interface WalkForwardResult {
  /** Cutoffs examined. */
  sampled: number;
  /** Cutoffs with a usable count (target + true invalidation on
   *  opposite sides, not stale, not a repeat of the previous count). */
  evaluated: number;
  targetFirst: number;
  invalidationFirst: number;
  /** Both lines touched in the same bar — order unknowable. */
  ambiguous: number;
  /** Neither line touched within the horizon. */
  unresolved: number;
  horizonBars: number;
  /** Sum over resolved samples of the finite-horizon random-walk
   *  probability that the target is reached first GIVEN that either
   *  line is reached within the horizon (trailing Yang-Zhang
   *  volatility, no lookahead): the target-first count expected
   *  with no signal. */
  expectedTargetFirst: number;
  /** Sum over evaluated samples of the baseline probability that
   *  either line is reached within the horizon. Compare with
   *  targetFirst + invalidationFirst + ambiguous: a large gap
   *  means the trailing-volatility baseline misjudged how much
   *  price would move, which also weakens the conditional
   *  expectation above. */
  expectedResolved: number;
  /** Observed minus expected target-first. Positive means past
   *  counts ordered target/invalidation better than the distance
   *  ratio alone predicts; near zero means no measurable edge. */
  excessTargetFirst: number;
  /** Standard deviation of the expected count under the baseline
   *  (Poisson-binomial: sqrt of sum p(1-p) over resolved samples).
   *  Samples overlap in time, so this understates true uncertainty —
   *  treat |z| < 2 as "indistinguishable from no signal". */
  expectedSd: number;
  /** excess / expectedSd; null when nothing resolved. */
  zScore: number | null;
  /** Mean rule fit of target-first vs invalidation-first samples;
   *  null when a side is empty. Calibration means the first number
   *  should be the larger one. */
  avgScoreTargetFirst: number | null;
  avgScoreInvalidationFirst: number | null;
  /** Fit buckets WITH their own finite-horizon expectation: a raw
   *  hit rate per bucket is meaningless when high-fit counts also
   *  place nearer targets. Compare targetFirst to
   *  expectedTargetFirst inside each bucket. */
  buckets: WalkForwardBreakdown[];
  /** Same breakdown by subdivision grade — whether the strict grade
   *  actually separates outcomes is an empirical question. */
  grades: WalkForwardBreakdown[];
  /** Same breakdown by the subdivision ranking term, with the
   *  negative side split at -6 — the threshold tradeSignal used to
   *  halve the wave vote at until the frozen holdout removed that
   *  calibration (see tradeSignal); the split stays so the claim
   *  remains checkable. Measured
   *  live (36 symbols x daily, 2026-12-13): counts whose internal
   *  subdivision term was positive beat the distance-implied baseline
   *  (excess +9.5 over 103 resolved, z=+2.1; positive in both time
   *  halves), while negative-term counts trailed it (excess -11.1
   *  over 212, z=-1.7) and <=-6 trailed most (excess -5.9 over 31,
   *  z=-2.4). The grade breakdown alone hides this: "partial" mixes
   *  both signs. The weekly 기준 카운트 replication (see
   *  walkForwardReference) found the same sign split. */
  subdivParts: WalkForwardBreakdown[];
  /** Same breakdown split at 2020: calibrations discovered on the
   *  full sample must at least not reverse sign across eras, and a
   *  per-symbol edge carried entirely by pre-2020 samples should not
   *  read as current. Measured live 2026-12-13 (24 symbols, 기준
   *  카운트, coarser sampling): pre-2020 excess +4.3 over 75
   *  resolved (z=+1.2), 2020+ excess -0.4 over 54 — the aggregate
   *  edge is not era-uniform, so the split is shown, not hidden. */
  eras: WalkForwardBreakdown[];
  /** Repaint check: whether this sample's count is the same
   *  structure (same direction, kind, and origin pivot) as the
   *  count a fixed lookback earlier (4 weeks for the 기준 카운트,
   *  20 bars standalone), a different structure, or had no
   *  predecessor to compare with. Comparing against the previous
   *  SAMPLED cutoff was degenerate — sampled cutoffs sit 6-40+
   *  weeks apart, so the structure had almost always changed
   *  (measured live: same-structure only 22 of 385 resolved).
   *  At a fixed 4-week lookback, today's 기준 카운트 was the same
   *  structure 4 weeks ago on only 8 of 39 symbols and the phase
   *  bias had flipped on 16 — repaint is the norm. And stability
   *  did NOT mean quality in the walk-forward (39 symbols,
   *  2026-12-13): same-structure samples trailed the baseline
   *  (excess -4.4 over 192) while freshly-changed structures beat
   *  it (+17.5 over 208, z~+2.4; same sign in both symbol halves)
   *  — a recount likely proxies a price move strong enough to
   *  force a new structure, i.e. momentum the distance baseline
   *  does not model. Shown, not voted on, until lookback and
   *  sensitivity robustness are checked. */
  stability: WalkForwardBreakdown[];
  /** Breakdown by the structural vote discounts tradeSignal still
   *  applies that were never calibration-derived: a completed count
   *  awaiting transition votes 60%, and a much stronger opposite
   *  alternate halves the vote. Every empirical calibration tried
   *  (agreeing/verified boosts, subdivision-term and fit halvings)
   *  was removed by frozen-holdout discipline; these two structural
   *  discounts had no breakdown at all, so the panel could not check
   *  them. Rows cross-classify the two discounts (in-progress /
   *  completed x strong opposite alternate or not) because
   *  tradeSignal applies them multiplicatively — a completed count
   *  with a strong opposite alternate votes 30%, not the 50% a
   *  priority partition labeled it. Grade and stale-move discounts
   *  apply on top and are read from the grades breakdown. */
  voteParts: WalkForwardBreakdown[];
  /** Why sampled cutoffs were not evaluated. Only counts whose
   *  target and invalidation bracket price are testable, and that
   *  selection is large (measured live: over half of cutoffs), so
   *  the evaluated subset must not read as "all past counts". */
  exclusions: { label: string; count: number }[];
  /** Pre-registered decomposition of the excess (see
   *  DecompositionResult). Diagnostic only — no vote weight reads
   *  it; segment adjustments require a fresh holdout. */
  decomposition: DecompositionResult;
}

export interface ReferenceWalkForwardResult extends WalkForwardResult {
  /** Breakdown by degree-nesting state of the 기준 카운트 at the
   *  cutoff. On the old eventual-hit baseline (36 symbols, weekly
   *  nested in monthly, 26-week horizon, 2026-12-13) "agreeing"
   *  counts (the free weekly count is the same structure as the
   *  monthly count at a finer resolution) showed excess +10.7
   *  over 80 resolved vs nested +2.0 over 148 — but under the
   *  finite-horizon baseline that corrects for nearer targets
   *  (24 symbols, same day) agreeing was +3.6 over 53
   *  (0.068/sample) vs nested +8.8 over 126 (0.070/sample): no
   *  advantage over plain nesting, so the state earns no extra
   *  signal vote (see tradeSignal). The breakdown stays so the
   *  claim remains checkable per symbol. */
  states: WalkForwardBreakdown[];
  /** Sampled cutoffs where the daily fine bars the live count uses
   *  for subdivision validation were replayed (daily history covers
   *  roughly the last 10 years, so older cutoffs count from weekly
   *  internal pivots only). 0 when no daily bars were supplied. */
  fineReplayed: number;
}


/** Complementary error function, Abramowitz-Stegun 7.1.26
 *  (|error| <= 1.5e-7). Only x >= 0 is used (barrier distances). */
function erfcApprox(x: number): number {
  if (x > 8) return 0;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return poly * Math.exp(-x * x);
}

export interface BarrierProbabilities {
  /** P(target reached before invalidation, within the horizon). */
  target: number;
  /** P(invalidation reached before target, within the horizon). */
  invalidation: number;
  /** P(either line reached within the horizon). */
  resolved: number;
  /** P(target first | resolved within the horizon) — the baseline
   *  expectation for a resolved sample. Tends to the eventual-hit
   *  ratio dI/(dI+dT) as horizon or volatility grows; for a short
   *  horizon it favors whichever line is nearer. */
  conditionalTarget: number;
}

/**
 * Finite-horizon first-passage probabilities for driftless Brownian
 * motion in log price between two barriers (reflection-principle
 * image series, verified against the eigenfunction expansion).
 * Distances are log-price distances from the cutoff close;
 * sigmaPerBar is the trailing per-bar log volatility.
 */
export function finiteHorizonBarrierProbabilities(
  distanceTarget: number,
  distanceInvalidation: number,
  sigmaPerBar: number,
  horizonBars: number,
): BarrierProbabilities {
  const a = distanceInvalidation;
  const b = distanceTarget;
  const eventual = a + b > 0 ? a / (a + b) : 0.5;
  const s = sigmaPerBar * Math.sqrt(Math.max(1, horizonBars));
  if (!(s > 0) || !(a > 0) || !(b > 0)) {
    return { target: 0, invalidation: 0, resolved: 0, conditionalTarget: eventual };
  }
  const w = a + b;
  if (s / w > 50) {
    // Resolution is a near-certainty and the conditional split is
    // the eventual-hit ratio to within float noise.
    return {
      target: eventual,
      invalidation: 1 - eventual,
      resolved: 1,
      conditionalTarget: eventual,
    };
  }
  const denom = Math.SQRT2 * s;
  let target = 0;
  let invalidation = 0;
  for (let k = 0; k < 20_000; k++) {
    const base = 2 * k * w;
    target += erfcApprox((base + b) / denom) - erfcApprox((base + 2 * a + b) / denom);
    invalidation +=
      erfcApprox((base + a) / denom) - erfcApprox((base + 2 * b + a) / denom);
    if (base > 12 * s && k > 4) break;
  }
  target = Math.min(1, Math.max(0, target));
  invalidation = Math.min(1, Math.max(0, invalidation));
  const resolved = Math.min(1, target + invalidation);
  let conditionalTarget: number;
  if (resolved > 1e-12) {
    conditionalTarget = target / resolved;
  } else {
    // Both probabilities underflowed: use the erfc tail ratio
    // (a/b) * exp(-(b^2-a^2)/(2 s^2)) in log space.
    const logRatio = Math.log(a / b) - (b * b - a * a) / (2 * s * s);
    conditionalTarget =
      logRatio >= 0
        ? 1 / (1 + Math.exp(-logRatio))
        : Math.exp(logRatio) / (1 + Math.exp(logRatio));
  }
  return {
    target,
    invalidation,
    resolved,
    conditionalTarget: Math.min(0.999, Math.max(0.001, conditionalTarget)),
  };
}

/**
 * Trailing per-bar log volatility at a cutoff (Yang-Zhang: overnight
 * gap + open-close + Rogers-Satchell range term), using only bars
 * up to and including the cutoff — the walk-forward baseline must
 * not see the future it is scored against. Falls back to
 * close-to-close stdev on short windows; 0 when unmeasurable.
 */
function trailingVolatility(bars: Bar[], cutoff: number): number {
  const start = Math.max(1, cutoff - 119);
  const overnight: number[] = [];
  const openClose: number[] = [];
  let rsSum = 0;
  for (let i = start; i <= cutoff; i++) {
    const bar = bars[i];
    const prev = bars[i - 1];
    if (!bar || !prev) continue;
    if (bar.o <= 0 || bar.h <= 0 || bar.l <= 0 || bar.c <= 0 || prev.c <= 0) {
      continue;
    }
    overnight.push(Math.log(bar.o / prev.c));
    openClose.push(Math.log(bar.c / bar.o));
    rsSum +=
      Math.log(bar.h / bar.c) * Math.log(bar.h / bar.o) +
      Math.log(bar.l / bar.c) * Math.log(bar.l / bar.o);
  }
  const n = overnight.length;
  if (n < 2) return 0;
  const sampleVar = (xs: number[]) => {
    const mean = xs.reduce((acc, x) => acc + x, 0) / xs.length;
    return xs.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (xs.length - 1);
  };
  if (n < 20) {
    const closes: number[] = [];
    for (let i = start; i < overnight.length + start; i++) {
      const bar = bars[i];
      const prev = bars[i - 1];
      if (bar && prev && bar.c > 0 && prev.c > 0) {
        closes.push(Math.log(bar.c / prev.c));
      }
    }
    return closes.length >= 2 ? Math.min(1, Math.sqrt(sampleVar(closes))) : 0;
  }
  const k = 0.34 / (1.34 + (n + 1) / (n - 1));
  const variance =
    sampleVar(overnight) + k * sampleVar(openClose) + (1 - k) * (rsSum / n);
  return variance > 0 ? Math.min(1, Math.sqrt(variance)) : 0;
}

/**
 * Trailing per-bar log drift at a cutoff: mean close-to-close log
 * return over the same <=120-bar window trailingVolatility uses,
 * bars up to and including the cutoff only. Noisy by construction
 * (120 bars pin the mean poorly) — that is the point of the
 * contrast: it is the drift a forecaster at the cutoff could have
 * estimated, not the realized future drift.
 */
function trailingDrift(bars: Bar[], cutoff: number): number {
  const start = Math.max(1, cutoff - 119);
  let sum = 0;
  let n = 0;
  for (let i = start; i <= cutoff; i++) {
    const bar = bars[i];
    const prev = bars[i - 1];
    if (!bar || !prev || bar.c <= 0 || prev.c <= 0) continue;
    sum += Math.log(bar.c / prev.c);
    n++;
  }
  return n >= 20 ? sum / n : 0;
}

/** Standard normal CDF via erfcApprox (which only takes x >= 0). */
export function normalCdf(x: number): number {
  const v = 0.5 * erfcApprox(Math.abs(x) / Math.SQRT2);
  return x >= 0 ? 1 - v : v;
}

/**
 * P(target first | resolved within horizon) for Brownian motion
 * WITH drift, by trinomial lattice DP. Coordinate y runs from the
 * invalidation barrier (-dI) to the target barrier (+dT), start 0;
 * muTowardTarget is the per-bar drift in that coordinate. The
 * lattice step h matches per-bar mean/variance exactly
 * (pUp-pDown = mu/h, pUp+pDown = (sigma^2+mu^2)/h^2); barriers
 * absorb at the first grid point at or beyond them, a <=h/2
 * effective-distance bias shared by both sides. At mu=0 this
 * approximates finiteHorizonBarrierProbabilities' conditional
 * (test-pinned); at long horizons it tends to the scale-function
 * eventual-hit ratio. Falls back to that eventual ratio when
 * resolution within the horizon is too rare for the lattice mass
 * to register.
 */
export function driftBarrierConditional(
  distanceTarget: number,
  distanceInvalidation: number,
  sigmaPerBar: number,
  horizonBars: number,
  muTowardTarget: number,
): number {
  const a = distanceInvalidation;
  const b = distanceTarget;
  const eventual =
    Math.abs(muTowardTarget) < 1e-12 || !(sigmaPerBar > 0)
      ? a + b > 0
        ? a / (a + b)
        : 0.5
      : (1 - Math.exp((-2 * muTowardTarget * a) / (sigmaPerBar * sigmaPerBar))) /
        (1 -
          Math.exp(
            (-2 * muTowardTarget * (a + b)) / (sigmaPerBar * sigmaPerBar),
          ));
  if (!(sigmaPerBar > 0) || !(a > 0) || !(b > 0) || horizonBars < 1) {
    return Math.min(0.999, Math.max(0.001, eventual));
  }
  const h = Math.max(
    Math.sqrt(sigmaPerBar * sigmaPerBar + muTowardTarget * muTowardTarget),
    (a + b) / 240,
  );
  const pSum = Math.min(
    1,
    (sigmaPerBar * sigmaPerBar + muTowardTarget * muTowardTarget) / (h * h),
  );
  let pUp = (pSum + muTowardTarget / h) / 2;
  let pDown = (pSum - muTowardTarget / h) / 2;
  if (pDown < 0) {
    pDown = 0;
    pUp = pSum;
  }
  if (pUp < 0) {
    pUp = 0;
    pDown = pSum;
  }
  const pStay = Math.max(0, 1 - pUp - pDown);
  // Grid indices strictly inside (-a, b); index 0 is the start.
  const kMin = Math.floor(-a / h) + 1;
  const kMax = Math.ceil(b / h) - 1;
  const width = kMax - kMin + 1;
  if (width < 1 || width > 400) {
    return Math.min(0.999, Math.max(0.001, eventual));
  }
  let cur = new Float64Array(width);
  let next = new Float64Array(width);
  cur[-kMin] = 1;
  let hitTarget = 0;
  let hitInvalidation = 0;
  for (let step = 0; step < horizonBars; step++) {
    next.fill(0);
    for (let i = 0; i < width; i++) {
      const mass = cur[i] ?? 0;
      if (mass === 0) continue;
      const k = kMin + i;
      if (pStay > 0) next[i] = (next[i] ?? 0) + mass * pStay;
      if ((k + 1) * h >= b) hitTarget += mass * pUp;
      else next[i + 1] = (next[i + 1] ?? 0) + mass * pUp;
      if ((k - 1) * h <= -a) hitInvalidation += mass * pDown;
      else next[i - 1] = (next[i - 1] ?? 0) + mass * pDown;
    }
    const swap = cur;
    cur = next;
    next = swap;
  }
  const resolved = hitTarget + hitInvalidation;
  if (resolved < 1e-12) {
    return Math.min(0.999, Math.max(0.001, eventual));
  }
  return Math.min(0.999, Math.max(0.001, hitTarget / resolved));
}

/** Deterministic RNG for the placebo (mulberry32). Fixed seed so
 *  the panel shows the same placebo draws on every run. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type TouchOutcome = "target" | "invalidation" | "ambiguous" | "unresolved";

/**
 * First-touch ordering of two bracketing lines over the horizon —
 * the single outcome rule shared by the primary count, the
 * alternate contrast, and the placebo, so all three are scored by
 * identical accounting. A gap open beyond one line settles the
 * order even if the other line is also touched later in the same
 * bar (the lines bracket price, so the open cannot be beyond both).
 */
function firstTouchOutcome(
  bars: Bar[],
  cutoff: number,
  horizon: number,
  targetPrice: number,
  targetDir: 1 | -1,
  invalidationPrice: number,
  invalidationDir: 1 | -1,
): TouchOutcome {
  for (let i = cutoff + 1; i <= cutoff + horizon; i++) {
    const b = bars[i];
    if (!b) break;
    const hitT = targetDir === 1 ? b.h >= targetPrice : b.l <= targetPrice;
    const hitI =
      invalidationDir === 1 ? b.h >= invalidationPrice : b.l <= invalidationPrice;
    const openT = targetDir === 1 ? b.o >= targetPrice : b.o <= targetPrice;
    const openI =
      invalidationDir === 1 ? b.o >= invalidationPrice : b.o <= invalidationPrice;
    if (openT && !openI) return "target";
    if (openI && !openT) return "invalidation";
    if (hitT && hitI) return "ambiguous";
    if (hitT) return "target";
    if (hitI) return "invalidation";
  }
  return "unresolved";
}

const wfBreakdown = (labels: string[]): WalkForwardBreakdown[] =>
  labels.map((label) => ({
    label,
    resolved: 0,
    targetFirst: 0,
    expectedTargetFirst: 0,
    variance: 0,
  }));

/** Structure identity of a count across time: same direction, kind,
 *  and origin pivot means the same structure advancing (wave labels
 *  legitimately progress 3 -> 4 inside it); a different origin or
 *  direction means the count was replaced — repaint. */
export function countStructureKey(el: ElliottResult): string {
  return `${el.direction}|${el.kind}|${el.points[0]?.t ?? 0}`;
}

/**
 * Shared walk-forward accounting: both the standalone count check
 * and the 기준 카운트 (degree-nested) check feed past counts through
 * the same testability exclusions, dedupe, target/invalidation
 * ordering, and finite-horizon baseline, so their numbers stay
 * comparable. `extra` breakdowns classify each resolved sample by
 * an additional key (e.g. nesting state).
 */
/** Placebo draws per evaluated sample (pre-registered). */
const PLACEBO_DRAWS = 20;

function makeWalkForwardAccumulator(
  horizon: number,
  extra: { rows: WalkForwardBreakdown[]; keyOf: (el: ElliottResult) => number }[] = [],
) {
  const out: WalkForwardResult = {
    sampled: 0,
    evaluated: 0,
    targetFirst: 0,
    invalidationFirst: 0,
    ambiguous: 0,
    unresolved: 0,
    horizonBars: horizon,
    expectedTargetFirst: 0,
    expectedResolved: 0,
    excessTargetFirst: 0,
    expectedSd: 0,
    zScore: null,
    avgScoreTargetFirst: null,
    avgScoreInvalidationFirst: null,
    buckets: wfBreakdown(["적합 55 미만", "적합 55~69", "적합 70 이상"]),
    grades: wfBreakdown(["세분 검증", "부분 검증", "세분 미검증", "확인 불가"]),
    // Negative side split at -6, the threshold of the removed
    // subdivision-term halving: the panel keeps verifying the claim
    // at the exact cut, not just its sign.
    subdivParts: wfBreakdown([
      "세분 점수 양수",
      "세분 점수 0",
      "세분 점수 -5~-1",
      "세분 점수 -6 이하",
    ]),
    eras: wfBreakdown(["2020년 이전", "2020년 이후"]),
    stability: wfBreakdown([
      "고정 구간 전과 같은 구조",
      "고정 구간 전과 다른 구조",
      "비교 대상 없음",
    ]),
    voteParts: wfBreakdown([
      "진행 중 · 강한 반대 대안 없음",
      "완료 · 전환 대기 (신호 60%)",
      "진행 중 · 강한 반대 대안 있음 (신호 절반)",
      "완료 · 강한 반대 대안 있음 (신호 30%)",
    ]),
    exclusions: [],
    decomposition: {
      // Pre-registered bins (see DecompositionResult / DATA-PLAN.md).
      waveLabels: wfBreakdown([
        "1파",
        "2파",
        "3파",
        "4파",
        "5파",
        "A파",
        "B파",
        "C파",
        "기타 조정 (D·E·W·X·Y·Z)",
      ]),
      directions: wfBreakdown(["상승 카운트", "하락 카운트"]),
      distanceRatios: wfBreakdown([
        "거리비 <0.5 (목표가 훨씬 가까움)",
        "거리비 0.5~1",
        "거리비 1~2",
        "거리비 ≥2 (목표가 훨씬 멂)",
      ]),
      legProgress: wfBreakdown([
        "진행률 <0 (목표 반대 방향 다리)",
        "진행률 0~1/3",
        "진행률 1/3~2/3",
        "진행률 2/3~0.85",
        "진행률 ≥0.85 (목표 근접)",
      ]),
      alternate: {
        evaluated: 0,
        resolved: 0,
        targetFirst: 0,
        expectedTargetFirst: 0,
        excess: 0,
        zScore: null,
        exclusions: [],
        paired: {
          resolved: 0,
          primaryTargetFirst: 0,
          primaryExpected: 0,
          altTargetFirst: 0,
          altExpected: 0,
        },
      },
      placebo: {
        draws: PLACEBO_DRAWS,
        meanResolved: 0,
        meanTargetFirst: 0,
        meanExpected: 0,
        meanExcess: 0,
        sdExcess: 0,
        excessPerResolved: null,
        shareDrawsAtOrBelowPrimary: null,
        drawExcesses: [],
        drawResolved: [],
      },
      drift: {
        expectedTargetFirst: 0,
        excess: 0,
        zScore: null,
        meanMuTowardTargetSigma: null,
      },
      nextWave: {
        evaluated: 0,
        correct: 0,
        expectedCorrect: 0,
        excess: 0,
        zScore: null,
        excludedNoBias: 0,
        alternate: { evaluated: 0, correct: 0, expectedCorrect: 0, excess: 0 },
      },
      scenario: {
        evaluated: 0,
        resolved: 0,
        targetFirst: 0,
        expectedTargetFirst: 0,
        excess: 0,
        zScore: null,
        rows: wfBreakdown([
          "5파 형태선",
          "B파 형태선",
          "같은 방향 (2·4·D·X 등)",
          "기타 형태선",
        ]),
        exclusions: [],
      },
    },
  };
  const exclusionCounts = new Map<string, number>();
  const exclude = (label: string) =>
    exclusionCounts.set(label, (exclusionCounts.get(label) ?? 0) + 1);
  let scoreTargetSum = 0;
  let scoreInvSum = 0;
  let varianceSum = 0;
  let prevKey = "";
  // Decomposition contrast state (pre-registered, see
  // DecompositionResult). Placebo RNG seeded once per accumulator
  // so identical inputs reproduce identical draws.
  const placeboRng = mulberry32(20261213);
  const placeboResolved = new Array<number>(PLACEBO_DRAWS).fill(0);
  const placeboTargetFirst = new Array<number>(PLACEBO_DRAWS).fill(0);
  const placeboExpected = new Array<number>(PLACEBO_DRAWS).fill(0);
  const altExclusionCounts = new Map<string, number>();
  let altVarianceSum = 0;
  // Scenario-contrast state (form-line / same-direction states the
  // headline test cannot score; see ScenarioContrast). Own dedupe
  // key: a count can be a scenario sample at one cutoff and a
  // headline sample at the next without either test double-counting
  // within itself.
  const scenarioExclusionCounts = new Map<string, number>();
  let scenarioVarianceSum = 0;
  let prevScenarioKey = "";
  let driftVarianceSum = 0;
  let muTowardSigmaSum = 0;
  let muTowardCount = 0;
  let nextWaveVarianceSum = 0;

  // Score a count the headline test excluded only for carrying a
  // form line or a same-direction target/invalidation pair, against
  // its scenario line (see ScenarioContrast for the pre-registered
  // definitions). Every other testability rule still applies.
  const tryScenario = (
    el: ElliottResult,
    bars: Bar[],
    cutoff: number,
    kind: "form" | "same-direction",
  ) => {
    const scenario = out.decomposition.scenario;
    const excludeScenario = (label: string) =>
      scenarioExclusionCounts.set(
        label,
        (scenarioExclusionCounts.get(label) ?? 0) + 1,
      );
    const target = el.targets[0];
    if (!target || target.dir == null) {
      excludeScenario("목표 없음");
      return;
    }
    if (el.staleBars >= 15) {
      excludeScenario("오래된 카운트");
      return;
    }
    if (el.unexplainedMovePct > el.thresholdPct * 1.5) {
      excludeScenario("설명 안 되는 움직임 큼");
      return;
    }
    const close = bars[cutoff]?.c ?? 0;
    if (close <= 0) {
      excludeScenario("가격 없음");
      return;
    }
    const lastLabel = el.points[el.points.length - 1]?.label ?? "?";
    let linePrice: number;
    let lineBreakDir: 1 | -1;
    if (kind === "form") {
      if (!el.invalidation || el.invalidation.kind !== "form") return;
      if (el.invalidation.violated) {
        excludeScenario("형태선 이미 이탈");
        return;
      }
      linePrice = el.invalidation.price;
      lineBreakDir = el.invalidation.breakDir;
    } else {
      // Current leg's start pivot crossed against the target
      // confirms the alternative leg (wave 1's own endpoint for a
      // wave-1 count, whose leg start is the origin behind price).
      const legStart =
        lastLabel === "1"
          ? el.points[el.points.length - 1]
          : (el.points[el.points.length - 2] ??
            el.points[el.points.length - 1]);
      if (!legStart) {
        excludeScenario("시나리오선 없음");
        return;
      }
      linePrice = legStart.price;
      lineBreakDir = (target.dir === 1 ? -1 : 1) as 1 | -1;
    }
    if (target.dir === lineBreakDir) {
      excludeScenario("목표·시나리오선 같은 방향");
      return;
    }
    if (lineBreakDir === 1 ? close >= linePrice : close <= linePrice) {
      excludeScenario("시나리오선 이미 이탈");
      return;
    }
    const dT = Math.abs(lp(target.price) - lp(close));
    const dS = Math.abs(lp(linePrice) - lp(close));
    if (dT < 0.002 || dS < 0.002) {
      excludeScenario("목표·시나리오선 너무 근접");
      return;
    }
    const key = `${el.points[0]?.t ?? 0}|${el.points.map((p) => p.label).join("")}|${linePrice.toPrecision(6)}`;
    if (key === prevScenarioKey) {
      excludeScenario("직전과 같은 카운트");
      return;
    }
    prevScenarioKey = key;
    scenario.evaluated++;
    const outcome = firstTouchOutcome(
      bars,
      cutoff,
      horizon,
      target.price,
      target.dir,
      linePrice,
      lineBreakDir,
    );
    if (outcome !== "target" && outcome !== "invalidation") return;
    const sigma = trailingVolatility(bars, cutoff);
    const p = finiteHorizonBarrierProbabilities(dT, dS, sigma, horizon)
      .conditionalTarget;
    scenario.resolved++;
    scenario.expectedTargetFirst += p;
    scenarioVarianceSum += p * (1 - p);
    if (outcome === "target") scenario.targetFirst++;
    const row =
      kind === "same-direction"
        ? scenario.rows[2]
        : lastLabel === "5"
          ? scenario.rows[0]
          : lastLabel === "B"
            ? scenario.rows[1]
            : scenario.rows[3];
    if (row) {
      row.resolved++;
      row.expectedTargetFirst += p;
      row.variance += p * (1 - p);
      if (outcome === "target") row.targetFirst++;
    }
  };

  // `stabilityClass` is supplied by the caller, which replays the
  // count a fixed lookback before the cutoff (4 weeks 기준 카운트 /
  // 20 bars standalone): 0 same structure, 1 different, 2 no
  // predecessor count to compare with.
  const add = (
    el: ElliottResult | null,
    bars: Bar[],
    cutoff: number,
    stabilityClass: 0 | 1 | 2 = 2,
  ) => {
    out.sampled++;
    if (!el) {
      exclude("카운트 없음");
      return;
    }
    if (!el.invalidation) {
      exclude("무효화선 없음");
      return;
    }
    if (el.invalidation.kind !== "invalidation") {
      exclude("형태 확정선만 있음");
      tryScenario(el, bars, cutoff, "form");
      return;
    }
    if (el.invalidation.violated) {
      exclude("무효화선 이미 이탈");
      return;
    }
    const target = el.targets[0];
    if (!target || target.dir == null) {
      exclude("목표 없음");
      return;
    }
    if (el.staleBars >= 15) {
      exclude("오래된 카운트");
      return;
    }
    if (el.unexplainedMovePct > el.thresholdPct * 1.5) {
      exclude("설명 안 되는 움직임 큼");
      return;
    }
    // Target and invalidation must bracket price on opposite sides;
    // a same-direction pair is not a testable prediction (the nearer
    // line is reached first by construction).
    if (target.dir === el.invalidation.breakDir) {
      exclude("목표·무효화 같은 방향");
      tryScenario(el, bars, cutoff, "same-direction");
      return;
    }
    const close = bars[cutoff]?.c ?? 0;
    if (close <= 0) {
      exclude("가격 없음");
      return;
    }
    const dT = Math.abs(lp(target.price) - lp(close));
    const dI = Math.abs(lp(el.invalidation.price) - lp(close));
    if (dT < 0.002 || dI < 0.002) {
      exclude("목표·무효화 너무 근접");
      return;
    }
    const key = `${el.points[0]?.t ?? 0}|${el.points.map((p) => p.label).join("")}|${el.invalidation.price.toPrecision(6)}`;
    if (key === prevKey) {
      exclude("직전과 같은 카운트");
      return;
    }
    prevKey = key;
    out.evaluated++;
    // Finite-horizon baseline for THIS sample, from trailing
    // volatility only (no lookahead).
    const sigma = trailingVolatility(bars, cutoff);
    const baseline = finiteHorizonBarrierProbabilities(dT, dI, sigma, horizon);
    out.expectedResolved += baseline.resolved;
    const outcome = firstTouchOutcome(
      bars,
      cutoff,
      horizon,
      target.price,
      target.dir,
      el.invalidation.price,
      el.invalidation.breakDir,
    );
    const p = baseline.conditionalTarget;
    const primaryResolved = outcome === "target" || outcome === "invalidation";

    // ---- pre-registered decomposition contrasts (same cutoff) ----
    const dec = out.decomposition;
    // Drift-included baseline: trailing drift, capped at 0.5
    // sigma/bar so a noisy 120-bar mean cannot dominate.
    const muRaw = trailingDrift(bars, cutoff);
    const muCapped =
      sigma > 0
        ? Math.max(-0.5 * sigma, Math.min(0.5 * sigma, muRaw))
        : 0;
    const muToward = target.dir * muCapped;
    if (sigma > 0) {
      muTowardSigmaSum += muToward / sigma;
      muTowardCount++;
    }
    if (primaryResolved) {
      const driftP = driftBarrierConditional(dT, dI, sigma, horizon, muToward);
      dec.drift.expectedTargetFirst += driftP;
      driftVarianceSum += driftP * (1 - driftP);
    }
    // Next-wave direction test: phase bias vs horizon-end sign,
    // drift-included baseline. Alternate bias scored identically.
    const endClose = bars[cutoff + horizon]?.c ?? 0;
    if (endClose > 0) {
      const pUp =
        sigma > 0
          ? normalCdf((muCapped * horizon) / (sigma * Math.sqrt(horizon)))
          : muCapped > 0
            ? 1
            : muCapped < 0
              ? 0
              : 0.5;
      const realizedUp = lp(endClose) > lp(close);
      const bias = wavePhase(el).bias;
      if (bias === 0) {
        dec.nextWave.excludedNoBias++;
      } else {
        const pCorrect = bias === 1 ? pUp : 1 - pUp;
        dec.nextWave.evaluated++;
        dec.nextWave.expectedCorrect += pCorrect;
        nextWaveVarianceSum += pCorrect * (1 - pCorrect);
        if ((bias === 1) === realizedUp) dec.nextWave.correct++;
      }
      const altForDirection = el.alternates.reduce<
        (typeof el.alternates)[number] | null
      >((acc, a) => (acc == null || a.total > acc.total ? a : acc), null);
      if (altForDirection && altForDirection.bias !== 0) {
        const pCorrect =
          altForDirection.bias === 1 ? pUp : 1 - pUp;
        dec.nextWave.alternate.evaluated++;
        dec.nextWave.alternate.expectedCorrect += pCorrect;
        if ((altForDirection.bias === 1) === realizedUp) {
          dec.nextWave.alternate.correct++;
        }
      }
    }
    // Alternate-count contrast: strongest alternate by ranking
    // total, same testability rules as the primary (its stale check
    // uses staleBars only — alternates carry no threshold for the
    // unexplained-move rule).
    const alt = el.alternates.reduce<(typeof el.alternates)[number] | null>(
      (acc, a) => (acc == null || a.total > acc.total ? a : acc),
      null,
    );
    const altExclude = (label: string) =>
      altExclusionCounts.set(label, (altExclusionCounts.get(label) ?? 0) + 1);
    if (!alt) {
      altExclude("대안 없음");
    } else if (!alt.target || !alt.invalidation) {
      altExclude("대안 목표·무효화 없음");
    } else if (alt.invalidation.kind !== "invalidation") {
      altExclude("대안 형태 확정선만 있음");
    } else if (alt.staleBars >= 15) {
      altExclude("대안 오래된 카운트");
    } else if (
      alt.invalidation.breakDir === 1
        ? close >= alt.invalidation.price
        : close <= alt.invalidation.price
    ) {
      altExclude("대안 무효화선 이미 이탈");
    } else if (alt.target.dir === alt.invalidation.breakDir) {
      altExclude("대안 목표·무효화 같은 방향");
    } else {
      const altDT = Math.abs(lp(alt.target.price) - lp(close));
      const altDI = Math.abs(lp(alt.invalidation.price) - lp(close));
      if (altDT < 0.002 || altDI < 0.002) {
        altExclude("대안 목표·무효화 너무 근접");
      } else {
        dec.alternate.evaluated++;
        const altOutcome = firstTouchOutcome(
          bars,
          cutoff,
          horizon,
          alt.target.price,
          alt.target.dir,
          alt.invalidation.price,
          alt.invalidation.breakDir,
        );
        if (altOutcome === "target" || altOutcome === "invalidation") {
          const altP = finiteHorizonBarrierProbabilities(
            altDT,
            altDI,
            sigma,
            horizon,
          ).conditionalTarget;
          dec.alternate.resolved++;
          dec.alternate.expectedTargetFirst += altP;
          altVarianceSum += altP * (1 - altP);
          if (altOutcome === "target") dec.alternate.targetFirst++;
          if (primaryResolved) {
            dec.alternate.paired.resolved++;
            dec.alternate.paired.primaryExpected += p;
            dec.alternate.paired.altExpected += altP;
            if (outcome === "target") dec.alternate.paired.primaryTargetFirst++;
            if (altOutcome === "target") dec.alternate.paired.altTargetFirst++;
          }
        }
      }
    }
    // Random-orientation placebo: identical barrier distances,
    // coin-flip target side, same outcome accounting and baseline.
    for (let draw = 0; draw < PLACEBO_DRAWS; draw++) {
      const targetUp = placeboRng() < 0.5;
      const placeboOutcome = firstTouchOutcome(
        bars,
        cutoff,
        horizon,
        close * Math.exp(targetUp ? dT : -dT),
        targetUp ? 1 : -1,
        close * Math.exp(targetUp ? -dI : dI),
        targetUp ? -1 : 1,
      );
      if (placeboOutcome === "target" || placeboOutcome === "invalidation") {
        placeboResolved[draw] = (placeboResolved[draw] ?? 0) + 1;
        placeboExpected[draw] = (placeboExpected[draw] ?? 0) + p;
        if (placeboOutcome === "target") {
          placeboTargetFirst[draw] = (placeboTargetFirst[draw] ?? 0) + 1;
        }
      }
    }

    if (outcome === "target") {
      out.targetFirst++;
      scoreTargetSum += el.score;
    } else if (outcome === "invalidation") {
      out.invalidationFirst++;
      scoreInvSum += el.score;
    } else if (outcome === "ambiguous") {
      out.ambiguous++;
      return;
    } else {
      out.unresolved++;
      return;
    }
    out.expectedTargetFirst += p;
    varianceSum += p * (1 - p);
    const record = (row: WalkForwardBreakdown | undefined) => {
      if (!row) return;
      row.resolved++;
      row.expectedTargetFirst += p;
      row.variance += p * (1 - p);
      if (outcome === "target") row.targetFirst++;
    };
    record(
      el.score < 55 ? out.buckets[0] : el.score < 70 ? out.buckets[1] : out.buckets[2],
    );
    record(
      el.subdivisionGrade === "verified"
        ? out.grades[0]
        : el.subdivisionGrade === "partial"
          ? out.grades[1]
          : el.subdivisionGrade === "unverified"
            ? out.grades[2]
            : out.grades[3],
    );
    record(
      el.scoreParts.subdivision > 0
        ? out.subdivParts[0]
        : el.scoreParts.subdivision === 0
          ? out.subdivParts[1]
          : el.scoreParts.subdivision > -6
            ? out.subdivParts[2]
            : out.subdivParts[3],
    );
    record((bars[cutoff]?.t ?? 0) < 1_577_836_800 ? out.eras[0] : out.eras[1]);
    record(out.stability[stabilityClass]);
    // Structural vote-discount state, classified exactly as
    // tradeSignal applies it: strongest alternate at least 15 fit
    // points above the primary with the opposite phase bias halves
    // the vote; a completed (non-provisional) last pivot votes 60%.
    const strongAlt = el.alternates.reduce<
      (typeof el.alternates)[number] | null
    >((acc, a) => (acc == null || a.score > acc.score ? a : acc), null);
    const altLast = strongAlt?.points[strongAlt.points.length - 1]?.label ?? "";
    const altBias = strongAlt
      ? ["1", "2", "3", "4", "C", "D", "E", "Z"].includes(altLast)
        ? strongAlt.direction
        : -strongAlt.direction
      : 0;
    const voteBias = wavePhase(el).bias || -el.direction;
    const hasStrongAlt =
      strongAlt != null &&
      strongAlt.score >= el.score + 15 &&
      altBias * voteBias < 0;
    record(
      hasStrongAlt
        ? el.provisionalLast
          ? out.voteParts[2]
          : out.voteParts[3]
        : el.provisionalLast
          ? out.voteParts[0]
          : out.voteParts[1],
    );
    for (const e of extra) record(e.rows[e.keyOf(el)]);
    // Decomposition axes (pre-registered bins).
    const lastLabel = el.points[el.points.length - 1]?.label ?? "?";
    record(
      dec.waveLabels[
        lastLabel === "1"
          ? 0
          : lastLabel === "2"
            ? 1
            : lastLabel === "3"
              ? 2
              : lastLabel === "4"
                ? 3
                : lastLabel === "5"
                  ? 4
                  : lastLabel === "A"
                    ? 5
                    : lastLabel === "B"
                      ? 6
                      : lastLabel === "C"
                        ? 7
                        : 8
      ],
    );
    record(dec.directions[el.direction === 1 ? 0 : 1]);
    const distanceRatio = dT / dI;
    record(
      dec.distanceRatios[
        distanceRatio < 0.5 ? 0 : distanceRatio < 1 ? 1 : distanceRatio < 2 ? 2 : 3
      ],
    );
    const legStart = el.provisionalLast
      ? el.points[el.points.length - 2]
      : el.points[el.points.length - 1];
    const traveled = legStart
      ? target.dir * (lp(close) - lp(legStart.price))
      : 0;
    const legProgress = traveled / (Math.abs(traveled) + dT);
    record(
      dec.legProgress[
        legProgress < 0
          ? 0
          : legProgress < 1 / 3
            ? 1
            : legProgress < 2 / 3
              ? 2
              : legProgress < 0.85
                ? 3
                : 4
      ],
    );
  };

  const finish = (): WalkForwardResult => {
    out.excessTargetFirst = out.targetFirst - out.expectedTargetFirst;
    out.expectedSd = Math.sqrt(varianceSum);
    out.zScore =
      out.expectedSd > 0 ? out.excessTargetFirst / out.expectedSd : null;
    out.exclusions = [...exclusionCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    if (out.targetFirst > 0) {
      out.avgScoreTargetFirst = scoreTargetSum / out.targetFirst;
    }
    if (out.invalidationFirst > 0) {
      out.avgScoreInvalidationFirst = scoreInvSum / out.invalidationFirst;
    }
    const dec = out.decomposition;
    dec.alternate.excess =
      dec.alternate.targetFirst - dec.alternate.expectedTargetFirst;
    dec.alternate.zScore =
      altVarianceSum > 0 ? dec.alternate.excess / Math.sqrt(altVarianceSum) : null;
    dec.alternate.exclusions = [...altExclusionCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    const drawExcesses = placeboTargetFirst.map(
      (tf, i) => tf - (placeboExpected[i] ?? 0),
    );
    const mean = (xs: number[]) =>
      xs.length ? xs.reduce((acc, x) => acc + x, 0) / xs.length : 0;
    dec.placebo.drawExcesses = drawExcesses;
    dec.placebo.drawResolved = [...placeboResolved];
    dec.placebo.meanResolved = mean(placeboResolved);
    dec.placebo.meanTargetFirst = mean(placeboTargetFirst);
    dec.placebo.meanExpected = mean(placeboExpected);
    dec.placebo.meanExcess = mean(drawExcesses);
    dec.placebo.sdExcess = Math.sqrt(
      mean(drawExcesses.map((x) => (x - dec.placebo.meanExcess) ** 2)),
    );
    dec.placebo.excessPerResolved =
      dec.placebo.meanResolved > 0
        ? dec.placebo.meanExcess / dec.placebo.meanResolved
        : null;
    const resolvedTotal = out.targetFirst + out.invalidationFirst;
    if (resolvedTotal > 0 && dec.placebo.meanResolved > 0) {
      const primaryPerResolved = out.excessTargetFirst / resolvedTotal;
      const atOrBelow = drawExcesses.filter((excess, i) => {
        const r = placeboResolved[i] ?? 0;
        return r > 0 && excess / r <= primaryPerResolved;
      }).length;
      dec.placebo.shareDrawsAtOrBelowPrimary = atOrBelow / PLACEBO_DRAWS;
    }
    dec.drift.excess = out.targetFirst - dec.drift.expectedTargetFirst;
    dec.drift.zScore =
      driftVarianceSum > 0
        ? dec.drift.excess / Math.sqrt(driftVarianceSum)
        : null;
    dec.drift.meanMuTowardTargetSigma =
      muTowardCount > 0 ? muTowardSigmaSum / muTowardCount : null;
    dec.nextWave.excess = dec.nextWave.correct - dec.nextWave.expectedCorrect;
    dec.nextWave.zScore =
      nextWaveVarianceSum > 0
        ? dec.nextWave.excess / Math.sqrt(nextWaveVarianceSum)
        : null;
    dec.nextWave.alternate.excess =
      dec.nextWave.alternate.correct - dec.nextWave.alternate.expectedCorrect;
    dec.scenario.excess =
      dec.scenario.targetFirst - dec.scenario.expectedTargetFirst;
    dec.scenario.zScore =
      scenarioVarianceSum > 0
        ? dec.scenario.excess / Math.sqrt(scenarioVarianceSum)
        : null;
    dec.scenario.exclusions = [...scenarioExclusionCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
    return out;
  };
  return { add, finish };
}

export interface DecompositionVerdict {
  kind:
    | "placebo-bias"
    | "concentrated"
    | "uniform-negative"
    | "mixed"
    | "insufficient";
  headline: string;
  detail: string;
}

const excessPerResolved = (row: WalkForwardBreakdown): number | null =>
  row.resolved > 0
    ? (row.targetFirst - row.expectedTargetFirst) / row.resolved
    : null;

/**
 * Pre-registered verdict over a decomposition (thresholds fixed in
 * DATA-PLAN.md before measurement; minCell = 8 resolved):
 * placebo-bias when the random-orientation placebo is itself
 * <= -0.03/resolved, the primary is negative, and the placebo
 * magnitude is at least half the primary's; concentrated when one
 * axis has a worst qualifying row <= -0.10/resolved while the
 * axis's other qualifying rows sit >= -0.02 and removing the worst
 * row restores the total to >= -0.02; uniform-negative when the
 * total is negative, >=70% of qualifying rows across axes are
 * negative, and no single-row removal restores >= -0.02. Anything
 * else is mixed, or insufficient when no axis has two qualifying
 * rows. Diagnostic only: a concentrated verdict does NOT license
 * retuning that segment without a fresh holdout.
 */
export function decompositionVerdict(
  wf: Pick<WalkForwardResult, "targetFirst" | "invalidationFirst" | "excessTargetFirst" | "decomposition">,
  minCell = 8,
): DecompositionVerdict {
  const resolved = wf.targetFirst + wf.invalidationFirst;
  const totalPer = resolved > 0 ? wf.excessTargetFirst / resolved : null;
  const placeboPer = wf.decomposition.placebo.excessPerResolved;
  if (
    totalPer != null &&
    totalPer < 0 &&
    placeboPer != null &&
    placeboPer <= -0.03 &&
    Math.abs(placeboPer) >= 0.5 * Math.abs(totalPer)
  ) {
    return {
      kind: "placebo-bias",
      headline: "판정: 플레이시보도 음수 — 기준선/측정 편향 의심",
      detail: `무작위 방향 플레이시보 건당 초과 ${placeboPer.toFixed(3)}로 주 카운트 ${totalPer.toFixed(3)}의 절반 이상입니다. 파동 라벨이 아니라 기준선(거리·변동성)이나 도달 판정 자체가 목표 선행을 과대 기대하고 있을 수 있어, 구간 조정 전에 기준선부터 의심해야 합니다.`,
    };
  }
  const axes: { name: string; rows: WalkForwardBreakdown[] }[] = [
    { name: "파동 라벨", rows: wf.decomposition.waveLabels },
    { name: "방향", rows: wf.decomposition.directions },
    { name: "거리비", rows: wf.decomposition.distanceRatios },
    { name: "다리 진행률", rows: wf.decomposition.legProgress },
  ];
  const qualifying = axes.flatMap((axis) =>
    axis.rows
      .filter((row) => row.resolved >= minCell)
      .map((row) => ({ axis: axis.name, row, per: excessPerResolved(row) ?? 0 })),
  );
  const axesWithTwo = axes.filter(
    (axis) => axis.rows.filter((row) => row.resolved >= minCell).length >= 2,
  );
  if (totalPer == null || axesWithTwo.length === 0) {
    return {
      kind: "insufficient",
      headline: "판정 보류: 구간 표본 부족",
      detail: `해결 ${resolved}건으로는 최소 셀 ${minCell}건을 충족하는 축이 없습니다. 단일 종목 패널에서는 구간별 수치만 참고하고, 판정은 종목군 집계로 해야 합니다.`,
    };
  }
  // Concentrated: worst qualifying row of some axis carries the
  // negative total while its axis siblings are near baseline.
  for (const axis of axes) {
    const rows = axis.rows.filter((row) => row.resolved >= minCell);
    if (rows.length < 2) continue;
    const sorted = [...rows].sort(
      (a, b) => (excessPerResolved(a) ?? 0) - (excessPerResolved(b) ?? 0),
    );
    const worst = sorted[0];
    if (!worst) continue;
    const worstPer = excessPerResolved(worst) ?? 0;
    const siblingsOk = sorted
      .slice(1)
      .every((row) => (excessPerResolved(row) ?? 0) >= -0.02);
    const restResolved = resolved - worst.resolved;
    const restPer =
      restResolved > 0
        ? (wf.excessTargetFirst - (worst.targetFirst - worst.expectedTargetFirst)) /
          restResolved
        : null;
    if (worstPer <= -0.1 && siblingsOk && restPer != null && restPer >= -0.02) {
      return {
        kind: "concentrated",
        headline: `판정: 특정 구간 집중 — ${axis.name} 축의 "${worst.label}"`,
        detail: `이 구간만 건당 초과 ${worstPer.toFixed(3)} (해결 ${worst.resolved}건)이고 같은 축의 다른 구간은 기준선 근처입니다. 이 구간을 빼면 전체 건당 초과가 ${restPer.toFixed(3)}로 회복됩니다. 다만 이 구간만 손보는 조정은 새 홀드아웃 검증 전에는 과적합입니다.`,
      };
    }
  }
  if (totalPer < 0 && qualifying.length > 0) {
    const negativeShare =
      qualifying.filter((q) => q.per < 0).length / qualifying.length;
    const removalRestores = qualifying.some((q) => {
      const restResolved = resolved - q.row.resolved;
      if (restResolved <= 0) return false;
      const restPer =
        (wf.excessTargetFirst - (q.row.targetFirst - q.row.expectedTargetFirst)) /
        restResolved;
      return restPer >= -0.02;
    });
    if (negativeShare >= 0.7 && !removalRestores) {
      return {
        kind: "uniform-negative",
        headline: "판정: 균일하게 음수 — 특정 구간 문제가 아님",
        detail: `전체 건당 초과 ${totalPer.toFixed(3)}, 최소 셀 충족 구간 ${qualifying.length}개 중 ${Math.round(negativeShare * 100)}%가 음수이고 어느 한 구간을 빼도 회복되지 않습니다. 구간별 가중치 조정으로는 해결되지 않는 구조적 문제로 읽어야 합니다.`,
      };
    }
  }
  return {
    kind: "mixed",
    headline: "판정: 혼합 — 한쪽으로 단정 불가",
    detail: `전체 건당 초과 ${totalPer.toFixed(3)}${placeboPer != null ? `, 플레이시보 건당 초과 ${placeboPer.toFixed(3)}` : ""}. 특정 구간 집중도, 균일 음수도, 플레이시보 편향도 사전등록 기준을 충족하지 못했습니다.`,
  };
}

/**
 * Pool walk-forward results across symbols for the aggregate
 * decomposition read: rows and contrast counts sum; placebo draws
 * sum by draw index (independent across symbols); z-scores are
 * recomputed from pooled variances where the per-symbol variance
 * sums are recoverable (rows carry variance; alternate/drift/
 * next-wave z are left null in the pool rather than fabricated
 * from per-symbol z). Samples overlap across symbols too, so
 * pooled z would overstate significance anyway.
 */
export function poolWalkForwardResults(
  results: WalkForwardResult[],
): WalkForwardResult | null {
  const first = results[0];
  if (!first) return null;
  const poolRows = (
    pick: (wf: WalkForwardResult) => WalkForwardBreakdown[],
  ): WalkForwardBreakdown[] =>
    pick(first).map((row, i) => {
      const pooled: WalkForwardBreakdown = {
        label: row.label,
        resolved: 0,
        targetFirst: 0,
        expectedTargetFirst: 0,
        variance: 0,
      };
      for (const wf of results) {
        const r = pick(wf)[i];
        if (!r) continue;
        pooled.resolved += r.resolved;
        pooled.targetFirst += r.targetFirst;
        pooled.expectedTargetFirst += r.expectedTargetFirst;
        pooled.variance += r.variance;
      }
      return pooled;
    });
  const sum = (pick: (wf: WalkForwardResult) => number) =>
    results.reduce((acc, wf) => acc + pick(wf), 0);
  const drawExcesses = new Array<number>(PLACEBO_DRAWS).fill(0);
  const drawResolved = new Array<number>(PLACEBO_DRAWS).fill(0);
  for (const wf of results) {
    wf.decomposition.placebo.drawExcesses.forEach((x, i) => {
      drawExcesses[i] = (drawExcesses[i] ?? 0) + x;
    });
    wf.decomposition.placebo.drawResolved.forEach((x, i) => {
      drawResolved[i] = (drawResolved[i] ?? 0) + x;
    });
  }
  const mean = (xs: number[]) =>
    xs.length ? xs.reduce((acc, x) => acc + x, 0) / xs.length : 0;
  const targetFirst = sum((wf) => wf.targetFirst);
  const invalidationFirst = sum((wf) => wf.invalidationFirst);
  const expectedTargetFirst = sum((wf) => wf.expectedTargetFirst);
  const excess = targetFirst - expectedTargetFirst;
  const meanResolved = mean(drawResolved);
  const meanExcess = mean(drawExcesses);
  const resolvedTotal = targetFirst + invalidationFirst;
  const altExclusions = new Map<string, number>();
  for (const wf of results) {
    for (const e of wf.decomposition.alternate.exclusions) {
      altExclusions.set(e.label, (altExclusions.get(e.label) ?? 0) + e.count);
    }
  }
  const scenarioExclusions = new Map<string, number>();
  for (const wf of results) {
    for (const e of wf.decomposition.scenario.exclusions) {
      scenarioExclusions.set(
        e.label,
        (scenarioExclusions.get(e.label) ?? 0) + e.count,
      );
    }
  }
  const muWeighted = results.reduce(
    (acc, wf) =>
      acc +
      (wf.decomposition.drift.meanMuTowardTargetSigma ?? 0) * wf.evaluated,
    0,
  );
  const evaluatedTotal = sum((wf) => wf.evaluated);
  return {
    sampled: sum((wf) => wf.sampled),
    evaluated: evaluatedTotal,
    targetFirst,
    invalidationFirst,
    ambiguous: sum((wf) => wf.ambiguous),
    unresolved: sum((wf) => wf.unresolved),
    horizonBars: first.horizonBars,
    expectedTargetFirst,
    expectedResolved: sum((wf) => wf.expectedResolved),
    excessTargetFirst: excess,
    expectedSd: 0,
    zScore: null,
    avgScoreTargetFirst: null,
    avgScoreInvalidationFirst: null,
    buckets: poolRows((wf) => wf.buckets),
    grades: poolRows((wf) => wf.grades),
    subdivParts: poolRows((wf) => wf.subdivParts),
    eras: poolRows((wf) => wf.eras),
    stability: poolRows((wf) => wf.stability),
    voteParts: poolRows((wf) => wf.voteParts),
    exclusions: [],
    decomposition: {
      waveLabels: poolRows((wf) => wf.decomposition.waveLabels),
      directions: poolRows((wf) => wf.decomposition.directions),
      distanceRatios: poolRows((wf) => wf.decomposition.distanceRatios),
      legProgress: poolRows((wf) => wf.decomposition.legProgress),
      alternate: {
        evaluated: sum((wf) => wf.decomposition.alternate.evaluated),
        resolved: sum((wf) => wf.decomposition.alternate.resolved),
        targetFirst: sum((wf) => wf.decomposition.alternate.targetFirst),
        expectedTargetFirst: sum(
          (wf) => wf.decomposition.alternate.expectedTargetFirst,
        ),
        excess: sum((wf) => wf.decomposition.alternate.excess),
        zScore: null,
        exclusions: [...altExclusions.entries()]
          .map(([label, count]) => ({ label, count }))
          .sort((a, b) => b.count - a.count),
        paired: {
          resolved: sum((wf) => wf.decomposition.alternate.paired.resolved),
          primaryTargetFirst: sum(
            (wf) => wf.decomposition.alternate.paired.primaryTargetFirst,
          ),
          primaryExpected: sum(
            (wf) => wf.decomposition.alternate.paired.primaryExpected,
          ),
          altTargetFirst: sum(
            (wf) => wf.decomposition.alternate.paired.altTargetFirst,
          ),
          altExpected: sum(
            (wf) => wf.decomposition.alternate.paired.altExpected,
          ),
        },
      },
      placebo: {
        draws: PLACEBO_DRAWS,
        meanResolved,
        meanTargetFirst: sum((wf) => wf.decomposition.placebo.meanTargetFirst),
        meanExpected: sum((wf) => wf.decomposition.placebo.meanExpected),
        meanExcess,
        sdExcess: Math.sqrt(mean(drawExcesses.map((x) => (x - meanExcess) ** 2))),
        excessPerResolved: meanResolved > 0 ? meanExcess / meanResolved : null,
        shareDrawsAtOrBelowPrimary:
          resolvedTotal > 0 && meanResolved > 0
            ? drawExcesses.filter((x, i) => {
                const r = drawResolved[i] ?? 0;
                return r > 0 && x / r <= excess / resolvedTotal;
              }).length / PLACEBO_DRAWS
            : null,
        drawExcesses,
        drawResolved,
      },
      drift: {
        expectedTargetFirst: sum(
          (wf) => wf.decomposition.drift.expectedTargetFirst,
        ),
        excess: sum((wf) => wf.decomposition.drift.excess),
        zScore: null,
        meanMuTowardTargetSigma:
          evaluatedTotal > 0 ? muWeighted / evaluatedTotal : null,
      },
      nextWave: {
        evaluated: sum((wf) => wf.decomposition.nextWave.evaluated),
        correct: sum((wf) => wf.decomposition.nextWave.correct),
        expectedCorrect: sum((wf) => wf.decomposition.nextWave.expectedCorrect),
        excess: sum((wf) => wf.decomposition.nextWave.excess),
        zScore: null,
        excludedNoBias: sum((wf) => wf.decomposition.nextWave.excludedNoBias),
        alternate: {
          evaluated: sum((wf) => wf.decomposition.nextWave.alternate.evaluated),
          correct: sum((wf) => wf.decomposition.nextWave.alternate.correct),
          expectedCorrect: sum(
            (wf) => wf.decomposition.nextWave.alternate.expectedCorrect,
          ),
          excess: sum((wf) => wf.decomposition.nextWave.alternate.excess),
        },
      },
      scenario: {
        evaluated: sum((wf) => wf.decomposition.scenario.evaluated),
        resolved: sum((wf) => wf.decomposition.scenario.resolved),
        targetFirst: sum((wf) => wf.decomposition.scenario.targetFirst),
        expectedTargetFirst: sum(
          (wf) => wf.decomposition.scenario.expectedTargetFirst,
        ),
        excess: sum((wf) => wf.decomposition.scenario.excess),
        zScore: null,
        rows: poolRows((wf) => wf.decomposition.scenario.rows),
        exclusions: [...scenarioExclusions.entries()]
          .map(([label, count]) => ({ label, count }))
          .sort((a, b) => b.count - a.count),
      },
    },
  };
}

export function walkForwardElliott(
  bars: Bar[],
  sensitivity: Sensitivity,
): WalkForwardResult | null {
  const clean = cleanBarsForAnalysis(bars);
  const horizon = 60;
  const minStart = 250;
  if (clean.length < minStart + horizon + 20) return null;
  const lastCutoff = clean.length - 1 - horizon;
  const step = Math.max(10, Math.floor((lastCutoff - minStart) / 24));
  const acc = makeWalkForwardAccumulator(horizon);
  for (let cutoff = minStart; cutoff <= lastCutoff; cutoff += step) {
    const el = elliott(clean.slice(0, cutoff + 1), sensitivity);
    // Repaint check at a fixed 20-bar lookback.
    const prev =
      cutoff >= 20 ? elliott(clean.slice(0, cutoff - 19), sensitivity) : null;
    const stabilityClass =
      !el || !prev
        ? 2
        : countStructureKey(el) === countStructureKey(prev)
          ? 0
          : 1;
    acc.add(el, clean, cutoff, stabilityClass);
  }
  return acc.finish();
}

/**
 * Walk-forward check of the DISPLAYED 기준 카운트 itself: at sampled
 * past weekly cutoffs the monthly background count is rebuilt from
 * completed monthly bars only (a monthly bar whose successor had
 * not started by the cutoff week would leak the rest of that
 * month), the weekly count is nested inside it exactly as the app
 * displays, and target/invalidation ordering is measured over the
 * next 26 weeks against the same finite-horizon baseline as
 * walkForwardElliott. When daily bars are supplied, the daily fine
 * bars the live count uses for subdivision validation are replayed
 * too: at each cutoff only daily bars before the next weekly bar
 * starts are passed (the cutoff week's own days are already inside
 * its weekly bar; anything later would leak), and only once at
 * least 250 daily bars exist — a shorter slice covers too little of
 * the count's legs to grade subdivision the way the live count
 * does. Older cutoffs (daily history is ~10y, weekly far longer)
 * still count from weekly internal pivots only; `fineReplayed`
 * reports how many sampled cutoffs got the full treatment, and the
 * panel discloses the split.
 *
 * Measured live 2026-12-13 (36 symbols, normal sensitivity, no
 * daily replay): excess +11.5 over 338 resolved (z=+1.4); fine
 * +19.6 (z=+2.5), coarse +2.4 (z=+0.3); horizons 13w/52w also
 * positive. The excess concentrated in Korean stocks (+11.3 over
 * 69) while indices were negative (-2.9 over 76) and crypto flat —
 * not a uniform edge, and samples overlap, so z overstates
 * significance.
 *
 * With daily fine replay (38 symbols, normal sensitivity,
 * 2026-12-13): excess +17.2 over 378 resolved (z=+2.0). The
 * strict "세분 검증" grade — every completed leg checked and
 * passing, which only the daily replay can produce at scale —
 * carried most of it: excess +12.7 over 74 resolved (z=+3.4),
 * positive before and after 2020 and in every asset class, while
 * partial/unverified/unknown sat near the baseline. Without the
 * replay that grade was nearly empty (17 resolved on a 24-symbol
 * subset), so the panel was grading a different count than the
 * one on screen.
 */
export function walkForwardReference(
  weeklyBars: Bar[],
  monthlyBars: Bar[],
  sensitivity: Sensitivity,
  dailyBars?: Bar[],
): ReferenceWalkForwardResult | null {
  const weekly = cleanBarsForAnalysis(weeklyBars);
  const monthly = cleanBarsForAnalysis(monthlyBars);
  const daily = dailyBars?.length ? cleanBarsForAnalysis(dailyBars) : [];
  const horizon = 26;
  const minStart = 200;
  if (weekly.length < minStart + horizon + 20 || monthly.length < 24) return null;
  const lastCutoff = weekly.length - 1 - horizon;
  const step = Math.max(6, Math.floor((lastCutoff - minStart) / 24));
  const states = wfBreakdown([
    "상위 일치",
    "상위 구간 중첩",
    "상위와 충돌·별도",
    "상위 완료 후 새 구조",
    "상위 카운트 없음",
  ]);
  const acc = makeWalkForwardAccumulator(horizon, [
    {
      rows: states,
      keyOf: (el) =>
        el.nested?.state === "agreeing"
          ? 0
          : el.nested?.state === "nested"
            ? 1
            : el.nested?.state === "standalone"
              ? 2
              : el.nested?.state === "parent-complete"
                ? 3
                : 4,
    },
  ]);
  let fineReplayed = 0;
  for (let cutoff = minStart; cutoff <= lastCutoff; cutoff += step) {
    const { el, fineReplayed: replayed } = referenceCountAt(
      weekly,
      monthly,
      daily,
      cutoff,
      sensitivity,
    );
    if (replayed) fineReplayed++;
    // Repaint check at a fixed 4-week lookback: replay the count
    // as of 4 weeks before the cutoff and compare structure
    // identity. This doubles the replay cost; the panel already
    // runs this behind a "검증 중" state.
    const prev =
      cutoff >= 4
        ? referenceCountAt(weekly, monthly, daily, cutoff - 4, sensitivity).el
        : null;
    const stabilityClass =
      !el || !prev
        ? 2
        : countStructureKey(el) === countStructureKey(prev)
          ? 0
          : 1;
    acc.add(el, weekly, cutoff, stabilityClass);
  }
  return { ...acc.finish(), states, fineReplayed };
}

/**
 * The 기준 카운트 as it would have been displayed at a past weekly
 * cutoff: monthly background from completed monthly bars only
 * (bar i is usable once bar i+1 has started by the end of the
 * cutoff week — otherwise the rest of that month leaks), weekly
 * count nested inside it, daily fine bars strictly before the next
 * weekly bar starts (the cutoff week's days are already inside its
 * weekly bar) and only once at least 250 exist. Inputs must already
 * be cleaned (cleanBarsForAnalysis). Shared by the walk-forward
 * check and the stability readings so both replay the identical
 * count the panel displays.
 */
export function referenceCountAt(
  weekly: Bar[],
  monthly: Bar[],
  daily: Bar[],
  cutoff: number,
  sensitivity: Sensitivity,
): { el: ElliottResult | null; fineReplayed: boolean } {
  const wSlice = weekly.slice(0, cutoff + 1);
  const cutoffT = weekly[cutoff]?.t ?? 0;
  const mSlice = monthly.filter((_, i) => {
    const next = monthly[i + 1];
    return next != null && next.t <= cutoffT + 7 * 86_400;
  });
  const parent =
    mSlice.length >= 24
      ? elliott(mSlice, sensitivity, { fineBars: wSlice })
      : null;
  let fine: Bar[] | undefined;
  if (daily.length >= 250) {
    const nextT = weekly[cutoff + 1]?.t ?? cutoffT + 7 * 86_400;
    let lo = 0;
    let hi = daily.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((daily[mid]?.t ?? 0) < nextT) lo = mid + 1;
      else hi = mid;
    }
    if (lo >= 250) fine = daily.slice(0, lo);
  }
  const el = nestedChildCount(
    wSlice,
    parent,
    "월봉 최상위 파동",
    mSlice,
    fine,
    sensitivity,
  );
  return { el, fineReplayed: fine != null };
}

/**
 * Walk-forward check of the WHOLE trade proposal (매수/매도/관망
 * verdict), pre-registered 2026-12-13 in DATA-PLAN.md before any
 * aggregate was measured. Every earlier walk-forward scored only
 * the Elliott count's target/invalidation ordering; the displayed
 * proposal itself — group caps (trend 22 / meanrev 18 / wave 20),
 * the wave-confirmation gate, the risk/reward 0.7 downgrade, the
 * ±18/±45 score thresholds — was set from an in-sample backtest
 * (~600 daily bars x 13 symbols, 20-bar forward) and the
 * combination had never been replayed out of sample. At each
 * sampled weekly cutoff the 기준 카운트 is rebuilt exactly as
 * displayed (referenceCountAt) and tradeSignal is replayed on the
 * daily slice up to that week with DEFAULT indicator settings
 * (VWMA100 band, wave-origin anchored VWAP capped at 250 bars,
 * RSI14, MACD 12/26/9, MA20/60, swing levels) — user setting
 * changes are not reflected, and the panel says so. Scored on the
 * next 20 daily bars' log return by verdict, against the
 * unconditional mean over the same cutoffs, plus target-vs-stop
 * first-touch over 60 bars against the same finite-horizon
 * baseline as the count checks. Gate rows score the samples the
 * wave/RR gates downgraded to 관망 in their original score
 * direction, so whether the gates blocked bad trades is checkable.
 * Diagnostic only: no weight or threshold reads this; adjustments
 * require a fresh holdout (see DATA-PLAN.md). First measurement
 * (2026-12-13, 23 fresh symbols disjoint from every calibration
 * and holdout universe, UNI-USD 404 dropped not replaced, 570
 * evaluated): 매수 69 samples mean +0.80% over 20 bars (direction
 * excess +1.15% vs the -0.35% unconditional mean, barrier excess
 * +3.9, z=+1.0), 매도 17 mean -3.25% (excess +2.90%, barrier
 * -0.7), 관망 484 mean -0.41%. 강한 매수/강한 매도 fired 0/570 —
 * the ±45 thresholds are effectively unreachable under the group
 * caps. Wave-gated samples averaged -0.91% in their original
 * direction (42; the gate blocked bad entries), but RR-gated
 * samples averaged +1.73% with 63.6% hits (44) — better than the
 * directional proposals themselves (+1.28%, 86), so the RR 0.7
 * downgrade may be blocking good entries. Score buckets were
 * monotone where populated (-0.93% / -0.64% / +0.83%). The
 * pre-registered both-negative criterion was not met and 매도
 * samples were under the 30 minimum, so nothing was retuned;
 * the RR gate and strong-verdict thresholds go to a fresh
 * pre-registered split next loop. That replication ran the same
 * day (23 fresh symbols disjoint from every earlier universe,
 * GRT-USD 404 dropped not replaced, 580 evaluated, gate rows now
 * also scored in R units): RR-gated samples again beat the
 * directional proposals (+2.92% signed over 39, R +0.15, target
 * first 31/39 vs 27.1 expected, vs directional -1.19% over 91,
 * R +0.03), meeting the pre-registered removal criterion, so
 * the RR 0.7 downgrade is removed (see tradeSignal). The strong
 * thresholds fired 0/580 again, but the pre-registered candidate
 * |score| >= 36 was populated by only 4 samples (< 20 minimum),
 * so ±45 stays; even 36 is nearly unreachable under the caps
 * (27~36 held 34 samples) and a lower candidate needs its own
 * pre-registered split. Wave-gated samples read -0.08% signed
 * (31, R -0.27) — observation only, gate kept. Directional
 * proposals themselves were poor on this universe (매수 -0.33%
 * over 66, 매도 +3.47% over 25 against a +0.56% unconditional
 * mean); no threshold was retuned on that read.
 */
export interface SignalWalkForwardRow {
  label: string;
  n: number;
  /** Sum of forward log returns. Verdict/score rows are raw;
   *  gate rows are signed toward the original score direction
   *  (순수 관망 stays raw — it had no direction). */
  sumFwd: number;
  sumFwdSq: number;
  /** Directional rows only: forward return sign matched. */
  hits: number;
  barrierResolved: number;
  barrierTargetFirst: number;
  barrierExpected: number;
  barrierVariance: number;
  /** Samples with a valid target/stop pair scored in R units:
   *  target first +riskReward, stop first -1, unresolved marked
   *  to the barrier-horizon close over the stop distance, signed
   *  toward the (original) direction. Gate rows carry this too so
   *  what the gates blocked compares with what passed in the same
   *  unit (pre-registered 2026-12-13, DATA-PLAN.md). */
  rN: number;
  sumR: number;
}

/** 기준 카운트 repaint transitions over a 4-weekly-bar horizon
 *  (pre-registered 2026-12-13, DATA-PLAN.md): at each sampled
 *  cutoff the reference count el(c) is compared with el(c+4)
 *  rebuilt by the same no-lookahead replay. 동일/전진 keep the
 *  origin and direction (전진 = the last label moved on, the
 *  legitimate progression); 기점 교체/방향 반전 are repaint —
 *  the structure the user was shown was replaced. Cause groups
 *  split repaint rate by the pre-transition count's provisional
 *  last pivot, alternate margin, subdivision grade, and nested
 *  state. signedFwd is the wavePhase-bias-signed 4-week log
 *  return, the guardrail an anti-repaint change must not
 *  degrade. */
export interface RepaintStats {
  transitions: number;
  same: number;
  advanced: number;
  originChanged: number;
  directionFlipped: number;
  vanished: number;
  appeared: number;
  biasFlips: number;
  signedFwdSum: number;
  signedFwdN: number;
  groups: { label: string; n: number; repaint: number }[];
}

/** Paired A/B for the near-opposing-alternate confidence
 *  discount (pre-registered 2026-12-14, DATA-PLAN.md EN+EO):
 *  base = transitions with a count at both cutoffs and a
 *  nonzero phase bias (A, the current directional claim);
 *  claimed = the subset with no near opposing alternate
 *  (B, claim kept); near = the subset whose claim B
 *  suspends. Hits/signed sums are the bias-signed 4-week
 *  log return; repaint is origin-change + direction-flip. */
export interface AltConfidenceStats {
  base: number;
  baseHits: number;
  baseSignedSum: number;
  baseRepaint: number;
  claimed: number;
  claimedHits: number;
  claimedSignedSum: number;
  claimedRepaint: number;
  near: number;
  nearHits: number;
  nearSignedSum: number;
  nearRepaint: number;
}

export interface SignalWalkForwardResult {
  sampled: number;
  evaluated: number;
  horizonBars: number;
  barrierHorizonBars: number;
  /** Unconditional mean forward log return over evaluated
   *  cutoffs — the no-signal baseline for verdict rows. */
  meanFwdAll: number | null;
  verdictRows: SignalWalkForwardRow[];
  gateRows: SignalWalkForwardRow[];
  scoreRows: SignalWalkForwardRow[];
  /** Directional proposals split by direction x wave-confirmation
   *  strength (|wave factor weight| <= 4 weak, >= 5 strong), signed
   *  toward the proposal direction. The wave gate only ever read
   *  pass/blocked; whether a barely-confirming count performs like
   *  a strong one was unmeasured (pre-registered 2026-12-13). */
  confirmRows: SignalWalkForwardRow[];
  /** Directional proposals split by plan mechanics: target
   *  promotion (nearest target RR < 0.7 -> farther target) and
   *  stop cap (far stop -> 2xATR), applied vs not, signed toward
   *  the proposal direction. Neither device had ever been scored
   *  (pre-registered 2026-12-13); the not-applied rows mix in
   *  samples where the device never triggered, so this is a
   *  screening read, not a causal one. */
  planRows: SignalWalkForwardRow[];
  /** Directional proposals split by where the target and stop
   *  came from (Elliott projection vs swing level; invalidation
   *  line vs swing level vs ATR cap), signed toward the proposal
   *  direction. Nearest-target / invalidation-first selection had
   *  never been scored by source (pre-registered 2026-12-13);
   *  a screening read — samples with a wave target may simply be
   *  different regimes. */
  sourceRows: SignalWalkForwardRow[];
  /** Directional proposals split by risk/reward bucket
   *  (<0.7 / 0.7~1.5 / >=1.5; no-RR samples excluded). The RR
   *  gate was removed on blocked-sample evidence; whether the
   *  low-RR bucket itself pays in R since then is unmeasured
   *  (pre-registered 2026-12-13, observation only). */
  rrRows: SignalWalkForwardRow[];
  /** Paired counterfactual: on directional samples where BOTH
   *  target candidates (wave projection, swing level) and a stop
   *  exist, both plans are scored against the same future; same
   *  for both stop candidates with the chosen target. The chosen
   *  source rows above starve the wave side (~5% of proposals),
   *  so source quality is only readable paired (pre-registered
   *  2026-12-13). Forward return/hits are identical within a
   *  pair; R and barrier are the comparison. The last two rows
   *  re-score the stop pair AFTER the ATR cap the real proposal
   *  applies (far stop -> 2xATR): the pre-cap gap read +0.23 (E)
   *  and +0.094 (F) for swing over invalidation, but where the
   *  cap pulls both candidates to the same line the selection
   *  order cannot matter, so the decision-relevant gap is the
   *  post-cap one (pre-registered 2026-12-13, DATA-PLAN.md).
   *  The third fresh universe reversed the swing advantage
   *  outright (G post-cap: invalidation -0.12 vs swing -0.35,
   *  53 pairs), so invalidation-first stays and the axis is
   *  closed; the rows remain for checking. */
  pairedRows: SignalWalkForwardRow[];
  /** Paired entry counterfactual: on directional samples with a
   *  pullback level, target, and stop, immediate entry at the
   *  close vs limit entry at the pullback level, same future.
   *  The pullback plan enters only if price touches the level
   *  before the target within the barrier horizon (target first
   *  = missed trade, R 0; same-bar pullback+stop touch =
   *  ambiguous, sample excluded from both rows); R is measured
   *  from the actual entry over its stop distance. The proposal
   *  shows both entries; the first read favored waiting (G:
   *  pullback R +0.33 vs immediate +0.06, 89 samples) and the
   *  pre-fixed replication reversed it (H: -0.14 vs +0.18, 82),
   *  so neither entry is promoted over the other and the rows
   *  stay as a checkable record (2026-12-13, DATA-PLAN.md). */
  entryRows: SignalWalkForwardRow[];
  /** Directional proposals split by the 기준 카운트's subdivision
   *  grade (세분 검증/부분 검증/미검증/확인 불가/카운트 없음),
   *  signed toward the proposal direction. The wave weight is
   *  already discounted by grade; whether a grade gap survives
   *  that discount at proposal level was unmeasured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening read. */
  gradeRows: SignalWalkForwardRow[];
  /** Directional proposals split by nested state (상위 일치/
   *  구간 중첩/충돌·별도/완료 후 새 구조/상위 카운트 없음),
   *  signed toward the proposal direction. Same pre-registration;
   *  observation only. */
  nestedRows: SignalWalkForwardRow[];
  /** Paired exit-management counterfactual: on directional
   *  samples with a target and a stop, the fixed-stop plan vs
   *  moving the stop to breakeven after a favorable 1R move
   *  (same samples, same future), plus a half-target trigger
   *  variant kept as observation only. Entry, target/stop
   *  source, promotion and cap were all scored paired, but
   *  post-entry exit management never was (pre-registered
   *  2026-12-13, DATA-PLAN.md). The bar that arms the
   *  breakeven stop also touching the entry counts as a 0R
   *  exit (order unknown, scored against the breakeven plan);
   *  also touching the original stop excludes the sample from
   *  the pair entirely. */
  exitRows: SignalWalkForwardRow[];
  /** Directional proposals split by how strongly the mean-
   *  reversion group (overheat/oversold stage + RSI, post-cap
   *  weight sum signed toward the proposal direction) opposes
   *  or backs the call: 반대 강함 <= -8, 중립·약함 between,
   *  동행 강함 >= 8. Whether the group cap under-weights a
   *  strong mean-reversion objection — or trend persistence
   *  simply wins — was unmeasured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read. */
  meanrevRows: SignalWalkForwardRow[];
  /** Paired partial-exit counterfactual: on directional samples
   *  with a target, a farther second target, and a stop, exiting
   *  everything at the first target vs exiting half there and
   *  carrying the rest to the second target with the stop moved
   *  to breakeven (same samples, same future), plus a variant
   *  that keeps the original stop for the second half, kept as
   *  observation only. The proposal shows both targets but the
   *  exit split was never scored; the breakeven-stop pair (K)
   *  closed with a small gap, leaving this as the remaining
   *  exit question (pre-registered 2026-12-13, DATA-PLAN.md).
   *  The bar that reaches the first target also touching the
   *  entry scores the second half 0R (order unknown, against
   *  the partial plan); also touching the original stop, or a
   *  later bar touching both the second target and the entry,
   *  excludes the sample from the pair entirely. First read
   *  (fresh universe N): partial-breakeven R -0.057 vs full
   *  exit -0.033 over 45 pairs, a 0.02 gap under the 0.10
   *  replication bar, so no split-exit guidance was added and
   *  the axis is closed; the keep-stop variant read +0.086
   *  but is observation only (2026-12-13, DATA-PLAN.md). */
  partialRows: SignalWalkForwardRow[];
  /** Paired time-stop counterfactual: on directional samples
   *  with a target and a stop, exiting at the 20-bar close when
   *  neither line was touched within 20 bars vs holding to the
   *  60-bar barrier horizon (the standing R scoring), plus a
   *  40-bar variant kept as observation only. Entry, target,
   *  stop, breakeven, and partial exits were all paired-scored;
   *  the holding period never was — a proposal that touches
   *  neither line in a month may have gone stale, or the late
   *  target touches may be exactly what pays (pre-registered
   *  2026-12-13, DATA-PLAN.md). A bar touching both lines
   *  excludes the sample from all three rows, even when the
   *  ambiguous bar falls after the 20-bar exit, so the pair
   *  stays on identical samples. First read (fresh universe
   *  O): 20-bar exit R -0.161 vs 60-bar hold -0.133 over 100
   *  pairs, a 0.03 gap under the 0.10 replication bar, so no
   *  holding-period guidance was added and the axis is closed;
   *  the 40-bar variant read -0.129 but is observation only
   *  (2026-12-13, DATA-PLAN.md). */
  timeRows: SignalWalkForwardRow[];
  /** Directional proposals split by the 기준 카운트's wave phase
   *  (last pivot label): 추진 진행 (1·3), 눌림·조정 마무리
   *  (2·4·C·D·E·Z), 말단·조정 시작 (5·A·B·X — the wave weight
   *  points AGAINST the impulse, so these are countertrend
   *  reversal proposals), 조정 세분 (corrective count), 카운트
   *  없음. Confirmation strength, grade, and nested state were
   *  split before; which phase the proposal came out of never
   *  was (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — late-phase samples may simply be overextended
   *  regimes. First read (fresh universe P): late-phase R
   *  +0.007 over 23 samples vs -0.000 for the rest — no gap
   *  and under the 25-sample floor, so no late-phase warning
   *  was added and the axis is closed; the rows stay as a
   *  checkable record (2026-12-13, DATA-PLAN.md). */
  phaseRows: SignalWalkForwardRow[];
  /** Wave-gated samples split by why the gate blocked them:
   *  반대 강등 (wave weight strictly against the score
   *  direction) vs 침묵 강등 (wave weight exactly 0 — no count,
   *  unverified count excluded, W/Y label). The gate blocks
   *  both, but silence is only absence of confirmation, not
   *  disagreement; gated R was negative on most fresh universes
   *  yet beat the directional proposals on D and P, and whether
   *  the silent half is the part that pays was unmeasured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Signed toward
   *  the original score direction, like the gate rows. First
   *  read (fresh universe Q): silent R +0.017 over rN 15 vs
   *  opposite R -0.314 over 31 and directional R -0.152 — the
   *  silent half was less bad than the opposite half, but the
   *  sample fell under the pre-registered 20 floor and its
   *  signed mean (-0.31%) trailed the directional proposals
   *  (+0.18%), so the gate was not relaxed and the axis is
   *  closed; the rows stay as a checkable record
   *  (2026-12-13, DATA-PLAN.md). */
  gateSplitRows: SignalWalkForwardRow[];
  /** Directional proposals split by how many of the four factor
   *  groups (trend / meanrev / wave / volume, post-cap weights
   *  signed toward the proposal) agree with the call: <=1 / 2 /
   *  >=3. Mean-reversion opposition, wave-confirmation strength,
   *  and wave phase were split before; whether a proposal the
   *  wave carries alone — trend against it, mean-reversion not
   *  backing it — actually pays was unmeasured (pre-registered
   *  2026-12-13, DATA-PLAN.md). A group summing to exactly 0
   *  (no signal) does not count as agreeing. Screening read —
   *  agreement correlates mechanically with score magnitude.
   *  First read (fresh universe R): the <=1 bucket was EMPTY
   *  (0 of 109 directional) — the ±18 threshold plus the wave
   *  gate mechanically require at least two groups backing the
   *  call, so a wave-alone proposal essentially never prints
   *  under the current rules. 2-group R was +0.106 over rN 94
   *  and >=3 read -0.192 over 14, against the more-agreement-
   *  is-better intuition, but that row is observation only and
   *  small; no warning was added and the axis is closed
   *  (2026-12-13, DATA-PLAN.md). */
  agreeRows: SignalWalkForwardRow[];
  /** Directional proposals split by how strongly the trend
   *  group (VWMA position/slope, anchored VWAP, MACD, MA array;
   *  post-cap weight sum signed toward the proposal direction)
   *  opposes or backs the call: 반대 강함 <= -11 (half the
   *  group cap against the call — a countertrend proposal the
   *  wave and mean-reversion groups carried), 중립·약함
   *  between, 동행 강함 >= 11. Mean-reversion opposition and
   *  group-agreement count were split before; whether a strong
   *  trend objection actually costs R was unmeasured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — countertrend samples may simply be overextended
   *  regimes. First read (fresh universe S): the 반대 강함
   *  bucket was EMPTY (0 of 110 directional; 중립·약함 4,
   *  동행 강함 106) — the ±18 threshold against the trend
   *  cap of 22 and wave cap of 20 mechanically requires
   *  trend agreement, so a strongly countertrend proposal
   *  essentially never prints under the current rules. No
   *  warning was added and the axis is closed; the rows stay
   *  as a checkable record (2026-12-13, DATA-PLAN.md). */
  trendRows: SignalWalkForwardRow[];
  /** Directional proposals split by score margin over the
   *  ±18 verdict threshold: |score| 18~24 / 24~30 / 30+
   *  (boundary values in the stronger bucket), signed toward
   *  the proposal direction. The score buckets above pool
   *  gated and pure-관망 samples and record raw means only,
   *  so whether a proposal that barely cleared the threshold
   *  pays like one that cleared it with room was unmeasured
   *  in R (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — margin correlates mechanically with
   *  group agreement. First read (fresh universe T): the
   *  18~24 bucket was the BEST of the three (R +0.188 over
   *  rN 50 vs -0.210 for 24~30 and +0.059 for 30+; rest
   *  pooled about -0.170), the opposite of the pre-registered
   *  direction, so no near-threshold warning was added, the
   *  threshold was not lowered on the reverse read, and the
   *  axis is closed; the rows stay as a checkable record
   *  (2026-12-13, DATA-PLAN.md). */
  marginRows: SignalWalkForwardRow[];
  /** Directional proposals WITH a stop, split by stop distance
   *  in ATR units: |close-stop|/close (%) divided by atrPct of
   *  the replay slice (the same ATR tradeSignal caps against):
   *  <1xATR (좁음 — tighter than a typical day's range, so noise
   *  can shake the trade out before the thesis plays), 1~2xATR,
   *  >=2xATR (boundary values in the wider bucket; capped stops
   *  sit at exactly 2xATR and land in the last bucket). Stop
   *  source, cap application, and RR buckets were split before;
   *  the distance itself never was (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Proposals without a stop enter no row.
   *  Screening read — a tight stop may just mark a price pinned
   *  to its support/resistance level. First read (fresh
   *  universe U): the <1xATR bucket was the BEST of the three
   *  (R +0.227 over rN 16 vs +0.107 for 1~2xATR and -0.254
   *  for >=2xATR; rest pooled about -0.059) and under the
   *  20-sample floor, the opposite of the pre-registered
   *  direction, so no tight-stop warning was added, stops were
   *  not tightened on the reverse read, and the axis is closed;
   *  the rows stay as a checkable record (2026-12-13,
   *  DATA-PLAN.md). */
  stopDistRows: SignalWalkForwardRow[];
  /** Directional proposals WITH a target, split by target
   *  distance in ATR units: |target-close|/close (%) divided by
   *  atrPct of the replay slice (the same ATR tradeSignal caps
   *  stops against): <2xATR (가까움), 2~4xATR, >=4xATR (멀음 —
   *  four typical days of range away, so the 60-bar barrier
   *  horizon can expire before the target is touched; boundary
   *  values in the farther bucket). Stop distance was split in
   *  universe U, target distance never was; RR buckets measure
   *  the reward/risk ratio, not absolute reachability
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Proposals
   *  without a target enter no row. Screening read — a far
   *  target may just mark a large-wave regime and mechanically
   *  carries a higher RR. First read (fresh universe V) showed
   *  a monotone worsening (+0.009 / -0.379 / -0.545) but the
   *  >=4xATR bucket held only 12 samples, under the
   *  pre-registered floor; the confirmatory read on fresh
   *  universe W with the cut re-drawn at 2xATR reversed
   *  outright (<2xATR R -0.223 over rN 53 vs >=2xATR about
   *  +0.658 over rN 20), so no far-target warning was added,
   *  targets were not pushed farther on the reverse read, and
   *  the axis is closed; the rows stay as a checkable record
   *  (2026-12-13, DATA-PLAN.md). */
  targetDistRows: SignalWalkForwardRow[];
  /** Directional proposals split by where the close sits in
   *  the trailing 250-bar high/low range of the replay slice,
   *  signed toward the proposal direction (sell proposals read
   *  1-position, so the top bucket is always the chase end):
   *  >=0.8 추격 구간 (buying at the year's high / selling at
   *  its low — the move already happened), 0.5~0.8 중간,
   *  <0.5 역행 구간; boundary values in the chase/middle
   *  bucket. Mean-reversion opposition (VWMA z, RSI) and trend
   *  opposition were split before; the 1-year range position
   *  never was — z is measured against the 100-bar mean, not
   *  the year's extremes (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Zero-width ranges enter no row. Screening
   *  read — chase samples may simply be strong-trend regimes,
   *  and the trend-agreement the threshold mechanically
   *  requires may leave the 역행 bucket small. First read
   *  (fresh universe X): chase R -0.028 over rN 38 vs +0.047
   *  for the rest pooled (rN 59) — the pre-registered
   *  direction, but the 0.075 gap fell under the 0.15
   *  replication bar, and chase proposals had the best signed
   *  mean (+2.45%, 71% hits) of the three buckets, so no
   *  chase warning was added and the axis is closed; the rows
   *  stay as a checkable record (2026-12-13, DATA-PLAN.md). */
  chaseRows: SignalWalkForwardRow[];
  /** Directional proposals split by volatility regime: median
   *  true-range % over the last 20 bars of the replay slice
   *  divided by atrPct of the slice (the trailing-250-bar
   *  median true-range % tradeSignal caps stops against):
   *  >=1.3 고변동 (recent volatility well above its own
   *  year median, so even a capped 2xATR stop is tight
   *  against the current daily range), 1.2~1.3 준고변동,
   *  0.77~1.2 보통, <0.77 저변동 (0.77 ~ 1/1.3,
   *  log-symmetric; boundary values in the
   *  고변동/준고변동/보통 bucket). Stop/target distance
   *  in ATR units was split before; whether the ATR itself
   *  is stale relative to the current regime never was
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — high-vol samples may simply be post-shock
   *  regimes and overlap the chase/mean-reversion rows.
   *  First read (fresh universe Y): 고변동 R -0.028 over
   *  rN 18 vs +0.018 for the rest pooled (rN 84) — the
   *  pre-registered direction and monotone across the
   *  three buckets (저변동 +0.203), but the 0.05 gap fell
   *  under the 0.15 replication bar and the bucket under
   *  the 20-sample floor, so no high-vol warning was
   *  added and the axis closed as hypothesis generation.
   *  The observational 고변동 row then read R -0.644
   *  (rN 13, universe Z) and R -0.457 (rN 15, universe
   *  AA; signed mean +2.47% but 35% hits — stopped out
   *  before the thesis pays), so the 1.2~1.3 준고변동
   *  row was split out for a confirmatory test of the
   *  lowered 1.2 boundary on fresh universes only
   *  (pre-registered 2026-12-13, DATA-PLAN.md); the Y
   *  1.3 bucket stays readable as the first row.
   *  Confirmatory read (fresh universe AB): >=1.2 pooled
   *  R +0.075 over rN 28 vs -0.121 for the rest pooled
   *  (rN 69), and the >=1.3 bucket itself read R +0.194
   *  over rN 22 — the Z/AA extremes did not replicate and
   *  the gap ran opposite the pre-registered direction,
   *  so no high-vol warning was added, high vol was not
   *  recommended on the reverse read, and the axis is
   *  closed; the rows stay as a checkable record. */
  volRows: SignalWalkForwardRow[];
  /** Directional proposals split by volume regime: mean volume
   *  over the last 5 bars of the replay slice divided by mean
   *  volume over the 55 bars before them: >=1.4 급증 (volume
   *  crowded well above its own baseline — a climax/crowding
   *  regime where the proposal may be late to the move),
   *  1.2~1.4 준급증, 0.71~1.2 보통, <0.71 위축 (0.71 ~ 1/1.4,
   *  log-symmetric; boundary values in the 급증/준급증/보통
   *  bucket). The volume factor already reads the last bar
   *  against its 20-bar mean (cap 6); whether a multi-day
   *  volume crowd costs R was unmeasured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Samples with no positive
   *  baseline volume (FX and other volume-less assets) enter
   *  no row. Screening read — surge samples may simply be
   *  post-shock regimes and overlap the 고변동/추격 rows.
   *  First read (fresh universe Z): 급증 R -0.759 over rN 10
   *  (signed mean -4.70%, 10% hits) vs +0.018 for the rest
   *  pooled (rN 87) — a large gap in the pre-registered
   *  direction, but the bucket fell under the 20-sample
   *  floor, so no volume-surge warning was added and the
   *  axis closed as hypothesis generation. The 1.2~1.4
   *  준급증 row was then split out for a confirmatory test
   *  of the lowered 1.2 boundary on fresh universes only
   *  (pre-registered 2026-12-13, DATA-PLAN.md); the Z 1.4
   *  bucket stays readable as the first row. Confirmatory
   *  read (fresh universe AA): >=1.2 pooled R +0.257 over
   *  rN 22 vs -0.270 for the rest pooled (rN 63), and the
   *  >=1.4 bucket itself read R +0.555 over rN 15 — the Z
   *  extreme did not replicate and the gap ran opposite
   *  the pre-registered direction, so no volume-surge
   *  warning was added, the volume weight was not raised
   *  on the reverse read, and the axis is closed; the rows
   *  stay as a checkable record (2026-12-13, DATA-PLAN.md). */
  volSurgeRows: SignalWalkForwardRow[];
  /** Directional proposals split by pivot age: weeks from the
   *  기준 카운트's last confirmed (non-provisional) pivot to the
   *  replay cutoff: >=26 오래된 카운트, 13~26, 5~13, <5 신선
   *  (boundary values in the older bucket). The wave weight reads
   *  only the last pivot label; how long the forming leg has run
   *  since that pivot — an extended leg or a wrong-degree count
   *  may make the same label late — was unmeasured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Samples with no
   *  count or no confirmed pivot enter no row. Screening read —
   *  old-pivot samples may simply be long-trend/chase regimes.
   *  First read (fresh universe AC): R fell monotonically with
   *  age (신선 +0.081 rN 52 → 5~13주 -0.074 → 13~26주 -0.136
   *  → 26주 이상 -1.000) and the >=13-week pooled gap was
   *  ~0.33, but that bucket's rN 11 fell under the 20-sample
   *  floor, so the axis closed as hypothesis generation. A
   *  confirmatory test of the lowered 5-week boundary on fresh
   *  universes only (pre-registered 2026-12-13, DATA-PLAN.md)
   *  read gap ~0.26 on AD (>=5주 R -0.070 rN 52 vs 신선
   *  +0.187 rN 57, meeting the replication bar) but only
   *  ~0.08 on AE (>=5주 -0.132 rN 48 vs 신선 -0.051 rN 54),
   *  under the 0.10 bar — same direction on all three
   *  universes, still no stale-count warning, and the axis is
   *  closed; the rows stay as a checkable record. */
  pivotAgeRows: SignalWalkForwardRow[];
  /** Directional proposals split by opposing-alternate proximity:
   *  an alternate whose next-wave bias opposes the proposal and
   *  whose ranking total sits within 6 points of the primary's
   *  (the same near-tie the count panel flags) vs an opposing
   *  alternate farther behind vs none vs no count. The wave vote
   *  only discounts a fit+15 opposing alternate; whether a
   *  near-tie opposing interpretation actually costs proposal R
   *  was unmeasured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — near-tie samples may simply be weak-fit or
   *  stale-pivot regimes. First read (fresh universe AF): the
   *  near bucket held only 7 samples (rN 6) and read R +0.263
   *  vs about -0.142 for the rest pooled (rN 82) — opposite the
   *  pre-registered direction and under the 20-sample floor, so
   *  no near-alternate warning was added to the proposal
   *  summary, the wave weight was not raised on the reverse
   *  read, and the axis is closed; the rows stay as a checkable
   *  record. */
  altRows: SignalWalkForwardRow[];
  /** Paired trailing-stop counterfactual: on directional
   *  samples with a target and a stop, the fixed-stop plan vs
   *  a stop that trails the favorable extreme by the initial
   *  stop distance (1R), plus a 2R trail-distance variant kept
   *  as observation only. Breakeven, partial, and time exits
   *  were paired-scored before; locking in intermediate gains
   *  by following the extreme never was — it may bank the
   *  give-back, or shake the trade out on a normal pullback
   *  before the target (pre-registered 2026-12-13,
   *  DATA-PLAN.md). A bar touching both the target and the
   *  (prior) trailing stop excludes the sample from all three
   *  rows; a bar that makes a new extreme and also touches
   *  the prior trailing stop scores as an exit at that prior
   *  stop, against the trailing plan. First read (fresh
   *  universe AG): trailing 1R R +0.004 vs fixed -0.102 over
   *  97 pairs, a 0.11 gap meeting the replication bar; the
   *  replication (AH) read -0.063 vs -0.131 over 93 pairs, a
   *  0.07 gap under the 0.10 bar — same direction twice,
   *  still no trailing guidance in the proposal, and the axis
   *  is closed; the rows stay as a checkable record
   *  (2026-12-13, DATA-PLAN.md). */
  trailingRows: SignalWalkForwardRow[];
  /** Paired fixed-multiple target counterfactual: on directional
   *  samples with a target and a stop, the chosen level target vs
   *  a fixed 1.5R target (same stop), plus a 2R variant kept as
   *  observation only. Target source, promotion, distance, and
   *  partial exits were paired-scored before; replacing the level
   *  target with a fixed multiple of the stop distance never was
   *  — the near level target pays by being touched first (the
   *  reason the RR gate was removed), but whether that survives
   *  against a fixed-multiple plan is a separate question
   *  (pre-registered 2026-12-13, DATA-PLAN.md). A bar touching
   *  both lines under any plan excludes the sample from all
   *  three rows, keeping the pair on identical samples. First
   *  read (fresh universe AI): fixed 1.5R R -0.193 vs chosen
   *  -0.230 over 85 pairs, a 0.04 gap under the 0.10 replication
   *  bar — the near level target's first-touch edge (40/85 vs
   *  25/81) mostly offset the bigger multiple — so no fixed-
   *  multiple guidance was added and the axis is closed; the
   *  rows stay as a checkable record (2026-12-13, DATA-PLAN.md). */
  fixedTargetRows: SignalWalkForwardRow[];
  /** Paired stop-width counterfactual: on directional samples
   *  with a target and a stop, the standing stop width vs a
   *  1.5x wider stop (same target), plus a 0.75x tighter variant
   *  kept as observation only. R is normalized by each plan's
   *  own stop distance (risk-based position sizing), so the
   *  wider stop trades a smaller multiple on target touches for
   *  fewer noise shakeouts. Stop distance was split screening-
   *  style before; the width itself was never paired-scored
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Ambiguous-bar
   *  exclusion as in fixedTargetRows. First read (fresh
   *  universe AI): 1.5x wider R -0.294 vs standing -0.230 over
   *  85 pairs, a 0.06 gap under the 0.10 replication bar — more
   *  target touches (42/85 vs 40/85) did not pay for the
   *  smaller multiple — so no wider-stop guidance was added and
   *  the axis is closed; the rows stay as a checkable record. */
  stopWidthRows: SignalWalkForwardRow[];
  /** Directional proposals split by short-term extension: the
   *  signed 5-bar log return (%) toward the proposal divided by
   *  atrPct of the replay slice: >=2 연장 (already moved two
   *  typical days' range in the proposal direction within a
   *  week — trend/wave confirmation is structurally late),
   *  0~2 보통, <0 역행 (proposal printed after a move against
   *  it); boundary values in the 연장/보통 bucket. The 250-bar
   *  chase position, pivot age, and volume surge were split
   *  before; how far price just ran in the call's direction,
   *  normalized by the asset's own daily range, never was
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening read
   *  — extension overlaps the chase/high-vol/mean-reversion
   *  rows. First read (fresh universe AJ): 연장 R -0.024 over
   *  rN 8 vs about +0.220 for the rest pooled (rN 71), monotone
   *  across the three buckets (역행 +0.461), but the 연장
   *  bucket fell under the 20-sample floor, so no extension
   *  warning was added and the axis is closed; the rows stay
   *  as a checkable record. */
  stretchRows: SignalWalkForwardRow[];
  /** Directional proposals split by the signal bar's own range:
   *  the last bar's true-range % divided by atrPct of the replay
   *  slice: >=2 클라이맥스 봉 (the proposal printed right after a
   *  bar that moved twice a typical day's range — chasing a
   *  climax, or a stop sitting inside that bar's noise), 1~2
   *  보통 진폭, <1 잔잔한 봉; boundary values in the
   *  클라이맥스/보통 bucket. The 5-bar extension, the 20-bar
   *  volatility regime, and volume surge were split before; the
   *  single bar the proposal was printed on never was
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening read
   *  — climax bars overlap the extension/high-vol/surge rows.
   *  First read (fresh universe AK, 14 of 26 symbols measurable):
   *  클라이맥스 R -0.695 over rN 9 vs about -0.125 for the rest
   *  pooled (rN 70), monotone across the three buckets, but the
   *  클라이맥스 bucket fell under the 20-sample floor, so no
   *  climax-bar warning was added and the axis is closed; the
   *  rows stay as a checkable record. */
  climaxRows: SignalWalkForwardRow[];
  /** Directional proposals split by the closing streak toward
   *  the proposal: consecutive daily closes moving in the
   *  proposal direction ending at the signal bar: >=4 연속 4봉
   *  이상 (four straight closes the call's way — short-term
   *  exhaustion even when each move is small), 2~3 연속 2~3봉,
   *  <=1 연속 1봉 이하 (the last close moved against the call
   *  or stands alone). The 5-bar extension magnitude and the
   *  signal bar's range were split before; how many days in a
   *  row price already closed the call's way never was
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening read
   *  — streaks overlap the extension/chase rows. First read
   *  (fresh universe AL): the >=4 bucket held only 2 samples
   *  (R -0.339 vs about +0.185 for the rest pooled, rN 90) —
   *  four straight closes the call's way are rare at weekly
   *  cutoffs — far under the 20-sample floor, so no streak
   *  warning was added and the axis is closed; the rows stay
   *  as a checkable record. */
  streakRows: SignalWalkForwardRow[];
  /** Directional proposals split by where the signal bar closed
   *  inside its own high/low range, signed toward the proposal
   *  (buy: (close-low)/(high-low); sell: flipped): <=1/3 거부
   *  마감 (the intraday move the call's way was rejected into
   *  the close), 1/3~2/3 중간 마감, >=2/3 강세 마감; boundary
   *  values belong to the 거부/강세 bucket and a zero-range bar
   *  enters no row. The signal bar's range and the closing
   *  streak were split before; where inside that bar the close
   *  actually landed never was (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — rejection closes overlap
   *  the climax/streak/extension rows. First read (fresh
   *  universe AM, 15 of 28 symbols measurable): 거부 R -0.224
   *  over rN 14 vs about -0.061 for the rest pooled (rN 43), a
   *  0.16 gap over the 0.15 replication bar, but the 거부
   *  bucket fell under the 20-sample floor and the middle
   *  bucket was the worst of the three (R -0.439; 강세
   *  +0.268), so no rejection-close warning was added and the
   *  axis is closed; the rows stay as a checkable record. */
  closeRows: SignalWalkForwardRow[];
  /** Directional proposals split by the signal bar's opening
   *  gap: signed ln(last open / previous close) in % toward the
   *  proposal divided by atrPct of the replay slice: >=0.5 방향
   *  갭 (the bar jumped at least half a typical day's range the
   *  call's way before the proposal printed — chasing a price
   *  that already moved), 0~0.5 작은 갭, <0 반대 갭 (proposal
   *  printed after a jump against it); boundary values in the
   *  방향/작은 bucket, no positive ATR no row. The signal bar's
   *  range, close location, and 5-bar extension were split
   *  before; how the signal bar opened versus the prior close
   *  never was (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — gap bars overlap the climax/extension
   *  rows. First read (fresh universe AN, 15 of 26 symbols
   *  measurable): 방향 갭 R -0.771 over rN 6 vs about -0.061
   *  for the rest pooled (rN 49), a 0.71 gap with the buckets
   *  monotone in gap size (반대 갭 +0.051), but the 방향 갭
   *  bucket fell under the 20-sample floor, so no gap-chase
   *  warning was added and the axis is closed; the rows stay
   *  as a checkable record. */
  gapRows: SignalWalkForwardRow[];
  /** Directional proposals split by distance from the 20-bar
   *  moving average: signed ln(close / MA20) in % toward the
   *  proposal divided by atrPct of the replay slice: >=1.5 이격
   *  큼 (price already sits at least 1.5 typical days' range
   *  from its 20-day mean the call's way — a pullback toward
   *  the mean may come before the target), 0~1.5 보통 이격,
   *  <0 역이격 (buy below the MA20 / sell above it); boundary
   *  values in the 이격 큼/보통 bucket, no positive ATR or
   *  short slice no row. The moving-average factor only reads
   *  MA20-vs-MA60 alignment, never the distance; the 5-bar
   *  extension and 250-bar chase position were split before,
   *  distance from the short-term mean never was
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening read
   *  — stretched samples overlap the extension/chase/
   *  mean-reversion rows. First read (fresh universe AO, 13 of
   *  26 symbols measurable): 이격 큼 R -0.553 over rN 11 vs
   *  about +0.082 for the rest pooled (rN 45), a 0.64 gap in
   *  the pre-registered direction, but the 이격 큼 bucket fell
   *  under the 20-sample floor and 보통/역이격 read alike
   *  (+0.090/+0.074), so no MA-distance warning was added and
   *  the axis is closed; the rows stay as a checkable record. */
  maDistRows: SignalWalkForwardRow[];
  /** Directional proposals split by the 20-bar moving average's
   *  slope: signed ln(MA20 now / MA20 five bars ago) in % per
   *  bar toward the proposal divided by atrPct of the replay
   *  slice: <0 역기울기 (the short-term mean still slopes
   *  against the call — a countertrend entry before the mean
   *  turns), 0~0.1 완만, >=0.1 가파름 (the mean itself moves
   *  at least a tenth of a typical day's range per bar the
   *  call's way); boundary values in the 완만/가파름 bucket,
   *  no positive ATR or short slice no row. The MA20 distance
   *  and the MA20-vs-MA60 alignment were split before; which
   *  way the mean itself is heading never was (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — 역기울기
   *  samples overlap the 역이격/mean-reversion rows. First
   *  read (fresh universe AP, 14 of 26 symbols measurable):
   *  역기울기 R -0.095 over rN 28 vs about -0.330 for the
   *  rest pooled (rN 40) — the gap ran opposite the
   *  pre-registered direction (the steep-slope bucket was
   *  worst at -0.472, another chase-family read), so no
   *  slope warning or weight change was made and the axis
   *  is closed; the rows stay as a checkable record. */
  maSlopeRows: SignalWalkForwardRow[];
  /** Directional proposals split by RSI heat toward the
   *  proposal (buy: RSI14; sell: 100-RSI14): >=70 과열
   *  (buy into RSI>=70 / sell into RSI<=30), 58~70 과열
   *  접근, <58 보통; boundary values in the 과열/과열 접근
   *  bucket, no RSI no row. The RSI factor already votes
   *  -10/-3 against heat, but whether proposals that clear
   *  that penalty still underperform was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — heated samples overlap the extension/MA-distance/
   *  mean-reversion rows. First read (fresh universe AQ, 13 of
   *  26 symbols measurable): the 과열 bucket held a single
   *  sample (R +0.765, rN 1) — the RSI factor's -10 penalty
   *  already blocks heated proposals almost entirely, so
   *  there is nothing for a warning to attach to. 과열 접근
   *  read R -0.387 (rN 15) vs 보통 +0.190 (rN 41), but
   *  moving the boundary to 58 after seeing that would be
   *  threshold shopping, so no RSI warning was added and
   *  the axis is closed; the rows stay as a checkable
   *  record. */
  rsiRows: SignalWalkForwardRow[];
  /** Directional proposals split by distance from the anchored
   *  VWAP (wave origin, capped to 250 bars — the same line the
   *  panel builds): signed ln(close / anchored VWAP) in %
   *  toward the proposal divided by atrPct of the replay
   *  slice: >=2 이격 큼 (price already sits at least two
   *  typical days' range from the average cost since the wave
   *  origin the call's way — the move from the origin is
   *  largely done), 0~2 보통 이격, <0 역이격 (buy below the
   *  anchored VWAP / sell above it); boundary values in the
   *  이격 큼/보통 bucket, no positive ATR or no VWAP no row.
   *  The VWAP factor only reads which side of the line price
   *  is on, never the distance; the MA20 distance and the
   *  250-bar chase position were split before, distance from
   *  the origin-anchored average cost never was
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — stretched samples overlap the chase/extension/
   *  MA-distance rows. First read (fresh universe AR, 13 of
   *  26 symbols measurable): 이격 큼 R -0.015 over rN 25 vs
   *  about +0.109 for the rest pooled (rN 38, of which the
   *  역이격 bucket was a single -1R sample) — the
   *  pre-registered direction with both sample floors met,
   *  but the 0.12 gap fell under the 0.15 replication bar,
   *  so no VWAP-distance warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  vwapDistRows: SignalWalkForwardRow[];
  /** Directional proposals split by MACD histogram sign vs the
   *  proposal: 반대 전환 (histogram just crossed against the
   *  call — buy into a fresh dead cross / sell into a fresh
   *  golden cross, the factor's -11), 반대 유지 (opposing sign
   *  without a fresh cross, -4), 동행 (sign with the call,
   *  fresh agreeing cross included). The MACD factor's penalty
   *  can be squeezed by the trend-group cap, and whether
   *  proposals that slip through against the histogram
   *  actually underperform was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the trend-opposition /
   *  MA-slope rows. A zero or missing histogram enters no
   *  row. First read (fresh universe AS, 17 of 26 symbols
   *  measurable): opposing pooled R about +0.150 (rN 38)
   *  vs agreeing +0.003 (rN 27) — sample floors met but
   *  the gap ran opposite the pre-registered direction, so
   *  no MACD-opposition warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  macdRows: SignalWalkForwardRow[];
  /** Directional proposals split by VWMA100 slope sign vs the
   *  proposal: 반대 전환 (the 10-bar slope of the band mid just
   *  flipped against the call — buy as VWMA100 turns down / sell
   *  as it turns up), 반대 유지 (opposing slope without a fresh
   *  flip), 동행 (slope with the call, fresh agreeing flip
   *  included). The VWMA100-slope factor votes -6 against an
   *  opposing slope, but the trend-group cap can squeeze that
   *  penalty, and whether proposals that slip through against
   *  the slope actually underperform was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening read
   *  — opposing samples overlap the trend-opposition / MA-slope
   *  rows. A zero or missing slope enters no row. First read
   *  (fresh universe AT, 17 of 26 symbols measurable):
   *  opposing pooled R -0.219 over rN 12 vs agreeing -0.042
   *  (rN 54) — the pre-registered direction with a 0.18 gap
   *  over the 0.15 bar, but the opposing bucket fell under
   *  the 20-sample floor (반대 전환 held zero samples; the
   *  -6 factor plus trend cap already block most opposing-
   *  slope proposals), so no VWMA100-slope warning was added
   *  and the axis is closed; the rows stay as a checkable
   *  record. */
  vwmaSlopeRows: SignalWalkForwardRow[];
  /** Directional proposals split by moving-average arrangement
   *  (20-bar vs 60-bar simple average of closes, the same pair
   *  the 이동평균 배열 factor votes on) vs the proposal: 반대
   *  전환 (arrangement just flipped against the call — buy as
   *  MA20 crosses under MA60 / sell as it crosses over), 반대
   *  유지 (opposing arrangement without a fresh cross), 동행
   *  (arrangement with the call, fresh agreeing cross
   *  included). The arrangement factor votes -7 against an
   *  opposing arrangement, but the trend-group cap can squeeze
   *  that penalty, and whether proposals that slip through
   *  against the arrangement actually underperform was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the
   *  trend-opposition / MA-slope rows. A zero spread or short
   *  slice enters no row. First read (fresh universe AU, 10 of
   *  26 symbols measurable): opposing pooled R +3.915 over
   *  rN 15 vs agreeing +0.005 (rN 37) — opposite the
   *  pre-registered direction and under the 20-sample floor
   *  (반대 전환 held zero samples), so no arrangement warning
   *  was added and the axis is closed; the rows stay as a
   *  checkable record. */
  maCrossRows: SignalWalkForwardRow[];
  /** Directional proposals split by the 20-bar boundary
   *  breakout state: signed ln(close / boundary) in % toward
   *  the proposal divided by atrPct, where the boundary is the
   *  highest high (buy) or lowest low (sell) of the 20 bars
   *  before the signal bar: >0 돌파 (close already outside the
   *  boundary), -0.5~0 경계 근접 (inside within half an ATR),
   *  <-0.5 내부; boundary values in the 경계 근접 bucket, no
   *  positive ATR or short slice no row. The 250-bar range
   *  position reads where price sits in the long range, never
   *  whether the short-term boundary has just broken, and the
   *  chase-family rows (extension, MA/VWAP distance, steep
   *  slope) kept reading worse, so a breakout proposal may be
   *  a late entry whose pullback comes first — or breakout
   *  confirmation; measured, not assumed (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — breakout
   *  samples overlap the chase/extension/distance rows. First
   *  read (fresh universe AV, 12 of 26 symbols measurable):
   *  the 돌파 bucket held a single sample (R -0.002, rN 1) of
   *  45 directional proposals vs about -0.112 for the rest
   *  pooled (rN 41) — wave-confirmed proposals almost never
   *  close outside the prior 20-bar boundary, so there is
   *  nothing for a breakout-chase warning to attach to and
   *  the axis is closed; the rows stay as a checkable
   *  record. */
  breakoutRows: SignalWalkForwardRow[];
  /** Directional proposals split by VWMA100 band z heat toward
   *  the proposal (buy: z; sell: -z, the same vwmaBand z the
   *  과열 단계 factor votes on): >=2 과열 2단계 (buy into the
   *  overbought stage-2 cloud / sell into oversold stage 2),
   *  1~2 과열 1단계, <1 보통·역방향; boundary values in the
   *  hotter bucket, no z no row. The stage factor already
   *  votes -16/-6 against heat, but the mean-reversion group
   *  cap can squeeze that penalty, and whether proposals that
   *  clear it still underperform was never measured — the
   *  mean-reversion opposition rows pooled z with RSI into a
   *  group score (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — heated samples overlap the RSI-heat /
   *  distance / chase rows. First read (fresh universe AW, 15
   *  of 26 symbols measurable): heated pooled R about -0.048
   *  over rN 24 vs +0.038 for 보통·역방향 (rN 50), a 0.087
   *  gap in the pre-registered direction but under the 0.15
   *  replication bar (과열 2단계 held a single sample — the
   *  -16 penalty already blocks stage-2 proposals almost
   *  entirely), so no VWMA100-heat warning was added and the
   *  axis is closed; the rows stay as a checkable record. */
  zRows: SignalWalkForwardRow[];
  /** Directional proposals split by price position vs VWMA100
   *  (the same band mid the VWMA100 위치 factor votes on):
   *  반대 전환 (close just crossed to the side against the
   *  call — buy as price drops under VWMA100 / sell as it
   *  rises over), 반대 유지 (opposing side without a fresh
   *  cross), 동행 (close on the call's side, fresh agreeing
   *  cross included). The position factor votes -10 against
   *  the opposing side, but the trend-group cap can squeeze
   *  that penalty, and whether proposals that slip through
   *  from the wrong side actually underperform was never
   *  measured — the z-heat and slope splits read different
   *  properties of the same band (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the trend-opposition / MA-arrangement rows. A zero or
   *  missing position enters no row. First read (fresh
   *  universe AX, 16 of 26 symbols measurable): the opposing
   *  buckets held two samples total (반대 전환 1, 반대 유지 1,
   *  both -1R) of 82 directional proposals vs 동행 R +0.117
   *  (rN 76) — the -10 position factor plus trend cap already
   *  block wrong-side proposals almost entirely, so there is
   *  nothing for a position warning to attach to and the axis
   *  is closed; the rows stay as a checkable record. */
  vwmaSideRows: SignalWalkForwardRow[];
  /** Directional proposals split by the invalidation/form-line
   *  proximity factor (the last voting factor never bucketed):
   *  반대 요인 (factor present — within 2% of the line or the
   *  line crossed — voting against the call), 동행 요인
   *  (factor voting with the call), 요인 없음. Factor presence
   *  and sign replicate tradeSignal exactly (count present,
   *  subdivision verified or score >= 50, invalidation line
   *  present; sign is the line's breakDir). The wave-group cap
   *  can squeeze the ±8/±12 vote, and whether proposals that
   *  clear it against the factor actually underperform was
   *  never measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the wave-phase /
   *  alternate-count rows. First read (fresh universe AY, 18 of
   *  26 symbols measurable): the 반대 요인 bucket held zero of
   *  82 directional proposals (동행 요인 14, R +0.419 over
   *  rN 12; 요인 없음 68, R +0.241 over rN 65) — the factor
   *  votes inside the wave group alongside the wave weight and
   *  the wave gate already blocks opposing proposals, so
   *  there is nothing for an opposing-factor warning to attach
   *  to and the axis is closed; the rows stay as a checkable
   *  record. */
  invRows: SignalWalkForwardRow[];
  /** Directional proposals split by the volume-surge factor
   *  (the last voting factor never bucketed): 반대 요인 (last
   *  bar volume over 1.8x the prior 20-bar average and the
   *  candle against the call — buy into a surge down-bar /
   *  sell into a surge up-bar), 동행 요인 (surge candle with
   *  the call), 요인 없음. Factor presence and sign replicate
   *  tradeSignal exactly. The volume-surge-regime rows read
   *  the 5-bar volume ratio, never whether the surge bar
   *  itself voted against the call, and whether proposals
   *  that clear the -6 penalty actually underperform was
   *  never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the climax-bar / streak / rejection-close rows. First
   *  read (fresh universe AZ, 17 of 26 symbols measurable):
   *  the 반대 요인 bucket held a single sample (R -1.000) of
   *  69 directional proposals vs about +0.079 for the rest
   *  pooled (rN 64) — the surge factor itself fired on only
   *  5 proposals at weekly cutoffs, so there is nothing for
   *  an opposing-volume warning to attach to and the axis is
   *  closed; the rows stay as a checkable record. */
  volFactorRows: SignalWalkForwardRow[];
  /** Directional proposals split by price position vs the
   *  200-day moving average (the classic long-term trend
   *  filter, never a voting factor): 반대 전환 (close just
   *  crossed to the side against the call — buy as price
   *  drops under the 200-day line / sell as it rises over),
   *  반대 유지 (opposing side without a fresh cross), 동행
   *  (close on the call's side, fresh agreeing cross
   *  included). Every voting factor's opposing bucket has
   *  been measured (through the volume factor, AZ), but a
   *  counter-long-term-trend proposal takes no penalty at
   *  all, and whether those proposals underperform was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the
   *  trend-opposition / VWMA100-position / MA-arrangement
   *  rows. A zero or missing position enters no row. First
   *  read (fresh universe BA, 18 of 26 symbols measurable):
   *  the opposing buckets held seven samples total (반대 전환
   *  1, 반대 유지 6; pooled R about -0.100 over rN 6) of 93
   *  directional proposals vs 동행 R +0.016 (rN 84) — the
   *  0.12 gap ran in the pre-registered direction but under
   *  the 0.15 replication bar with far too few opposing
   *  samples, because the trend-factor bundle plus the wave
   *  gate already block counter-long-term-trend proposals
   *  almost entirely even though the 200-day line itself
   *  never votes, so no 200-day warning was added and the
   *  axis is closed; the rows stay as a checkable record. */
  ma200Rows: SignalWalkForwardRow[];
  /** Directional proposals split by stochastic heat toward the
   *  proposal (buy: %K14·3; sell: 100-%K, the same default
   *  stochastic the panel draws at 80/20): >=80 과열 (buy into
   *  %K>=80 / sell into %K<=20), 65~80 과열 접근, <65 보통;
   *  boundary values in the hotter bucket, no %K no row. The
   *  stochastic never votes, so unlike RSI heat (AQ, one heated
   *  sample — the RSI factor's -10 already blocks heated
   *  proposals) heated proposals can actually print, and
   *  whether they underperform was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — heated samples overlap the RSI-heat / VWMA100-heat
   *  / extension rows. First read (fresh universe BB, 14 of
   *  26 symbols measurable): heated R -0.284 over rN 18 vs
   *  about +0.439 for the rest pooled (rN 55), a 0.72 gap in
   *  the pre-registered direction and monotone across the
   *  three buckets (과열 접근 +0.143, 보통 +0.583) — but the
   *  heated bucket fell two samples under the 20-sample
   *  floor, so the replication condition did not hold and no
   *  stochastic-heat warning was added; the axis is closed
   *  and the rows stay as a checkable record. Unlike the
   *  voting factors, heated proposals really do print here
   *  (18 of 75 directional), so a future axis would need a
   *  fresh pre-registration, not a lowered floor. That fresh
   *  pre-registration ran on universe BC (11 of 26 symbols
   *  measurable; the rest 404'd or lacked history): heated
   *  R -0.384 over rN 12 vs about +0.101 for the rest pooled
   *  (rN 37), a 0.49 gap in the same direction and again
   *  monotone (과열 접근 -0.275, 보통 +0.205) — but the
   *  heated bucket again fell under the 20-sample floor, so
   *  the replication condition again did not hold and no
   *  warning was added. Two fresh universes agreed on a
   *  large gap, but cohort attrition (404s shrinking 26
   *  symbols to 11-14) kept the heated bucket under the
   *  floor, so the axis was re-pre-registered on a doubled
   *  52-symbol cohort (BD+BE, 29 measurable) with the same
   *  floor and gap bar: heated R -0.222 over rN 30 vs about
   *  -0.183 for the rest pooled (rN 92), a gap of only about
   *  0.04 with the three buckets nearly tied (-0.222 /
   *  -0.209 / -0.175). With an adequate heated sample the
   *  BB/BC gaps did not replicate — they read as small-cohort
   *  noise — so no stochastic-heat warning was added and the
   *  axis is closed; the rows stay as a checkable record. */
  stochRows: SignalWalkForwardRow[];
  /** Directional proposals split by ADX(14) trend strength of
   *  the replay slice (directionless Wilder ADX, last value):
   *  <20 약한 추세 (a sideways regime — the trend factors vote
   *  on direction only, never strength, and ADX itself never
   *  votes, so a proposal can print with no trend behind it),
   *  20~25 전환 구간, >=25 강한 추세; boundary values in the
   *  stronger bucket, no ADX no row. Every voting factor's
   *  opposing bucket and the non-voting heat gauges (200-day
   *  side, stochastic heat) were measured before; trend
   *  strength itself never was (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — weak-trend samples
   *  overlap the mean-reversion-opposition / 역이격 rows.
   *  First read (52-symbol universe BF+BG, 31 measurable):
   *  weak-trend R +0.161 over rN 75 vs about +0.020 for the
   *  rest pooled (rN 69) — sample floors met but the gap ran
   *  opposite the pre-registered direction, and the strong-
   *  trend bucket was the worst of the three (-0.110, rN 38),
   *  another chase-family read. No weak-trend warning was
   *  added, no strong-trend warning was invented from the
   *  reverse read, and the axis is closed; the rows stay as
   *  a checkable record. */
  adxRows: SignalWalkForwardRow[];
  /** Directional proposals split by Bollinger %B heat toward
   *  the proposal (bollinger(20, 2) of the replay slice, the
   *  same default band the panel draws; buy: %B =
   *  (close-lower)/(upper-lower), sell: 1-%B): >=1.0 밴드 밖
   *  과열 (buy closing above the upper band / sell below the
   *  lower), 0.8~1.0 과열 접근, <0.8 보통; boundary values
   *  in the hotter bucket, zero-width or missing band no row.
   *  The band is drawn but never votes, and unlike RSI heat
   *  (AQ, blocked by the -10 penalty) or stochastic heat
   *  (BB~BD+BE, gap did not replicate at scale) band-outside
   *  proposals take no penalty at all, and whether they
   *  underperform was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — band-outside
   *  samples overlap the stochastic-heat / RSI-heat /
   *  extension / chase rows. First read (52-symbol universe
   *  BH+BI, 37 measurable): band-outside R -0.057 over rN 4
   *  vs about +0.105 for the rest pooled (rN 161) — the 0.16
   *  gap ran in the pre-registered direction and the three
   *  buckets decreased monotonically, but band-outside
   *  proposals were only 4 of 169 directional, far under the
   *  20-sample floor, because the other factors already block
   *  band-outside proposals at weekly cutoffs almost
   *  entirely. No band-outside warning was added and the axis
   *  is closed; the rows stay as a checkable record. */
  bbRows: SignalWalkForwardRow[];
  /** Directional proposals split by CCI(20) heat toward the
   *  proposal (typical price vs its 20-bar mean, scaled by
   *  0.015 x mean deviation; buy: CCI, sell: -CCI): >=100
   *  과열, 60~100 과열 접근, <60 보통; boundary values in
   *  the hotter bucket, zero mean deviation or missing CCI
   *  no row. CCI is neither drawn nor voting, and unlike
   *  Bollinger band-outside closes (BH+BI, 4 of 169
   *  directional proposals) the +-100 line is crossed often
   *  enough that heated proposals actually print, while
   *  stochastic heat (BB~BD+BE) did not replicate at scale
   *  and RSI heat (AQ) is blocked by its -10 penalty.
   *  Whether CCI-heated proposals underperform was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — heated samples overlap the
   *  stochastic-heat / Bollinger-heat / extension / chase
   *  rows. First read (52-symbol universe BJ+BK, 31
   *  measurable): heated proposals really do print here
   *  (32 of 159 directional), and heated R -0.150 over
   *  rN 29 vs about -0.074 for the rest pooled (rN 126)
   *  ran in the pre-registered direction with sample
   *  floors met — but the 0.08 gap fell well under the
   *  0.15 replication bar, and the three buckets were not
   *  monotone (과열 접근 -0.054, 보통 -0.082). No CCI-heat
   *  warning was added and the axis is closed; the rows
   *  stay as a checkable record. */
  cciRows: SignalWalkForwardRow[];
  /** Directional proposals split by parabolic SAR side
   *  (Wilder SAR, acceleration 0.02 capped at 0.2, last value
   *  of the replay slice): 반대 전환 (close just crossed to
   *  the side against the call — buy as SAR rises over the
   *  close / sell as it drops under), 반대 유지 (opposing
   *  side without a fresh flip), 동행 (close on the call's
   *  side, fresh agreeing flip included). SAR is neither
   *  drawn nor voting; the non-voting heat gauges (RSI AQ,
   *  stochastic BB~BD+BE, Bollinger %B BH+BI, CCI BJ+BK)
   *  all closed without a warning, and unlike the 200-day
   *  line (BA, seven opposing samples) SAR flips often
   *  enough that opposing proposals should actually print.
   *  Whether they underperform was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the MACD-opposition /
   *  MA-arrangement / 200-day rows. A zero or missing side
   *  enters no row. First read (52-symbol universe BL+BM,
   *  31 measurable): opposing proposals really do print
   *  here (66 of 144 directional), and pooled opposing
   *  R about +0.108 over rN 63 vs 동행 R +0.028 (rN 77)
   *  ran opposite the pre-registered direction with sample
   *  floors met — opposing proposals were worse in signed
   *  return (반대 유지 -3.14%) but better in payoff R. No
   *  SAR-opposition warning was added, no agreeing-side
   *  warning was invented from the reverse read, and the
   *  axis is closed; the rows stay as a checkable record. */
  sarRows: SignalWalkForwardRow[];
  /** Directional proposals split by Ichimoku cloud position
   *  (senkou spans, tenkan 9 / kijun 26 / span B 52 plotted
   *  26 ahead, last value of the replay slice): 반대편
   *  (buy closing under the cloud / sell over it), 구름 안
   *  (close inside the cloud, boundary included), 동행편
   *  (buy over the cloud / sell under it). The cloud is
   *  neither drawn nor voting; the opposing-side family
   *  (MACD AS, VWMA slope AT, MA arrangement AU, VWMA side
   *  AX, invalidation factor AY, volume factor AZ, 200-day
   *  side BA, parabolic SAR BL+BM) never measured the cloud,
   *  a support/resistance zone rather than a line. Whether
   *  opposing-side proposals underperform was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the 200-day / MA-
   *  arrangement / SAR opposition rows. A missing cloud
   *  enters no row. First read (52-symbol universe BN+BO,
   *  39 measurable): opposing-side proposals were only 14
   *  of 189 directional (the voting factors already align
   *  with the cloud most of the time), under the 20-sample
   *  floor, and their R +0.417 over rN 13 ran better than
   *  the agreeing side's +0.181 (rN 132) — opposite the
   *  pre-registered direction, a countertrend-bounce read.
   *  No cloud-opposition warning was added, no agreeing-
   *  side warning was invented from the reverse read, and
   *  the axis is closed; the rows stay as a checkable
   *  record. */
  ichiRows: SignalWalkForwardRow[];
  /** Directional proposals split by DMI direction lines
   *  (+DI/-DI, Wilder smoothing as in adx(), last value of
   *  the replay slice): 반대 전환 (DI lines just crossed
   *  against the call — buy as -DI rises over +DI / sell as
   *  +DI rises over -DI), 반대 유지 (opposing arrangement
   *  without a fresh cross), 동행 (arrangement with the
   *  call, fresh agreeing cross included). The DI lines are
   *  neither drawn nor voting; the ADX axis (BF+BG) measured
   *  trend strength only, and the opposing-side family (MACD
   *  AS, VWMA slope AT, MA arrangement AU, VWMA side AX,
   *  invalidation factor AY, volume factor AZ, 200-day side
   *  BA, parabolic SAR BL+BM, Ichimoku cloud BN+BO) never
   *  measured the DI arrangement, which crosses often enough
   *  that opposing proposals should actually print. Whether
   *  they underperform was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the MACD-opposition / MA-arrangement /
   *  SAR opposition rows. An equal or missing DI pair enters
   *  no row. First read (52-symbol universe BP+BQ, 40
   *  measurable): opposing proposals really do print here
   *  (60 of 166 directional), and pooled opposing R about
   *  -0.012 over rN 59 vs 동행 R -0.063 (rN 104) ran
   *  opposite the pre-registered direction with sample
   *  floors met — opposing proposals were also better in
   *  signed return (반대 유지 +1.34% vs 동행 -2.41%). No
   *  DMI-opposition warning was added, no agreeing-side
   *  warning was invented from the reverse read, and the
   *  axis is closed; the rows stay as a checkable record. */
  dmiRows: SignalWalkForwardRow[];
  /** Directional proposals split by MFI(14) heat toward the
   *  proposal (volume-weighted RSI: typical price x volume
   *  money flow; buy: MFI, sell: 100 - MFI): >=80 과열,
   *  65~80 과열 접근, <65 보통; boundary values in the
   *  hotter bucket, zero-volume or missing MFI no row. MFI
   *  is neither drawn nor voting; the non-voting heat gauges
   *  measured so far (RSI AQ, stochastic BB~BD+BE,
   *  Bollinger %B BH+BI, CCI BJ+BK) are all price-only, and
   *  the volume-factor axis (AZ) read only the voting
   *  factor's sign, so volume-weighted heat was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — heated samples overlap the RSI /
   *  stochastic / CCI heat rows. First read (52-symbol
   *  universe BR+BS, 30 measurable): heated proposals
   *  barely print here (4 of 143 directional — the voting
   *  factors already suppress volume-weighted heat, the
   *  RSI-heat / Bollinger-outside sample-block pattern),
   *  and while their R -0.567 over rN 4 vs about +0.260
   *  for the rest pooled (rN 112) ran in the
   *  pre-registered direction, the heated rN fell far
   *  under the 20-sample floor. No MFI-heat warning was
   *  added and the axis is closed; the rows stay as a
   *  checkable record. */
  mfiRows: SignalWalkForwardRow[];
  /** Directional proposals split by Aroon(25) arrangement vs
   *  the proposal (time since the trailing high/low — neither
   *  price level nor volume): 반대 전환 (arrangement just
   *  crossed against the call — buy as Down rises over Up /
   *  sell as Up rises over Down), 반대 유지 (opposing
   *  arrangement without a fresh cross), 동행 (arrangement
   *  with the call, fresh agreeing cross included). Aroon is
   *  neither drawn nor voting; the opposing-side family
   *  (MACD AS, VWMA slope AT, MA arrangement AU, VWMA side
   *  AX, invalidation factor AY, volume factor AZ, 200-day
   *  side BA, parabolic SAR BL+BM, Ichimoku cloud BN+BO, DMI
   *  direction BP+BQ) and the heat gauges (RSI, stochastic,
   *  Bollinger %B, CCI, MFI BR+BS) never measured the
   *  time-based arrangement, which flips often enough that
   *  opposing proposals should actually print. Whether they
   *  underperform was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the DMI-opposition / SAR opposition /
   *  MA-arrangement rows. An equal or missing Aroon pair
   *  enters no row. First read (52-symbol universe BT+BU, 25
   *  measurable): opposing proposals really do print here
   *  (45 of 128 directional), and pooled opposing R about
   *  +0.362 over rN 45 vs 동행 R +0.230 (rN 74) ran
   *  opposite the pre-registered direction with sample
   *  floors met — opposing proposals were also slightly
   *  better in signed return (반대 유지 +3.88% vs 동행
   *  +3.52%). No Aroon-opposition warning was added, no
   *  agreeing-side warning was invented from the reverse
   *  read, and the axis is closed; the rows stay as a
   *  checkable record. */
  aroonRows: SignalWalkForwardRow[];
  /** Directional proposals split by Chaikin Money Flow(20)
   *  sign vs the proposal (close location in the bar range
   *  weighted by volume — neither price level, trend
   *  arrangement, nor time): 반대 전환 (CMF sign just crossed
   *  against the call), 반대 유지 (opposing sign without a
   *  fresh cross), 동행 (sign with the call, fresh agreeing
   *  cross included). CMF is neither drawn nor voting; the
   *  volume-factor axis (AZ) read only the surge bar's
   *  direction sign and MFI (BR+BS) only typical-price heat,
   *  so close-location money flow opposing the call was
   *  never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples
   *  overlap the volume-factor opposition / MFI heat rows.
   *  A zero or missing CMF (zero-volume FX) enters no row.
   *  First read (52-symbol universe BV+BW, 22 measurable):
   *  pooled opposing R about -0.080 over rN 25 vs 동행 R
   *  -0.035 (rN 37) — sample floors met and the R gap ran
   *  in the pre-registered direction, but at about 0.045 it
   *  fell well under the 0.15 replication bar, and opposing
   *  proposals were far better in signed return (반대 유지
   *  -0.35% vs 동행 -4.79%). No CMF-opposition warning was
   *  added and the axis is closed; the rows stay as a
   *  checkable record. */
  cmfRows: SignalWalkForwardRow[];
  /** Directional proposals split by Force Index(13) sign vs
   *  the proposal (close change × volume EMA — the volume
   *  carried by the actual price move): 반대 전환 (sign just
   *  crossed against the call), 반대 유지 (opposing sign
   *  without a fresh cross), 동행 (sign with the call, fresh
   *  agreeing cross included). Force Index is neither drawn
   *  nor voting; the volume-factor axis (AZ) read only the
   *  surge bar's direction sign and CMF (BV+BW) only close
   *  location in the bar range, so move-carried volume flow
   *  opposing the call was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the volume-factor / CMF opposition
   *  rows. A zero or missing Force Index (zero-volume FX)
   *  enters no row. First read (52-symbol universe BX+BY, 32
   *  measurable): pooled opposing R about -0.109 over rN 51
   *  vs 동행 R -0.204 (rN 54) ran opposite the
   *  pre-registered direction with sample floors met —
   *  opposing proposals were also better in signed return
   *  (반대 유지 +0.19% vs 동행 -2.49%). No Force
   *  Index-opposition warning was added, no agreeing-side
   *  warning was invented from the reverse read, and the
   *  axis is closed; the rows stay as a checkable record. */
  forceRows: SignalWalkForwardRow[];
  /** Directional proposals split by TSI(25,13) sign vs the
   *  proposal (double-smoothed momentum — neither the single
   *  smoothing difference of the MACD histogram nor the level
   *  gauge of RSI): 반대 전환 (sign just crossed against the
   *  call), 반대 유지 (opposing sign without a fresh cross),
   *  동행 (sign with the call, fresh agreeing cross included).
   *  TSI is neither drawn nor voting, so double-smoothed
   *  momentum opposing the call was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the MACD / moving-average
   *  arrangement opposition rows. A zero or missing TSI enters
   *  no row. First read (52-symbol universe BZ+CA, 29
   *  measurable): pooled opposing R about -0.132 over rN 54 vs
   *  동행 R +0.079 (rN 112), gap ~0.21 over the 0.15 bar.
   *  Replication (CB+CC, 28 measurable): opposing R about
   *  -0.147 (rN 40) vs 동행 +0.075 (rN 94), gap ~0.22 over
   *  the 0.10 bar — both reads met the sample floors, so the
   *  TSI-opposition warning was added to the proposal summary
   *  (warning only, no score/verdict/gate change) even though
   *  opposing proposals were better in raw signed return both
   *  times; the payoff structure was what trailed. */
  tsiRows: SignalWalkForwardRow[];
  /** Directional proposals split by Chaikin Oscillator(3,10)
   *  sign vs the proposal (money-flow momentum — EMA3-EMA10
   *  of the A/D line, neither the CMF level sign nor the
   *  Force Index move-carried volume): 반대 전환 (sign just
   *  crossed against the call), 반대 유지 (opposing sign
   *  without a fresh cross), 동행 (sign with the call, fresh
   *  agreeing cross included). The oscillator is neither
   *  drawn nor voting, so money-flow momentum opposing the
   *  call was never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the CMF / Force Index opposition rows. A zero or missing
   *  value (zero-volume FX) enters no row. First read
   *  (52-symbol universe CD+CE, 32 measurable): pooled
   *  opposing R about +0.095 over rN 47 vs 동행 R +0.024
   *  (rN 61) ran opposite the pre-registered direction with
   *  sample floors met — the fresh-cross row alone read
   *  R +0.936 (rN 7). No Chaikin-opposition warning was
   *  added, no agreeing-side warning was invented from the
   *  reverse read, and the axis is closed; the rows stay as
   *  a checkable record. */
  chaikinRows: SignalWalkForwardRow[];
  /** Directional proposals split by Awesome Oscillator(5,34)
   *  sign vs the proposal (median-price momentum — SMA5 minus
   *  SMA34 of (h+l)/2, neither close-based smoothing nor
   *  volume flow): 반대 전환 (sign just crossed against the
   *  call), 반대 유지 (opposing sign without a fresh cross),
   *  동행 (sign with the call, fresh agreeing cross included).
   *  AO is neither drawn nor voting, so median-price momentum
   *  opposing the call was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the MACD / moving-average arrangement
   *  opposition rows. A zero or missing AO enters no row.
   *  First read (52-symbol universe CF+CG, 26 measurable):
   *  pooled opposing R about +0.445 over rN 38 vs 동행 R
   *  +0.083 (rN 80) ran opposite the pre-registered
   *  direction with sample floors met, even though opposing
   *  proposals trailed in signed return (반대 유지 +2.35% vs
   *  동행 +3.60%). No AO-opposition warning was added, no
   *  agreeing-side warning was invented from the reverse
   *  read, and the axis is closed; the rows stay as a
   *  checkable record. */
  aoRows: SignalWalkForwardRow[];
  /** Directional proposals split by Vortex Indicator(14)
   *  arrangement vs the proposal (cross-bar extreme distances
   *  normalized by true range — neither Wilder directional
   *  movement nor time since the extreme): 반대 전환
   *  (arrangement just crossed against the call — buy as VI-
   *  rises over VI+ / sell as VI+ rises over VI-), 반대 유지
   *  (opposing arrangement without a fresh cross), 동행
   *  (arrangement with the call, fresh agreeing cross
   *  included). The Vortex Indicator is neither drawn nor
   *  voting, so cross-bar extreme-distance arrangement
   *  opposing the call was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the DMI / Aroon opposition rows. An
   *  equal or missing VI pair enters no row. First read
   *  (52-symbol universe CH+CI, 31 measurable): pooled
   *  opposing R about -0.021 over rN 70 vs 동행 R -0.004
   *  (rN 76) — sample floors met and the R gap ran in the
   *  pre-registered direction, but at about 0.017 it fell
   *  well under the 0.15 replication bar, and opposing
   *  proposals were better in signed return (반대 유지
   *  +1.32% vs 동행 +0.21%). No Vortex-opposition warning
   *  was added and the axis is closed; the rows stay as a
   *  checkable record. */
  vortexRows: SignalWalkForwardRow[];
  /** Directional proposals split by On-Balance Volume
   *  arrangement vs the proposal (cumulative signed-volume
   *  level vs its own EMA20 — neither a bounded flow ratio
   *  nor smoothed price-change×volume): 반대 전환
   *  (arrangement just crossed against the call — buy as OBV
   *  falls under its EMA / sell as OBV rises over it), 반대
   *  유지 (opposing arrangement without a fresh cross), 동행
   *  (arrangement with the call, fresh agreeing cross
   *  included). OBV is neither drawn nor voting, so
   *  cumulative-volume arrangement opposing the call was
   *  never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples
   *  overlap the CMF / Force Index / Chaikin opposition
   *  rows. An equal (zero-volume FX) or missing OBV spread
   *  enters no row. First read (52-symbol universe CJ+CK, 27
   *  measurable): pooled opposing R about -0.015 over rN 37
   *  vs 동행 R +0.200 (rN 51) cleared the 0.15 replication
   *  bar with sample floors met, but the CL+CM replication
   *  (27 measurable) read opposing R about +0.001 (rN 30)
   *  vs 동행 +0.002 (rN 54) — the gap vanished, well under
   *  the 0.10 bar, even though 반대 유지 trailed in both
   *  reads and the small 반대 전환 row ran positive. No
   *  OBV-opposition warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  obvRows: SignalWalkForwardRow[];
  /** Directional proposals split by TRIX(15) sign vs the
   *  proposal (1-bar percent change of the triple-EMA-smoothed
   *  close — neither a two-EMA difference nor a double-smoothed
   *  change ratio nor a median-price SMA difference): 반대 전환
   *  (sign just crossed against the call), 반대 유지 (opposing
   *  sign without a fresh cross), 동행 (sign with the call,
   *  fresh agreeing cross included). TRIX is neither drawn nor
   *  voting, so triple-smoothed momentum opposing the call was
   *  never measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the MACD / TSI /
   *  Awesome Oscillator opposition rows. A zero or missing TRIX
   *  enters no row. First read (52-symbol universe CN+CO, 20
   *  measurable): pooled opposing R about -0.554 over rN 24 vs
   *  동행 R +0.205 (rN 67) cleared the 0.15 replication bar
   *  with sample floors met, and the CP+CQ replication (23
   *  measurable) read opposing R about -0.285 (rN 22) vs 동행
   *  +0.011 (rN 73) — a 0.30 gap, over the 0.10 bar, even
   *  though opposing proposals were better in signed return
   *  there (반대 유지 +6.54% vs 동행 +4.43%). The
   *  TRIX-opposition warning was added to the proposal summary
   *  (warning only, like TSI); the rows stay as a checkable
   *  record. */
  trixRows: SignalWalkForwardRow[];
  /** Directional proposals split by Ultimate Oscillator
   *  (7,14,28) position vs its 50 midline (three-horizon
   *  buying-pressure share — neither a single-period close
   *  change ratio nor a volume-weighted flow nor range
   *  position): 반대 전환 (50 line just crossed against the
   *  call), 반대 유지 (opposing side without a fresh cross),
   *  동행 (midline side with the call, fresh agreeing cross
   *  included). UO is neither drawn nor voting, so
   *  multi-horizon buying pressure opposing the call was
   *  never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the RSI / stochastic / MFI rows. An exactly-50 or
   *  missing UO enters no row. First read (52-symbol
   *  universe CR+CS, 32 measurable): pooled opposing R
   *  about -0.002 over rN 62 vs 동행 R +0.033 (rN 88) —
   *  sample floors met and the R gap ran in the
   *  pre-registered direction, but at about 0.034 it fell
   *  well under the 0.15 replication bar. No UO-opposition
   *  warning was added and the axis is closed; the rows
   *  stay as a checkable record. */
  uoRows: SignalWalkForwardRow[];
  /** Directional proposals split by Know Sure Thing sign vs
   *  the proposal (ROC 10/15/20/30 each SMA-smoothed, weighted
   *  1:2:3:4 — neither a triple-EMA level change nor a
   *  double-smoothed change ratio nor buying-pressure share):
   *  반대 전환 (sign just crossed against the call), 반대
   *  유지 (opposing sign without a fresh cross), 동행 (sign
   *  with the call, fresh agreeing cross included). KST is
   *  neither drawn nor voting, so multi-horizon smoothed
   *  rate-of-change opposing the call was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the TRIX / TSI /
   *  Awesome Oscillator opposition rows. A zero or missing
   *  KST enters no row. First read (52-symbol universe
   *  CV+CW, 19 measurable): pooled opposing R about -0.192
   *  over rN 22 vs 동행 R +0.055 (rN 62) cleared the 0.15
   *  replication bar with sample floors met, even though
   *  opposing proposals were better in signed return (반대
   *  유지 +1.09% vs 동행 -4.16%), but the CX+CY replication
   *  (22 measurable) read opposing R about +0.317 (rN 32)
   *  vs 동행 +0.167 (rN 62) — the gap reversed, well under
   *  the 0.10 bar. No KST-opposition warning was added and
   *  the axis is closed; the rows stay as a checkable
   *  record. */
  kstRows: SignalWalkForwardRow[];
  /** Directional proposals split by Chande Momentum
   *  Oscillator(14) sign vs the proposal (raw unsmoothed
   *  up/down balance of the last 14 close changes — neither
   *  Wilder-smoothed RSI nor a double-smoothed change ratio
   *  nor a weighted sum of smoothed ROCs): 반대 전환 (sign
   *  just crossed against the call), 반대 유지 (opposing
   *  sign without a fresh cross), 동행 (sign with the call,
   *  fresh agreeing cross included). CMO is neither drawn
   *  nor voting, so raw momentum balance opposing the call
   *  was never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples
   *  overlap the TSI / TRIX / KST opposition rows. A zero or
   *  missing CMO enters no row. First read (52-symbol universe CZ+DA, 18 measurable):
   *  pooled opposing R about -0.002 over rN 34 vs 동행 R
   *  -0.067 (rN 45) — sample floors met, but the gap ran
   *  opposite the pre-registered direction (about -0.065),
   *  well under the 0.15 replication bar; 반대 전환 trailed
   *  hard (R -0.506, rN 7) while 반대 유지 beat 동행. No
   *  CMO-opposition warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  cmoRows: SignalWalkForwardRow[];
  /** Directional proposals split by Relative Vigor Index(10)
   *  sign vs the proposal (smoothed bar body over smoothed bar
   *  range — close-versus-open vigor, neither close-change
   *  momentum nor a close-position gauge): 반대 전환 (sign
   *  just crossed against the call), 반대 유지 (opposing sign
   *  without a fresh cross), 동행 (sign with the call, fresh
   *  agreeing cross included). RVI is neither drawn nor
   *  voting, so body vigor opposing the call was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the TSI / TRIX
   *  / CMO opposition rows. A zero or missing RVI enters no
   *  row. First read (52-symbol universe DB+DC, 21
   *  measurable): pooled opposing R about -0.313 over rN 42
   *  vs 동행 R -0.043 (rN 47), gap about +0.270, clearing
   *  the 0.15 replication bar with sample floors met; the
   *  DD+DE replication (28 measurable) read opposing R about
   *  -0.245 (rN 57) vs 동행 +0.047 (rN 74), gap about
   *  +0.292, clearing the 0.10 bar — so the RVI-opposition
   *  warning was added to the proposal summary (warning
   *  only). */
  rviRows: SignalWalkForwardRow[];
  /** Directional proposals split by DeMarker(14) vs its 0.5
   *  midline (high-expansion vs low-expansion balance —
   *  neither close-change momentum nor bar-body vigor nor
   *  volume): 반대 전환 (0.5 line just crossed against the
   *  call), 반대 유지 (opposing side without a fresh cross),
   *  동행 (side with the call, fresh agreeing cross
   *  included). DeMarker is neither drawn nor voting, so
   *  high/low expansion opposing the call was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the TSI / TRIX / RVI
   *  opposition rows. An exactly-0.5 or missing DeMarker
   *  enters no row. First read (52-symbol universe DF+DG, 26
   *  measurable): pooled opposing R about +0.234 over rN 67
   *  vs 동행 R +0.142 (rN 57) — sample floors met, but the
   *  gap ran opposite the pre-registered direction (about
   *  -0.093; 반대 유지 beat 동행 while 반대 전환 trailed),
   *  well under the 0.15 replication bar. No
   *  DeMarker-opposition warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  demRows: SignalWalkForwardRow[];
  /** Directional proposals split by Elder Ray combined power
   *  sign vs the proposal (bull+bear power against EMA13 —
   *  neither close-change momentum nor bar-body vigor nor
   *  high/low expansion nor volume): 반대 전환 (sign just
   *  crossed against the call), 반대 유지 (opposing sign
   *  without a fresh cross), 동행 (sign with the call, fresh
   *  agreeing cross included). Elder Ray is neither drawn nor
   *  voting, so high/low-versus-consensus opposing the call
   *  was never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the TSI / TRIX / RVI opposition rows. A zero or missing
   *  value enters no row. First read (52-symbol universe
   *  DH+DI, 22 measurable): pooled opposing R about +0.149
   *  over rN 38 vs 동행 R +0.247 (rN 55) — sample floors
   *  met and the gap ran in the pre-registered direction,
   *  but at about 0.098 it fell under the 0.15 replication
   *  bar (반대 전환 trailed hard while 반대 유지 matched
   *  동행). No Elder Ray-opposition warning was added and
   *  the axis is closed; the rows stay as a checkable
   *  record. */
  elderRows: SignalWalkForwardRow[];
  /** Directional proposals split by Schaff Trend Cycle vs
   *  its 50 midline (MACD cycle position, double stochastic
   *  normalization — neither MACD histogram sign nor
   *  close-change momentum nor bar-body vigor nor volume
   *  nor high/low expansion nor high/low-versus-consensus):
   *  반대 전환 (50 line just crossed against the call),
   *  반대 유지 (opposing side without a fresh cross), 동행
   *  (side with the call, fresh agreeing cross included).
   *  STC is neither drawn nor voting, so cycle position
   *  opposing the call was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the TSI / TRIX / RVI opposition rows.
   *  An exactly-50 or missing STC enters no row. First read
   *  (52-symbol universe DJ+DK, 19 measurable): pooled
   *  opposing R about -0.077 over rN 53 vs 동행 R +0.225
   *  (rN 46), gap about +0.302, clearing the 0.15
   *  replication bar with sample floors met; the DL+DM
   *  replication (18 measurable) read opposing R about
   *  -0.029 (rN 54) vs 동행 +0.061 (rN 45), gap about
   *  +0.089 — same direction, but under the fixed 0.10
   *  bar. No STC-opposition warning was added and the axis
   *  is closed; the rows stay as a checkable record. */
  stcRows: SignalWalkForwardRow[];
  /** Directional proposals split by DPO(20) sign vs the
   *  proposal (close vs the SMA20 from 11 bars ago, trend
   *  removed — neither close-change momentum nor bar-body
   *  vigor nor volume nor high/low expansion nor MACD cycle
   *  position): 반대 전환 (sign just crossed against the
   *  call), 반대 유지 (opposing sign without a fresh cross),
   *  동행 (sign with the call, fresh agreeing cross
   *  included). DPO is neither drawn nor voting, so cycle
   *  position opposing the call was never measured
   *  (pre-registered 2026-12-13, DATA-PLAN.md). Screening
   *  read — opposing samples overlap the TSI / TRIX / RVI
   *  opposition rows. A zero or missing value enters no
   *  row. First read (52-symbol universe DN+DO, 22
   *  measurable): pooled opposing R about -0.297 over rN 29
   *  vs 동행 R -0.134 (rN 66), gap about +0.164, clearing
   *  the 0.15 replication bar with sample floors met; the
   *  DP+DQ replication (28 measurable) read opposing R
   *  about -0.207 (rN 47) vs 동행 +0.023 (rN 72), gap
   *  about +0.230, clearing the 0.10 bar — so the
   *  DPO-opposition warning was added to the proposal
   *  summary (warning only). */
  dpoRows: SignalWalkForwardRow[];
  /** Directional proposals split by Supertrend(10,3) side vs
   *  the proposal (close vs the ratcheted ATR volatility band
   *  line — neither close-change momentum nor bar-body vigor
   *  nor volume nor detrended cycle position): 반대 전환
   *  (side just flipped against the call), 반대 유지
   *  (opposing side without a fresh flip), 동행 (side with
   *  the call, fresh agreeing flip included). Supertrend is
   *  neither drawn nor voting, so volatility-band trend
   *  opposing the call was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the TSI / TRIX / RVI / DPO opposition
   *  rows. A zero or missing value enters no row. First read
   *  (52-symbol universe DR+DS, 26 measurable): pooled
   *  opposing R about -0.083 over rN 40 vs 동행 R -0.144
   *  (rN 79) — sample floors met, but the gap ran opposite
   *  the pre-registered direction (about -0.061; a tiny
   *  반대 전환 sample read strongly positive while 반대 유지
   *  trailed 동행), well under the 0.15 replication bar. No
   *  Supertrend-opposition warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  supertrendRows: SignalWalkForwardRow[];
  /** Directional proposals split by SMI(13,25,2) sign vs the
   *  proposal (double-smoothed close distance from the 13-bar
   *  range midpoint — neither close-change momentum nor
   *  bar-body vigor nor volume nor detrended cycle position
   *  nor volatility-band trend): 반대 전환 (sign just crossed
   *  against the call), 반대 유지 (opposing sign without a
   *  fresh cross), 동행 (sign with the call, fresh agreeing
   *  cross included). SMI is neither drawn nor voting, so
   *  range-midpoint momentum opposing the call was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the TSI /
   *  TRIX / RVI / DPO opposition rows. A zero or missing
   *  value enters no row. First read (52-symbol universe
   *  DT+DU, 24 measurable): pooled opposing R about -0.204
   *  over rN 54 vs 동행 R -0.180 (rN 95) — sample floors
   *  met and the gap ran in the pre-registered direction,
   *  but only about +0.024, well under the 0.15 replication
   *  bar. No SMI-opposition warning was added and the axis
   *  is closed; the rows stay as a checkable record. */
  smiRows: SignalWalkForwardRow[];
  /** Directional proposals split by EMV(14) sign vs the
   *  proposal (midpoint travel per unit volume — neither
   *  close-change momentum nor bar-body vigor nor range
   *  position nor detrended cycle position): 반대 전환 (sign
   *  just crossed against the call), 반대 유지 (opposing sign
   *  without a fresh cross), 동행 (sign with the call, fresh
   *  agreeing cross included). EMV is neither drawn nor
   *  voting, so volume-efficiency opposing the call was never
   *  measured (pre-registered 2026-12-13, DATA-PLAN.md).
   *  Screening read — opposing samples overlap the TSI /
   *  TRIX / RVI / DPO opposition rows. A zero or missing
   *  value enters no row (volume-less FX series read 0).
   *  First read (52-symbol universe DV+DW, 23 measurable):
   *  pooled opposing R about +0.097 over rN 30 vs 동행 R
   *  -0.284 (rN 37) — sample floors met, but the gap ran
   *  opposite the pre-registered direction (about -0.381),
   *  well under the 0.15 replication bar. No EMV-opposition
   *  warning was added and the axis is closed; the rows stay
   *  as a checkable record. */
  emvRows: SignalWalkForwardRow[];
  /** Directional proposals split by Klinger Oscillator(34,55)
   *  sign vs the proposal (volume force signed by the
   *  typical-price trend and weighted by accumulated-range
   *  share — neither close-change momentum nor bar-body vigor
   *  nor range position nor detrended cycle position): 반대
   *  전환 (sign just crossed against the call), 반대 유지
   *  (opposing sign without a fresh cross), 동행 (sign with
   *  the call, fresh agreeing cross included). Klinger is
   *  neither drawn nor voting, so volume-force opposing the
   *  call was never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the TSI / TRIX / RVI / DPO opposition rows. A zero or
   *  missing value enters no row (volume-less FX series read
   *  0). First read (52-symbol universe DX+DY, 19
   *  measurable): pooled opposing R about -0.025 over rN 40
   *  vs 동행 R +0.024 (rN 41) — sample floors met and the
   *  gap ran in the pre-registered direction, but only
   *  about +0.049, well under the 0.15 replication bar
   *  (the signed-return and hit gaps were wide; the
   *  target/stop R gap was not). No Klinger-opposition
   *  warning was added and the axis is closed; the rows
   *  stay as a checkable record. */
  klingerRows: SignalWalkForwardRow[];
  /** Directional proposals split by Fisher Transform(10)
   *  sign vs the proposal (midpoint position inside its own
   *  10-bar midpoint range, Gaussian-stretched — neither
   *  close-change momentum nor bar-body vigor nor volume nor
   *  detrended cycle position): 반대 전환 (sign just crossed
   *  against the call), 반대 유지 (opposing sign without a
   *  fresh cross), 동행 (sign with the call, fresh agreeing
   *  cross included). The Fisher Transform is neither drawn
   *  nor voting, so midpoint-range position opposing the
   *  call was never measured (pre-registered 2026-12-13,
   *  DATA-PLAN.md). Screening read — opposing samples overlap
   *  the TSI / TRIX / RVI / DPO opposition rows. A zero or
   *  missing value enters no row. First read (52-symbol
   *  universe DZ+EA, 23 measurable): pooled opposing R about
   *  +0.018 over rN 60 vs 동행 R +0.126 (rN 56) — sample
   *  floors met and the gap ran in the pre-registered
   *  direction, but only about +0.108, under the 0.15
   *  replication bar (the 반대 전환 slice read strongly
   *  positive on 8 samples while 반대 유지 trailed 동행; the
   *  signed-return and hit gaps ran the other way). No
   *  Fisher-opposition warning was added and the axis is
   *  closed; the rows stay as a checkable record. */
  fisherRows: SignalWalkForwardRow[];
  /** Directional proposals split by WaveTrend WT1(10,21)
   *  sign vs the proposal (typical-price deviation from its
   *  EMA10, normalized by mean absolute deviation and
   *  EMA21-smoothed — neither close-change momentum nor
   *  bar-body vigor nor volume nor detrended cycle
   *  position): 반대 전환 (sign just crossed against the
   *  call), 반대 유지 (opposing sign without a fresh
   *  cross), 동행 (sign with the call, fresh agreeing
   *  cross included). WaveTrend is neither drawn nor
   *  voting, so normalized typical-price deviation opposing
   *  the call was never measured (pre-registered
   *  2026-12-13, DATA-PLAN.md). Screening read — opposing
   *  samples overlap the TSI / TRIX / RVI / DPO opposition
   *  rows. A zero or missing value enters no row. First
   *  read (52-symbol universe EB+EC, 18 measurable):
   *  pooled opposing R about -0.060 over rN 30 vs 동행 R
   *  +0.198 (rN 49) — sample floors met and the gap
   *  (about +0.258) cleared the 0.15 replication bar, so
   *  the pre-registered ED+EE replication ran (18
   *  measurable): opposing R about -0.044 over rN 34 vs
   *  동행 R -0.010 (rN 57), gap only about +0.034, under
   *  the 0.10 replication bar (the opposing slice was
   *  better in raw signed return and hit rate; the
   *  target/stop R gap was not). No WaveTrend-opposition
   *  warning was added and the axis is closed; the rows
   *  stay as a checkable record. */
  wavetrendRows: SignalWalkForwardRow[];
  repaint: RepaintStats;
  altConfidence: AltConfidenceStats;
}

const signalRows = (labels: string[]): SignalWalkForwardRow[] =>
  labels.map((label) => ({
    label,
    n: 0,
    sumFwd: 0,
    sumFwdSq: 0,
    hits: 0,
    barrierResolved: 0,
    barrierTargetFirst: 0,
    barrierExpected: 0,
    barrierVariance: 0,
    rN: 0,
    sumR: 0,
  }));

export function walkForwardSignal(
  dailyBars: Bar[],
  weeklyBars: Bar[],
  monthlyBars: Bar[],
  sensitivity: Sensitivity,
): SignalWalkForwardResult | null {
  const daily = cleanBarsForAnalysis(dailyBars);
  const weekly = cleanBarsForAnalysis(weeklyBars);
  const monthly = cleanBarsForAnalysis(monthlyBars);
  const horizon = 20;
  const barrierHorizon = 60;
  if (daily.length < 250 + barrierHorizon + 20 || weekly.length < 220 || monthly.length < 24) {
    return null;
  }
  // Daily slice end (exclusive) for a weekly cutoff: daily bars
  // strictly before the next weekly bar starts — the same boundary
  // referenceCountAt uses for fine replay, so nothing after the
  // cutoff week leaks into indicators or the count.
  const dailyEndAt = (cutoff: number): number => {
    const cutoffT = weekly[cutoff]?.t ?? 0;
    const nextT = weekly[cutoff + 1]?.t ?? cutoffT + 7 * 86_400;
    let lo = 0;
    let hi = daily.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((daily[mid]?.t ?? 0) < nextT) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const lastCutoff = weekly.length - 1 - 13;
  let firstCutoff = -1;
  for (let c = 200; c <= lastCutoff; c++) {
    if (dailyEndAt(c) >= 250) {
      firstCutoff = c;
      break;
    }
  }
  if (firstCutoff < 0 || lastCutoff - firstCutoff < 12) return null;
  const step = Math.max(4, Math.floor((lastCutoff - firstCutoff) / 24));

  const verdictRows = signalRows(["강한 매수", "매수", "관망", "매도", "강한 매도"]);
  const gateRows = signalRows([
    "방향 제안",
    "파동 게이트 강등",
    "손익비 게이트 강등",
    "순수 관망",
  ]);
  // Finer buckets (pre-registered 2026-12-13): the ±45 strong
  // thresholds fired 0/570 and 0/580 on two fresh universes and
  // the ±36 candidate drew only 4 samples, so the buckets are
  // re-cut at ±18/24/30/36/45 to measure the ±30 candidate
  // before any threshold move. Boundary values belong to the
  // stronger bucket, as before.
  const scoreRows = signalRows([
    "점수 -45 이하",
    "점수 -45~-36",
    "점수 -36~-30",
    "점수 -30~-24",
    "점수 -24~-18",
    "점수 -18~18",
    "점수 18~24",
    "점수 24~30",
    "점수 30~36",
    "점수 36~45",
    "점수 45 이상",
  ]);
  const confirmRows = signalRows([
    "매수 · 파동 확인 약함",
    "매수 · 파동 확인 강함",
    "매도 · 파동 확인 약함",
    "매도 · 파동 확인 강함",
  ]);
  const planRows = signalRows([
    "목표 승격 적용",
    "목표 승격 미적용",
    "손절 캡 적용",
    "손절 캡 미적용",
  ]);
  const sourceRows = signalRows([
    "목표 파동",
    "목표 스윙",
    "손절 무효화선",
    "손절 스윙",
    "손절 변동성 캡",
  ]);
  const rrRows = signalRows([
    "손익비 0.7 미만",
    "손익비 0.7~1.5",
    "손익비 1.5 이상",
  ]);
  const pairedRows = signalRows([
    "목표 파동 (쌍대)",
    "목표 스윙 (쌍대)",
    "손절 무효화선 (쌍대)",
    "손절 스윙 (쌍대)",
    "손절 무효화선 (쌍대·캡 후)",
    "손절 스윙 (쌍대·캡 후)",
  ]);
  const entryRows = signalRows(["즉시 진입 (쌍대)", "눌림 진입 (쌍대)"]);
  const gradeRows = signalRows([
    "세분 검증",
    "세분 부분 검증",
    "세분 미검증",
    "세분 확인 불가",
    "카운트 없음",
  ]);
  const nestedRows = signalRows([
    "상위 일치",
    "상위 구간 중첩",
    "상위와 충돌·별도",
    "상위 완료 후 새 구조",
    "상위 카운트 없음",
  ]);
  const exitRows = signalRows([
    "고정 손절 (쌍대)",
    "본전 손절 1R (쌍대)",
    "본전 손절 목표 절반 (쌍대·관찰)",
  ]);
  const meanrevRows = signalRows([
    "평균회귀 반대 강함",
    "평균회귀 중립·약함",
    "평균회귀 동행 강함",
  ]);
  const partialRows = signalRows([
    "1차 전량 청산 (쌍대)",
    "절반 분할·본전 이동 (쌍대)",
    "절반 분할·손절 유지 (쌍대·관찰)",
  ]);
  const timeRows = signalRows([
    "20봉 시간 청산 (쌍대)",
    "60봉 보유 (쌍대)",
    "40봉 시간 청산 (쌍대·관찰)",
  ]);
  const phaseRows = signalRows([
    "추진 진행 (1·3파)",
    "눌림·조정 마무리 (2·4·C·D·E·Z파)",
    "말단·조정 시작 (5·A·B·W·X·Y파)",
    "조정 세분",
    "카운트 없음",
  ]);
  const gateSplitRows = signalRows(["파동 반대 강등", "파동 침묵 강등"]);
  const agreeRows = signalRows([
    "그룹 일치 1개 이하",
    "그룹 일치 2개",
    "그룹 일치 3개 이상",
  ]);
  const trendRows = signalRows([
    "추세 반대 강함",
    "추세 중립·약함",
    "추세 동행 강함",
  ]);
  const marginRows = signalRows([
    "점수 18~24 제안",
    "점수 24~30 제안",
    "점수 30 이상 제안",
  ]);
  const stopDistRows = signalRows([
    "손절 1×ATR 미만",
    "손절 1~2×ATR",
    "손절 2×ATR 이상",
  ]);
  const targetDistRows = signalRows([
    "목표 2×ATR 미만",
    "목표 2~4×ATR",
    "목표 4×ATR 이상",
  ]);
  const chaseRows = signalRows([
    "추격 구간 (위치 0.8 이상)",
    "중간 구간 (위치 0.5~0.8)",
    "역행 구간 (위치 0.5 미만)",
  ]);
  const volRows = signalRows([
    "고변동 (비율 1.3 이상)",
    "준고변동 (비율 1.2~1.3)",
    "보통 변동 (비율 0.77~1.2)",
    "저변동 (비율 0.77 미만)",
  ]);
  const volSurgeRows = signalRows([
    "거래량 급증 (비율 1.4 이상)",
    "거래량 준급증 (비율 1.2~1.4)",
    "거래량 보통 (비율 0.71~1.2)",
    "거래량 위축 (비율 0.71 미만)",
  ]);
  const pivotAgeRows = signalRows([
    "오래된 카운트 (피벗 26주 이상 전)",
    "피벗 13~26주 전",
    "피벗 5~13주 전",
    "신선한 카운트 (피벗 5주 미만 전)",
  ]);
  const altRows = signalRows([
    "반대 대안 근접 (순위값 6점 이내)",
    "반대 대안 격차 큼",
    "반대 대안 없음",
    "카운트 없음",
  ]);
  const trailingRows = signalRows([
    "고정 손절 (쌍대·트레일링 대조)",
    "트레일링 손절 1R (쌍대)",
    "트레일링 손절 2R (쌍대·관찰)",
  ]);
  const fixedTargetRows = signalRows([
    "선택 목표 (쌍대·고정배수 대조)",
    "고정 1.5R 목표 (쌍대)",
    "고정 2R 목표 (쌍대·관찰)",
  ]);
  const stopWidthRows = signalRows([
    "현행 손절 폭 (쌍대·폭 대조)",
    "손절 폭 1.5배 (쌍대)",
    "손절 폭 0.75배 (쌍대·관찰)",
  ]);
  const stretchRows = signalRows([
    "단기 연장 (5일 이동 2×ATR 이상)",
    "단기 보통 (5일 이동 0~2×ATR)",
    "단기 역행 (5일 이동 반대 방향)",
  ]);
  const climaxRows = signalRows([
    "클라이맥스 봉 (마지막 봉 진폭 2×ATR 이상)",
    "보통 진폭 (마지막 봉 진폭 1~2×ATR)",
    "잔잔한 봉 (마지막 봉 진폭 1×ATR 미만)",
  ]);
  const streakRows = signalRows([
    "연속 4봉 이상 (제안 방향 종가 연속)",
    "연속 2~3봉",
    "연속 1봉 이하",
  ]);
  const closeRows = signalRows([
    "거부 마감 (종가 위치 1/3 이하)",
    "중간 마감 (종가 위치 1/3~2/3)",
    "강세 마감 (종가 위치 2/3 이상)",
  ]);
  const gapRows = signalRows([
    "방향 갭 (시가 점프 0.5×ATR 이상)",
    "작은 갭 (시가 점프 0~0.5×ATR)",
    "반대 갭 (시가 점프 반대 방향)",
  ]);
  const maDistRows = signalRows([
    "이격 큼 (20일선에서 1.5×ATR 이상)",
    "보통 이격 (20일선에서 0~1.5×ATR)",
    "역이격 (20일선 반대편)",
  ]);
  const maSlopeRows = signalRows([
    "역기울기 (20일선 기울기 제안 반대)",
    "완만 (20일선 기울기 0~0.1×ATR/일)",
    "가파름 (20일선 기울기 0.1×ATR/일 이상)",
  ]);
  const rsiRows = signalRows([
    "과열 (방향 RSI 70 이상)",
    "과열 접근 (방향 RSI 58~70)",
    "보통 (방향 RSI 58 미만)",
  ]);
  const vwapDistRows = signalRows([
    "이격 큼 (앵커 VWAP에서 2×ATR 이상)",
    "보통 이격 (앵커 VWAP에서 0~2×ATR)",
    "역이격 (앵커 VWAP 반대편)",
  ]);
  const macdRows = signalRows([
    "반대 전환 (MACD 히스토그램 반대 크로스)",
    "반대 유지 (MACD 히스토그램 반대 부호)",
    "동행 (MACD 히스토그램 제안 방향)",
  ]);
  const vwmaSlopeRows = signalRows([
    "반대 전환 (VWMA100 기울기 반대 전환)",
    "반대 유지 (VWMA100 기울기 반대 부호)",
    "동행 (VWMA100 기울기 제안 방향)",
  ]);
  const maCrossRows = signalRows([
    "반대 전환 (20일선·60일선 반대 크로스)",
    "반대 유지 (이동평균 배열 제안 반대)",
    "동행 (이동평균 배열 제안 방향)",
  ]);
  const breakoutRows = signalRows([
    "돌파 (종가가 직전 20봉 경계 밖)",
    "경계 근접 (경계 안쪽 0.5×ATR 이내)",
    "내부 (경계 안쪽 0.5×ATR 초과)",
  ]);
  const zRows = signalRows([
    "과열 2단계 (방향 VWMA100 z 2 이상)",
    "과열 1단계 (방향 VWMA100 z 1~2)",
    "보통·역방향 (방향 VWMA100 z 1 미만)",
  ]);
  const vwmaSideRows = signalRows([
    "반대 전환 (종가가 VWMA100 반대편으로 전환)",
    "반대 유지 (종가가 VWMA100 제안 반대편)",
    "동행 (종가가 VWMA100 제안 방향 쪽)",
  ]);
  const invRows = signalRows([
    "반대 요인 (무효화선·형태 확정선 근접/이탈 요인이 제안 반대)",
    "동행 요인 (무효화선·형태 확정선 근접/이탈 요인이 제안 방향)",
    "요인 없음 (무효화선·형태 확정선 근접/이탈 요인 없음)",
  ]);
  const volFactorRows = signalRows([
    "반대 요인 (거래량 급증 봉이 제안 반대 방향)",
    "동행 요인 (거래량 급증 봉이 제안 방향)",
    "요인 없음 (거래량 급증 요인 없음)",
  ]);
  const ma200Rows = signalRows([
    "반대 전환 (종가가 200일선 반대편으로 전환)",
    "반대 유지 (종가가 200일선 제안 반대편)",
    "동행 (종가가 200일선 제안 방향 쪽)",
  ]);
  const stochRows = signalRows([
    "과열 (방향 스토캐스틱 %K 80 이상)",
    "과열 접근 (방향 스토캐스틱 %K 65~80)",
    "보통 (방향 스토캐스틱 %K 65 미만)",
  ]);
  const adxRows = signalRows([
    "약한 추세 (ADX 20 미만)",
    "전환 구간 (ADX 20~25)",
    "강한 추세 (ADX 25 이상)",
  ]);
  const bbRows = signalRows([
    "밴드 밖 과열 (방향 볼린저 %B 1.0 이상)",
    "과열 접근 (방향 볼린저 %B 0.8~1.0)",
    "보통 (방향 볼린저 %B 0.8 미만)",
  ]);
  const cciRows = signalRows([
    "과열 (방향 CCI 100 이상)",
    "과열 접근 (방향 CCI 60~100)",
    "보통 (방향 CCI 60 미만)",
  ]);
  const sarRows = signalRows([
    "반대 전환 (종가가 SAR 반대편으로 전환)",
    "반대 유지 (종가가 SAR 제안 반대편)",
    "동행 (종가가 SAR 제안 방향 쪽)",
  ]);
  const ichiRows = signalRows([
    "반대편 (종가가 구름대 제안 반대편)",
    "구름 안 (종가가 구름대 안)",
    "동행편 (종가가 구름대 제안 방향 쪽)",
  ]);
  const dmiRows = signalRows([
    "반대 전환 (+DI·-DI 반대 크로스)",
    "반대 유지 (DI 배열 제안 반대)",
    "동행 (DI 배열 제안 방향)",
  ]);
  const mfiRows = signalRows([
    "과열 (방향 MFI 80 이상)",
    "과열 접근 (방향 MFI 65~80)",
    "보통 (방향 MFI 65 미만)",
  ]);
  const aroonRows = signalRows([
    "반대 전환 (아룬 배열 반대 크로스)",
    "반대 유지 (아룬 배열 제안 반대)",
    "동행 (아룬 배열 제안 방향)",
  ]);
  const cmfRows = signalRows([
    "반대 전환 (CMF 부호 반대 크로스)",
    "반대 유지 (CMF 부호 제안 반대)",
    "동행 (CMF 부호 제안 방향)",
  ]);
  const forceRows = signalRows([
    "반대 전환 (포스 인덱스 부호 반대 크로스)",
    "반대 유지 (포스 인덱스 부호 제안 반대)",
    "동행 (포스 인덱스 부호 제안 방향)",
  ]);
  const tsiRows = signalRows([
    "반대 전환 (TSI 부호 반대 크로스)",
    "반대 유지 (TSI 부호 제안 반대)",
    "동행 (TSI 부호 제안 방향)",
  ]);
  const chaikinRows = signalRows([
    "반대 전환 (차이킨 오실레이터 부호 반대 크로스)",
    "반대 유지 (차이킨 오실레이터 부호 제안 반대)",
    "동행 (차이킨 오실레이터 부호 제안 방향)",
  ]);
  const aoRows = signalRows([
    "반대 전환 (어썸 오실레이터 부호 반대 크로스)",
    "반대 유지 (어썸 오실레이터 부호 제안 반대)",
    "동행 (어썸 오실레이터 부호 제안 방향)",
  ]);
  const vortexRows = signalRows([
    "반대 전환 (볼텍스 배열 반대 크로스)",
    "반대 유지 (볼텍스 배열 제안 반대)",
    "동행 (볼텍스 배열 제안 방향)",
  ]);
  const obvRows = signalRows([
    "반대 전환 (OBV 배열 반대 크로스)",
    "반대 유지 (OBV 배열 제안 반대)",
    "동행 (OBV 배열 제안 방향)",
  ]);
  const trixRows = signalRows([
    "반대 전환 (TRIX 부호 반대 크로스)",
    "반대 유지 (TRIX 부호 제안 반대)",
    "동행 (TRIX 부호 제안 방향)",
  ]);
  const uoRows = signalRows([
    "반대 전환 (얼티밋 오실레이터 50선 반대 크로스)",
    "반대 유지 (얼티밋 오실레이터 50선 제안 반대)",
    "동행 (얼티밋 오실레이터 50선 제안 방향)",
  ]);
  const kstRows = signalRows([
    "반대 전환 (KST 부호 반대 크로스)",
    "반대 유지 (KST 부호 제안 반대)",
    "동행 (KST 부호 제안 방향)",
  ]);
  const cmoRows = signalRows([
    "반대 전환 (CMO 부호 반대 크로스)",
    "반대 유지 (CMO 부호 제안 반대)",
    "동행 (CMO 부호 제안 방향)",
  ]);
  const rviRows = signalRows([
    "반대 전환 (RVI 부호 반대 크로스)",
    "반대 유지 (RVI 부호 제안 반대)",
    "동행 (RVI 부호 제안 방향)",
  ]);
  const demRows = signalRows([
    "반대 전환 (DeMarker 0.5선 반대 크로스)",
    "반대 유지 (DeMarker 0.5선 제안 반대)",
    "동행 (DeMarker 0.5선 제안 방향)",
  ]);
  const elderRows = signalRows([
    "반대 전환 (Elder Ray 부호 반대 크로스)",
    "반대 유지 (Elder Ray 부호 제안 반대)",
    "동행 (Elder Ray 부호 제안 방향)",
  ]);
  const stcRows = signalRows([
    "반대 전환 (STC 50선 반대 크로스)",
    "반대 유지 (STC 50선 제안 반대)",
    "동행 (STC 50선 제안 방향)",
  ]);
  const dpoRows = signalRows([
    "반대 전환 (DPO 부호 반대 크로스)",
    "반대 유지 (DPO 부호 제안 반대)",
    "동행 (DPO 부호 제안 방향)",
  ]);
  const supertrendRows = signalRows([
    "반대 전환 (슈퍼트렌드 방향 반대 뒤집힘)",
    "반대 유지 (슈퍼트렌드 방향 제안 반대)",
    "동행 (슈퍼트렌드 방향 제안 방향)",
  ]);
  const smiRows = signalRows([
    "반대 전환 (SMI 부호 반대 크로스)",
    "반대 유지 (SMI 부호 제안 반대)",
    "동행 (SMI 부호 제안 방향)",
  ]);
  const emvRows = signalRows([
    "반대 전환 (EMV 부호 반대 크로스)",
    "반대 유지 (EMV 부호 제안 반대)",
    "동행 (EMV 부호 제안 방향)",
  ]);
  const klingerRows = signalRows([
    "반대 전환 (클링거 부호 반대 크로스)",
    "반대 유지 (클링거 부호 제안 반대)",
    "동행 (클링거 부호 제안 방향)",
  ]);
  const fisherRows = signalRows([
    "반대 전환 (피셔 변환 부호 반대 크로스)",
    "반대 유지 (피셔 변환 부호 제안 반대)",
    "동행 (피셔 변환 부호 제안 방향)",
  ]);
  const wavetrendRows = signalRows([
    "반대 전환 (웨이브트렌드 부호 반대 크로스)",
    "반대 유지 (웨이브트렌드 부호 제안 반대)",
    "동행 (웨이브트렌드 부호 제안 방향)",
  ]);
  let sampled = 0;
  let evaluated = 0;
  let sumFwdAll = 0;
  // Repaint transitions (pre-registered 2026-12-13): el(c) vs
  // el(c+4 weekly bars), classified in the loop below.
  const repaint: RepaintStats = {
    transitions: 0,
    same: 0,
    advanced: 0,
    originChanged: 0,
    directionFlipped: 0,
    vanished: 0,
    appeared: 0,
    biasFlips: 0,
    signedFwdSum: 0,
    signedFwdN: 0,
    groups: [
      "형성 중 피벗",
      "확정 피벗",
      "대안 격차 <6",
      "대안 격차 6~15",
      "대안 격차 >15",
      "대안 없음",
      "세분 검증",
      "세분 부분 검증",
      "세분 미검증",
      "세분 확인 불가",
      "중첩",
      "상위 일치",
      "상위와 충돌·별도",
      "상위 완료 후 새 구조",
      "상위 정보 없음",
    ].map((label) => ({ label, n: 0, repaint: 0 })),
  };
  const repaintGroup = (label: string, isRepaint: boolean) => {
    const g = repaint.groups.find((x) => x.label === label);
    if (!g) return;
    g.n++;
    if (isRepaint) g.repaint++;
  };
  // Near-opposing-alternate confidence A/B (pre-registered
  // 2026-12-14): filled in the repaint block below, where the
  // bias, the 4-week signed return, and the transition class
  // are already computed for the same cutoff.
  const altConfidence: AltConfidenceStats = {
    base: 0,
    baseHits: 0,
    baseSignedSum: 0,
    baseRepaint: 0,
    claimed: 0,
    claimedHits: 0,
    claimedSignedSum: 0,
    claimedRepaint: 0,
    near: 0,
    nearHits: 0,
    nearSignedSum: 0,
    nearRepaint: 0,
  };

  // Target-vs-stop first touch + R expectancy for one sample in
  // its (original) direction, scored against the finite-horizon
  // baseline like the count checks. Applied to verdict rows and
  // gate rows alike (pre-registered 2026-12-13): the RR gate's
  // premise is payoff, not direction, so blocked samples must be
  // measured in R, not only in forward return. Ambiguous bars
  // (both lines touched, order unknown) enter neither count.
  const scoreBarrier = (
    row: SignalWalkForwardRow,
    dir: 1 | -1,
    targetPrice: number | null,
    stopPrice: number | null,
    close: number,
    dIdx: number,
  ) => {
    if (
      targetPrice == null ||
      stopPrice == null ||
      (targetPrice - close) * dir <= 0 ||
      (stopPrice - close) * dir >= 0
    ) {
      return;
    }
    const outcome = firstTouchOutcome(
      daily,
      dIdx,
      barrierHorizon,
      targetPrice,
      dir,
      stopPrice,
      dir === 1 ? -1 : 1,
    );
    if (outcome === "ambiguous") return;
    const risk = Math.abs(close - stopPrice);
    const reward = Math.abs(targetPrice - close);
    const horizonClose = daily[dIdx + barrierHorizon]?.c ?? close;
    row.rN++;
    row.sumR +=
      outcome === "target"
        ? reward / risk
        : outcome === "invalidation"
          ? -1
          : (dir * (horizonClose - close)) / risk;
    if (outcome === "target" || outcome === "invalidation") {
      const dT = Math.abs(lp(targetPrice) - lp(close));
      const dI = Math.abs(lp(stopPrice) - lp(close));
      const sigma = trailingVolatility(daily, dIdx);
      const p =
        sigma > 0
          ? finiteHorizonBarrierProbabilities(dT, dI, sigma, barrierHorizon)
          : null;
      const condP = p && p.resolved > 0 ? p.target / p.resolved : dI / (dT + dI);
      row.barrierResolved++;
      if (outcome === "target") row.barrierTargetFirst++;
      row.barrierExpected += condP;
      row.barrierVariance += condP * (1 - condP);
    }
  };

  for (let cutoff = firstCutoff; cutoff <= lastCutoff; cutoff += step) {
    sampled++;
    const dEnd = dailyEndAt(cutoff); // exclusive
    const dIdx = dEnd - 1;
    if (dIdx < 249 || dIdx + barrierHorizon >= daily.length) continue;
    const { el } = referenceCountAt(weekly, monthly, daily, cutoff, sensitivity);
    const slice = daily.slice(0, dEnd);
    const close = slice[slice.length - 1]?.c ?? 0;
    const fwdClose = daily[dIdx + horizon]?.c ?? 0;
    if (close <= 0 || fwdClose <= 0) continue;
    // Anchored VWAP exactly as the panel builds it: wave origin,
    // capped to the last 250 bars (App anchorIdxFor).
    const floor = Math.max(0, slice.length - 250);
    let wanted = floor;
    if (el && slice.length > 1) {
      const originT = el.points[0]?.t ?? 0;
      const first = slice[0];
      const last = slice[slice.length - 1];
      if (first && last) {
        const interval = Math.max(60, (last.t - first.t) / (slice.length - 1));
        wanted =
          originT <= first.t
            ? Math.round((originT - first.t) / interval)
            : slice.findIndex((b) => b.t >= originT);
        if (wanted < 0) wanted = slice.length - 1;
      }
    }
    const anchorIdx = Math.max(floor, Math.min(wanted, slice.length - 1));
    const levels = swingLevels(slice, sensitivity);
    const vwapSeries = anchoredVwap(slice, anchorIdx);
    const signal = tradeSignal({
      bars: slice,
      band: vwmaBand(slice, 100),
      vwap: vwapSeries,
      rsiSeries: rsi(slice, 14),
      macdHist: macd(slice, 12, 26, 9).hist,
      ma20: sma(slice, 20),
      ma60: sma(slice, 60),
      elliott: el,
      support: levels.support,
      resistance: levels.resistance,
      vwapLabel: anchorIdx <= floor && el ? "앵커 VWAP(250봉)" : "앵커 VWAP",
      vwmaLabel: "VWMA100",
      tsi: trueStrengthIndex(slice, 25, 13)[slice.length - 1] ?? null,
      trix: trix(slice, 15)[slice.length - 1] ?? null,
      rvi: relativeVigorIndex(slice, 10)[slice.length - 1] ?? null,
      dpo: detrendedPriceOscillator(slice, 20)[slice.length - 1] ?? null,
    });
    evaluated++;
    // Repaint transition: rebuild the 기준 카운트 4 weekly bars
    // later and classify what changed. Origin identity is the
    // origin pivot timestamp (countStructureKey's origin leg);
    // a label move with the same origin+direction is progression,
    // not repaint.
    {
      const el4 = referenceCountAt(
        weekly,
        monthly,
        daily,
        cutoff + 4,
        sensitivity,
      ).el;
      repaint.transitions++;
      if (!el && el4) repaint.appeared++;
      else if (el && !el4) repaint.vanished++;
      else if (el && el4) {
        const originSame =
          (el.points[0]?.t ?? 0) === (el4.points[0]?.t ?? 0);
        const dirSame = el.direction === el4.direction;
        const lastSame =
          (el.points[el.points.length - 1]?.label ?? "") ===
          (el4.points[el4.points.length - 1]?.label ?? "");
        const isRepaint = !originSame || !dirSame;
        if (!dirSame) repaint.directionFlipped++;
        else if (!originSame) repaint.originChanged++;
        else if (lastSame) repaint.same++;
        else repaint.advanced++;
        const bias = wavePhase(el).bias;
        const bias4 = wavePhase(el4).bias;
        if (bias !== 0 && bias4 === -bias) repaint.biasFlips++;
        const wClose = weekly[cutoff]?.c ?? 0;
        const wClose4 = weekly[cutoff + 4]?.c ?? 0;
        if (bias !== 0 && wClose > 0 && wClose4 > 0) {
          const signed = bias * Math.log(wClose4 / wClose);
          repaint.signedFwdSum += signed;
          repaint.signedFwdN++;
          // A claims every base transition; B suspends the
          // claim when an opposing alternate's rule fit is
          // within 6 of the primary's (nearOpposingAlternate).
          altConfidence.base++;
          if (signed > 0) altConfidence.baseHits++;
          altConfidence.baseSignedSum += signed;
          if (isRepaint) altConfidence.baseRepaint++;
          if (nearOpposingAlternate(el)) {
            altConfidence.near++;
            if (signed > 0) altConfidence.nearHits++;
            altConfidence.nearSignedSum += signed;
            if (isRepaint) altConfidence.nearRepaint++;
          } else {
            altConfidence.claimed++;
            if (signed > 0) altConfidence.claimedHits++;
            altConfidence.claimedSignedSum += signed;
            if (isRepaint) altConfidence.claimedRepaint++;
          }
        }
        repaintGroup(el.provisionalLast ? "형성 중 피벗" : "확정 피벗", isRepaint);
        const alt = el.alternates[0];
        const margin = alt ? el.scoreParts.total - alt.total : null;
        repaintGroup(
          margin == null
            ? "대안 없음"
            : margin < 6
              ? "대안 격차 <6"
              : margin <= 15
                ? "대안 격차 6~15"
                : "대안 격차 >15",
          isRepaint,
        );
        repaintGroup(
          el.subdivisionGrade === "verified"
            ? "세분 검증"
            : el.subdivisionGrade === "partial"
              ? "세분 부분 검증"
              : el.subdivisionGrade === "unverified"
                ? "세분 미검증"
                : "세분 확인 불가",
          isRepaint,
        );
        repaintGroup(
          el.nested?.state === "nested"
            ? "중첩"
            : el.nested?.state === "agreeing"
              ? "상위 일치"
              : el.nested?.state === "standalone"
                ? "상위와 충돌·별도"
                : el.nested?.state === "parent-complete"
                  ? "상위 완료 후 새 구조"
                  : "상위 정보 없음",
          isRepaint,
        );
      }
    }
    const fwd = Math.log(fwdClose / close);
    sumFwdAll += fwd;
    const verdictIdx = verdictRows.findIndex((r) => r.label === signal.verdict);
    const dir =
      signal.verdict === "강한 매수" || signal.verdict === "매수"
        ? 1
        : signal.verdict === "매도" || signal.verdict === "강한 매도"
          ? -1
          : 0;
    const vRow = verdictRows[verdictIdx];
    if (vRow) {
      vRow.n++;
      vRow.sumFwd += fwd;
      vRow.sumFwdSq += fwd * fwd;
      if (dir !== 0 && fwd * dir > 0) vRow.hits++;
      if (dir !== 0) {
        scoreBarrier(
          vRow,
          dir,
          signal.target?.price ?? null,
          signal.stop?.price ?? null,
          close,
          dIdx,
        );
      }
    }
    // Gate classification, recomputed from the same quantities
    // tradeSignal gates on (score, wave factor weight, verdict).
    const waveWeight =
      signal.factors.find((f) => f.label === "엘리엇 파동")?.weight ?? 0;
    const scoreDir = signal.score >= 18 ? 1 : signal.score <= -18 ? -1 : 0;
    const waveGated =
      signal.verdict === "관망" &&
      ((signal.score >= 18 && waveWeight <= 0) ||
        (signal.score <= -18 && waveWeight >= 0));
    const rrGated =
      signal.verdict === "관망" && !waveGated && scoreDir !== 0;
    const gateIdx = dir !== 0 ? 0 : waveGated ? 1 : rrGated ? 2 : 3;
    const gRow = gateRows[gateIdx];
    if (gRow) {
      const signed = gateIdx === 3 ? fwd : fwd * (dir !== 0 ? dir : scoreDir);
      gRow.n++;
      gRow.sumFwd += signed;
      gRow.sumFwdSq += signed * signed;
      if (gateIdx !== 3 && signed > 0) gRow.hits++;
      // Blocked samples keep the target/stop tradeSignal computed
      // before downgrading, so their barrier/R read is the trade
      // the gate refused.
      const gateDir = dir !== 0 ? dir : scoreDir;
      if (gateDir !== 0) {
        scoreBarrier(
          gRow,
          gateDir,
          signal.target?.price ?? null,
          signal.stop?.price ?? null,
          close,
          dIdx,
        );
      }
    }
    // Gate-reason split (pre-registered 2026-12-13): 반대
    // (weight strictly against the score) vs 침묵 (weight 0).
    if (waveGated && scoreDir !== 0) {
      const splitRow = gateSplitRows[waveWeight === 0 ? 1 : 0];
      if (splitRow) {
        const signed = fwd * scoreDir;
        splitRow.n++;
        splitRow.sumFwd += signed;
        splitRow.sumFwdSq += signed * signed;
        if (signed > 0) splitRow.hits++;
        scoreBarrier(
          splitRow,
          scoreDir,
          signal.target?.price ?? null,
          signal.stop?.price ?? null,
          close,
          dIdx,
        );
      }
    }
    if (dir !== 0) {
      for (const pIdx of [
        signal.targetPromoted ? 0 : 1,
        signal.stopCapped ? 2 : 3,
      ]) {
        const pRow = planRows[pIdx];
        if (!pRow) continue;
        const signed = fwd * dir;
        pRow.n++;
        pRow.sumFwd += signed;
        pRow.sumFwdSq += signed * signed;
        if (signed > 0) pRow.hits++;
        scoreBarrier(
          pRow,
          dir,
          signal.target?.price ?? null,
          signal.stop?.price ?? null,
          close,
          dIdx,
        );
      }
      const cIdx = (dir === 1 ? 0 : 2) + (Math.abs(waveWeight) >= 5 ? 1 : 0);
      const cRow = confirmRows[cIdx];
      if (cRow) {
        const signed = fwd * dir;
        cRow.n++;
        cRow.sumFwd += signed;
        cRow.sumFwdSq += signed * signed;
        if (signed > 0) cRow.hits++;
        scoreBarrier(
          cRow,
          dir,
          signal.target?.price ?? null,
          signal.stop?.price ?? null,
          close,
          dIdx,
        );
      }
      const recordSigned = (
        row: SignalWalkForwardRow | undefined,
        targetPrice: number | null = signal.target?.price ?? null,
        stopPrice: number | null = signal.stop?.price ?? null,
      ) => {
        if (!row) return;
        const signed = fwd * dir;
        row.n++;
        row.sumFwd += signed;
        row.sumFwdSq += signed * signed;
        if (signed > 0) row.hits++;
        scoreBarrier(row, dir, targetPrice, stopPrice, close, dIdx);
      };
      // Target/stop source split (pre-registered 2026-12-13).
      // A proposal can lack a target or a stop; each half of the
      // split only counts samples that have that leg.
      if (signal.targetSource) {
        recordSigned(sourceRows[signal.targetSource === "wave" ? 0 : 1]);
      }
      if (signal.stopSource) {
        recordSigned(
          sourceRows[
            signal.stopSource === "wave" ? 2 : signal.stopSource === "swing" ? 3 : 4
          ],
        );
      }
      if (signal.riskReward != null) {
        recordSigned(
          rrRows[signal.riskReward < 0.7 ? 0 : signal.riskReward < 1.5 ? 1 : 2],
        );
      }
      // Grade / nested-state split (pre-registered 2026-12-13):
      // the count the proposal actually leaned on, graded the way
      // the panel grades it.
      recordSigned(
        gradeRows[
          !el
            ? 4
            : el.subdivisionGrade === "verified"
              ? 0
              : el.subdivisionGrade === "partial"
                ? 1
                : el.subdivisionGrade === "unverified"
                  ? 2
                  : 3
        ],
      );
      recordSigned(
        nestedRows[
          el?.nested?.state === "agreeing"
            ? 0
            : el?.nested?.state === "nested"
              ? 1
              : el?.nested?.state === "standalone"
                ? 2
                : el?.nested?.state === "parent-complete"
                  ? 3
                  : 4
        ],
      );
      // Mean-reversion opposition split (pre-registered
      // 2026-12-13): post-cap meanrev group weight sum, signed
      // toward the proposal direction.
      const meanrevSigned =
        signal.factors
          .filter((f) => f.group === "meanrev")
          .reduce((acc, f) => acc + f.weight, 0) * dir;
      recordSigned(
        meanrevRows[meanrevSigned <= -8 ? 0 : meanrevSigned >= 8 ? 2 : 1],
      );
      // Group-agreement split (pre-registered 2026-12-13): how
      // many of the four factor groups' post-cap weight sums,
      // signed toward the proposal, are positive. A zero-sum
      // group (no signal) does not count as agreeing.
      const agreeCount = ["trend", "meanrev", "wave", "volume"].filter(
        (g) =>
          signal.factors
            .filter((f) => (f.group ?? "wave") === g)
            .reduce((acc, f) => acc + f.weight, 0) *
            dir >
          0,
      ).length;
      recordSigned(agreeRows[agreeCount <= 1 ? 0 : agreeCount === 2 ? 1 : 2]);
      // Trend-opposition split (pre-registered 2026-12-13):
      // post-cap trend group weight sum, signed toward the
      // proposal direction. <= -11 is half the trend cap
      // pointing against the call.
      const trendSigned =
        signal.factors
          .filter((f) => f.group === "trend")
          .reduce((acc, f) => acc + f.weight, 0) * dir;
      recordSigned(
        trendRows[trendSigned <= -11 ? 0 : trendSigned >= 11 ? 2 : 1],
      );
      // Score-margin split (pre-registered 2026-12-13):
      // directional proposals by |score| over the ±18
      // threshold, boundary values in the stronger bucket.
      const margin = Math.abs(signal.score);
      recordSigned(marginRows[margin < 24 ? 0 : margin < 30 ? 1 : 2]);
      // Stop-distance split (pre-registered 2026-12-13): stop
      // distance from the close in ATR units, using the same
      // atrPct(slice) tradeSignal capped against. Boundary
      // values belong to the wider bucket, so capped stops
      // (exactly 2xATR) land in the last row. No stop, no row.
      if (signal.stop && close > 0) {
        const atr = atrPct(slice);
        if (atr > 0) {
          const distAtr =
            (Math.abs(close - signal.stop.price) / close) * 100 / atr;
          recordSigned(
            stopDistRows[distAtr < 1 ? 0 : distAtr < 2 ? 1 : 2],
          );
        }
      }
      // Target-distance split (pre-registered 2026-12-13):
      // target distance from the close in ATR units, same
      // atrPct(slice) as the stop-distance split. Boundary
      // values belong to the farther bucket. No target, no row.
      if (signal.target && close > 0) {
        const atr = atrPct(slice);
        if (atr > 0) {
          const distAtr =
            (Math.abs(signal.target.price - close) / close) * 100 / atr;
          recordSigned(
            targetDistRows[distAtr < 2 ? 0 : distAtr < 4 ? 1 : 2],
          );
        }
      }
      // Range-position (chase) split (pre-registered
      // 2026-12-13): close position inside the trailing 250-bar
      // high/low range, flipped for sell proposals so >=0.8 is
      // always the chase end (buy at the high / sell at the
      // low). Boundary values belong to the chase/middle
      // bucket. A zero-width range enters no row.
      {
        let hi = -Infinity;
        let lo = Infinity;
        for (const b of slice.slice(-250)) {
          if (b.h > hi) hi = b.h;
          if (b.l < lo) lo = b.l;
        }
        if (hi > lo && close > 0) {
          const pos = (close - lo) / (hi - lo);
          const signedPos = dir === 1 ? pos : 1 - pos;
          recordSigned(
            chaseRows[signedPos >= 0.8 ? 0 : signedPos >= 0.5 ? 1 : 2],
          );
        }
      }
      // Volatility-regime split (pre-registered 2026-12-13):
      // median true-range % over the last 20 bars vs atrPct
      // (trailing-250-bar median, the same ATR tradeSignal
      // caps stops against). Boundary values belong to the
      // 고변동/준고변동/보통 bucket; the 1.2~1.3 준고변동 row
      // exists for the confirmatory test of the lowered 1.2
      // boundary (고변동+준고변동 pooled vs the rest). No
      // positive ATR, no row.
      {
        const atr = atrPct(slice);
        if (atr > 0 && slice.length > 21) {
          const trs: number[] = [];
          for (let i = slice.length - 20; i < slice.length; i++) {
            const b = slice[i];
            const prev = slice[i - 1];
            if (!b || !prev || b.c <= 0) continue;
            const tr = Math.max(
              b.h - b.l,
              Math.abs(b.h - prev.c),
              Math.abs(b.l - prev.c),
            );
            trs.push((tr / b.c) * 100);
          }
          if (trs.length > 0) {
            trs.sort((a, b) => a - b);
            const recent = trs[Math.floor(trs.length / 2)] ?? 0;
            const ratio = recent / atr;
            recordSigned(
              volRows[ratio >= 1.3 ? 0 : ratio >= 1.2 ? 1 : ratio >= 0.77 ? 2 : 3],
            );
          }
        }
      }
      // Volume-regime split (pre-registered 2026-12-13): mean
      // volume of the last 5 bars vs the 55 bars before them.
      // Boundary values belong to the 급증/준급증/보통 bucket;
      // the 1.2~1.4 준급증 row exists for the confirmatory
      // test of the lowered 1.2 boundary (급증+준급증 pooled
      // vs the rest). No positive baseline volume (FX etc.),
      // no row.
      if (slice.length >= 60) {
        const recent = slice.slice(-5);
        const base = slice.slice(-60, -5);
        const baseAvg = base.reduce((acc, b) => acc + b.v, 0) / base.length;
        if (baseAvg > 0) {
          const ratio =
            recent.reduce((acc, b) => acc + b.v, 0) / recent.length / baseAvg;
          recordSigned(
            volSurgeRows[
              ratio >= 1.4 ? 0 : ratio >= 1.2 ? 1 : ratio >= 0.71 ? 2 : 3
            ],
          );
        }
      }
      // Pivot-age split (pre-registered 2026-12-13): weeks from
      // the last confirmed pivot of the 기준 카운트 to the cutoff.
      // Boundary values belong to the older bucket; no count or
      // no confirmed pivot, no row.
      if (el) {
        const confirmed = [...el.points].reverse().find((pt) => !pt.provisional);
        if (confirmed) {
          const ageWeeks = cutoff - confirmed.idx;
          if (ageWeeks >= 0) {
            recordSigned(
              pivotAgeRows[
                ageWeeks >= 26 ? 0 : ageWeeks >= 13 ? 1 : ageWeeks >= 5 ? 2 : 3
              ],
            );
          }
        }
      }
      // Opposing-alternate proximity split (pre-registered
      // 2026-12-13): an alternate whose next-wave bias opposes
      // the proposal within 6 ranking points of the primary is
      // the near-tie the count panel flags; the wave vote does
      // not discount it (only fit+15 opposing alternates are
      // halved), so whether it costs proposal R is measured
      // here. Boundary (exactly primary-6) counts as near.
      {
        const opposing = el
          ? el.alternates.filter((a) => a.bias * dir < 0)
          : [];
        recordSigned(
          altRows[
            !el
              ? 3
              : opposing.length === 0
                ? 2
                : opposing.some(
                      (a) => a.total >= el.scoreParts.total - 6,
                    )
                  ? 0
                  : 1
          ],
        );
      }
      // Short-term extension split (pre-registered
      // 2026-12-13): signed 5-bar log return toward the
      // proposal, in ATR units. Boundary values belong to the
      // 연장/보통 bucket; no positive ATR or short slice, no row.
      if (slice.length > 5 && close > 0) {
        const atr = atrPct(slice);
        const prev5 = slice[slice.length - 6]?.c ?? 0;
        if (atr > 0 && prev5 > 0) {
          const stretch =
            ((Math.log(close / prev5) * 100) / atr) * dir;
          recordSigned(
            stretchRows[stretch >= 2 ? 0 : stretch >= 0 ? 1 : 2],
          );
        }
      }
      // Signal-bar range split (pre-registered 2026-12-13): the
      // last bar's true-range % over atrPct(slice), the same ATR
      // tradeSignal caps stops against. Boundary values belong
      // to the 클라이맥스/보통 bucket; no positive ATR or short
      // slice, no row.
      if (slice.length > 1 && close > 0) {
        const atr = atrPct(slice);
        const last = slice[slice.length - 1];
        const prev = slice[slice.length - 2];
        if (atr > 0 && last && prev) {
          const tr = Math.max(
            last.h - last.l,
            Math.abs(last.h - prev.c),
            Math.abs(last.l - prev.c),
          );
          const rangeRatio = ((tr / close) * 100) / atr;
          recordSigned(
            climaxRows[rangeRatio >= 2 ? 0 : rangeRatio >= 1 ? 1 : 2],
          );
        }
      }
      // Closing-streak split (pre-registered 2026-12-13):
      // consecutive closes moving toward the proposal, ending at
      // the signal bar. A flat close breaks the streak.
      {
        let streak = 0;
        for (let i = slice.length - 1; i > 0; i--) {
          const cur = slice[i]?.c ?? 0;
          const prev = slice[i - 1]?.c ?? 0;
          if ((cur - prev) * dir > 0) streak++;
          else break;
        }
        recordSigned(streakRows[streak >= 4 ? 0 : streak >= 2 ? 1 : 2]);
      }
      // Signal-bar close-location split (pre-registered
      // 2026-12-13): where the last bar closed inside its own
      // high/low range, flipped for sell proposals so <=1/3 is
      // always the rejection end (buy closing near the low /
      // sell closing near the high). Boundary values belong to
      // the 거부/강세 bucket; a zero-range bar enters no row.
      {
        const last = slice[slice.length - 1];
        if (last && last.h > last.l) {
          const pos = (last.c - last.l) / (last.h - last.l);
          const signedPos = dir === 1 ? pos : 1 - pos;
          recordSigned(
            closeRows[signedPos <= 1 / 3 ? 0 : signedPos >= 2 / 3 ? 2 : 1],
          );
        }
      }
      // Signal-bar opening-gap split (pre-registered
      // 2026-12-13): signed log gap from the previous close to
      // the last bar's open, in ATR units toward the proposal.
      // Boundary values belong to the 방향/작은 bucket; no
      // positive ATR or short slice, no row.
      if (slice.length > 1 && close > 0) {
        const atr = atrPct(slice);
        const last = slice[slice.length - 1];
        const prev = slice[slice.length - 2];
        if (atr > 0 && last && prev && last.o > 0 && prev.c > 0) {
          const gap = ((Math.log(last.o / prev.c) * 100) / atr) * dir;
          recordSigned(gapRows[gap >= 0.5 ? 0 : gap >= 0 ? 1 : 2]);
        }
      }
      // MA20-distance split (pre-registered 2026-12-13): signed
      // log distance from the 20-bar moving average, in ATR
      // units toward the proposal. Boundary values belong to
      // the 이격 큼/보통 bucket; no positive ATR or short
      // slice, no row.
      if (slice.length >= 20 && close > 0) {
        const atr = atrPct(slice);
        const ma20 =
          slice.slice(-20).reduce((acc, b) => acc + b.c, 0) / 20;
        if (atr > 0 && ma20 > 0) {
          const dist = ((Math.log(close / ma20) * 100) / atr) * dir;
          recordSigned(
            maDistRows[dist >= 1.5 ? 0 : dist >= 0 ? 1 : 2],
          );
        }
      }
      // MA20-slope split (pre-registered 2026-12-13): signed
      // per-bar log slope of the 20-bar moving average over
      // the last five bars, in ATR units toward the proposal.
      // Boundary values belong to the 완만/가파름 bucket; no
      // positive ATR or short slice, no row.
      if (slice.length >= 25 && close > 0) {
        const atr = atrPct(slice);
        const maNow =
          slice.slice(-20).reduce((acc, b) => acc + b.c, 0) / 20;
        const maPrev =
          slice.slice(-25, -5).reduce((acc, b) => acc + b.c, 0) / 20;
        if (atr > 0 && maNow > 0 && maPrev > 0) {
          const slope =
            ((Math.log(maNow / maPrev) * 100) / 5 / atr) * dir;
          recordSigned(
            maSlopeRows[slope < 0 ? 0 : slope >= 0.1 ? 2 : 1],
          );
        }
      }
      // RSI-heat split (pre-registered 2026-12-13): RSI14 of
      // the replay slice signed toward the proposal (sell
      // flips to 100-RSI). Boundary values belong to the
      // 과열/과열 접근 bucket; no RSI, no row.
      {
        const series = rsi(slice, 14);
        const r = series[series.length - 1] ?? null;
        if (r != null) {
          const heat = dir === 1 ? r : 100 - r;
          recordSigned(rsiRows[heat >= 70 ? 0 : heat >= 58 ? 1 : 2]);
        }
      }
      // Anchored-VWAP-distance split (pre-registered
      // 2026-12-13): signed log distance from the anchored
      // VWAP the signal was built with, in ATR units toward
      // the proposal. Boundary values belong to the 이격
      // 큼/보통 bucket; no positive ATR or no VWAP, no row.
      if (close > 0) {
        const atr = atrPct(slice);
        const vwapNow = vwapSeries[vwapSeries.length - 1] ?? null;
        if (atr > 0 && vwapNow != null && vwapNow > 0) {
          const dist = ((Math.log(close / vwapNow) * 100) / atr) * dir;
          recordSigned(
            vwapDistRows[dist >= 2 ? 0 : dist >= 0 ? 1 : 2],
          );
        }
      }
      // MACD-opposition split (pre-registered 2026-12-13):
      // histogram sign vs the proposal, fresh opposing cross
      // separated from a held opposing sign. Zero or missing
      // histogram, no row.
      {
        const histSeries = macd(slice, 12, 26, 9).hist;
        const hist = histSeries[histSeries.length - 1] ?? null;
        const histPrev = histSeries[histSeries.length - 2] ?? null;
        if (hist != null && hist !== 0) {
          const opposing = hist * dir < 0;
          const freshCross =
            opposing &&
            histPrev != null &&
            histPrev * dir >= 0;
          recordSigned(macdRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // VWMA100-slope-opposition split (pre-registered
      // 2026-12-13): sign of the band mid's 10-bar log slope
      // (the same slope the VWMA100 기울기 factor votes on) vs
      // the proposal, fresh opposing flip separated from a held
      // opposing slope. Zero or missing slope, no row.
      {
        const mid = vwmaBand(slice, 100).mid;
        const n = mid.length;
        const now = mid[n - 1] ?? null;
        const back10 = mid[n - 11] ?? null;
        const prev = mid[n - 2] ?? null;
        const back11 = mid[n - 12] ?? null;
        if (now != null && back10 != null && now > 0 && back10 > 0) {
          const slope = Math.log(now / back10);
          if (slope !== 0) {
            const opposing = slope * dir < 0;
            const prevSlope =
              prev != null && back11 != null && prev > 0 && back11 > 0
                ? Math.log(prev / back11)
                : null;
            const freshFlip =
              opposing && prevSlope != null && prevSlope * dir >= 0;
            recordSigned(
              vwmaSlopeRows[freshFlip ? 0 : opposing ? 1 : 2],
            );
          }
        }
      }
      // MA-arrangement-opposition split (pre-registered
      // 2026-12-13): sign of MA20-MA60 (the same arrangement
      // the 이동평균 배열 factor votes on) vs the proposal,
      // fresh opposing cross separated from a held opposing
      // arrangement. Zero spread or short slice, no row.
      if (slice.length >= 61) {
        const ma = (end: number, len: number) =>
          slice.slice(end - len, end).reduce((acc, b) => acc + b.c, 0) / len;
        const spread = ma(slice.length, 20) - ma(slice.length, 60);
        if (spread !== 0) {
          const opposing = spread * dir < 0;
          const prevSpread =
            ma(slice.length - 1, 20) - ma(slice.length - 1, 60);
          const freshCross = opposing && prevSpread * dir >= 0;
          recordSigned(maCrossRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // 20-bar boundary breakout split (pre-registered
      // 2026-12-13): signed log distance from the prior 20
      // bars' high (buy) or low (sell), in ATR units toward
      // the proposal. Boundary values belong to the 경계 근접
      // bucket; no positive ATR or short slice, no row.
      if (slice.length >= 21 && close > 0) {
        const atr = atrPct(slice);
        const prior = slice.slice(-21, -1);
        const boundary =
          dir === 1
            ? Math.max(...prior.map((b) => b.h))
            : Math.min(...prior.map((b) => b.l));
        if (atr > 0 && boundary > 0) {
          const dist = ((Math.log(close / boundary) * 100) / atr) * dir;
          recordSigned(
            breakoutRows[dist > 0 ? 0 : dist >= -0.5 ? 1 : 2],
          );
        }
      }
      // VWMA100 z-heat split (pre-registered 2026-12-13): band
      // z of the replay slice signed toward the proposal (sell
      // flips the sign). Boundary values belong to the hotter
      // bucket; no z, no row.
      {
        const zSeries = vwmaBand(slice, 100).z;
        const z = zSeries[zSeries.length - 1] ?? null;
        if (z != null) {
          const heat = z * dir;
          recordSigned(zRows[heat >= 2 ? 0 : heat >= 1 ? 1 : 2]);
        }
      }
      // VWMA100-position-opposition split (pre-registered
      // 2026-12-13): sign of ln(close / band mid) vs the
      // proposal, fresh opposing cross separated from a held
      // opposing side. Zero or missing position, no row.
      {
        const mid = vwmaBand(slice, 100).mid;
        const n = mid.length;
        const now = mid[n - 1] ?? null;
        const prevMid = mid[n - 2] ?? null;
        const prevClose = slice[n - 2]?.c ?? null;
        if (now != null && now > 0 && close > 0) {
          const side = Math.log(close / now);
          if (side !== 0) {
            const opposing = side * dir < 0;
            const prevSide =
              prevMid != null && prevMid > 0 && prevClose != null && prevClose > 0
                ? Math.log(prevClose / prevMid)
                : null;
            const freshCross =
              opposing && prevSide != null && prevSide * dir >= 0;
            recordSigned(
              vwmaSideRows[freshCross ? 0 : opposing ? 1 : 2],
            );
          }
        }
      }
      // Invalidation/form-line proximity-factor split
      // (pre-registered 2026-12-13): factor presence and sign
      // replicate tradeSignal — count present, subdivision
      // verified or score >= 50, line present, and either
      // within 2% uncrossed (근접) or crossed (이탈); the vote
      // sign is the line's breakDir either way.
      {
        let factorSign = 0;
        if (
          el &&
          (el.subdivisionVerified || el.score >= 50) &&
          el.invalidation &&
          close > 0
        ) {
          const dist = Math.abs(close - el.invalidation.price) / close;
          if (el.invalidation.violated || dist < 0.02) {
            factorSign = el.invalidation.breakDir;
          }
        }
        recordSigned(
          invRows[factorSign === 0 ? 2 : factorSign * dir < 0 ? 0 : 1],
        );
      }
      // Volume-factor split (pre-registered 2026-12-13):
      // factor presence and sign replicate tradeSignal — more
      // than 25 bars, positive prior-20-bar average volume,
      // last-bar volume over 1.8x that average; the vote sign
      // is the last candle's direction.
      {
        let volSign = 0;
        if (slice.length > 25) {
          const n = slice.length;
          const avgVol =
            slice.slice(n - 21, n - 1).reduce((acc, b) => acc + b.v, 0) / 20;
          const last = slice[n - 1];
          if (last && avgVol > 0 && last.v > avgVol * 1.8) {
            volSign = last.c >= last.o ? 1 : -1;
          }
        }
        recordSigned(
          volFactorRows[volSign === 0 ? 2 : volSign * dir < 0 ? 0 : 1],
        );
      }
      // 200-day-line position-opposition split (pre-registered
      // 2026-12-13): sign of ln(close / sma200) vs the
      // proposal, fresh opposing cross separated from a held
      // opposing side, mirroring the VWMA100-position split.
      // Zero or missing position, no row.
      {
        const ma200 = sma(slice, 200);
        const n = ma200.length;
        const now = ma200[n - 1] ?? null;
        const prevMa = ma200[n - 2] ?? null;
        const prevClose = slice[n - 2]?.c ?? null;
        if (now != null && now > 0 && close > 0) {
          const side = Math.log(close / now);
          if (side !== 0) {
            const opposing = side * dir < 0;
            const prevSide =
              prevMa != null && prevMa > 0 && prevClose != null && prevClose > 0
                ? Math.log(prevClose / prevMa)
                : null;
            const freshCross =
              opposing && prevSide != null && prevSide * dir >= 0;
            recordSigned(
              ma200Rows[freshCross ? 0 : opposing ? 1 : 2],
            );
          }
        }
      }
      // Stochastic-heat split (pre-registered 2026-12-13):
      // %K14·3 of the replay slice signed toward the proposal,
      // mirroring the RSI-heat split; boundary values in the
      // hotter bucket, missing %K no row.
      {
        const kSeries = stochastic(slice, 14, 3).k;
        const kNow = kSeries[kSeries.length - 1] ?? null;
        if (kNow != null) {
          const heat = dir === 1 ? kNow : 100 - kNow;
          recordSigned(stochRows[heat >= 80 ? 0 : heat >= 65 ? 1 : 2]);
        }
      }
      // ADX trend-strength split (pre-registered 2026-12-13):
      // ADX(14) of the replay slice, strength only; boundary
      // values in the stronger bucket, missing ADX no row.
      {
        const adxSeries = adx(slice, 14);
        const adxNow = adxSeries[adxSeries.length - 1] ?? null;
        if (adxNow != null) {
          recordSigned(adxRows[adxNow < 20 ? 0 : adxNow < 25 ? 1 : 2]);
        }
      }
      // Bollinger %B heat split (pre-registered 2026-12-13):
      // bollinger(20, 2) of the replay slice signed toward the
      // proposal, mirroring the stochastic-heat split; boundary
      // values in the hotter bucket, zero-width or missing
      // band no row.
      {
        const band = bollinger(slice, 20, 2);
        const upper = band.upper[band.upper.length - 1] ?? null;
        const lower = band.lower[band.lower.length - 1] ?? null;
        if (upper != null && lower != null && upper > lower) {
          const pctB = (close - lower) / (upper - lower);
          const heat = dir === 1 ? pctB : 1 - pctB;
          recordSigned(bbRows[heat >= 1 ? 0 : heat >= 0.8 ? 1 : 2]);
        }
      }
      // CCI heat split (pre-registered 2026-12-13): CCI(20)
      // of the replay slice signed toward the proposal,
      // mirroring the Bollinger %B heat split; boundary
      // values in the hotter bucket, missing CCI no row.
      {
        const cciSeries = cci(slice, 20);
        const cciNow = cciSeries[cciSeries.length - 1] ?? null;
        if (cciNow != null) {
          const heat = dir * cciNow;
          recordSigned(cciRows[heat >= 100 ? 0 : heat >= 60 ? 1 : 2]);
        }
      }
      // Parabolic SAR opposition split (pre-registered
      // 2026-12-13): sign of ln(close / SAR) vs the proposal,
      // fresh opposing flip separated from a held opposing
      // side, mirroring the 200-day-line position split.
      // Zero or missing side, no row.
      {
        const sarSeries = parabolicSar(slice);
        const n = sarSeries.length;
        const now = sarSeries[n - 1] ?? null;
        const prevSar = sarSeries[n - 2] ?? null;
        const prevClose = slice[n - 2]?.c ?? null;
        if (now != null && now > 0 && close > 0) {
          const side = Math.log(close / now);
          if (side !== 0) {
            const opposing = side * dir < 0;
            const prevSide =
              prevSar != null && prevSar > 0 && prevClose != null && prevClose > 0
                ? Math.log(prevClose / prevSar)
                : null;
            const freshFlip =
              opposing && prevSide != null && prevSide * dir >= 0;
            recordSigned(sarRows[freshFlip ? 0 : opposing ? 1 : 2]);
          }
        }
      }
      // Ichimoku cloud opposition split (pre-registered
      // 2026-12-13): close vs the cloud zone of the replay
      // slice — opposing side, inside (boundary included),
      // or agreeing side. Missing cloud, no row.
      {
        const cloud = ichimokuCloud(slice);
        const top = cloud.top[cloud.top.length - 1] ?? null;
        const bottom = cloud.bottom[cloud.bottom.length - 1] ?? null;
        if (top != null && bottom != null && close > 0) {
          const above = close > top;
          const below = close < bottom;
          recordSigned(
            ichiRows[
              !above && !below
                ? 1
                : (above && dir === 1) || (below && dir === -1)
                  ? 2
                  : 0
            ],
          );
        }
      }
      // DMI direction opposition split (pre-registered
      // 2026-12-13): sign of (+DI - -DI) vs the proposal,
      // fresh opposing cross separated from a held opposing
      // arrangement, mirroring the parabolic SAR split.
      // Equal or missing DI pair, no row.
      {
        const di = dmi(slice, 14);
        const n = di.plus.length;
        const plusNow = di.plus[n - 1] ?? null;
        const minusNow = di.minus[n - 1] ?? null;
        const plusPrev = di.plus[n - 2] ?? null;
        const minusPrev = di.minus[n - 2] ?? null;
        if (plusNow != null && minusNow != null) {
          const spread = plusNow - minusNow;
          if (spread !== 0) {
            const opposing = spread * dir < 0;
            const prevSpread =
              plusPrev != null && minusPrev != null
                ? plusPrev - minusPrev
                : null;
            const freshCross =
              opposing && prevSpread != null && prevSpread * dir >= 0;
            recordSigned(dmiRows[freshCross ? 0 : opposing ? 1 : 2]);
          }
        }
      }
      // MFI heat split (pre-registered 2026-12-13): MFI(14)
      // of the replay slice signed toward the proposal,
      // mirroring the stochastic heat split; boundary values
      // in the hotter bucket, zero-volume or missing MFI
      // (FX series) no row.
      {
        const mfiSeries = mfi(slice, 14);
        const mfiNow = mfiSeries[mfiSeries.length - 1] ?? null;
        if (mfiNow != null) {
          const heat = dir === 1 ? mfiNow : 100 - mfiNow;
          recordSigned(mfiRows[heat >= 80 ? 0 : heat >= 65 ? 1 : 2]);
        }
      }
      // Aroon direction opposition split (pre-registered
      // 2026-12-13): sign of (Aroon Up - Aroon Down) vs the
      // proposal, fresh opposing cross separated from a held
      // opposing arrangement, mirroring the DMI split. Equal
      // or missing Aroon pair, no row.
      {
        const ar = aroon(slice, 25);
        const n = ar.up.length;
        const upNow = ar.up[n - 1] ?? null;
        const downNow = ar.down[n - 1] ?? null;
        const upPrev = ar.up[n - 2] ?? null;
        const downPrev = ar.down[n - 2] ?? null;
        if (upNow != null && downNow != null) {
          const spread = upNow - downNow;
          if (spread !== 0) {
            const opposing = spread * dir < 0;
            const prevSpread =
              upPrev != null && downPrev != null ? upPrev - downPrev : null;
            const freshCross =
              opposing && prevSpread != null && prevSpread * dir >= 0;
            recordSigned(aroonRows[freshCross ? 0 : opposing ? 1 : 2]);
          }
        }
      }
      // CMF direction opposition split (pre-registered
      // 2026-12-13): sign of Chaikin Money Flow(20) vs the
      // proposal, fresh opposing cross separated from a held
      // opposing sign, mirroring the Aroon split. Zero or
      // missing CMF (zero-volume FX), no row.
      {
        const cmfSeries = chaikinMoneyFlow(slice, 20);
        const n = cmfSeries.length;
        const cmfNow = cmfSeries[n - 1] ?? null;
        const cmfPrev = cmfSeries[n - 2] ?? null;
        if (cmfNow != null && cmfNow !== 0) {
          const opposing = cmfNow * dir < 0;
          const freshCross =
            opposing && cmfPrev != null && cmfPrev * dir >= 0;
          recordSigned(cmfRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Force Index direction opposition split (pre-registered
      // 2026-12-13): sign of Force Index(13) vs the proposal,
      // fresh opposing cross separated from a held opposing
      // sign, mirroring the CMF split. Zero or missing Force
      // Index (zero-volume FX), no row.
      {
        const forceSeries = forceIndex(slice, 13);
        const n = forceSeries.length;
        const forceNow = forceSeries[n - 1] ?? null;
        const forcePrev = forceSeries[n - 2] ?? null;
        if (forceNow != null && forceNow !== 0) {
          const opposing = forceNow * dir < 0;
          const freshCross =
            opposing && forcePrev != null && forcePrev * dir >= 0;
          recordSigned(forceRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // TSI direction opposition split (pre-registered
      // 2026-12-13): sign of TSI(25,13) vs the proposal, fresh
      // opposing cross separated from a held opposing sign,
      // mirroring the Force Index split. Zero or missing TSI,
      // no row.
      {
        const tsiSeries = trueStrengthIndex(slice, 25, 13);
        const n = tsiSeries.length;
        const tsiNow = tsiSeries[n - 1] ?? null;
        const tsiPrev = tsiSeries[n - 2] ?? null;
        if (tsiNow != null && tsiNow !== 0) {
          const opposing = tsiNow * dir < 0;
          const freshCross =
            opposing && tsiPrev != null && tsiPrev * dir >= 0;
          recordSigned(tsiRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Chaikin Oscillator direction opposition split
      // (pre-registered 2026-12-13): sign of Chaikin
      // Oscillator(3,10) vs the proposal, fresh opposing cross
      // separated from a held opposing sign, mirroring the TSI
      // split. Zero or missing value (zero-volume FX), no row.
      {
        const chaikinSeries = chaikinOscillator(slice, 3, 10);
        const n = chaikinSeries.length;
        const chaikinNow = chaikinSeries[n - 1] ?? null;
        const chaikinPrev = chaikinSeries[n - 2] ?? null;
        if (chaikinNow != null && chaikinNow !== 0) {
          const opposing = chaikinNow * dir < 0;
          const freshCross =
            opposing && chaikinPrev != null && chaikinPrev * dir >= 0;
          recordSigned(chaikinRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Awesome Oscillator direction opposition split
      // (pre-registered 2026-12-13): sign of AO(5,34) vs the
      // proposal, fresh opposing cross separated from a held
      // opposing sign, mirroring the Chaikin split. Zero or
      // missing value, no row.
      {
        const aoSeries = awesomeOscillator(slice, 5, 34);
        const n = aoSeries.length;
        const aoNow = aoSeries[n - 1] ?? null;
        const aoPrev = aoSeries[n - 2] ?? null;
        if (aoNow != null && aoNow !== 0) {
          const opposing = aoNow * dir < 0;
          const freshCross =
            opposing && aoPrev != null && aoPrev * dir >= 0;
          recordSigned(aoRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Vortex Indicator direction opposition split
      // (pre-registered 2026-12-13): sign of (VI+ - VI-) vs
      // the proposal, fresh opposing cross separated from a
      // held opposing arrangement, mirroring the Aroon split.
      // Equal or missing VI pair, no row.
      {
        const vi = vortexIndicator(slice, 14);
        const n = vi.plus.length;
        const plusNow = vi.plus[n - 1] ?? null;
        const minusNow = vi.minus[n - 1] ?? null;
        const plusPrev = vi.plus[n - 2] ?? null;
        const minusPrev = vi.minus[n - 2] ?? null;
        if (plusNow != null && minusNow != null) {
          const spread = plusNow - minusNow;
          if (spread !== 0) {
            const opposing = spread * dir < 0;
            const prevSpread =
              plusPrev != null && minusPrev != null
                ? plusPrev - minusPrev
                : null;
            const freshCross =
              opposing && prevSpread != null && prevSpread * dir >= 0;
            recordSigned(vortexRows[freshCross ? 0 : opposing ? 1 : 2]);
          }
        }
      }
      // On-Balance Volume direction opposition split
      // (pre-registered 2026-12-13): sign of (OBV - EMA20 of
      // OBV) vs the proposal, fresh opposing cross separated
      // from a held opposing arrangement, mirroring the Vortex
      // split. Equal (zero-volume FX) or missing spread, no row.
      {
        const { obv, signal: obvSignal } = onBalanceVolume(slice, 20);
        const n = obv.length;
        const obvNow = obv[n - 1] ?? null;
        const sigNow = obvSignal[n - 1] ?? null;
        const obvPrev = obv[n - 2] ?? null;
        const sigPrev = obvSignal[n - 2] ?? null;
        if (obvNow != null && sigNow != null) {
          const spread = obvNow - sigNow;
          if (spread !== 0) {
            const opposing = spread * dir < 0;
            const prevSpread =
              obvPrev != null && sigPrev != null ? obvPrev - sigPrev : null;
            const freshCross =
              opposing && prevSpread != null && prevSpread * dir >= 0;
            recordSigned(obvRows[freshCross ? 0 : opposing ? 1 : 2]);
          }
        }
      }
      // TRIX direction opposition split (pre-registered
      // 2026-12-13): sign of TRIX(15) vs the proposal, fresh
      // opposing cross separated from a held opposing sign,
      // mirroring the Awesome Oscillator split. Zero or missing
      // TRIX, no row.
      {
        const trixSeries = trix(slice, 15);
        const n = trixSeries.length;
        const trixNow = trixSeries[n - 1] ?? null;
        const trixPrev = trixSeries[n - 2] ?? null;
        if (trixNow != null && trixNow !== 0) {
          const opposing = trixNow * dir < 0;
          const freshCross =
            opposing && trixPrev != null && trixPrev * dir >= 0;
          recordSigned(trixRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Ultimate Oscillator direction opposition split
      // (pre-registered 2026-12-13): UO(7,14,28) vs its 50
      // midline, fresh opposing cross separated from a held
      // opposing side, mirroring the TRIX split. Exactly-50
      // or missing UO, no row.
      {
        const uoSeries = ultimateOscillator(slice, 7, 14, 28);
        const n = uoSeries.length;
        const uoNow = uoSeries[n - 1] ?? null;
        const uoPrev = uoSeries[n - 2] ?? null;
        if (uoNow != null && uoNow !== 50) {
          const opposing = (uoNow - 50) * dir < 0;
          const freshCross =
            opposing && uoPrev != null && (uoPrev - 50) * dir >= 0;
          recordSigned(uoRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Know Sure Thing direction opposition split
      // (pre-registered 2026-12-13): sign of KST vs the
      // proposal, fresh opposing cross separated from a held
      // opposing sign, mirroring the TRIX split. Zero or
      // missing KST, no row.
      {
        const kstSeries = knowSureThing(slice);
        const n = kstSeries.length;
        const kstNow = kstSeries[n - 1] ?? null;
        const kstPrev = kstSeries[n - 2] ?? null;
        if (kstNow != null && kstNow !== 0) {
          const opposing = kstNow * dir < 0;
          const freshCross =
            opposing && kstPrev != null && kstPrev * dir >= 0;
          recordSigned(kstRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Chande Momentum Oscillator direction opposition
      // split (pre-registered 2026-12-13): sign of CMO(14)
      // vs the proposal, fresh opposing cross separated from
      // a held opposing sign, mirroring the KST split. Zero
      // or missing CMO, no row.
      {
        const cmoSeries = chandeMomentumOscillator(slice, 14);
        const n = cmoSeries.length;
        const cmoNow = cmoSeries[n - 1] ?? null;
        const cmoPrev = cmoSeries[n - 2] ?? null;
        if (cmoNow != null && cmoNow !== 0) {
          const opposing = cmoNow * dir < 0;
          const freshCross =
            opposing && cmoPrev != null && cmoPrev * dir >= 0;
          recordSigned(cmoRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Relative Vigor Index direction opposition split
      // (pre-registered 2026-12-13): sign of RVI(10) vs the
      // proposal, fresh opposing cross separated from a held
      // opposing sign, mirroring the CMO split. Zero or
      // missing RVI, no row.
      {
        const rviSeries = relativeVigorIndex(slice, 10);
        const n = rviSeries.length;
        const rviNow = rviSeries[n - 1] ?? null;
        const rviPrev = rviSeries[n - 2] ?? null;
        if (rviNow != null && rviNow !== 0) {
          const opposing = rviNow * dir < 0;
          const freshCross =
            opposing && rviPrev != null && rviPrev * dir >= 0;
          recordSigned(rviRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // DeMarker direction opposition split (pre-registered
      // 2026-12-13): DeMarker(14) vs its 0.5 midline, fresh
      // opposing cross separated from a held opposing side,
      // mirroring the Ultimate Oscillator split. Exactly-0.5
      // or missing DeMarker, no row.
      {
        const demSeries = deMarker(slice, 14);
        const n = demSeries.length;
        const demNow = demSeries[n - 1] ?? null;
        const demPrev = demSeries[n - 2] ?? null;
        if (demNow != null && demNow !== 0.5) {
          const opposing = (demNow - 0.5) * dir < 0;
          const freshCross =
            opposing && demPrev != null && (demPrev - 0.5) * dir >= 0;
          recordSigned(demRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Elder Ray direction opposition split (pre-registered
      // 2026-12-13): sign of combined bull+bear power vs
      // EMA13 against the proposal, fresh opposing cross
      // separated from a held opposing sign, mirroring the
      // RVI split. Zero or missing value, no row.
      {
        const elderSeries = elderRayPower(slice, 13);
        const n = elderSeries.length;
        const elderNow = elderSeries[n - 1] ?? null;
        const elderPrev = elderSeries[n - 2] ?? null;
        if (elderNow != null && elderNow !== 0) {
          const opposing = elderNow * dir < 0;
          const freshCross =
            opposing && elderPrev != null && elderPrev * dir >= 0;
          recordSigned(elderRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Schaff Trend Cycle direction opposition split
      // (pre-registered 2026-12-13): STC(23,50,10) vs its
      // 50 midline, fresh opposing cross separated from a
      // held opposing side, mirroring the Ultimate
      // Oscillator split. Exactly-50 or missing STC, no row.
      {
        const stcSeries = schaffTrendCycle(slice, 23, 50, 10);
        const n = stcSeries.length;
        const stcNow = stcSeries[n - 1] ?? null;
        const stcPrev = stcSeries[n - 2] ?? null;
        if (stcNow != null && stcNow !== 50) {
          const opposing = (stcNow - 50) * dir < 0;
          const freshCross =
            opposing && stcPrev != null && (stcPrev - 50) * dir >= 0;
          recordSigned(stcRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // DPO direction opposition split (pre-registered
      // 2026-12-13): sign of DPO(20) — close vs the SMA20
      // from 11 bars ago — against the proposal, fresh
      // opposing cross separated from a held opposing sign,
      // mirroring the RVI split. Zero or missing value, no
      // row.
      {
        const dpoSeries = detrendedPriceOscillator(slice, 20);
        const n = dpoSeries.length;
        const dpoNow = dpoSeries[n - 1] ?? null;
        const dpoPrev = dpoSeries[n - 2] ?? null;
        if (dpoNow != null && dpoNow !== 0) {
          const opposing = dpoNow * dir < 0;
          const freshCross =
            opposing && dpoPrev != null && dpoPrev * dir >= 0;
          recordSigned(dpoRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Supertrend direction opposition split (pre-registered
      // 2026-12-13): sign of the close-vs-line distance for
      // Supertrend(10,3) against the proposal, fresh opposing
      // flip separated from a held opposing side, mirroring
      // the DPO split. Zero or missing value, no row.
      {
        const stSeries = supertrend(slice, 10, 3);
        const n = stSeries.length;
        const stNow = stSeries[n - 1] ?? null;
        const stPrev = stSeries[n - 2] ?? null;
        if (stNow != null && stNow !== 0) {
          const opposing = stNow * dir < 0;
          const freshCross =
            opposing && stPrev != null && stPrev * dir >= 0;
          recordSigned(supertrendRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // SMI direction opposition split (pre-registered
      // 2026-12-13): sign of SMI(13,25,2) — double-smoothed
      // close distance from the 13-bar range midpoint —
      // against the proposal, fresh opposing cross separated
      // from a held opposing sign, mirroring the Supertrend
      // split. Zero or missing value, no row.
      {
        const smiSeries = stochasticMomentumIndex(slice, 13, 25, 2);
        const n = smiSeries.length;
        const smiNow = smiSeries[n - 1] ?? null;
        const smiPrev = smiSeries[n - 2] ?? null;
        if (smiNow != null && smiNow !== 0) {
          const opposing = smiNow * dir < 0;
          const freshCross =
            opposing && smiPrev != null && smiPrev * dir >= 0;
          recordSigned(smiRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // EMV direction opposition split (pre-registered
      // 2026-12-13): sign of EMV(14) — midpoint travel per
      // unit volume — against the proposal, fresh opposing
      // cross separated from a held opposing sign, mirroring
      // the SMI split. Zero or missing value, no row.
      {
        const emvSeries = easeOfMovement(slice, 14);
        const n = emvSeries.length;
        const emvNow = emvSeries[n - 1] ?? null;
        const emvPrev = emvSeries[n - 2] ?? null;
        if (emvNow != null && emvNow !== 0) {
          const opposing = emvNow * dir < 0;
          const freshCross =
            opposing && emvPrev != null && emvPrev * dir >= 0;
          recordSigned(emvRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Klinger direction opposition split (pre-registered
      // 2026-12-13): sign of the Klinger Oscillator(34,55) —
      // volume force signed by the typical-price trend and
      // weighted by accumulated-range share — against the
      // proposal, fresh opposing cross separated from a held
      // opposing sign, mirroring the EMV split. Zero or
      // missing value, no row.
      {
        const klingerSeries = klingerOscillator(slice, 34, 55);
        const n = klingerSeries.length;
        const klingerNow = klingerSeries[n - 1] ?? null;
        const klingerPrev = klingerSeries[n - 2] ?? null;
        if (klingerNow != null && klingerNow !== 0) {
          const opposing = klingerNow * dir < 0;
          const freshCross =
            opposing && klingerPrev != null && klingerPrev * dir >= 0;
          recordSigned(klingerRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Fisher Transform direction opposition split
      // (pre-registered 2026-12-13): sign of the Fisher
      // Transform(10) — midpoint position inside its own
      // 10-bar midpoint range, Gaussian-stretched — against
      // the proposal, fresh opposing cross separated from a
      // held opposing sign, mirroring the Klinger split.
      // Zero or missing value, no row.
      {
        const fisherSeries = fisherTransform(slice, 10);
        const n = fisherSeries.length;
        const fisherNow = fisherSeries[n - 1] ?? null;
        const fisherPrev = fisherSeries[n - 2] ?? null;
        if (fisherNow != null && fisherNow !== 0) {
          const opposing = fisherNow * dir < 0;
          const freshCross =
            opposing && fisherPrev != null && fisherPrev * dir >= 0;
          recordSigned(fisherRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // WaveTrend direction opposition split (pre-registered
      // 2026-12-13): sign of WaveTrend WT1(10,21) — typical-
      // price deviation from its EMA10, normalized by mean
      // absolute deviation and EMA21-smoothed — against the
      // proposal, fresh opposing cross separated from a held
      // opposing sign, mirroring the Fisher split. Zero or
      // missing value, no row.
      {
        const wavetrendSeries = waveTrend(slice, 10, 21);
        const n = wavetrendSeries.length;
        const wavetrendNow = wavetrendSeries[n - 1] ?? null;
        const wavetrendPrev = wavetrendSeries[n - 2] ?? null;
        if (wavetrendNow != null && wavetrendNow !== 0) {
          const opposing = wavetrendNow * dir < 0;
          const freshCross =
            opposing && wavetrendPrev != null && wavetrendPrev * dir >= 0;
          recordSigned(wavetrendRows[freshCross ? 0 : opposing ? 1 : 2]);
        }
      }
      // Wave-phase split (pre-registered 2026-12-13): last pivot
      // label of the 기준 카운트. 5/A/B/X carry a wave weight
      // against the impulse, so proposals out of that phase are
      // countertrend reversals; the rest ride the impulse.
      const lastLabel = el?.points[el.points.length - 1]?.label ?? "";
      // Explicit label sets matching the wave-weight signs in
      // tradeSignal: 2/4/C/D/E/Z vote with the impulse, 5/A/B/X
      // against it. W/Y carry no wave weight there (the gate
      // blocks directional proposals), but if one ever lands
      // here it is a combination correction still in progress,
      // so it belongs with 말단·조정 시작, not the 마무리 row
      // its label would otherwise fall into by elimination.
      recordSigned(
        phaseRows[
          !el
            ? 4
            : el.kind === "corrective"
              ? 3
              : lastLabel === "1" || lastLabel === "3"
                ? 0
                : ["2", "4", "C", "D", "E", "Z"].includes(lastLabel)
                  ? 1
                  : 2
        ],
      );
      // Paired exit-management counterfactual (pre-registered
      // 2026-12-13): fixed stop vs breakeven stop armed after a
      // favorable move of triggerDist, same sample and future.
      // Returns the plan's R and whether it resolved at the
      // target, or null when the arming bar also touched the
      // original stop (order unknown — sample excluded).
      if (signal.target && signal.stop) {
        const tgt = signal.target.price;
        const stp = signal.stop.price;
        const risk = Math.abs(close - stp);
        const reward = Math.abs(tgt - close);
        if (risk > 0 && reward > 0 && (tgt - close) * dir > 0 && (stp - close) * dir < 0) {
          const horizonClose = daily[dIdx + barrierHorizon]?.c ?? close;
          const breakevenPlan = (
            triggerDist: number,
          ): { r: number; targetFirst: boolean; resolved: boolean } | null => {
            const trigger = close + dir * triggerDist;
            let armed = false;
            for (let i = dIdx + 1; i <= dIdx + barrierHorizon; i++) {
              const b = daily[i];
              if (!b) break;
              const hitTgt = dir === 1 ? b.h >= tgt : b.l <= tgt;
              const hitStp = dir === 1 ? b.l <= stp : b.h >= stp;
              const hitEntry = dir === 1 ? b.l <= close : b.h >= close;
              if (!armed) {
                const hitTrig = dir === 1 ? b.h >= trigger : b.l <= trigger;
                if (hitStp && (hitTrig || hitTgt)) return null;
                if (hitTgt) return { r: reward / risk, targetFirst: true, resolved: true };
                if (hitStp) return { r: -1, targetFirst: false, resolved: true };
                if (hitTrig) {
                  // Arming bar also crossing the entry: scored as
                  // a 0R breakeven exit, against this plan.
                  if (hitEntry) return { r: 0, targetFirst: false, resolved: true };
                  armed = true;
                }
              } else {
                if (hitTgt && hitEntry) return null;
                if (hitTgt) return { r: reward / risk, targetFirst: true, resolved: true };
                if (hitEntry) return { r: 0, targetFirst: false, resolved: true };
              }
            }
            return {
              r: (dir * (horizonClose - close)) / risk,
              targetFirst: false,
              resolved: false,
            };
          };
          const fixedOutcome = firstTouchOutcome(
            daily,
            dIdx,
            barrierHorizon,
            tgt,
            dir,
            stp,
            dir === 1 ? -1 : 1,
          );
          const be1r = breakevenPlan(risk);
          if (fixedOutcome !== "ambiguous" && be1r) {
            const signed = fwd * dir;
            const recordExit = (
              row: SignalWalkForwardRow | undefined,
              r: number,
              targetFirst: boolean,
              resolved: boolean,
            ) => {
              if (!row) return;
              row.n++;
              row.sumFwd += signed;
              row.sumFwdSq += signed * signed;
              if (signed > 0) row.hits++;
              row.rN++;
              row.sumR += r;
              if (resolved) {
                row.barrierResolved++;
                if (targetFirst) row.barrierTargetFirst++;
              }
            };
            recordExit(
              exitRows[0],
              fixedOutcome === "target"
                ? reward / risk
                : fixedOutcome === "invalidation"
                  ? -1
                  : (dir * (horizonClose - close)) / risk,
              fixedOutcome === "target",
              fixedOutcome !== "unresolved",
            );
            recordExit(exitRows[1], be1r.r, be1r.targetFirst, be1r.resolved);
            const beHalf = breakevenPlan(reward / 2);
            if (beHalf) {
              recordExit(exitRows[2], beHalf.r, beHalf.targetFirst, beHalf.resolved);
            }
          }
        }
      }
      // Paired partial-exit counterfactual (pre-registered
      // 2026-12-13): exit everything at the first target vs half
      // there and half carried to the second target. The second
      // half's stop is either moved to breakeven (main axis) or
      // kept at the original stop (observation). Returns null
      // when a bar touches lines whose order cannot be known.
      if (signal.target && signal.target2 && signal.stop) {
        const tgt1 = signal.target.price;
        const tgt2 = signal.target2.price;
        const stp = signal.stop.price;
        const risk = Math.abs(close - stp);
        const reward1 = Math.abs(tgt1 - close);
        const reward2 = Math.abs(tgt2 - close);
        if (
          risk > 0 &&
          (tgt1 - close) * dir > 0 &&
          (tgt2 - tgt1) * dir > 0 &&
          (stp - close) * dir < 0
        ) {
          const horizonClose = daily[dIdx + barrierHorizon]?.c ?? close;
          const horizonR = (dir * (horizonClose - close)) / risk;
          // Second-half outcome after the first target is reached
          // at bar `from`: target2, the protective line (entry for
          // breakeven, original stop for keep), or horizon close.
          const secondHalf = (
            from: number,
            protect: number,
          ): number | null => {
            for (let i = from + 1; i <= dIdx + barrierHorizon; i++) {
              const b = daily[i];
              if (!b) break;
              const hitTgt2 = dir === 1 ? b.h >= tgt2 : b.l <= tgt2;
              const hitProt = dir === 1 ? b.l <= protect : b.h >= protect;
              if (hitTgt2 && hitProt) return null;
              if (hitTgt2) return reward2 / risk;
              if (hitProt) return (dir * (protect - close)) / risk;
            }
            return horizonR;
          };
          let fullR: number | null = null;
          let partialBeR: number | null = null;
          let partialKeepR: number | null = null;
          let resolved = false;
          let targetFirst = false;
          let excluded = false;
          for (let i = dIdx + 1; i <= dIdx + barrierHorizon; i++) {
            const b = daily[i];
            if (!b) break;
            const hitTgt1 = dir === 1 ? b.h >= tgt1 : b.l <= tgt1;
            const hitStp = dir === 1 ? b.l <= stp : b.h >= stp;
            if (hitTgt1 && hitStp) {
              excluded = true; // ambiguous order: excluded
              break;
            }
            if (hitStp) {
              fullR = -1;
              partialBeR = -1;
              partialKeepR = -1;
              resolved = true;
              break;
            }
            if (hitTgt1) {
              resolved = true;
              targetFirst = true;
              fullR = reward1 / risk;
              const hitTgt2 = dir === 1 ? b.h >= tgt2 : b.l <= tgt2;
              const hitEntry = dir === 1 ? b.l <= close : b.h >= close;
              if (hitTgt2 && !hitEntry) {
                // Both targets in one bar, entry untouched: the
                // second half plainly reached its target too.
                partialBeR = 0.5 * (reward1 / risk) + 0.5 * (reward2 / risk);
                partialKeepR = partialBeR;
              } else {
                // The reaching bar also crossing the entry scores
                // the breakeven second half 0R, against the
                // partial plan (order unknown — the breakeven
                // stop may have filled before the second target
                // even when the same bar touched both). The
                // keep-stop half is unaffected by the entry
                // touch; its stop touch on this bar was already
                // excluded above.
                const be = hitEntry ? 0 : secondHalf(i, close);
                const keep = hitTgt2 ? reward2 / risk : secondHalf(i, stp);
                if (be == null || keep == null) {
                  excluded = true;
                  fullR = null;
                  break;
                }
                partialBeR = 0.5 * (reward1 / risk) + 0.5 * be;
                partialKeepR = 0.5 * (reward1 / risk) + 0.5 * keep;
              }
              break;
            }
          }
          if (fullR == null && !resolved && !excluded) {
            // Neither line touched within the horizon: all plans
            // mark to the horizon close identically.
            fullR = horizonR;
            partialBeR = horizonR;
            partialKeepR = horizonR;
          }
          if (fullR != null && partialBeR != null && partialKeepR != null) {
            const signed = fwd * dir;
            const recordPartial = (
              row: SignalWalkForwardRow | undefined,
              r: number,
            ) => {
              if (!row) return;
              row.n++;
              row.sumFwd += signed;
              row.sumFwdSq += signed * signed;
              if (signed > 0) row.hits++;
              row.rN++;
              row.sumR += r;
              if (resolved) {
                row.barrierResolved++;
                if (targetFirst) row.barrierTargetFirst++;
              }
            };
            recordPartial(partialRows[0], fullR);
            recordPartial(partialRows[1], partialBeR);
            recordPartial(partialRows[2], partialKeepR);
          }
        }
      }
      // Paired time-stop counterfactual (pre-registered
      // 2026-12-13): exit at the limit-bar close when neither
      // line was touched by then, vs holding to the 60-bar
      // barrier horizon. One pass finds the first touch; each
      // plan then reads the same outcome against its own limit.
      // An ambiguous bar (both lines, order unknown) excludes
      // the sample from all rows even if it falls after the
      // 20-bar exit, keeping the pair on identical samples.
      if (signal.target && signal.stop) {
        const tgt = signal.target.price;
        const stp = signal.stop.price;
        const risk = Math.abs(close - stp);
        const reward = Math.abs(tgt - close);
        if (risk > 0 && reward > 0 && (tgt - close) * dir > 0 && (stp - close) * dir < 0) {
          let touchAt = -1;
          let touchTarget = false;
          let ambiguous = false;
          for (let i = dIdx + 1; i <= dIdx + barrierHorizon; i++) {
            const b = daily[i];
            if (!b) break;
            const hitTgt = dir === 1 ? b.h >= tgt : b.l <= tgt;
            const hitStp = dir === 1 ? b.l <= stp : b.h >= stp;
            if (hitTgt && hitStp) {
              ambiguous = true;
              break;
            }
            if (hitTgt || hitStp) {
              touchAt = i - dIdx;
              touchTarget = hitTgt;
              break;
            }
          }
          if (!ambiguous) {
            const signed = fwd * dir;
            const plan = (limit: number) => {
              if (touchAt > 0 && touchAt <= limit) {
                return {
                  r: touchTarget ? reward / risk : -1,
                  resolved: true,
                  targetFirst: touchTarget,
                };
              }
              const exitClose = daily[dIdx + limit]?.c ?? close;
              return {
                r: (dir * (exitClose - close)) / risk,
                resolved: false,
                targetFirst: false,
              };
            };
            const plans = [plan(20), plan(barrierHorizon), plan(40)];
            plans.forEach((p, idx) => {
              const row = timeRows[idx];
              if (!row) return;
              row.n++;
              row.sumFwd += signed;
              row.sumFwdSq += signed * signed;
              if (signed > 0) row.hits++;
              row.rN++;
              row.sumR += p.r;
              if (p.resolved) {
                row.barrierResolved++;
                if (p.targetFirst) row.barrierTargetFirst++;
              }
            });
          }
        }
      }
      // Paired trailing-stop counterfactual (pre-registered
      // 2026-12-13): fixed stop vs a stop trailing the
      // favorable extreme by trailDist, same sample and
      // future. The stop only ever moves favorably; a bar
      // touching both target and the prior stop returns null
      // (order unknown — sample excluded from all rows), and
      // a bar making a new extreme while touching the prior
      // stop exits at that prior stop, against this plan.
      if (signal.target && signal.stop) {
        const tgt = signal.target.price;
        const stp = signal.stop.price;
        const risk = Math.abs(close - stp);
        const reward = Math.abs(tgt - close);
        if (risk > 0 && reward > 0 && (tgt - close) * dir > 0 && (stp - close) * dir < 0) {
          const horizonClose = daily[dIdx + barrierHorizon]?.c ?? close;
          const trailingPlan = (
            trailDist: number,
          ): { r: number; targetFirst: boolean; resolved: boolean } | null => {
            let stop = stp;
            let extreme = close;
            for (let i = dIdx + 1; i <= dIdx + barrierHorizon; i++) {
              const b = daily[i];
              if (!b) break;
              const hitTgt = dir === 1 ? b.h >= tgt : b.l <= tgt;
              const hitStp = dir === 1 ? b.l <= stop : b.h >= stop;
              if (hitTgt && hitStp) return null;
              if (hitStp) {
                return {
                  r: (dir * (stop - close)) / risk,
                  targetFirst: false,
                  resolved: true,
                };
              }
              if (hitTgt) {
                return { r: reward / risk, targetFirst: true, resolved: true };
              }
              extreme =
                dir === 1 ? Math.max(extreme, b.h) : Math.min(extreme, b.l);
              const candidate = extreme - dir * trailDist;
              if ((candidate - stop) * dir > 0) stop = candidate;
            }
            return {
              r: (dir * (horizonClose - close)) / risk,
              targetFirst: false,
              resolved: false,
            };
          };
          const fixedOutcome = firstTouchOutcome(
            daily,
            dIdx,
            barrierHorizon,
            tgt,
            dir,
            stp,
            dir === 1 ? -1 : 1,
          );
          const trail1 = trailingPlan(risk);
          const trail2 = trailingPlan(risk * 2);
          if (fixedOutcome !== "ambiguous" && trail1 && trail2) {
            const signed = fwd * dir;
            const recordTrailing = (
              row: SignalWalkForwardRow | undefined,
              r: number,
              targetFirst: boolean,
              resolved: boolean,
            ) => {
              if (!row) return;
              row.n++;
              row.sumFwd += signed;
              row.sumFwdSq += signed * signed;
              if (signed > 0) row.hits++;
              row.rN++;
              row.sumR += r;
              if (resolved) {
                row.barrierResolved++;
                if (targetFirst) row.barrierTargetFirst++;
              }
            };
            recordTrailing(
              trailingRows[0],
              fixedOutcome === "target"
                ? reward / risk
                : fixedOutcome === "invalidation"
                  ? -1
                  : (dir * (horizonClose - close)) / risk,
              fixedOutcome === "target",
              fixedOutcome !== "unresolved",
            );
            recordTrailing(
              trailingRows[1],
              trail1.r,
              trail1.targetFirst,
              trail1.resolved,
            );
            recordTrailing(
              trailingRows[2],
              trail2.r,
              trail2.targetFirst,
              trail2.resolved,
            );
          }
        }
      }
      // Paired fixed-multiple target + stop-width
      // counterfactuals (pre-registered 2026-12-13): the plan's
      // two basic dimensions, each scored against the standing
      // plan on the same sample and future. One generic plan
      // scorer: target first +reward/risk, stop first -1,
      // unresolved marked to the horizon close over the plan's
      // own risk; an ambiguous bar under ANY plan in a bundle
      // excludes the sample from the whole bundle so the pair
      // stays on identical samples.
      if (signal.target && signal.stop) {
        const tgt = signal.target.price;
        const stp = signal.stop.price;
        const risk = Math.abs(close - stp);
        const reward = Math.abs(tgt - close);
        if (risk > 0 && reward > 0 && (tgt - close) * dir > 0 && (stp - close) * dir < 0) {
          const horizonClose = daily[dIdx + barrierHorizon]?.c ?? close;
          const planR = (
            planTgt: number,
            planStp: number,
          ): { r: number; targetFirst: boolean; resolved: boolean } | null => {
            const outcome = firstTouchOutcome(
              daily,
              dIdx,
              barrierHorizon,
              planTgt,
              dir,
              planStp,
              dir === 1 ? -1 : 1,
            );
            if (outcome === "ambiguous") return null;
            const planRisk = Math.abs(close - planStp);
            return {
              r:
                outcome === "target"
                  ? Math.abs(planTgt - close) / planRisk
                  : outcome === "invalidation"
                    ? -1
                    : (dir * (horizonClose - close)) / planRisk,
              targetFirst: outcome === "target",
              resolved: outcome !== "unresolved",
            };
          };
          const signed = fwd * dir;
          const recordPlan = (
            row: SignalWalkForwardRow | undefined,
            plan: { r: number; targetFirst: boolean; resolved: boolean },
          ) => {
            if (!row) return;
            row.n++;
            row.sumFwd += signed;
            row.sumFwdSq += signed * signed;
            if (signed > 0) row.hits++;
            row.rN++;
            row.sumR += plan.r;
            if (plan.resolved) {
              row.barrierResolved++;
              if (plan.targetFirst) row.barrierTargetFirst++;
            }
          };
          const chosen = planR(tgt, stp);
          const fixed15 = planR(close + dir * risk * 1.5, stp);
          const fixed2 = planR(close + dir * risk * 2, stp);
          if (chosen && fixed15 && fixed2) {
            recordPlan(fixedTargetRows[0], chosen);
            recordPlan(fixedTargetRows[1], fixed15);
            recordPlan(fixedTargetRows[2], fixed2);
          }
          const wide = planR(tgt, close - dir * risk * 1.5);
          const tight = planR(tgt, close - dir * risk * 0.75);
          if (chosen && wide && tight) {
            recordPlan(stopWidthRows[0], chosen);
            recordPlan(stopWidthRows[1], wide);
            recordPlan(stopWidthRows[2], tight);
          }
        }
      }
      // Paired source counterfactual (pre-registered 2026-12-13):
      // both candidates scored on the same sample and future.
      if (signal.waveTarget && signal.swingTarget && signal.stop) {
        recordSigned(pairedRows[0], signal.waveTarget.price, signal.stop.price);
        recordSigned(pairedRows[1], signal.swingTarget.price, signal.stop.price);
      }
      if (signal.waveStop && signal.swingStop && signal.target) {
        recordSigned(pairedRows[2], signal.target.price, signal.waveStop.price);
        recordSigned(pairedRows[3], signal.target.price, signal.swingStop.price);
        // Post-cap pair: the same cap tradeSignal applies to the
        // chosen stop (distance beyond max(6%, 3xATR) -> 2xATR),
        // applied to each candidate so the comparison is between
        // the two plans the user would actually be shown.
        const atr = atrPct(slice);
        const capped = (price: number): number => {
          const distPct = (Math.abs(close - price) / close) * 100;
          if (distPct <= Math.max(6, atr * 3)) return price;
          const side = price < close ? -1 : 1;
          return close + side * close * (atr / 100) * 2;
        };
        recordSigned(pairedRows[4], signal.target.price, capped(signal.waveStop.price));
        recordSigned(pairedRows[5], signal.target.price, capped(signal.swingStop.price));
      }
      // Paired entry counterfactual (pre-registered 2026-12-13):
      // immediate close entry vs pullback limit entry on the same
      // sample, target, stop, and future. The pullback plan only
      // exists if price comes to it before the target; a missed
      // trade is R 0, not excluded, or waiting would look free.
      if (signal.pullbackEntry && signal.target && signal.stop) {
        const pull = signal.pullbackEntry.price;
        const tgt = signal.target.price;
        const stp = signal.stop.price;
        // Coherence is already enforced by tradeSignal (pullback
        // strictly between close and stop); re-check direction so
        // a malformed level can never enter the pair.
        if ((pull - close) * dir < 0 && (pull - stp) * dir > 0) {
          let enteredAt = -1;
          let missed = false;
          let ambiguous = false;
          for (let i = dIdx + 1; i <= dIdx + barrierHorizon; i++) {
            const b = daily[i];
            if (!b) break;
            const hitPull = dir === 1 ? b.l <= pull : b.h >= pull;
            const hitTgt = dir === 1 ? b.h >= tgt : b.l <= tgt;
            const hitStp = dir === 1 ? b.l <= stp : b.h >= stp;
            if (hitPull && hitStp) {
              ambiguous = true;
              break;
            }
            if (hitTgt && !hitPull) {
              missed = true;
              break;
            }
            if (hitPull) {
              enteredAt = i;
              break;
            }
          }
          if (!ambiguous) {
            const signed = fwd * dir;
            const imm = entryRows[0];
            const pul = entryRows[1];
            if (imm && pul) {
              for (const row of [imm, pul]) {
                row.n++;
                row.sumFwd += signed;
                row.sumFwdSq += signed * signed;
                if (signed > 0) row.hits++;
              }
              scoreBarrier(imm, dir, tgt, stp, close, dIdx);
              pul.rN++;
              if (missed || enteredAt < 0) {
                // Target first, or the level never came: no trade.
                // A missed trade still counts as target-first in
                // the barrier tally, or the pullback row's
                // 목표 선행 ratio would exclude exactly the samples
                // where waiting lost and read better than the
                // immediate row on a different denominator.
                pul.sumR += 0;
                if (missed) {
                  pul.barrierResolved++;
                  pul.barrierTargetFirst++;
                }
              } else {
                const outcome = firstTouchOutcome(
                  daily,
                  enteredAt,
                  dIdx + barrierHorizon - enteredAt,
                  tgt,
                  dir,
                  stp,
                  dir === 1 ? -1 : 1,
                );
                const risk = Math.abs(pull - stp);
                const horizonClose = daily[dIdx + barrierHorizon]?.c ?? pull;
                pul.sumR +=
                  outcome === "target"
                    ? Math.abs(tgt - pull) / risk
                    : outcome === "invalidation"
                      ? -1
                      : (dir * (horizonClose - pull)) / risk;
                if (outcome === "target" || outcome === "invalidation") {
                  pul.barrierResolved++;
                  if (outcome === "target") pul.barrierTargetFirst++;
                }
              }
            }
          }
        }
      }
    }
    const scoreIdx =
      signal.score <= -45 ? 0
      : signal.score <= -36 ? 1
      : signal.score <= -30 ? 2
      : signal.score <= -24 ? 3
      : signal.score <= -18 ? 4
      : signal.score < 18 ? 5
      : signal.score < 24 ? 6
      : signal.score < 30 ? 7
      : signal.score < 36 ? 8
      : signal.score < 45 ? 9
      : 10;
    const sRow = scoreRows[scoreIdx];
    if (sRow) {
      sRow.n++;
      sRow.sumFwd += fwd;
      sRow.sumFwdSq += fwd * fwd;
    }
  }
  if (evaluated === 0) return null;
  return {
    sampled,
    evaluated,
    horizonBars: horizon,
    barrierHorizonBars: barrierHorizon,
    meanFwdAll: sumFwdAll / evaluated,
    verdictRows,
    gateRows,
    scoreRows,
    confirmRows,
    planRows,
    sourceRows,
    rrRows,
    pairedRows,
    entryRows,
    gradeRows,
    nestedRows,
    exitRows,
    meanrevRows,
    partialRows,
    timeRows,
    phaseRows,
    gateSplitRows,
    agreeRows,
    trendRows,
    marginRows,
    stopDistRows,
    targetDistRows,
    chaseRows,
    volRows,
    volSurgeRows,
    pivotAgeRows,
    altRows,
    trailingRows,
    fixedTargetRows,
    stopWidthRows,
    stretchRows,
    climaxRows,
    streakRows,
    closeRows,
    gapRows,
    maDistRows,
    maSlopeRows,
    rsiRows,
    vwapDistRows,
    macdRows,
    vwmaSlopeRows,
    maCrossRows,
    breakoutRows,
    zRows,
    vwmaSideRows,
    invRows,
    volFactorRows,
    ma200Rows,
    stochRows,
    adxRows,
    bbRows,
    cciRows,
    sarRows,
    ichiRows,
    dmiRows,
    mfiRows,
    aroonRows,
    cmfRows,
    forceRows,
    tsiRows,
    chaikinRows,
    aoRows,
    vortexRows,
    obvRows,
    trixRows,
    uoRows,
    kstRows,
    cmoRows,
    rviRows,
    demRows,
    elderRows,
    stcRows,
    dpoRows,
    supertrendRows,
    smiRows,
    emvRows,
    klingerRows,
    fisherRows,
    wavetrendRows,
    repaint,
    altConfidence,
  };
}

/** Pool per-symbol signal walk-forwards into one aggregate (same
 *  row labels summed; meanFwdAll re-weighted by evaluated). */
export function poolSignalWalkForward(
  results: SignalWalkForwardResult[],
): SignalWalkForwardResult | null {
  const first = results[0];
  if (!first) return null;
  const poolRows = (pick: (r: SignalWalkForwardResult) => SignalWalkForwardRow[]) =>
    pick(first).map((row, i) => {
      const out = { ...row };
      for (const r of results.slice(1)) {
        const other = pick(r)[i];
        if (!other) continue;
        out.n += other.n;
        out.sumFwd += other.sumFwd;
        out.sumFwdSq += other.sumFwdSq;
        out.hits += other.hits;
        out.barrierResolved += other.barrierResolved;
        out.barrierTargetFirst += other.barrierTargetFirst;
        out.barrierExpected += other.barrierExpected;
        out.barrierVariance += other.barrierVariance;
        out.rN += other.rN;
        out.sumR += other.sumR;
      }
      return out;
    });
  const evaluated = results.reduce((s, r) => s + r.evaluated, 0);
  const sumFwdAll = results.reduce(
    (s, r) => s + (r.meanFwdAll ?? 0) * r.evaluated,
    0,
  );
  return {
    sampled: results.reduce((s, r) => s + r.sampled, 0),
    evaluated,
    horizonBars: first.horizonBars,
    barrierHorizonBars: first.barrierHorizonBars,
    meanFwdAll: evaluated > 0 ? sumFwdAll / evaluated : null,
    verdictRows: poolRows((r) => r.verdictRows),
    gateRows: poolRows((r) => r.gateRows),
    scoreRows: poolRows((r) => r.scoreRows),
    confirmRows: poolRows((r) => r.confirmRows),
    planRows: poolRows((r) => r.planRows),
    sourceRows: poolRows((r) => r.sourceRows),
    rrRows: poolRows((r) => r.rrRows),
    pairedRows: poolRows((r) => r.pairedRows),
    entryRows: poolRows((r) => r.entryRows),
    gradeRows: poolRows((r) => r.gradeRows),
    nestedRows: poolRows((r) => r.nestedRows),
    exitRows: poolRows((r) => r.exitRows),
    meanrevRows: poolRows((r) => r.meanrevRows),
    partialRows: poolRows((r) => r.partialRows),
    timeRows: poolRows((r) => r.timeRows),
    phaseRows: poolRows((r) => r.phaseRows),
    gateSplitRows: poolRows((r) => r.gateSplitRows),
    agreeRows: poolRows((r) => r.agreeRows),
    trendRows: poolRows((r) => r.trendRows),
    marginRows: poolRows((r) => r.marginRows),
    stopDistRows: poolRows((r) => r.stopDistRows),
    targetDistRows: poolRows((r) => r.targetDistRows),
    chaseRows: poolRows((r) => r.chaseRows),
    volRows: poolRows((r) => r.volRows),
    volSurgeRows: poolRows((r) => r.volSurgeRows),
    pivotAgeRows: poolRows((r) => r.pivotAgeRows),
    altRows: poolRows((r) => r.altRows),
    trailingRows: poolRows((r) => r.trailingRows),
    fixedTargetRows: poolRows((r) => r.fixedTargetRows),
    stopWidthRows: poolRows((r) => r.stopWidthRows),
    stretchRows: poolRows((r) => r.stretchRows),
    climaxRows: poolRows((r) => r.climaxRows),
    streakRows: poolRows((r) => r.streakRows),
    closeRows: poolRows((r) => r.closeRows),
    gapRows: poolRows((r) => r.gapRows),
    maDistRows: poolRows((r) => r.maDistRows),
    maSlopeRows: poolRows((r) => r.maSlopeRows),
    rsiRows: poolRows((r) => r.rsiRows),
    vwapDistRows: poolRows((r) => r.vwapDistRows),
    macdRows: poolRows((r) => r.macdRows),
    vwmaSlopeRows: poolRows((r) => r.vwmaSlopeRows),
    maCrossRows: poolRows((r) => r.maCrossRows),
    breakoutRows: poolRows((r) => r.breakoutRows),
    zRows: poolRows((r) => r.zRows),
    vwmaSideRows: poolRows((r) => r.vwmaSideRows),
    invRows: poolRows((r) => r.invRows),
    volFactorRows: poolRows((r) => r.volFactorRows),
    ma200Rows: poolRows((r) => r.ma200Rows),
    stochRows: poolRows((r) => r.stochRows),
    adxRows: poolRows((r) => r.adxRows),
    bbRows: poolRows((r) => r.bbRows),
    cciRows: poolRows((r) => r.cciRows),
    sarRows: poolRows((r) => r.sarRows),
    ichiRows: poolRows((r) => r.ichiRows),
    dmiRows: poolRows((r) => r.dmiRows),
    mfiRows: poolRows((r) => r.mfiRows),
    aroonRows: poolRows((r) => r.aroonRows),
    cmfRows: poolRows((r) => r.cmfRows),
    forceRows: poolRows((r) => r.forceRows),
    tsiRows: poolRows((r) => r.tsiRows),
    chaikinRows: poolRows((r) => r.chaikinRows),
    aoRows: poolRows((r) => r.aoRows),
    vortexRows: poolRows((r) => r.vortexRows),
    obvRows: poolRows((r) => r.obvRows),
    trixRows: poolRows((r) => r.trixRows),
    uoRows: poolRows((r) => r.uoRows),
    kstRows: poolRows((r) => r.kstRows),
    cmoRows: poolRows((r) => r.cmoRows),
    rviRows: poolRows((r) => r.rviRows),
    demRows: poolRows((r) => r.demRows),
    elderRows: poolRows((r) => r.elderRows),
    stcRows: poolRows((r) => r.stcRows),
    dpoRows: poolRows((r) => r.dpoRows),
    supertrendRows: poolRows((r) => r.supertrendRows),
    smiRows: poolRows((r) => r.smiRows),
    emvRows: poolRows((r) => r.emvRows),
    klingerRows: poolRows((r) => r.klingerRows),
    fisherRows: poolRows((r) => r.fisherRows),
    wavetrendRows: poolRows((r) => r.wavetrendRows),
    repaint: {
      transitions: results.reduce((s2, r) => s2 + r.repaint.transitions, 0),
      same: results.reduce((s2, r) => s2 + r.repaint.same, 0),
      advanced: results.reduce((s2, r) => s2 + r.repaint.advanced, 0),
      originChanged: results.reduce((s2, r) => s2 + r.repaint.originChanged, 0),
      directionFlipped: results.reduce(
        (s2, r) => s2 + r.repaint.directionFlipped,
        0,
      ),
      vanished: results.reduce((s2, r) => s2 + r.repaint.vanished, 0),
      appeared: results.reduce((s2, r) => s2 + r.repaint.appeared, 0),
      biasFlips: results.reduce((s2, r) => s2 + r.repaint.biasFlips, 0),
      signedFwdSum: results.reduce((s2, r) => s2 + r.repaint.signedFwdSum, 0),
      signedFwdN: results.reduce((s2, r) => s2 + r.repaint.signedFwdN, 0),
      groups: first.repaint.groups.map((g, i) => ({
        label: g.label,
        n: results.reduce((s2, r) => s2 + (r.repaint.groups[i]?.n ?? 0), 0),
        repaint: results.reduce(
          (s2, r) => s2 + (r.repaint.groups[i]?.repaint ?? 0),
          0,
        ),
      })),
    },
    altConfidence: {
      base: results.reduce((s2, r) => s2 + r.altConfidence.base, 0),
      baseHits: results.reduce((s2, r) => s2 + r.altConfidence.baseHits, 0),
      baseSignedSum: results.reduce(
        (s2, r) => s2 + r.altConfidence.baseSignedSum,
        0,
      ),
      baseRepaint: results.reduce(
        (s2, r) => s2 + r.altConfidence.baseRepaint,
        0,
      ),
      claimed: results.reduce((s2, r) => s2 + r.altConfidence.claimed, 0),
      claimedHits: results.reduce(
        (s2, r) => s2 + r.altConfidence.claimedHits,
        0,
      ),
      claimedSignedSum: results.reduce(
        (s2, r) => s2 + r.altConfidence.claimedSignedSum,
        0,
      ),
      claimedRepaint: results.reduce(
        (s2, r) => s2 + r.altConfidence.claimedRepaint,
        0,
      ),
      near: results.reduce((s2, r) => s2 + r.altConfidence.near, 0),
      nearHits: results.reduce((s2, r) => s2 + r.altConfidence.nearHits, 0),
      nearSignedSum: results.reduce(
        (s2, r) => s2 + r.altConfidence.nearSignedSum,
        0,
      ),
      nearRepaint: results.reduce(
        (s2, r) => s2 + r.altConfidence.nearRepaint,
        0,
      ),
    },
  };
}

export interface StabilityReading {
  weeksAgo: number;
  currentWave: string;
  phaseLabel: string;
  bias: 1 | 0 | -1;
  /** Same direction/kind/origin as today's 기준 카운트. */
  sameStructure: boolean;
  /** Same phase bias as today's 기준 카운트. */
  sameBias: boolean;
}

/**
 * Repaint check for the displayed 기준 카운트: rebuild it as of 4
 * and 8 weeks ago (same replay as the walk-forward check) and
 * compare structure identity and phase bias with today's count. A
 * count that was a different structure a month ago has repainted
 * recently and is that much less settled, whatever its rule fit.
 * Displayed as stability information; whether stable counts
 * actually performed better is measured by the walk-forward
 * `stability` breakdown, not assumed here. Returns [] without
 * enough weekly+monthly history.
 */
export function referenceStabilityReadings(
  weeklyBars: Bar[] | undefined,
  monthlyBars: Bar[] | undefined,
  dailyBars: Bar[] | undefined,
  sensitivity: Sensitivity,
): StabilityReading[] {
  if (!weeklyBars?.length || !monthlyBars?.length) return [];
  const weekly = cleanBarsForAnalysis(weeklyBars);
  const monthly = cleanBarsForAnalysis(monthlyBars);
  const daily = dailyBars?.length ? cleanBarsForAnalysis(dailyBars) : [];
  if (weekly.length < 60 || monthly.length < 24) return [];
  // "Now" must be the DISPLAYED 기준 카운트, built exactly as the
  // app builds it (full monthly bars including the forming month,
  // full daily fine bars). Replaying it through referenceCountAt
  // instead — completed months only — produced a different count
  // on 005930.KS (상승 bias vs displayed 하락 3파), so the
  // stability verdict compared the past against a count nobody
  // was looking at. Past cutoffs keep the completed-month replay:
  // that is the no-lookahead reconstruction of what was knowable
  // then, same as the walk-forward check.
  const parentNow = elliott(monthly, sensitivity, { fineBars: weekly });
  const now = nestedChildCount(
    weekly,
    parentNow,
    "월봉 최상위 파동",
    monthly,
    daily.length ? daily : undefined,
    sensitivity,
  );
  if (!now) return [];
  const nowKey = countStructureKey(now);
  const nowBias = wavePhase(now).bias;
  const out: StabilityReading[] = [];
  for (const weeksAgo of [4, 8]) {
    const cutoff = weekly.length - 1 - weeksAgo;
    if (cutoff < 40) continue;
    const then = referenceCountAt(weekly, monthly, daily, cutoff, sensitivity).el;
    if (!then) continue;
    const phase = wavePhase(then);
    out.push({
      weeksAgo,
      currentWave: then.currentWave,
      phaseLabel: phase.label,
      bias: phase.bias,
      sameStructure: countStructureKey(then) === nowKey,
      sameBias: phase.bias === nowBias,
    });
  }
  return out;
}

/**
 * The parent degree's leg the child must subdivide. When the parent's
 * last pivot is still provisional that is the current leg. When it
 * already CONFIRMED — the parent scan stopped there because extending
 * scored worse or broke a rule, yet price has moved on — the leg is
 * the forming NEXT leg starting at that pivot (next label in the
 * sequence; after a completed C/E/Z correction, wave 1 of the new
 * cycle in the parent direction). The old behavior treated a
 * confirmed parent leg as "parent complete" and let the child
 * recount freely: measured live, the weekly reference count then
 * became a stale standalone structure (SOL/META/005930 직전 구조)
 * contradicting the monthly background, and strict daily/4h
 * subdivision returned null (세분 미확정) on 17/58 degree slots even
 * though a forming leg was right there to subdivide.
 */
export function parentLegOf(
  parent: ElliottResult,
  parentBars: Bar[] | undefined,
  childBars: Bar[] | undefined,
): ParentLeg | null {
  const a = parent.points[parent.points.length - 2];
  const b = parent.points[parent.points.length - 1];
  if (!a || !b) return null;
  const span =
    parentBars && parentBars[a.idx + 1] && parentBars[a.idx]
      ? (parentBars[a.idx + 1]?.t ?? a.t) - a.t
      : parentBars && parentBars[a.idx] && parentBars[a.idx - 1]
        ? a.t - (parentBars[a.idx - 1]?.t ?? a.t)
        : 0;
  const triangleParent = (parent.correction?.type ?? "").includes("삼각형");
  if (b.provisional) {
    return {
      label: b.label,
      startT: a.t,
      endT: b.t,
      startPrice: a.price,
      endPrice: b.price,
      parentDirection: parent.direction,
      provisional: true,
      startToleranceSec: Math.max(3600, span),
      structureKind:
        triangleParent && ["A", "C", "D", "E"].includes(b.label)
          ? "corrective"
          : undefined,
    };
  }
  const labels = parent.points.map((p) => p.label);
  const combination =
    labels.includes("W") || (parent.correction?.type ?? "").includes("복합");
  let next: string;
  switch (b.label) {
    case "1": next = "2"; break;
    case "2": next = "3"; break;
    case "3": next = "4"; break;
    case "4": next = "5"; break;
    case "5": next = "A"; break;
    case "A": next = "B"; break;
    case "B": next = "C"; break;
    case "C": next = triangleParent ? "D" : combination ? "X" : "1"; break;
    case "D": next = "E"; break;
    case "W": next = "X"; break;
    case "X": next = labels.includes("Y") ? "Z" : "Y"; break;
    case "Y": next = "X"; break;
    default: next = "1"; break; // E / Z: correction complete, new cycle
  }
  const withDir = ["1", "3", "5", "B", "D", "X"].includes(next);
  const legDir = (withDir ? parent.direction : -parent.direction) as 1 | -1;
  // Forming leg's current extreme from the child bars since the
  // confirmed pivot: containment must span where price actually went,
  // not just the latest close (a C leg that already traveled far and
  // bounced would otherwise reject its own subdivision pivots).
  let extreme = b.price;
  let lastT = b.t;
  if (childBars) {
    for (const bar of childBars) {
      if (bar.t < b.t - Math.max(3600, span)) continue;
      lastT = Math.max(lastT, bar.t);
      extreme =
        legDir === 1 ? Math.max(extreme, bar.h) : Math.min(extreme, bar.l);
    }
    const close = childBars[childBars.length - 1]?.c;
    if (extreme === b.price && close != null && close !== b.price) {
      extreme = close;
    }
  }
  if (extreme === b.price) extreme = b.price * (1 + legDir * 0.001);
  return {
    label: next,
    startT: b.t,
    endT: lastT,
    startPrice: b.price,
    endPrice: extreme,
    parentDirection: parent.direction,
    provisional: true,
    forming: true,
    formingFrom: b.label,
    startToleranceSec: Math.max(3600, span),
    structureKind:
      triangleParent && ["A", "C", "D", "E"].includes(next)
        ? "corrective"
        : undefined,
  };
}

/**
 * Does a free (non-nested) count actually agree with the parent?
 * Measured live, 9 of 13 "standalone conflict" weekly counts were the
 * monthly structure recounted at weekly resolution — often degree-
 * shifted (monthly wave 3-5 read as weekly 1-3, then a fresh 4-5) but
 * with the impulse end and correction pivots at identical prices and
 * the same current-position judgment. Labeling those 충돌 excluded
 * the monthly degree from the alignment verdict and warned about a
 * disagreement that does not exist. Agreement requires the same
 * direction, both counts in their correction, and at least three
 * shared pivot prices (impulse end + correction pivots).
 */
function agreesWithParent(
  free: ElliottResult,
  parent: ElliottResult,
): boolean {
  if (free.kind !== "impulse" || parent.kind !== "impulse") return false;
  if (free.direction !== parent.direction) return false;
  const inCorrection = (el: ElliottResult) =>
    el.points.some((p) => p.label === "A" || p.label === "W");
  if (!inCorrection(free) || !inCorrection(parent)) return false;
  const usedParent = new Set<number>();
  let shared = 0;
  for (const fp of free.points) {
    if (!(fp.price > 0)) continue;
    for (let i = 0; i < parent.points.length; i++) {
      if (usedParent.has(i)) continue;
      const pp = parent.points[i];
      if (pp && pp.price > 0 && Math.abs(lp(fp.price) - lp(pp.price)) < 0.02) {
        usedParent.add(i);
        shared++;
        break;
      }
    }
  }
  return shared >= 3;
}

/**
 * Child-degree count nested inside the parent leg (see parentLegOf).
 * Strict mode (daily/4h subdivision of the unified reference count)
 * never recounts independently: no rule-satisfying subdivision means
 * null, shown as 세분 미확정. Non-strict mode (weekly inside monthly)
 * may yield to a standalone count ONLY when that count is live —
 * provisional last pivot, not stale — and fits far better. A stale or
 * confirmed-ending standalone count never replaces a live nested
 * count, even a two-point first-leg one: measured live, that swap
 * turned the SOL/META/005930/ETH reference count into a 직전 구조
 * contradicting the monthly leg it was supposed to subdivide, and
 * left daily/4h with nothing to subdivide. The standalone count is
 * surfaced as an alternate with the reason instead.
 */
export function nestedChildCount(
  childBars: Bar[] | undefined,
  parent: ElliottResult | null,
  parentLabel: string,
  parentBars: Bar[] | undefined,
  fineBars: Bar[] | undefined,
  sensitivity: Sensitivity,
  strict = false,
): ElliottResult | null {
  if (!childBars?.length) return null;
  childBars = cleanBarsForAnalysis(childBars);
  if (fineBars) fineBars = cleanBarsForAnalysis(fineBars);
  if (parentBars) parentBars = cleanBarsForAnalysis(parentBars);
  const leg = parent ? parentLegOf(parent, parentBars, childBars) : null;
  if (!parent || !leg) {
    return strict ? null : elliott(childBars, sensitivity, { fineBars });
  }
  let activeLeg: ParentLeg = leg;
  const standalone = (free: ElliottResult | null): ElliottResult | null => {
    if (!free) return null;
    const agreeing = agreesWithParent(free, parent);
    return {
      ...free,
      nested: {
        parentLabel,
        legLabel: activeLeg.label,
        nested: false,
        structure: agreeing
          ? "상위와 동일 구조"
          : free.kind === "corrective"
            ? "조정 구조"
            : "추진 구조",
        state: agreeing ? ("agreeing" as const) : ("standalone" as const),
      },
    };
  };
  const formingNoteOf = (l: ParentLeg): string | null =>
    l.forming
      ? l.label === l.formingFrom
        ? `상위 ${parentLabel} 카운트가 ${l.label}파 종점을 일찍 확정했지만 가격이 그 방향으로 더 진행해, ${l.label}파 연장 구간 안에서 세분한 카운트입니다 — 상위 카운트의 ${l.label}파 종점은 잠정입니다.`
        : `상위 ${parentLabel} 카운트의 ${l.formingFrom}파 피벗이 확정돼, 다음 ${l.label}파 형성 구간 안에서 세분한 카운트입니다 — 상위 카운트가 그 구간을 아직 라벨로 확정하지 않았으니 형성 구간 라벨은 잠정입니다.`
      : null;
  const wrapNested = (
    constrained: ElliottResult,
    alternates: ElliottResult["alternates"],
    extraFlags: string[],
  ): ElliottResult => ({
    ...constrained,
    alternates,
    flags: [
      ...constrained.flags,
      ...[formingNoteOf(activeLeg)].filter((n): n is string => n != null),
      ...extraFlags,
      ...(parent.score < 40
        ? [
            `상위 ${parentLabel} 카운트 규칙 적합이 ${parent.score}로 낮아 중첩 제약의 신뢰도가 낮습니다 — 별도 카운트 대안을 함께 보세요.`,
          ]
        : []),
    ],
    nested: {
      parentLabel,
      legLabel: activeLeg.label,
      nested: true,
      structure:
        constrained.points.length > 2
          ? constrained.kind === "corrective"
            ? `조정 구조 · ${constrained.correction?.type ?? "A-B-C"}`
            : "추진 1~5 구조"
          : constrained.kind === "corrective"
            ? "조정 A-B-C 구조 (첫 다리 형성 중)"
            : "추진 1~5 구조 (1파 형성 중)",
      state: "nested" as const,
    },
  });
  const injectFreeAlternate = (
    constrained: ElliottResult,
    free: ElliottResult,
  ): { alternates: ElliottResult["alternates"]; note: string } => ({
    alternates: [
      {
        direction: free.direction,
        bias: wavePhase(free).bias,
        currentWave: `별도 카운트: ${free.currentWave}`,
        score: free.score,
        total: Math.round(free.scoreParts.total),
        parts: free.scoreParts,
        staleBars: free.staleBars,
        unexplainedMovePct: free.unexplainedMovePct,
        points: free.points.map((pt) => ({
          label: pt.label,
          t: pt.t,
          price: pt.price,
        })),
        originT: free.points[0]?.t ?? 0,
        originPrice: free.points[0]?.price ?? 0,
        invalidation: free.invalidation
          ? {
              price: free.invalidation.price,
              label: free.invalidation.label,
              kind: free.invalidation.kind,
              breakDir: free.invalidation.breakDir,
            }
          : null,
        target:
          free.targets[0]?.dir != null
            ? { price: free.targets[0].price, dir: free.targets[0].dir }
            : null,
      },
      ...constrained.alternates,
    ].slice(0, 3),
    note: agreesWithParent(free, parent)
      ? `별도 카운트(${free.currentWave})는 상위 ${parentLabel} 카운트와 같은 추진·조정 구조를 이 시간봉 해상도로 다시 센 것으로, 위치 판단은 상위와 일치합니다. 선택 카운트는 그 구조의 현재 구간 세분입니다.`
      : `상위 ${parentLabel} ${activeLeg.label}파 구간 중첩 제약을 벗어난 별도 카운트(${free.currentWave})의 규칙 적합 ${free.score}·순위값 ${Math.round(free.scoreParts.total)}가 선택 카운트(적합 ${constrained.score}·순위값 ${Math.round(constrained.scoreParts.total)})보다 높습니다 — 선택 카운트는 순위값이 아니라 상위 등급과의 정합성 때문에 우선 표시한 것이니, 상위 카운트가 틀렸을 가능성을 함께 보세요.`,
  });

  let constrained = elliott(childBars, sensitivity, {
    parentLeg: leg,
    fineBars,
  });
  if (!constrained && leg.forming) {
    // The parent scan may have stopped at its last pivot too early:
    // price kept going in that leg's direction, so the forming
    // next-leg reading finds nothing while the leg itself is still
    // extending (XRP weekly C end confirmed Nov 16, price fell
    // another 22% — daily subdivision inside the "new cycle" leg
    // was null). Retry inside the last leg extended to the current
    // extreme; only a live candidate counts, so a truly completed
    // leg does not resurrect a stale subdivision.
    const a = parent.points[parent.points.length - 2];
    const b = parent.points[parent.points.length - 1];
    if (a && b) {
      const legDir: 1 | -1 = b.price > a.price ? 1 : -1;
      let extreme = b.price;
      for (const bar of childBars) {
        if (bar.t < a.t - (leg.startToleranceSec ?? 3600)) continue;
        extreme =
          legDir === 1 ? Math.max(extreme, bar.h) : Math.min(extreme, bar.l);
      }
      const triangleParent = (parent.correction?.type ?? "").includes("삼각형");
      const extendedLeg: ParentLeg = {
        label: b.label,
        startT: a.t,
        endT: childBars[childBars.length - 1]?.t ?? b.t,
        startPrice: a.price,
        endPrice: extreme,
        parentDirection: parent.direction,
        provisional: true,
        forming: true,
        formingFrom: b.label,
        startToleranceSec: leg.startToleranceSec,
        structureKind:
          triangleParent && ["A", "C", "D", "E"].includes(b.label)
            ? "corrective"
            : undefined,
      };
      const retry = elliott(childBars, sensitivity, {
        parentLeg: extendedLeg,
        fineBars,
      });
      if (
        retry &&
        retry.provisionalLast &&
        retry.unexplainedMovePct <= retry.thresholdPct * 1.5
      ) {
        constrained = retry;
        activeLeg = extendedLeg;
      }
    }
  }
  if (strict) {
    return constrained
      ? wrapNested(constrained, constrained.alternates, [])
      : null;
  }
  // A standalone count that is not stale (it still explains current
  // price, whether its last pivot is provisional or a just-completed
  // correction awaiting transition) and beats the nested count by a
  // wide margin is not a subdivision dispute: the parent leg and the
  // free structure are the SAME degree competing, and forcing the
  // child into the parent's young last leg demotes it two degrees —
  // measured live, 11/29 weekly reference counts were 3-point
  // corrective stubs (fit ~40, origin weeks ago) while a grand
  // weekly structure (fit 58-95, origin years ago) sat in the
  // alternates. The reference count the user sees on every timeframe
  // must be that grand structure; the parent conflict is flagged and
  // the nested reading kept as an alternate. A stale free count
  // (직전 구조, unexplained move beyond 1.5x threshold) never yields:
  // that swap is what previously turned the reference into a dead
  // structure contradicting the parent leg.
  const freeNotStale = (free: ElliottResult) =>
    free.staleBars < 15 &&
    free.unexplainedMovePct <= free.thresholdPct * 1.5 &&
    !free.currentWave.includes("직전 구조");
  // The nested count itself can be the dead structure: when the
  // parent count ended long ago, its last leg traps the child in an
  // old window (SOL weekly: triangle ending 2024-09, 117 bars stale,
  // while the free count ended 5 bars ago) and the reference count
  // draws entirely off the visible chart. A nested count that is
  // stale by the engine's own definition (>=15 bars past its last
  // pivot) must yield to a free count whose last pivot is at least
  // 10 bars fresher, even if that free count is itself a completed
  // structure — it is still the reading that reaches current price.
  // Survey 2026-12-16 (199-symbol catalog): 8 symbols had a nested
  // reference >180 days stale with a much fresher free count.
  const staleNestedYields = (
    free: ElliottResult | null,
    nestedCount: ElliottResult,
  ): boolean =>
    free != null &&
    free.points.length >= 3 &&
    nestedCount.staleBars >= 15 &&
    free.staleBars + 10 <= nestedCount.staleBars;
  const yieldToFree = (
    free: ElliottResult,
    nestedCount: ElliottResult,
    staleYield = false,
  ): ElliottResult => {
    const base = standalone(free);
    if (!base) return free;
    return {
      ...base,
      alternates: [
        {
          direction: nestedCount.direction,
          bias: wavePhase(nestedCount).bias,
          currentWave: `중첩 카운트: ${nestedCount.currentWave}`,
          score: nestedCount.score,
          total: Math.round(nestedCount.scoreParts.total),
          parts: nestedCount.scoreParts,
          staleBars: nestedCount.staleBars,
          unexplainedMovePct: nestedCount.unexplainedMovePct,
          points: nestedCount.points.map((pt) => ({
            label: pt.label,
            t: pt.t,
            price: pt.price,
          })),
          originT: nestedCount.points[0]?.t ?? 0,
          originPrice: nestedCount.points[0]?.price ?? 0,
          invalidation: nestedCount.invalidation
            ? {
                price: nestedCount.invalidation.price,
                label: nestedCount.invalidation.label,
                kind: nestedCount.invalidation.kind,
                breakDir: nestedCount.invalidation.breakDir,
              }
            : null,
          target:
            nestedCount.targets[0]?.dir != null
              ? { price: nestedCount.targets[0].price, dir: nestedCount.targets[0].dir }
              : null,
        },
        ...free.alternates,
      ].slice(0, 3),
      flags: [
        ...free.flags,
        staleYield
          ? `상위 ${parentLabel} ${activeLeg.label}파 구간 안의 중첩 카운트는 마지막 피벗이 ${nestedCount.staleBars}봉 전이라 현재 구간을 설명하지 못해, 마지막 피벗이 ${free.staleBars}봉 전인 이 별도 카운트(적합 ${free.score})를 기준 카운트로 우선 표시합니다 — 상위 카운트가 오래전에 끝난 구조일 가능성을 함께 보세요. 중첩 카운트는 대안으로 남겼습니다.`
          : base.nested?.state === "agreeing"
            ? `이 카운트는 상위 ${parentLabel} 카운트와 같은 추진·조정 구조(추진 종점·조정 피벗 가격 일치)를 이 시간봉 해상도로 다시 센 것으로, 등급 충돌이 아니라 같은 위치 판단입니다. 피벗이 더 정밀해 기준 카운트로 표시하고, 현재 구간 세분 카운트(적합 ${nestedCount.score})는 대안으로 남겼습니다.`
            : `상위 ${parentLabel} ${activeLeg.label}파 구간 안에 세분하면 규칙 적합 ${nestedCount.score}·순위값 ${Math.round(nestedCount.scoreParts.total)}의 작은 구조만 남고, 구간을 벗어난 이 카운트(적합 ${free.score}·순위값 ${Math.round(free.scoreParts.total)})가 훨씬 강해 기준 카운트로 우선 표시합니다 — 상위 카운트와 등급이 충돌하니 상위 카운트가 틀렸을 가능성을 함께 보세요. 중첩 카운트는 대안으로 남겼습니다.`,
      ],
    };
  };
  if (constrained && constrained.points.length > 2) {
    // Nesting keeps degree coherence, but when a standalone count
    // fits the rules far better, hiding it misleads: surface it as
    // the first alternate so the conflict is visible — and when the
    // gap is wide and the free count is a live grand structure, it
    // becomes the primary (see yieldToFree above).
    let alternates = constrained.alternates;
    const notes: string[] = [];
    // Round 13 (bench/PREREG.md, adopted): always read the free count so
    // the other-degree interpretation can stand as an alternate.
    {
      const free = elliott(childBars, sensitivity, { fineBars });
      if (free && staleNestedYields(free, constrained)) {
        return yieldToFree(free, constrained, true);
      }
      if (
        free &&
        free.points.length >= 6 &&
        freeNotStale(free) &&
        free.score >= constrained.score + 15 &&
        free.scoreParts.total >= constrained.scoreParts.total + 28
      ) {
        return yieldToFree(free, constrained);
      }
      if (
        free &&
        free.points.length >= 4 &&
        free.score >= constrained.score + 15 &&
        !alternates.some(
          (a) =>
            a.direction === free.direction &&
            Math.abs(a.originPrice - (free.points[0]?.price ?? 0)) < 1e-9,
        )
      ) {
        const injected = injectFreeAlternate(constrained, free);
        alternates = injected.alternates;
        notes.push(injected.note);
      } else if (
        free &&
        free.points.length >= 4 &&
        (free.direction !== constrained.direction ||
          Math.abs((free.points[0]?.t ?? 0) - (constrained.points[0]?.t ?? 0)) > 14 * 86400) &&
        !alternates.some(
          (a) =>
            a.direction === free.direction &&
            Math.abs(a.originT - (free.points[0]?.t ?? 0)) <= 14 * 86400,
        )
      ) {
        // Round 13 (adopted): the reading outside the parent-leg
        // constraint is the other-degree interpretation Elliott
        // practice keeps as an alternate, even when it does not fit
        // better. Total alternates stay at two. Holdout (S&P, Brent,
        // BTC): rewritten counts already shown as an alternate 53
        // more, 0 fewer; primary count unchanged.
        alternates = injectFreeAlternate(constrained, free).alternates.slice(0, 2);
      }
    }
    return wrapNested(constrained, alternates, notes);
  }
  const free = elliott(childBars, sensitivity, { fineBars });
  if (constrained) {
    if (free && staleNestedYields(free, constrained)) {
      return yieldToFree(free, constrained, true);
    }
    // Two-point nested count (first leg forming inside the parent
    // leg). Yield only to a LIVE standalone count that fits far
    // better; a stale/confirmed-ending one is the previous structure,
    // not the current position, however well it fits.
    const freeLive =
      free != null &&
      free.provisionalLast &&
      free.staleBars < 15 &&
      free.unexplainedMovePct <= free.thresholdPct * 1.5;
    if (
      free &&
      freeLive &&
      free.points.length >= 4 &&
      free.score >= constrained.score + 8
    ) {
      return standalone(free);
    }
    // A just-completed grand cycle (confirmed last pivot, price still
    // near it) is current-position information, not a stale structure:
    // when it dwarfs the two-point nested stub, yield the same way
    // (PLTR/TSLA weekly: nested fit 36-37 vs completed free fit
    // 86-95). Stale free counts still never yield.
    if (
      free &&
      free.points.length >= 6 &&
      freeNotStale(free) &&
      free.score >= constrained.score + 20 &&
      free.scoreParts.total >= constrained.scoreParts.total + 35
    ) {
      return yieldToFree(free, constrained);
    }
    if (free && free.points.length >= 4 && free.score >= constrained.score + 15) {
      const injected = injectFreeAlternate(constrained, free);
      return wrapNested(constrained, injected.alternates, [injected.note]);
    }
    return wrapNested(constrained, constrained.alternates, []);
  }
  return standalone(free);
}

/** Coarse phase of a count, for multi-timeframe alignment. */
export function wavePhase(el: ElliottResult): {
  kind: "impulse" | "correction" | "late";
  bias: 1 | 0 | -1;
  label: string;
} {
  const dir = el.direction;
  // A count that no longer explains current price must not vote in
  // the multi-timeframe alignment as if it were the current phase.
  if (
    !el.provisionalLast &&
    (el.staleBars >= 15 || el.unexplainedMovePct > el.thresholdPct * 1.5)
  ) {
    return { kind: "late", bias: 0, label: "직전 구조 · 새 구조 미확정" };
  }
  if (el.kind === "corrective") {
    // Strategic bias depends on WHICH parent leg this subdivides,
    // matching the impulse reading of the same position (last=B
    // votes against the impulse, last=C votes with it): inside a
    // 2/4 pullback or a finishing C/E leg the next move favors the
    // parent trend, but inside an A leg (correction starting) or a
    // B leg (countertrend bounce before the C leg) it favors the
    // correction. The old A/C grouping had B and C exactly backwards
    // — a child count inside a weekly B bounce voted bullish while
    // the weekly count itself, read as an impulse in its B wave,
    // voted bearish, so the alignment flipped with the degree shown.
    const legLabel = el.nested?.nested ? el.nested.legLabel : null;
    const inCorrectionLeg =
      legLabel === "A" || legLabel === "B" || legLabel === "W" ||
      legLabel === "X" || legLabel === "Y";
    const finishing = legLabel === "C" || legLabel === "E" || legLabel === "Z";
    return {
      kind: "correction",
      bias: inCorrectionLeg ? ((dir === 1 ? -1 : 1) as 1 | -1) : dir,
      label: inCorrectionLeg
        ? dir === 1
          ? "조정 진행"
          : "반등 조정"
        : finishing
          ? dir === 1
            ? "조정 마무리"
            : "반등 마무리"
          : dir === 1
            ? "상승 속 눌림"
            : "하락 속 반등",
    };
  }
  const last = el.points[el.points.length - 1]?.label ?? "";
  if (last === "1" || last === "3") {
    return { kind: "impulse", bias: dir, label: dir === 1 ? "상승 추진" : "하락 추진" };
  }
  if (last === "2" || last === "4") {
    return { kind: "correction", bias: dir, label: dir === 1 ? "상승 속 눌림" : "하락 속 반등" };
  }
  if (last === "5") {
    return { kind: "late", bias: 0, label: dir === 1 ? "추진 말단" : "하락 말단" };
  }
  if (
    last === "A" ||
    last === "B" ||
    last === "W" ||
    last === "X" ||
    (last === "Y" && (el.correction?.type ?? "").startsWith("삼중"))
  ) {
    // X is the countertrend bounce inside a combination, before the
    // next corrective leg (Y/Z) — same strategic sign as B.
    return {
      kind: "correction",
      bias: dir === 1 ? -1 : 1,
      label: dir === 1 ? "조정 진행" : "반등 조정",
    };
  }
  // C/D/E/Z: correction finishing, next impulse favors the original direction.
  return { kind: "late", bias: dir, label: dir === 1 ? "조정 마무리" : "반등 마무리" };
}

/** The strongest alternate whose next-wave bias opposes the
 *  primary's and whose rule fit is within 6 points of the
 *  primary's (fit gap <= 6, alternate ahead included) — the
 *  near-tie state where which count is right is decided by
 *  the next pivot confirmation. A same-direction alternate
 *  is the same reading at another origin and does not count.
 *  Boundary (exactly primary fit - 6) counts as near. The
 *  6-point boundary matches the existing close-alternate
 *  flag. The pre-registered EN+EO test (2026-12-14,
 *  DATA-PLAN.md; 25 symbols, 531 base claims) suspended the
 *  claim in this state and read WORSE on both axes — hit
 *  49.9% vs 50.5% current, repaint 55.7% vs 55.6% — so no
 *  confidence display or vote discount was applied and the
 *  axis is closed; this stays as walk-forward
 *  instrumentation only. */
export function nearOpposingAlternate(
  el: ElliottResult,
): AlternateCount | null {
  const bias = wavePhase(el).bias;
  if (bias === 0) return null;
  let best: AlternateCount | null = null;
  for (const a of el.alternates) {
    if (a.bias * bias < 0 && a.score >= el.score - 6) {
      if (!best || a.score > best.score) best = a;
    }
  }
  return best;
}

export interface SensitivityReading {
  sensitivity: Sensitivity;
  currentWave: string;
  phaseLabel: string;
  bias: 1 | 0 | -1;
  score: number;
  subdivisionGrade: ElliottResult["subdivisionGrade"];
}

/**
 * The 기준 카운트 rebuilt at all three sensitivities, for the
 * stability line under the wave panel. Sensitivity repaint is a
 * standing limit (the reference label changes with the zigzag
 * threshold on many symbols), so the other readings are shown next
 * to the chosen one instead of hidden behind the toggle. Measured
 * live 2026-12-13 (24 symbols, 기준 카운트 walk-forward): all-three
 * phase-bias agreement carried excess +4.3 over 83 resolved but
 * only pre-2020 (+5.3/47; 2020+ -1.0/36), and exact-wave agreement
 * was non-monotonic (2-of-3 beat 3-of-3) — so this is displayed as
 * stability information and deliberately does NOT change the trade
 * signal vote. Returns [] without weekly+monthly bars.
 */
export function referenceSensitivityReadings(
  weeklyBars: Bar[] | undefined,
  monthlyBars: Bar[] | undefined,
  dailyBars: Bar[] | undefined,
): SensitivityReading[] {
  if (!weeklyBars?.length || !monthlyBars?.length) return [];
  const out: SensitivityReading[] = [];
  for (const sensitivity of ["coarse", "normal", "fine"] as Sensitivity[]) {
    const parent = elliott(monthlyBars, sensitivity, { fineBars: weeklyBars });
    const el = nestedChildCount(
      weeklyBars,
      parent,
      "월봉 최상위 파동",
      monthlyBars,
      dailyBars,
      sensitivity,
    );
    if (!el) continue;
    const phase = wavePhase(el);
    out.push({
      sensitivity,
      currentWave: el.currentWave,
      phaseLabel: phase.label,
      bias: phase.bias,
      score: el.score,
      subdivisionGrade: el.subdivisionGrade,
    });
  }
  return out;
}

// ---------------------------------------------------------- past cycles --

export interface ElliottCycle {
  direction: 1 | -1;
  /** Rule-fit score (no recency/magnitude bonuses). */
  score: number;
  complete: boolean; // reached C or E (full 1~5 + correction)
  diagonal: boolean;
  diagonalType: string | null;
  /** Correction form (지그재그/플랫/삼각형/러닝 삼각형…), null for an
   *  impulse-only cycle. A running triangle's B/A can exceed the
   *  single-correction cap; without this label it reads as a rule
   *  exception the chain silently allowed. */
  correctionType: string | null;
  points: { label: string; idx: number; t: number; price: number }[];
}

/**
 * Past completed Elliott cycles chained into the current count, oldest
 * first, reaching as far back toward the first bar as the rules allow.
 *
 * Built BACKWARD from the current count's origin pivot so the history
 * actually connects to the present. Only COMPLETE structures are chain
 * links: a full impulse (1~5), impulse + A~C, or impulse + triangle
 * A~E. A cycle ending mid-correction (A or B) is never a boundary —
 * the next cycle would start from an unfinished correction. Direction
 * alternation follows from pivot alternation plus completeness; a
 * direction flip right after a complete A~C is penalized (reversal
 * needs stronger evidence). Stretches with no rule-satisfying cycle
 * become labeled connector gaps instead of being forced.
 */
export function elliottHistory(
  bars: Bar[],
  sensitivity: Sensitivity,
  beforeIdx: number,
  fineBars?: Bar[],
  sharedLegCacheIn?: Map<string, LegAnalysis>,
): ElliottCycle[] {
  if (bars.length < 60 || beforeIdx < 30) return [];
  bars = cleanBarsForAnalysis(bars);
  if (fineBars) fineBars = cleanBarsForAnalysis(fineBars);
  const baseThreshold = thresholdFor(bars, sensitivity, true);

  // Dynamic programming over pivot positions: maximize explained
  // coverage + rule fit, instead of greedy backward chaining that can
  // strand the chain years short of the present. Edges are accepted
  // complete cycles gathered at EIGHT ZigZag resolutions (a cycle
  // invisible at one threshold because of an extra internal pivot is
  // visible at another); single-position gap edges cost a penalty.
  // State carries the previous cycle's direction/completeness for
  // flip penalties.
  interface Edge {
    startIdx: number;
    endIdx: number;
    L: number;
    cand: Candidate;
    reward: number;
  }
  const edges: Edge[] = [];
  const positionSet = new Set<number>();
  const seenEdge = new Set<string>();
  const sharedLegCache = sharedLegCacheIn ?? new Map<string, LegAnalysis>();
  for (const { mult, thresholdPct } of resolutionsFor(bars, baseThreshold)) {
    const pivots = zigzag(bars, thresholdPct);
    const ctx = makeCtx(bars, thresholdPct, fineBars, sharedLegCache);
    for (const p of pivots) {
      if (p.idx <= beforeIdx) positionSet.add(p.idx);
    }
    for (let e = 5; e < pivots.length; e++) {
      const endPivot = pivots[e];
      if (!endPivot || endPivot.idx > beforeIdx) continue;
      for (const L of [6, 9, 11]) {
        const s = e - L + 1;
        if (s < 0) continue;
        const slice = pivots.slice(s, e + 1);
        const startIdx = slice[0]?.idx ?? 0;
        const endIdx = endPivot.idx;
        const sig = `${startIdx}:${endIdx}:${L}`;
        if (seenEdge.has(sig)) continue;
        const cand = scoreCandidate(slice, ctx, {
          asOfIdx: endIdx + 1,
          includesLivePivot: false,
          minImpulseMult: 1.6,
          diagonalAllowed: true,
          diagonalPositionKnown: false,
          baseThresholdPct: baseThreshold,
          resolutionMult: mult,
        });
        if (!cand || cand.ruleScore < 33) continue;
        seenEdge.add(sig);
        const span = endIdx - startIdx;
        // Reward bars actually explained, not just pivot count: a long
        // stretch with few pivots is cheap to skip in pivot terms but
        // is exactly the history the chain claims to connect.
        const reward =
          cand.ruleScore +
          (L >= 9 ? 8 : 2) +
          Math.min(24, span * 0.08) -
          (cand.diagonal ? 6 : 0) +
          cand.magnitude * 0.3 -
          resolutionPenalty(mult) * 0.5;
        edges.push({ startIdx, endIdx, L, cand, reward });
      }
    }
  }
  // Merged edges: a past cycle whose smallest leg (X bounce, triangle
  // E) is finer than its motive legs' internal retracements exists at
  // no single threshold, so consecutive-pivot edges alone leave it as
  // a connector gap (SOL weekly explained only ~38% of its span).
  // Same merged generation as the live scan, but capped per origin so
  // every era contributes, complete lengths only (6/9/11), merge
  // penalty charged in the reward. Pre-ranked by span so the scoring
  // cap keeps the cycles that explain the most history.
  {
    const ctx = makeCtx(bars, baseThreshold, fineBars, sharedLegCache);
    const cap = thresholdCapPct(bars);
    const collected: { seq: MergedSeq; mult: number }[] = [];
    for (const mult of [0.55, 0.8, 1.05, 1.62]) {
      const thresholdPct = Math.min(baseThreshold * mult, cap);
      const pivots = zigzag(bars, thresholdPct);
      if (pivots.length < 6) continue;
      const seqs = mergedSequences(pivots, {
        minLen: 6,
        maxLen: 11,
        fixedDir: null,
        thresholdPct,
        minEndIdx: 0,
        startOk: (origin) => origin.idx <= beforeIdx,
        prune: impulsePrune,
        maxSeqsPerOrigin: 4,
        maxSeqs: 4000,
      });
      for (const seq of seqs) {
        const L = seq.pivots.length;
        if (L !== 6 && L !== 9 && L !== 11) continue;
        const endIdx = seq.pivots[L - 1]?.idx ?? 0;
        if (endIdx > beforeIdx) continue;
        collected.push({ seq, mult });
      }
    }
    collected.sort((a, b) => {
      const span = (s: MergedSeq) =>
        (s.pivots[s.pivots.length - 1]?.idx ?? 0) - (s.pivots[0]?.idx ?? 0);
      return span(b.seq) - span(a.seq);
    });
    for (const { seq, mult } of collected.slice(0, 700)) {
      const slice = seq.pivots;
      const L = slice.length;
      const startIdx = slice[0]?.idx ?? 0;
      const endIdx = slice[L - 1]?.idx ?? 0;
      const sig = slice.map((p) => p.idx).join(",");
      if (seenEdge.has(sig)) continue;
      const cand = scoreCandidate(slice, ctx, {
        asOfIdx: endIdx + 1,
        includesLivePivot: false,
        minImpulseMult: 1.6,
        diagonalAllowed: true,
        diagonalPositionKnown: false,
        baseThresholdPct: baseThreshold,
        resolutionMult: mult,
        merges: seq.merges,
      });
      if (!cand || cand.ruleScore < 33) continue;
      seenEdge.add(sig);
      positionSet.add(startIdx);
      positionSet.add(endIdx);
      const span = endIdx - startIdx;
      const reward =
        cand.ruleScore +
        (L >= 9 ? 8 : 2) +
        Math.min(24, span * 0.08) -
        (cand.diagonal ? 6 : 0) +
        cand.magnitude * 0.3 -
        resolutionPenalty(mult) * 0.5 -
        seq.merges * 1.2;
      edges.push({ startIdx, endIdx, L, cand, reward });
    }
  }
  const positions = [...positionSet].sort((a, b) => a - b);
  if (positions.length < 6 || edges.length === 0) return [];
  const posOf = new Map(positions.map((idx, i) => [idx, i]));
  const edgesByStart = new Map<number, Edge[]>();
  for (const edge of edges) {
    const sp = posOf.get(edge.startIdx);
    if (sp == null) continue;
    const list = edgesByStart.get(sp) ?? [];
    list.push(edge);
    edgesByStart.set(sp, list);
  }
  // state: 0 none, 1 up-complete, 2 up-impulse, 3 down-complete, 4 down-impulse
  const stateOf = (dir: 1 | -1, complete: boolean) =>
    dir === 1 ? (complete ? 1 : 2) : complete ? 3 : 4;
  const flipPenalty = (state: number, dir: 1 | -1) => {
    if (state === 0) return 0;
    const prevDir = state <= 2 ? 1 : -1;
    const prevComplete = state === 1 || state === 3;
    if (prevComplete && dir !== prevDir) return 6;
    if (!prevComplete && dir === prevDir) return 6;
    return 0;
  };
  const GAP_COST = 1.2;
  const NEG = -Infinity;
  const endP = positions.length - 1;
  const dp: number[][] = Array.from({ length: positions.length }, () =>
    new Array(5).fill(NEG),
  );
  const parent: ({ from: number; state: number; edge: Edge | null } | null)[][] =
    Array.from({ length: positions.length }, () => new Array(5).fill(null));
  for (let i = 0; i <= endP; i++) {
    const row = dp[i];
    if (!row) continue;
    // Starting the chain at position i costs the same as gapping over
    // those positions — otherwise the DP strands the early history
    // for free and the chain starts years after the data does.
    if ((row[0] ?? NEG) < -i * GAP_COST) row[0] = -i * GAP_COST;
    for (let state = 0; state < 5; state++) {
      const cur = row[state] ?? NEG;
      if (cur === NEG) continue;
      const nextRow = dp[i + 1];
      const nextParent = parent[i + 1];
      if (i + 1 <= endP && nextRow && nextParent && cur - GAP_COST > (nextRow[state] ?? NEG)) {
        nextRow[state] = cur - GAP_COST;
        nextParent[state] = { from: i, state, edge: null };
      }
      for (const edge of edgesByStart.get(i) ?? []) {
        const ep = posOf.get(edge.endIdx);
        if (ep == null || ep <= i) continue;
        const ns = stateOf(edge.cand.dir, edge.L >= 9);
        const val = cur + edge.reward - flipPenalty(state, edge.cand.dir);
        const edgeRow = dp[ep];
        const edgeParent = parent[ep];
        if (edgeRow && edgeParent && val > (edgeRow[ns] ?? NEG)) {
          edgeRow[ns] = val;
          edgeParent[ns] = { from: i, state, edge };
        }
      }
    }
  }
  let bestState = 0;
  let bestVal = NEG;
  for (let state = 0; state < 5; state++) {
    const v = dp[endP]?.[state] ?? NEG;
    if (v > bestVal) {
      bestVal = v;
      bestState = state;
    }
  }
  const cycles: ElliottCycle[] = [];
  let node = endP;
  let state = bestState;
  let guard = 0;
  while (node > 0 && guard++ < 4000) {
    const p = parent[node]?.[state];
    if (!p) break;
    if (p.edge) {
      const { cand, L } = p.edge;
      cycles.unshift({
        direction: cand.dir,
        score: cand.ruleScore,
        complete: L >= 9,
        diagonal: cand.diagonal,
        diagonalType: cand.diagonalType,
        correctionType: correctionOf(cand)?.type ?? null,
        points: cand.pivots.map((pt, i) => ({
          label: cand.labels[i] ?? "?",
          idx: pt.idx,
          t: bars[pt.idx]?.t ?? 0,
          price: pt.price,
        })),
      });
    }
    node = p.from;
    state = p.state;
  }
  return cycles;
}

/**
 * History chain at whichever sensitivity gives the better grand-degree
 * view: reaches furthest back, uses fewer/bigger cycles, connects to
 * the current count's origin, and fits the rules better on average.
 */
export function elliottHistoryBest(
  bars: Bar[],
  beforeIdx: number,
  originPrice: number,
  fineBars?: Bar[],
): ElliottCycle[] {
  // Fine first with a shared leg cache: subdivision analysis is the
  // expensive part, and the fine threshold's too-small gate is the
  // most permissive, so cached results stay valid for coarser passes.
  const sharedLegCache = new Map<string, LegAnalysis>();
  const chains = (["fine", "normal", "coarse"] as Sensitivity[])
    .map((s) => elliottHistory(bars, s, beforeIdx, fineBars, sharedLegCache))
    .filter((c) => c.length > 0);
  if (chains.length === 0) return [];
  const rank = (c: ElliottCycle[]) => {
    const firstIdx = c[0]?.points[0]?.idx ?? bars.length;
    const lastCycle = c[c.length - 1];
    const lastEnd = lastCycle?.points[lastCycle.points.length - 1];
    const gapLog =
      lastEnd && originPrice > 0
        ? Math.abs(lp(originPrice) - lp(lastEnd.price))
        : 1;
    // Time gap between chain end and the current count's origin: a
    // chain that stops years short of the present is worse than one
    // with more, smaller cycles that actually arrives.
    const timeGapBars = lastEnd ? Math.max(0, beforeIdx - lastEnd.idx) : bars.length;
    const avgScore = c.reduce((acc, x) => acc + x.score, 0) / c.length;
    const diagonals = c.filter((x) => x.diagonal).length;
    // Internal coverage: share of the chain's own span explained by
    // cycles rather than connector gaps. A chain reaching the present
    // but explaining only 40% of its span is worse than a slightly
    // shorter chain explaining 60%.
    const covered = c.reduce(
      (acc, x) =>
        acc + ((x.points[x.points.length - 1]?.idx ?? 0) - (x.points[0]?.idx ?? 0)),
      0,
    );
    const span = Math.max(1, (lastEnd?.idx ?? 0) - firstIdx);
    const coverage = covered / span;
    return (
      coverage * 140 -
      firstIdx * 0.15 -
      timeGapBars * 1.2 -
      Math.min(2, gapLog) * 200 -
      c.length * 1.5 +
      avgScore * 0.4 -
      diagonals * 10
    );
  };
  return chains.sort((a, b) => rank(b) - rank(a))[0] ?? [];
}

// --------------------------------------------------------- degree composing --

/**
 * One higher-degree wave composed from lower-degree cycles. Each leg
 * must be a valid alternating segment pattern (motive leg: impulse,
 * or impulse-correction-impulse, …; corrective leg: correction, or
 * correction-impulse-correction, …) — a leg spanning impulse+correction
 * combined is rejected, since that is two waves of the higher degree,
 * not one. Scores blend structure fit with constituent cycle scores
 * and subtract connector gaps crossed, recursively.
 */
export interface ComposedWave {
  degree: number;
  direction: 1 | -1;
  score: number;
  complete: boolean;
  diagonal: boolean;
  diagonalType: string | null;
  /** Correction form from B retracement + A/C segment subdivision,
   *  null when the composed wave has no A~C correction yet. */
  correctionType: string | null;
  /** Connector gaps crossed inside this composed wave. */
  gapCount: number;
  /** Average rule-fit of the constituent lower-degree structures. */
  constituentScore: number;
  points: { label: string; t: number; price: number }[];
}

type SegKind = "impulse" | "correction" | "gap";

interface MajorPoint {
  t: number;
  price: number;
  gapBefore: boolean;
  cycleIdx: number;
  cycleScore: number;
  /** Kind of segment ENDING at this point (null for the first). */
  segKind: SegKind | null;
  /** Gaps inside the segment ending here (recursion bookkeeping). */
  segGaps: number;
}

function majorPoints(cycles: ElliottCycle[]): MajorPoint[] {
  const pts: MajorPoint[] = [];
  cycles.forEach((c, i) => {
    const p0 = c.points[0];
    const p5 = c.points[5];
    const last = c.points[c.points.length - 1];
    if (!p0 || !p5 || !last) return;
    const prev = cycles[i - 1];
    const prevEnd = prev?.points[prev.points.length - 1];
    const prevStart = prev?.points[0];
    // A connector gap is unexplained TIME as well as unexplained
    // price: two cycles that happen to start/end at the same price
    // years apart are not continuous structure.
    const prevDur =
      prevEnd && prevStart ? Math.max(1, prevEnd.t - prevStart.t) : 0;
    const gap =
      prevEnd != null &&
      (Math.abs(lp(p0.price) - lp(prevEnd.price)) >= 0.01 ||
        p0.t - prevEnd.t > prevDur * 0.75);
    if (pts.length === 0) {
      pts.push({
        t: p0.t, price: p0.price, gapBefore: false,
        cycleIdx: i, cycleScore: c.score, segKind: null, segGaps: 0,
      });
    } else if (gap) {
      pts.push({
        t: p0.t, price: p0.price, gapBefore: true,
        cycleIdx: i, cycleScore: c.score, segKind: "gap", segGaps: 1,
      });
    }
    pts.push({
      t: p5.t, price: p5.price, gapBefore: false,
      cycleIdx: i, cycleScore: c.score, segKind: "impulse", segGaps: 0,
    });
    if (last.label !== "5") {
      pts.push({
        t: last.t, price: last.price, gapBefore: false,
        cycleIdx: i, cycleScore: c.score, segKind: "correction", segGaps: 0,
      });
    }
  });
  return pts;
}

/** Segment kinds between major points i..j (segments end at i+1..j). */
function legSegments(pts: MajorPoint[], i: number, j: number): SegKind[] {
  const out: SegKind[] = [];
  for (let k = i + 1; k <= j; k++) {
    const kind = pts[k]?.segKind;
    if (kind) out.push(kind);
  }
  return out;
}

/**
 * A composed leg is structurally valid when its segments alternate
 * starting/ending with the right kind. Up to two gap segments may
 * substitute for unclassified stretches in a long leg (each penalized
 * in score, not hidden — grand legs spanning decades rarely chain
 * gap-free); an even segment count without a gap means the leg swallows a whole
 * impulse+correction pair and is rejected.
 */
function legPatternOk(segs: SegKind[], kind: "motive" | "corrective" | "either"): boolean {
  if (segs.length === 0) return false;
  const gaps = segs.filter((s) => s === "gap").length;
  // Longer legs cross more unclassified stretches; each gap is still
  // penalized in the composed score and counted in the UI, so the
  // allowance scales with leg length instead of rejecting every
  // grand-degree leg that spans a messy era.
  if (gaps > (segs.length >= 7 ? 3 : segs.length >= 5 ? 2 : 1)) return false;
  const check = (start: SegKind): boolean => {
    let expect: SegKind = start;
    for (const s of segs) {
      if (s !== "gap" && s !== expect) return false;
      expect = expect === "impulse" ? "correction" : "impulse";
    }
    // Must end on the starting kind: odd segment count.
    return segs.length % 2 === 1;
  };
  if (kind === "motive") return check("impulse");
  if (kind === "corrective") return check("correction");
  return check("impulse") || check("correction");
}

/** Subdivision wave-count of a composed leg from its segment pattern:
 *  1 segment motive = 5-wave impulse cycle; 3 segments = 3-wave;
 *  5 segments = 5-wave; corrective 1/3 segments = 3-wave. */
function legSubdivision(segs: SegKind[], kind: "motive" | "corrective"): number | null {
  if (segs.some((s) => s === "gap")) return null;
  if (kind === "motive") {
    if (segs.length === 1 || segs.length === 5) return 5;
    if (segs.length === 3) return 3;
    return null;
  }
  if (segs.length === 1 || segs.length === 3) return 3;
  return null;
}

function composeWindow(
  pts: MajorPoint[],
  idxs: number[],
  degree: number,
): ComposedWave | null {
  const n = idxs.length;
  if (n !== 6 && n !== 9) return null;
  const sel = idxs
    .map((i) => pts[i])
    .filter((p): p is MajorPoint => p != null);
  if (sel.length !== n) return null;
  const first = sel[0];
  const second = sel[1];
  if (!first || !second) return null;
  const dir: 1 | -1 = second.price > first.price ? 1 : -1;
  const q = sel.map((p) => dir * lp(p.price));
  for (let i = 1; i < n; i++) {
    const legQ = (q[i] ?? 0) - (q[i - 1] ?? 0);
    if (i % 2 === 1 ? legQ <= 0 : legQ >= 0) return null;
  }
  // Leg segment patterns: 1/3/5 motive, 2/4 corrective, A either,
  // B either, C motive.
  // B is a corrective wave: its subdivision is 3-wave, never a motive
  // impulse segment. A may be either (zigzag 5 / flat 3), C is motive.
  const legKinds: ("motive" | "corrective" | "either")[] = [
    "motive", "corrective", "motive", "corrective", "motive",
    "either", "corrective", "motive",
  ];
  const legSegs: SegKind[][] = [];
  for (let i = 1; i < n; i++) {
    const segs = legSegments(pts, idxs[i - 1] ?? 0, idxs[i] ?? 0);
    legSegs.push(segs);
    if (!legPatternOk(segs, legKinds[i - 1] ?? "either")) return null;
  }
  const w1 = (q[1] ?? 0) - (q[0] ?? 0);
  const w3 = (q[3] ?? 0) - (q[2] ?? 0);
  const w5 = (q[5] ?? 0) - (q[4] ?? 0);
  const r2 = ((q[1] ?? 0) - (q[2] ?? 0)) / w1;
  if (r2 >= 1 || r2 <= 0.03) return null;
  if ((q[3] ?? 0) <= (q[1] ?? 0)) return null;
  const r4 = ((q[3] ?? 0) - (q[4] ?? 0)) / w3;
  if (r4 <= 0.03 || r4 >= 1) return null;
  if (w3 < w1 && w3 < w5) return null;
  let diagonal = false;
  let diagonalType: string | null = null;
  let diagonalPrefix = "";
  if ((q[4] ?? 0) <= (q[1] ?? 0)) {
    // Overlap at the composed degree needs the same strict diagonal
    // verification: contracting waves, converging lines (log/time),
    // wave 4 above wave 2, and every leg's subdivision pattern
    // verified (all 3-wave ending / 5-3-5-3-5 leading). A leg crossing
    // a connector gap cannot verify and rejects the diagonal.
    const w2len = (q[1] ?? 0) - (q[2] ?? 0);
    const w4len = (q[3] ?? 0) - (q[4] ?? 0);
    const t1 = sel[1]?.t ?? 0;
    const t2 = sel[2]?.t ?? 0;
    const t3 = sel[3]?.t ?? 0;
    const t4 = sel[4]?.t ?? 0;
    if (t3 <= t1 || t4 <= t2) return null;
    const slope13 = ((q[3] ?? 0) - (q[1] ?? 0)) / (t3 - t1);
    const slope24 = ((q[4] ?? 0) - (q[2] ?? 0)) / (t4 - t2);
    const contractingDiag =
      (q[4] ?? 0) > (q[2] ?? 0) &&
      w3 < w1 &&
      w5 < w3 &&
      w4len <= w2len * 1.1 &&
      slope24 > slope13;
    const expandingDiag =
      (q[4] ?? 0) > (q[2] ?? 0) &&
      w3 > w1 &&
      w3 <= w1 * 1.9 &&
      w5 > w3 &&
      w5 <= w3 * 1.9 &&
      w4len > w2len &&
      w4len <= w2len * 1.9 &&
      slope24 < slope13;
    if (!contractingDiag && !expandingDiag) return null;
    diagonalPrefix = expandingDiag ? "확장 " : "";
    const subs = legSegs
      .slice(0, 5)
      .map((segs, i) =>
        legSubdivision(segs, i % 2 === 0 ? "motive" : "corrective"),
      );
    if (subs.some((s) => s == null)) return null;
    if (subs.every((s) => s === 3)) {
      diagonal = true;
      diagonalType = `${diagonalPrefix}종결 대각삼각형`;
    } else if (
      subs[0] === 5 && subs[1] === 3 && subs[2] === 5 &&
      subs[3] === 3 && subs[4] === 5
    ) {
      diagonal = true;
      diagonalType = `${diagonalPrefix}선행 대각삼각형`;
    } else {
      return null;
    }
  }
  let structural = 34;
  structural += 8 * fibCloseness(r2, FIB_RETRACE.slice(1));
  structural += 8 * fibCloseness(w3 / w1, FIB_EXT);
  structural += 6 * fibCloseness(r4, FIB_RETRACE.slice(0, 4));
  structural += 6 * fibCloseness(w5 / w1, [0.618, 1, 1.618]);
  if (Math.abs(r2 - r4) > 0.15) structural += 4;
  if ((q[5] ?? 0) <= (q[3] ?? 0)) structural -= 4;
  if (diagonal) structural -= diagonalPrefix ? 10 : 6;
  if (n === 9) {
    // The composed correction obeys the same hard rules as a counted
    // one: A never retraces the whole impulse, B stays within single-
    // correction territory, C never ends beyond the impulse origin.
    // (Without these, a "correction" whose B leg was 6x its A leg
    // composed and scored as a grand-degree wave.)
    const impulse = (q[5] ?? 0) - (q[0] ?? 0);
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    const cLen = (q[7] ?? 0) - (q[8] ?? 0);
    if (impulse <= 0 || aLen <= 0 || bLen <= 0 || cLen <= 0) return null;
    if (aLen > impulse) return null;
    const bRet = bLen / aLen;
    if (bRet > 1.45) return null;
    if ((q[8] ?? 0) < (q[0] ?? 0)) return null;
    structural += 5 * fibCloseness(aLen / impulse, FIB_RETRACE.slice(1));
    structural +=
      5 *
      Math.max(
        fibCloseness(bRet, [0.382, 0.5, 0.618]),
        fibCloseness(bRet, [0.9, 1, 1.05]),
      );
    if (bRet > 1.05) structural -= 5;
    structural += 5 * fibCloseness(cLen / aLen, [0.618, 1, 1.618]);
    structural += 6;
  }
  // Constituent quality + gap uncertainty are part of the score, so a
  // composition built on weak cycles or across many connector gaps
  // cannot outscore the evidence underneath it.
  const cycleScores = new Map<number, number>();
  for (let k = idxs[0] ?? 0; k <= (idxs[n - 1] ?? 0); k++) {
    const p = pts[k];
    if (p) cycleScores.set(p.cycleIdx, p.cycleScore);
  }
  const constituentScore =
    cycleScores.size > 0
      ? [...cycleScores.values()].reduce((a, b) => a + b, 0) / cycleScores.size
      : 50;
  let gapCount = 0;
  for (let k = (idxs[0] ?? 0) + 1; k <= (idxs[n - 1] ?? 0); k++) {
    gapCount += pts[k]?.segGaps ?? 0;
  }
  const score = Math.max(
    5,
    Math.min(
      95,
      Math.round(structural * 0.65 + constituentScore * 0.35 - gapCount * 5),
    ),
  );
  let correctionType: string | null = null;
  if (n === 9) {
    const aLen = (q[5] ?? 0) - (q[6] ?? 0);
    const bLen = (q[7] ?? 0) - (q[6] ?? 0);
    const cLen = (q[7] ?? 0) - (q[8] ?? 0);
    const subOf = (segs: SegKind[]): number | null =>
      segs.some((s) => s === "gap")
        ? null
        : segs.length === 1
          ? segs[0] === "impulse"
            ? 5
            : 3
          : segs.length === 3
            ? 3
            : segs.length === 5
              ? 5
              : null;
    const aSub = subOf(legSegs[5] ?? []);
    const cSub = subOf(legSegs[7] ?? []);
    correctionType =
      aLen > 0
        ? refineCorrectionForm({
            bRet: bLen / aLen,
            cLenRatio: cLen / aLen,
            cBeyondAEnd: (q[8] ?? 0) < (q[6] ?? 0),
            contracting: bLen < aLen && cLen < bLen,
            ev: {
              aMotive: aSub === 5,
              aCorr: aSub === 3,
              cMotive: cSub === 5,
              cCorr: cSub === 3,
            },
          }).label
        : null;
  }
  return {
    degree,
    direction: dir,
    score,
    complete: n === 9,
    diagonal,
    diagonalType,
    correctionType,
    gapCount,
    constituentScore: Math.round(constituentScore),
    points: sel.map((p, i) => ({
      label: LABELS[i] ?? "?",
      t: p.t,
      price: p.price,
    })),
  };
}

function composeLevel(pts: MajorPoint[], degree: number): ComposedWave[] {
  if (pts.length < 6) return [];
  const totalSpan = Math.max(1, (pts[pts.length - 1]?.t ?? 0) - (pts[0]?.t ?? 0));
  interface Found {
    wave: ComposedWave;
    from: number;
    to: number;
    rank: number;
  }
  const found: Found[] = [];
  const chosen: number[] = [];
  let nodes = 0;
  const legKinds: ("motive" | "corrective" | "either")[] = [
    "motive", "corrective", "motive", "corrective", "motive",
    "either", "corrective", "motive",
  ];
  const prefixOk = (): boolean => {
    // Prune on the just-completed leg's segment pattern: checking it
    // only at the leaf (composeWindow) made the search burn its whole
    // node budget on windows whose first leg was already invalid.
    if (chosen.length >= 2) {
      const legIdx = chosen.length - 2;
      const segs = legSegments(
        pts,
        chosen[legIdx] ?? 0,
        chosen[legIdx + 1] ?? 0,
      );
      if (!legPatternOk(segs, legKinds[legIdx] ?? "either")) return false;
    }
    const sel = chosen
      .map((i) => pts[i])
      .filter((p): p is MajorPoint => p != null);
    if (sel.length < 3) return true;
    const dir = (sel[1]?.price ?? 0) > (sel[0]?.price ?? 0) ? 1 : -1;
    const q = sel.map((p) => dir * lp(p.price));
    const w1 = (q[1] ?? 0) - (q[0] ?? 0);
    if (w1 <= 0) return false;
    const r2 = ((q[1] ?? 0) - (q[2] ?? 0)) / w1;
    if (r2 >= 1 || r2 <= 0.03) return false;
    if (sel.length >= 4 && (q[3] ?? 0) <= (q[1] ?? 0)) return false;
    if (sel.length >= 5) {
      const w3 = (q[3] ?? 0) - (q[2] ?? 0);
      const r4 = ((q[3] ?? 0) - (q[4] ?? 0)) / w3;
      if (r4 <= 0.03 || r4 >= 1) return false;
      if ((q[4] ?? 0) <= (q[1] ?? 0) && !((q[4] ?? 0) > (q[2] ?? 0) && w3 < w1)) {
        return false;
      }
    }
    if (sel.length >= 6) {
      const w3 = (q[3] ?? 0) - (q[2] ?? 0);
      const w5 = (q[5] ?? 0) - (q[4] ?? 0);
      if (w3 < w1 && w3 < w5) return false;
      if ((q[4] ?? 0) <= (q[1] ?? 0) && w5 >= w3) return false;
    }
    if (sel.length >= 7) {
      const impulse = (q[5] ?? 0) - (q[0] ?? 0);
      const aLen = (q[5] ?? 0) - (q[6] ?? 0);
      if (aLen <= 0 || aLen > impulse) return false;
      if (sel.length >= 8) {
        const bLen = (q[7] ?? 0) - (q[6] ?? 0);
        if (bLen <= 0 || bLen / aLen > 1.45) return false;
      }
      if (sel.length >= 9 && (q[8] ?? 0) < (q[0] ?? 0)) return false;
    }
    return true;
  };
  const search = (start: number, target: number) => {
    if (++nodes > 1_500_000) return;
    if (chosen.length === target) {
      const sel = chosen
        .map((i) => pts[i])
        .filter((p): p is MajorPoint => p != null);
      const firstC = sel[0]?.cycleIdx ?? 0;
      const lastC = sel[sel.length - 1]?.cycleIdx ?? 0;
      if (lastC - firstC < 3) return;
      const wave = composeWindow(pts, [...chosen], degree);
      if (!wave) return;
      const spanFrac =
        ((sel[sel.length - 1]?.t ?? 0) - (sel[0]?.t ?? 0)) / totalSpan;
      found.push({
        wave,
        from: chosen[0] ?? 0,
        to: chosen[chosen.length - 1] ?? 0,
        rank: wave.score + spanFrac * 22 + (wave.complete ? 4 : 0),
      });
      return;
    }
    const remaining = target - chosen.length;
    for (let i = start; i <= pts.length - remaining; i++) {
      if (chosen.length >= 2) {
        const a = pts[chosen[chosen.length - 2] ?? 0];
        const b = pts[chosen[chosen.length - 1] ?? 0];
        const c = pts[i];
        if (!a || !b || !c) continue;
        const prevMove = b.price - a.price;
        const move = c.price - b.price;
        if (prevMove > 0 ? move >= 0 : move <= 0) continue;
      } else if (chosen.length === 1) {
        const a = pts[chosen[0] ?? 0];
        const c = pts[i];
        if (!a || !c || c.price === a.price) continue;
      }
      const prevIdx = chosen[chosen.length - 1];
      if (prevIdx != null && i - prevIdx > 7) break;
      chosen.push(i);
      if (prefixOk()) search(i + 1, target);
      chosen.pop();
    }
  };
  search(0, 9);
  search(0, 6);
  found.sort((a, b) => b.rank - a.rank);
  const picked: Found[] = [];
  for (const f of found) {
    // A composition scoring at the floor (built across many connector
    // gaps on weak cycles) is not a structure worth labeling.
    if (f.wave.score < 25) continue;
    if (picked.some((p) => f.from <= p.to && f.to >= p.from)) continue;
    picked.push(f);
    if (picked.length >= 4) break;
  }
  return picked.sort((a, b) => a.from - b.from).map((f) => f.wave);
}

/**
 * Compose the chained past cycles into higher degrees, recursively.
 * Gap information and constituent scores propagate upward: a degree+2
 * wave built across connector gaps is penalized for them, not cleansed
 * by relabeling.
 */
export function composeDegrees(cycles: ElliottCycle[]): ComposedWave[] {
  if (cycles.length < 4) return [];
  const all: ComposedWave[] = [];
  let pts = majorPoints(cycles);
  for (let degree = 1; degree <= 3 && pts.length >= 6; degree++) {
    const composed = composeLevel(pts, degree);
    if (composed.length === 0) break;
    all.push(...composed);
    const next: MajorPoint[] = [];
    composed.forEach((w, wi) => {
      const p0 = w.points[0];
      const p5 = w.points[5];
      const last = w.points[w.points.length - 1];
      if (!p0 || !p5 || !last) return;
      const prevWave = composed[wi - 1];
      const prevEnd = prevWave?.points[prevWave.points.length - 1];
      const prevStart = prevWave?.points[0];
      const prevDur =
        prevEnd && prevStart ? Math.max(1, prevEnd.t - prevStart.t) : 0;
      const gap =
        prevEnd != null &&
        (Math.abs(lp(p0.price) - lp(prevEnd.price)) >= 0.01 ||
          p0.t - prevEnd.t > prevDur * 0.75);
      if (next.length === 0) {
        next.push({
          t: p0.t, price: p0.price, gapBefore: false,
          cycleIdx: wi, cycleScore: w.score, segKind: null, segGaps: 0,
        });
      } else if (gap) {
        next.push({
          t: p0.t, price: p0.price, gapBefore: true,
          cycleIdx: wi, cycleScore: w.score, segKind: "gap", segGaps: 1,
        });
      }
      next.push({
        t: p5.t, price: p5.price, gapBefore: false,
        cycleIdx: wi, cycleScore: w.score, segKind: "impulse",
        segGaps: w.gapCount,
      });
      if (last.label !== "5") {
        next.push({
          t: last.t, price: last.price, gapBefore: false,
          cycleIdx: wi, cycleScore: w.score, segKind: "correction",
          segGaps: 0,
        });
      }
    });
    pts = next;
  }
  return all;
}

/** Recent swing support/resistance from pivots. */
export function swingLevels(
  bars: Bar[],
  sensitivity: Sensitivity,
): { support: number[]; resistance: number[] } {
  const thresholdPct = thresholdFor(bars, sensitivity);
  const pivots = zigzag(bars, thresholdPct).slice(-14);
  const last = bars[bars.length - 1]?.c ?? 0;
  const highs = pivots.filter((p) => p.kind === "H").map((p) => p.price);
  const lows = pivots.filter((p) => p.kind === "L").map((p) => p.price);
  return {
    resistance: [...new Set(highs.filter((v) => v > last))].sort((a, b) => a - b).slice(0, 3),
    support: [...new Set(lows.filter((v) => v < last))].sort((a, b) => b - a).slice(0, 3),
  };
}


// ------------------------------------------------------------- Trade signal --

export interface SignalFactor {
  label: string;
  weight: number; // + buy, - sell
  detail: string;
  /** Correlated-factor group; group sums are capped in tradeSignal so
   *  five trend proxies cannot outvote everything else by repetition. */
  group?: "trend" | "meanrev" | "wave" | "volume";
}

export type Verdict = "강한 매수" | "매수" | "관망" | "매도" | "강한 매도";

export interface TradeSignal {
  score: number; // -100..100
  verdict: Verdict;
  factors: SignalFactor[];
  entry: { price: number; label: string } | null;
  pullbackEntry: { price: number; label: string } | null;
  target: { price: number; label: string } | null;
  target2: { price: number; label: string } | null;
  stop: { price: number; label: string } | null;
  riskReward: number | null;
  summary: string;
  /** Nearest target had RR < 0.7 and the farther target was
   *  promoted in its place. Exposed so the walk-forward can score
   *  whether promotion helps R (pre-registered 2026-12-13). */
  targetPromoted: boolean;
  /** Stop sat beyond max(6%, 3xATR) and was replaced by a 2xATR
   *  volatility stop. Same walk-forward purpose as above. */
  stopCapped: boolean;
  /** Where the final target came from: an Elliott projection or a
   *  swing resistance/support level (nearest of the two pools
   *  wins today). Exposed so the walk-forward can score which
   *  source's targets actually pay in R (pre-registered
   *  2026-12-13, DATA-PLAN.md). Null when there is no target. */
  targetSource: "wave" | "swing" | null;
  /** Where the final stop came from: the count's invalidation
   *  line, a swing level, or the ATR cap. Same purpose. */
  stopSource: "wave" | "swing" | "atr" | null;
  /** Nearest directional target candidate from each source,
   *  before promotion. On the D universe the wave candidate was
   *  chosen in only ~5% of directional proposals (nearest wins,
   *  swing levels sit nearer), so source quality can only be
   *  scored paired on the same samples (pre-registered
   *  2026-12-13, DATA-PLAN.md). */
  waveTarget: { price: number; label: string } | null;
  swingTarget: { price: number; label: string } | null;
  /** Stop candidate from each source, before the ATR cap. */
  waveStop: { price: number; label: string } | null;
  swingStop: { price: number; label: string } | null;
}

export function tradeSignal(args: {
  bars: Bar[];
  band: { mid: Series; sigma: Series; z: Series };
  vwap: Series;
  rsiSeries: Series;
  macdHist: Series;
  ma20: Series;
  ma60: Series;
  elliott: ElliottResult | null;
  support: number[];
  resistance: number[];
  /** "VWAP" intraday, "앵커 VWAP" on daily+ (label must not claim a
   *  session VWAP when the line is anchored at the wave origin). */
  vwapLabel?: string;
  /** Band period label, e.g. "VWMA50" when the user changed the
   *  period — factor text must not keep claiming the default. */
  vwmaLabel?: string;
  /** Latest TSI(25,13) value. Not a voting factor; only drives
   *  the direction-opposition warning in the summary (two fresh
   *  universes BZ+CA / CB+CC, 2026-12-13: opposing proposals
   *  trailed agreeing ones by ~0.21-0.22R in both reads). */
  tsi?: number | null;
  /** Latest TRIX(15) value. Not a voting factor; only drives
   *  the direction-opposition warning in the summary (two fresh
   *  universes CN+CO / CP+CQ, 2026-12-13: opposing proposals
   *  trailed agreeing ones by ~0.76R and ~0.30R). */
  trix?: number | null;
  /** Latest RVI(10) value. Not a voting factor; only drives
   *  the direction-opposition warning in the summary (two
   *  fresh universes DB+DC / DD+DE, 2026-12-13: opposing
   *  proposals trailed agreeing ones by ~0.27R and ~0.29R). */
  rvi?: number | null;
  /** Latest DPO(20) value. Not a voting factor; only drives
   *  the direction-opposition warning in the summary (two
   *  fresh universes DN+DO / DP+DQ, 2026-12-13: opposing
   *  proposals trailed agreeing ones by ~0.16R and ~0.23R). */
  dpo?: number | null;
}): TradeSignal {
  const { bars, band, vwap, rsiSeries, macdHist, ma20, ma60, elliott: el } = args;
  const i = bars.length - 1;
  const close = bars[i]?.c ?? 0;
  const factors: SignalFactor[] = [];
  const vwapLabel = args.vwapLabel ?? "VWAP";
  const vwmaLabel = args.vwmaLabel ?? "VWMA100";
  const add = (
    label: string,
    weight: number,
    detail: string,
    group: SignalFactor["group"] = "wave",
  ) => {
    if (weight !== 0) factors.push({ label, weight, detail, group });
  };

  const vwma100 = band.mid[i] ?? null;
  const z = band.z[i] ?? null;
  if (vwma100 != null && close > 0) {
    const gap = ((close - vwma100) / vwma100) * 100;
    add(
      `${vwmaLabel} 위치`,
      close >= vwma100 ? 10 : -10,
      `현재가가 ${vwmaLabel} ${close >= vwma100 ? "위" : "아래"} (이격 ${gap >= 0 ? "+" : ""}${gap.toFixed(1)}%)`,
      "trend",
    );
    const past = band.mid[Math.max(0, i - 10)] ?? null;
    if (past != null) {
      add(
        `${vwmaLabel} 기울기`,
        vwma100 >= past ? 6 : -6,
        `${vwmaLabel}이 10봉 전보다 ${vwma100 >= past ? "상승" : "하락"} 중`,
        "trend",
      );
    }
  }
  if (z != null) {
    if (z >= 2) add("과열 단계", -16, `${vwmaLabel} 대비 +${z.toFixed(1)}σ — 과매수 2단계, 추격 매수 위험`, "meanrev");
    else if (z >= 1) add("과열 단계", -6, `${vwmaLabel} 대비 +${z.toFixed(1)}σ — 과매수 1단계`, "meanrev");
    else if (z <= -2) add("과매도 단계", 16, `${vwmaLabel} 대비 ${z.toFixed(1)}σ — 과매도 2단계, 반등 구간`, "meanrev");
    else if (z <= -1) add("과매도 단계", 7, `${vwmaLabel} 대비 ${z.toFixed(1)}σ — 과매도 1단계`, "meanrev");
  }
  const vwapNow = vwap[i] ?? null;
  if (vwapNow != null && close > 0) {
    add(`${vwapLabel} 위치`, close >= vwapNow ? 8 : -8,
      `현재가가 ${vwapLabel} ${close >= vwapNow ? "위 (매수 우위)" : "아래 (매도 우위)"}`, "trend");
  }
  const r = rsiSeries[i] ?? null;
  if (r != null) {
    if (r <= 30) add("RSI", 10, `RSI ${r.toFixed(0)} — 과매도`, "meanrev");
    else if (r <= 45) add("RSI", 3, `RSI ${r.toFixed(0)} — 약세 구간에서 회복 여지`, "meanrev");
    else if (r >= 70) add("RSI", -10, `RSI ${r.toFixed(0)} — 과매수`, "meanrev");
    else if (r >= 58) add("RSI", -3, `RSI ${r.toFixed(0)} — 강세 구간, 과열 접근`, "meanrev");
  }
  const hist = macdHist[i] ?? null;
  const histPrev = macdHist[i - 1] ?? null;
  if (hist != null && histPrev != null) {
    if (histPrev <= 0 && hist > 0) add("MACD", 11, "MACD 히스토그램 양전환 (골든크로스)", "trend");
    else if (histPrev >= 0 && hist < 0) add("MACD", -11, "MACD 히스토그램 음전환 (데드크로스)", "trend");
    else add("MACD", hist > 0 ? 4 : -4, `MACD 히스토그램 ${hist > 0 ? "양수" : "음수"}`, "trend");
  }
  const m20 = ma20[i] ?? null;
  const m60 = ma60[i] ?? null;
  if (m20 != null && m60 != null) {
    add("이동평균 배열", m20 >= m60 ? 7 : -7,
      m20 >= m60 ? "단기선이 장기선 위 (정배열 방향)" : "단기선이 장기선 아래 (역배열 방향)", "trend");
  }
  // Volume surge on the latest bar.
  if (bars.length > 25) {
    const avgVol =
      bars.slice(i - 20, i).reduce((s, b) => s + b.v, 0) / 20;
    const last = bars[i];
    if (last && avgVol > 0 && last.v > avgVol * 1.8) {
      add("거래량", last.c >= last.o ? 6 : -6,
        `거래량이 20봉 평균의 ${(last.v / avgVol).toFixed(1)}배 (${last.c >= last.o ? "양봉" : "음봉"})`, "volume");
    }
  }
  // Elliott wave position, keyed on the last pivot's label (regexing
  // the display string silently dropped completed waves: "3파 완료"
  // matched no "3파 진행" pattern and contributed nothing).
  if (el) {
    const dir = el.direction;
    const wave = el.currentWave;
    const last = el.points[el.points.length - 1]?.label ?? "";
    let w = 0;
    let detail = wave;
    if (el.kind === "corrective") {
      // Child A-B-C subdividing a corrective parent leg; el.direction is
      // the parent impulse direction. The sign is STRATEGIC, matching
      // the impulse reading of the same position (wave 2/4 in progress
      // votes with the parent trend, +10/+6; B wave votes against it,
      // -7; C wave finishing votes with it, +8): the old tactical sign
      // flipped the wave factor depending on which degree the chart
      // happened to show. Inside a parent A leg (correction starting)
      // or B leg (countertrend bounce before the C leg) the strategic
      // bias is against the parent impulse; inside a finishing C/E
      // leg it is with it (same flip wavePhase applies). Grouping A/C
      // together had B and C exactly backwards.
      const legLabel = el.nested?.nested ? el.nested.legLabel : null;
      const base =
        legLabel === "A" || legLabel === "B" || legLabel === "W" ||
        legLabel === "X" || legLabel === "Y"
          ? -dir
          : dir;
      if (last === "A" || last === "W") { w = 3 * base; detail = `${wave} — 조정 첫 다리, 진입은 조정 종료 확인 후가 안전`; }
      else if (last === "B" || last === "X") { w = 2 * base; detail = `${wave} — 조정 속 되돌림 구간`; }
      else if (last === "D") { w = 3 * base; detail = `${wave} — 삼각형 조정 마무리 접근`; }
      else if (last === "E" || last === "Z") { w = 5 * base; detail = `${wave} — ${last === "Z" ? "삼중" : "삼각형"} 조정 마무리, thrust 경계`; }
      else { w = 8 * base; detail = `${wave} — 조정 마무리, ${base === dir ? "상위 추세 재개" : "상위 조정의 다음 다리"} 대기 구간`; }
    } else if (last === "3") { w = 16 * dir; detail = `${wave} — 가장 강한 추진 구간`; }
    else if (last === "1") { w = 8 * dir; detail = `${wave} — 추세 시작 구간`; }
    else if (last === "2") { w = 10 * dir; detail = `${wave} — 조정 후 3파 진입 대기 구간`; }
    else if (last === "4") { w = 6 * dir; detail = `${wave} — 5파 전 눌림 구간`; }
    else if (last === "5") { w = -9 * dir; detail = `${wave} — 추진 말단, 조정 전환 경계`; }
    else if (last === "A") {
      // A moves against the impulse: after an up impulse it is the first
      // correction leg down (bearish); after a down impulse it is the
      // first rebound leg up (bullish). The sign must follow dir.
      w = -13 * dir;
      detail =
        dir === 1
          ? `${wave} — 조정 시작 구간, 보유 축소 검토`
          : `${wave} — 하락 추진 후 반등 조정 시작, 저점 확인 구간`;
    }
    else if (last === "B" || last === "X") { w = -7 * dir; detail = dir === 1 ? `${wave} — 반등은 매도 기회일 수 있음` : `${wave} — 하락 조정 후 C파 반등 대기`; }
    else if (last === "D" || last === "E") { w = 4 * dir; detail = `${wave} — 삼각형 조정 마무리, 종료 후 추세 재개 경계`; }
    else if (last === "C" || last === "Z") {
      w = 8 * dir;
      detail =
        dir === 1
          ? `${wave} — 조정 마무리, 분할 매수 관심 구간`
          : `${wave} — 반등 조정 마무리, 하락 재개 경계 구간`;
    }
    if (!el.provisionalLast) {
      // Completed wave, transition pending: same bias, less conviction.
      // First frozen-holdout read of this structural discount
      // (2026-12-13, 27 symbols unused for any calibration, daily
      // standalone, voteParts breakdown): completed counts trailed
      // the finite-horizon baseline LESS per sample than in-progress
      // counts (excess -1.5 over 42 resolved, -0.036/sample, vs
      // -21.7 over 270, -0.080/sample; aggregate -24.5 over 316).
      // That contradicts the 60% discount's premise, but one split
      // does not remove it — the same two-failure rule that removed
      // every empirical calibration applies. The next independent
      // split (fourth frozen holdout, 28 symbols disjoint from the
      // first three, daily standalone, same day) read the other
      // way: completed excess -2.1 over 38 resolved (-0.055/sample)
      // vs in-progress +6.0 over 273 (+0.022/sample), aggregate
      // +3.2 over 316 (z=+0.4, expectedResolved 315.1 vs 316
      // actual). One failure, one support — the 60% factor stays,
      // and removal would need two consecutive failures from here
      // (the stale-decay below stays regardless: it is about price
      // having left the count, not about completion).
      w = Math.round(w * 0.6);
      // The further price has moved past the count's last pivot, the
      // less this count says about the current position: decay toward
      // no vote instead of carrying a stale bias indefinitely.
      if (el.unexplainedMovePct > el.thresholdPct * 2) {
        w = Math.round(w * 0.3);
        detail += ` — 마지막 피벗 이후 ${el.unexplainedMovePct.toFixed(1)}% 움직인 직전 구조라 파동 신호를 크게 축소`;
      } else if (el.unexplainedMovePct > el.thresholdPct) {
        w = Math.round(w * 0.6);
        detail += " — 마지막 피벗 이후 움직임이 커 파동 신호를 축소";
      }
    }
    if (el.subdivisionGrade === "partial" && el.subdivisionVerified) {
      detail += ` — 세분 부분 검증(완성 ${el.subdivisionCompleted}구간 중 ${el.subdivisionPass}구간 통과)이라 파동 신호 85%만 반영`;
      w = Math.round(w * 0.85);
    } else if (!el.subdivisionVerified) {
      if (el.score < 45) {
        detail += " — 세분 구조 미검증·규칙 적합 낮음, 파동 신호는 제안에서 제외";
        w = 0;
      } else {
        const scale = el.subdivisionPassRatio >= 0.5 ? 0.75 : 0.5;
        detail +=
          el.subdivisionChecked === 0
            ? ` — 세분 구조 확인 불가라 파동 신호 ${Math.round(scale * 100)}%만 반영`
            : ` — 세분 구조 일부 미검증(통과율 ${(el.subdivisionPassRatio * 100).toFixed(0)}%)이라 파동 신호 ${Math.round(scale * 100)}%만 반영`;
        w = Math.round(w * scale);
      }
    }
    // Low rule fit does NOT vote at half weight anymore. It
    // originally did for standalone (non-nested) counts only:
    // walk-forward over 34 symbols' daily history (2026-12-13)
    // found standalone fit<55 counts ordering target/invalidation
    // worse than the distance-implied baseline (excess -5.3 over
    // 31 resolved, z=-2.2), and the corrected finite-horizon
    // baseline re-read (46 symbols) confirmed it (-4.9 over 41,
    // negative in both symbol halves) while 기준 카운트 fit<55
    // was +10.2 over 124 — hence the standalone-only scope. But
    // the frozen holdout (20 unused symbols) was its first
    // failure (standalone fit<55 excess +1.2 over 21 resolved),
    // and a second holdout chosen before measuring (24 symbols
    // disjoint from the first holdout: 8 KR mid-caps, 8 US, 8
    // intl ADRs/listings; daily standalone, normal sensitivity)
    // failed again: fit<55 excess +0.6 over 24 resolved, the
    // BEST of the three fit buckets on that universe (55-69:
    // -8.4 over 73; 70+: -6.7 over 160; aggregate -14.4 over
    // 257, z=-2.0). That is the second independent failure the
    // standing rule required, so the halving is removed the way
    // the agreeing boost, verified boost, and subdivision-term
    // halving were. The fit buckets stay in the walk-forward
    // panel so the claim remains checkable per symbol; re-adding
    // needs a fresh split that replicates, not the in-sample
    // numbers above. (The inverted bucket order on the second
    // holdout is NOT voted on either: inverting a failed
    // calibration on the sample that failed it is curve-fitting.)
    // A strongly negative subdivision term does NOT halve the vote
    // anymore. It originally did (36 symbols x daily, 2026-12-13:
    // subdivision term <=-6 excess -5.9 over 31 resolved, z=-2.4),
    // but the corrected-baseline re-read (46 symbols) shrank it to
    // -2.1 over 40 and flipped sign across symbol halves, and the
    // frozen holdout that followed (20 symbols never used for any
    // calibration decision, measured with the calibrations frozen)
    // read POSITIVE on the daily population it came from: excess
    // +2.8 over 21 resolved, while positive-term counts trailed
    // (-5.5 over 77). That was the second independent failure the
    // standing rule required, so the halving is removed the way
    // the agreeing boost was. The walk-forward panel still splits
    // subdivParts at -6 so the claim stays checkable per symbol;
    // re-adding needs a fresh split that replicates, not these
    // numbers.
    // Degree agreement ("agreeing": the free weekly count is the
    // same structure as the monthly background count at a finer
    // resolution) does NOT vote extra. It originally voted 125%
    // on the old eventual-hit baseline (기준 카운트 walk-forward,
    // 36 symbols: agreeing excess +10.7 over 80 resolved vs
    // nested +2.0 over 148), but that baseline understated the
    // expected target-first count for counts whose targets sat
    // nearer than their invalidations — agreeing counts place
    // nearer targets, so much of the apparent edge was baseline
    // bias. Under the finite-horizon baseline (24 symbols,
    // 2026-12-13) agreeing excess was +3.6 over 53 resolved
    // (0.068/sample) vs plain nested +8.8 over 126 (0.070/sample)
    // — no advantage over nesting itself. The symbol-holdout
    // split had already failed to replicate it (+4.0/57 vs
    // +0.1/30) and coarse sensitivity mostly erased it, so the
    // boost is removed; the state stays visible in the panel and
    // in the walk-forward breakdown, it just earns no extra vote.
    // Strict subdivision verification does NOT vote extra anymore.
    // It originally voted 125% (기준 카운트 walk-forward with daily
    // fine replay, 38 symbols: verified excess +12.7 over 74,
    // z=+3.4; replicated in both symbol-holdout halves and survived
    // the finite-horizon baseline correction at +11.8 over 55).
    // But the wider corrected-baseline re-read (46 symbols) flipped
    // across halves (-1.4/54 vs +8.3/32), and the frozen holdout
    // (20 symbols never used for calibration, calibrations frozen
    // before measuring) read verified excess -1.6 over 43 resolved
    // while partial read +4.6 over 159 — the second independent
    // failure the standing rule required. The boost is removed;
    // verified still escapes the partial/unverified discounts
    // above, and the grade breakdown in the 검증 panel keeps the
    // claim checkable. Agreeing read positive again on the same
    // holdout (+3.8 over 55 vs nested -0.7 over 111) and is still
    // NOT re-added: flipping boosts on each noisy split is itself
    // the overfitting this discipline exists to prevent.
    // A much stronger alternate count pointing the other way halves
    // the wave vote: the primary was chosen by ranking/nesting, not
    // by rule fit, and the proposal must not read as one-sided.
    // Holdout reads: only 4 resolved samples had a strong opposite
    // alternate on the 27-symbol split (excess -1.2, -0.311/sample)
    // and 5 on the fourth holdout's 28 symbols (-0.7, -0.139/sample)
    // — direction consistent with halving both times, far too few
    // to confirm it. The voteParts breakdown keeps it checkable.
    const strongAlt = el.alternates.reduce<
      (typeof el.alternates)[number] | null
    >((acc, a) => (acc == null || a.score > acc.score ? a : acc), null);
    if (w !== 0 && strongAlt && strongAlt.score >= el.score + 15) {
      const altLast =
        strongAlt.points[strongAlt.points.length - 1]?.label ?? "";
      const altBias =
        ["1", "2", "3", "4", "C", "D", "E", "Z"].includes(altLast)
          ? strongAlt.direction
          : -strongAlt.direction;
      if (altBias * w < 0) {
        w = Math.round(w * 0.5);
        detail += ` — 반대 방향 대안 카운트(${strongAlt.currentWave} · 적합 ${strongAlt.score})가 더 강해 파동 신호를 절반만 반영`;
      }
    }
    // Keep the wave factor visible even when excluded (weight 0) so
    // the proposal shows why the count did not contribute.
    if (w === 0) {
      factors.push({ label: "엘리엇 파동", weight: 0, detail, group: "wave" });
    } else {
      add("엘리엇 파동", w, detail);
    }
    if ((el.subdivisionVerified || el.score >= 50) && el.invalidation && close > 0) {
      const dist = Math.abs(close - el.invalidation.price) / close;
      // Sign follows the break direction: approaching a line above
      // price is a bullish breakout setup, below is bearish. (The old
      // -8*dir made A-wave invalidation proximity bearish even though
      // violating it means the impulse is extending upward.)
      if (dist < 0.02 && !el.invalidation.violated) {
        add(
          el.invalidation.kind === "form" ? "형태 확정선 근접" : "무효화선 근접",
          8 * el.invalidation.breakDir,
          `${el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"}까지 ${(dist * 100).toFixed(1)}% — ${el.invalidation.label}`,
        );
      }
      if (el.invalidation.violated) {
        // The scan rejects counts whose true invalidation is already
        // violated, so a crossed line here is a FORM line: crossing it
        // confirms the morphology (e.g. B-wave form line -> C leg
        // starting), it does not break the count. Label and weight
        // must not claim an invalidation break.
        if (el.invalidation.kind === "form") {
          add(
            "형태 확정선 이탈",
            8 * el.invalidation.breakDir,
            `형태 확정선을 이탈해 구조가 확정되는 구간 — ${el.invalidation.label}`,
          );
        } else {
          add("무효화선 이탈", 12 * el.invalidation.breakDir, "무효화선을 이탈해 기존 카운트가 깨진 상태");
        }
      }
    }
  }

  // Cap correlated factor groups. VWMA position/slope, VWAP, MA array
  // and MACD are five readings of the same trend; summed raw they reach
  // -35 in any downtrend and fired 매도 at oversold bottoms (backtest
  // over the last ~600 daily bars x 13 symbols: 매도 verdicts averaged
  // +3.7% over the next 20 bars, 강한 매도 never fired at all, while
  // 매수 averaged +6.1%). Each group now votes once, scaled
  // proportionally so the displayed weights still sum to the score.
  const GROUP_CAPS: Record<string, number> = {
    trend: 22,
    meanrev: 18,
    wave: 20,
    volume: 6,
  };
  for (const [group, cap] of Object.entries(GROUP_CAPS)) {
    const members = factors.filter((f) => (f.group ?? "wave") === group);
    const sum = members.reduce((acc, f) => acc + f.weight, 0);
    if (Math.abs(sum) <= cap || sum === 0) continue;
    const scale = cap / Math.abs(sum);
    let rounded = 0;
    for (const f of members) {
      f.weight = Math.round(f.weight * scale);
      rounded += f.weight;
    }
    const target = Math.sign(sum) * cap;
    const biggest = [...members].sort(
      (a, b) => Math.abs(b.weight) - Math.abs(a.weight),
    )[0];
    if (biggest && rounded !== target) biggest.weight += target - rounded;
  }
  const raw = factors.reduce((s, f) => s + f.weight, 0);
  const score = Math.max(-100, Math.min(100, Math.round(raw)));
  let verdict: Verdict =
    score >= 45 ? "강한 매수" : score >= 18 ? "매수" : score > -18 ? "관망" : score > -45 ? "매도" : "강한 매도";
  // A trade call must be confirmed by the wave count itself, not just
  // by trend proxies: backtest (last ~600 daily bars x 13 symbols,
  // 20-bar forward) showed 매수 with a non-positive wave factor
  // averaged -1.2% and 매도 with a non-negative wave factor +9.1%,
  // vs +4.8% / +0.4% when the wave confirmed. An excluded wave factor
  // (unverified count, weight 0) is not confirmation either.
  const waveWeight =
    factors.find((f) => f.label === "엘리엇 파동")?.weight ?? 0;
  let waveNote = "";
  if (score >= 18 && waveWeight <= 0) {
    waveNote = "파동 신호가 매수를 확인하지 않아 진입 보류 — ";
    verdict = "관망";
  } else if (score <= -18 && waveWeight >= 0) {
    waveNote = "파동 신호가 매도를 확인하지 않아 진입 보류 — ";
    verdict = "관망";
  }
  const bullish = score >= 18 && waveWeight > 0;
  const bearish = score <= -18 && waveWeight < 0;

  // Entry / target / stop.
  let entry: TradeSignal["entry"] = null;
  let pullbackEntry: TradeSignal["pullbackEntry"] = null;
  let target: TradeSignal["target"] = null;
  let target2: TradeSignal["target2"] = null;
  let stop: TradeSignal["stop"] = null;

  // Targets/stop may come from a verified count, or a strong count
  // with no contradicted leg (labeled unverified). A weak or
  // contradicted count supplies neither; swing levels are the fallback.
  const elVerified =
    el != null &&
    // A stale count's targets/invalidation describe the previous
    // structure; they must not anchor entry/target/stop.
    (el.provisionalLast || el.unexplainedMovePct <= el.thresholdPct * 1.5) &&
    (el.subdivisionVerified ||
      (el.score >= 50 && !el.subdivisions.some((s) => s.status === "fail")));
  const elTargets = elVerified
    ? (el?.targets ?? []).filter(
        (t) =>
          t.price > 0 &&
          close > 0 &&
          // An extreme log extension (-70% / +100% away) is a degree
          // projection, not a trade target; swing levels serve instead.
          Math.abs(lp(t.price) - lp(close)) <= 0.7,
      )
    : [];
  const buyBranch = bullish || (!bearish && score >= 0);
  let targetSource: TradeSignal["targetSource"] = null;
  let target2Source: TradeSignal["targetSource"] = null;
  let stopSource: TradeSignal["stopSource"] = null;
  let waveTarget: TradeSignal["waveTarget"] = null;
  let swingTarget: TradeSignal["swingTarget"] = null;
  let waveStop: TradeSignal["waveStop"] = null;
  let swingStop: TradeSignal["swingStop"] = null;
  if (buyBranch) {
    entry = { price: close, label: bullish ? "현재가 진입" : "관망 — 눌림 시 매수 검토" };
    const below = [
      ...(vwapNow != null && vwapNow < close ? [{ price: vwapNow, label: `${vwapLabel} 눌림목` }] : []),
      ...(vwma100 != null && vwma100 < close ? [{ price: vwma100, label: `${vwmaLabel} 눌림목` }] : []),
      ...args.support.filter((s) => s < close).map((s) => ({ price: s, label: "지지선 눌림목" })),
    ].sort((a, b) => b.price - a.price);
    pullbackEntry = below[0] ?? null;
    const ups = [
      ...elTargets
        .filter((t) => t.price > close * 1.005)
        .map((t) => ({ ...t, source: "wave" as const })),
      ...args.resistance
        .filter((s) => s > close * 1.005)
        .map((s) => ({ price: s, label: "저항선", source: "swing" as const })),
    ].sort((a, b) => a.price - b.price);
    target = ups[0] ?? null;
    targetSource = ups[0]?.source ?? null;
    target2 = ups[1] ?? null;
    target2Source = ups[1]?.source ?? null;
    waveTarget = ups.find((t) => t.source === "wave") ?? null;
    swingTarget = ups.find((t) => t.source === "swing") ?? null;
    if (elVerified && el?.invalidation && el.invalidation.price < close) {
      waveStop = {
        price: el.invalidation.price,
        label: `손절 (${el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"}${el.subdivisionGrade === "verified" ? "" : el.subdivisionGrade === "partial" ? "·세분 부분 검증" : "·세분 미검증"}: ${el.invalidation.label})`,
      };
    }
    if (args.support[0] != null) {
      swingStop = { price: args.support[0] * 0.99, label: "손절 (지지선 이탈)" };
    }
    stop = waveStop ?? swingStop;
    stopSource = waveStop ? "wave" : swingStop ? "swing" : null;
  } else {
    entry = { price: close, label: bearish ? "현재가 매도/축소" : "관망 — 반등 시 매도 검토" };
    const above = [
      ...(vwapNow != null && vwapNow > close ? [{ price: vwapNow, label: `${vwapLabel} 반등 매도` }] : []),
      ...(vwma100 != null && vwma100 > close ? [{ price: vwma100, label: `${vwmaLabel} 반등 매도` }] : []),
      ...args.resistance.filter((s) => s > close).map((s) => ({ price: s, label: "저항선 반등 매도" })),
    ].sort((a, b) => a.price - b.price);
    pullbackEntry = above[0] ?? null;
    const downs = [
      ...elTargets
        .filter((t) => t.price < close * 0.995)
        .map((t) => ({ ...t, source: "wave" as const })),
      ...args.support
        .filter((s) => s < close * 0.995)
        .map((s) => ({ price: s, label: "지지선", source: "swing" as const })),
    ].sort((a, b) => b.price - a.price);
    target = downs[0] ?? null;
    targetSource = downs[0]?.source ?? null;
    target2 = downs[1] ?? null;
    target2Source = downs[1]?.source ?? null;
    waveTarget = downs.find((t) => t.source === "wave") ?? null;
    swingTarget = downs.find((t) => t.source === "swing") ?? null;
    if (elVerified && el?.invalidation && el.invalidation.price > close) {
      waveStop = {
        price: el.invalidation.price,
        label: `손절 (${el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"}${el.subdivisionGrade === "verified" ? "" : el.subdivisionGrade === "partial" ? "·세분 부분 검증" : "·세분 미검증"}: ${el.invalidation.label})`,
      };
    }
    if (args.resistance[0] != null) {
      swingStop = { price: args.resistance[0] * 1.01, label: "손절 (저항선 돌파)" };
    }
    stop = waveStop ?? swingStop;
    stopSource = waveStop ? "wave" : swingStop ? "swing" : null;
  }
  // A stop anchored to a far swing level (27% away on NVDA) makes the
  // proposal meaningless. Cap stop distance by volatility: beyond
  // 3xATR, use a 2xATR volatility stop and say so.
  const atr = atrPct(bars);
  let stopCapped = false;
  if (entry && stop && close > 0) {
    const distPct = (Math.abs(entry.price - stop.price) / close) * 100;
    if (distPct > Math.max(6, atr * 3)) {
      stopCapped = true;
      stopSource = "atr";
      const side = stop.price < entry.price ? -1 : 1;
      stop = {
        price: entry.price + side * close * (atr / 100) * 2,
        label: `손절 (변동성 2×ATR 기준 — 원래 손절선 ${distPct.toFixed(0)}%로 너무 멀어 제외)`,
      };
    }
  }
  // The pullback entry must sit between the current price and the
  // stop: a "sell the rally" level beyond the stop (NVDA: rally
  // entry 146 vs stop 134) or a buy-the-dip level under the stop is
  // an incoherent plan — entering there means the stop is already
  // on the profit side. Drop it rather than display it.
  if (pullbackEntry && stop) {
    const coherent = buyBranch
      ? pullbackEntry.price > stop.price
      : pullbackEntry.price < stop.price;
    if (!coherent) pullbackEntry = null;
  }
  // Nearest target can be a trivial level 0.5% away while the stop is
  // 5% away. Promote the farther target when it makes the odds sane.
  let targetPromoted = false;
  if (entry && target && target2 && stop) {
    const entryPrice = entry.price;
    const stopPrice = stop.price;
    const rr = (t: { price: number }) =>
      Math.abs(t.price - entryPrice) /
      Math.max(1e-9, Math.abs(entryPrice - stopPrice));
    if (rr(target) < 0.7 && rr(target2) > rr(target)) {
      target = target2;
      targetSource = target2Source;
      target2 = null;
      target2Source = null;
      targetPromoted = true;
    }
  }
  const riskReward =
    entry && target && stop && Math.abs(entry.price - stop.price) > 0
      ? Math.abs(target.price - entry.price) / Math.abs(entry.price - stop.price)
      : null;
  // Low risk/reward no longer downgrades the verdict to 관망.
  // It originally did (RR < 0.7): the premise was that terrible
  // target/stop odds make the call not a trade. The whole-proposal
  // walk-forward measured the blocked samples twice on fresh
  // universes (2026-12-13, pre-registered in DATA-PLAN.md): first
  // 23 symbols, RR-gated averaged +1.73% in their original
  // direction over 20 bars (44 samples, 63.6% hits) vs +1.28% for
  // the directional proposals that passed (86); the replication
  // split (23 fresh symbols disjoint from every earlier universe,
  // GRT-USD 404 dropped not replaced, 580 evaluated) read
  // +2.92% (39, 23 hits) vs -1.19% for directional proposals
  // (91), with R expectancy +0.15 vs +0.03 — the near target that
  // makes RR low is also hit first far more often (31/39 vs 27.1
  // expected), so the payoff premise failed in R units too. That
  // met the pre-registered removal criterion (n >= 25, signed
  // mean >= directional, R >= 0) on the second independent read,
  // so the downgrade is removed the way the failed calibrations
  // were; the RR figure and a warning stay in the proposal, and
  // the gate row stays in the walk-forward panel (now empty) so
  // the claim remains checkable. Re-adding needs a fresh split
  // where blocked samples actually trail.
  let rrNote = "";
  if (
    (bullish || bearish) &&
    riskReward != null &&
    riskReward < 0.7
  ) {
    rrNote = `손익비 ${riskReward.toFixed(2)}로 낮아 목표 대비 손절 폭이 큽니다 — `;
  }
  // TSI direction-opposition warning (pre-registered
  // 2026-12-13, DATA-PLAN.md): TSI(25,13) is not a voting
  // factor, but on two fresh 52-symbol universes (BZ+CA, then
  // the CB+CC replication) directional proposals whose TSI
  // sign opposed the call trailed agreeing proposals by
  // ~0.21R and ~0.22R respectively, clearing the fixed
  // 0.15 / 0.10 bars with sample floors met both times — even
  // though opposing proposals were better in raw signed
  // return, their target/stop payoff structure was worse.
  // Warning only: no score, verdict, or gate change.
  let tsiNote = "";
  const tsiNow = args.tsi ?? null;
  if (
    tsiNow != null &&
    tsiNow !== 0 &&
    ((bullish && tsiNow < 0) || (bearish && tsiNow > 0))
  ) {
    tsiNote = `TSI ${tsiNow.toFixed(1)}로 이중 평활 모멘텀이 제안과 반대입니다 — `;
  }
  // TRIX direction-opposition warning (pre-registered
  // 2026-12-13, DATA-PLAN.md): TRIX(15) is not a voting
  // factor, but on two fresh 52-symbol universes (CN+CO, then
  // the CP+CQ replication) directional proposals whose TRIX
  // sign opposed the call trailed agreeing proposals by
  // ~0.76R and ~0.30R respectively, clearing the fixed
  // 0.15 / 0.10 bars with sample floors met both times — in
  // the replication the opposing proposals were better in raw
  // signed return, but their target/stop payoff structure was
  // worse. Warning only: no score, verdict, or gate change.
  let trixNote = "";
  const trixNow = args.trix ?? null;
  if (
    trixNow != null &&
    trixNow !== 0 &&
    ((bullish && trixNow < 0) || (bearish && trixNow > 0))
  ) {
    trixNote = `TRIX ${trixNow.toFixed(3)}로 삼중 평활 모멘텀이 제안과 반대입니다 — `;
  }

  // RVI direction-opposition warning (pre-registered
  // 2026-12-13, DATA-PLAN.md): RVI(10) is not a voting
  // factor, but on two fresh 52-symbol universes (DB+DC,
  // then the DD+DE replication) directional proposals whose
  // RVI sign opposed the call trailed agreeing proposals by
  // ~0.27R and ~0.29R respectively, clearing the fixed
  // 0.15 / 0.10 bars with sample floors met both times —
  // body vigor against the call marked worse target/stop
  // payoff structure in both reads. Warning only: no score,
  // verdict, or gate change.
  let rviNote = "";
  const rviNow = args.rvi ?? null;
  if (
    rviNow != null &&
    rviNow !== 0 &&
    ((bullish && rviNow < 0) || (bearish && rviNow > 0))
  ) {
    rviNote = `RVI ${rviNow.toFixed(2)}로 봉 몸통 활력이 제안과 반대입니다 — `;
  }

  // DPO direction-opposition warning (pre-registered
  // 2026-12-13, DATA-PLAN.md): DPO(20) is not a voting
  // factor, but on two fresh 52-symbol universes (DN+DO,
  // then the DP+DQ replication) directional proposals whose
  // DPO sign opposed the call trailed agreeing proposals by
  // ~0.16R and ~0.23R respectively, clearing the fixed
  // 0.15 / 0.10 bars with sample floors met both times —
  // detrended cycle position against the call marked worse
  // target/stop payoff structure in both reads. Warning
  // only: no score, verdict, or gate change.
  let dpoNote = "";
  const dpoNow = args.dpo ?? null;
  if (
    dpoNow != null &&
    dpoNow !== 0 &&
    ((bullish && dpoNow < 0) || (bearish && dpoNow > 0))
  ) {
    dpoNote = `DPO ${dpoNow.toFixed(1)}%로 추세 제거 사이클 위치가 제안과 반대입니다 — `;
  }

  const top = [...factors].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 2);
  const summary =
    waveNote +
    rrNote +
    tsiNote +
    trixNote +
    rviNote +
    dpoNote +
    (verdict === "관망" && !rrNote && !waveNote
      ? `신호가 엇갈립니다. ${top.map((f) => f.detail).join(" · ")}`
      : `${top.map((f) => f.detail).join(" · ")}`);

  return {
    score,
    verdict,
    factors: [...factors].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)),
    entry,
    pullbackEntry,
    target,
    target2,
    stop,
    riskReward,
    summary,
    targetPromoted,
    stopCapped,
    targetSource,
    stopSource,
    waveTarget,
    swingTarget,
    waveStop,
    swingStop,
  };
}

/** Stochastic oscillator %K/%D (slow). */
export function stochastic(bars: Bar[], kPeriod = 14, dPeriod = 3): { k: Series; d: Series } {
  const rawK: Series = new Array(bars.length).fill(null);
  for (let i = kPeriod - 1; i < bars.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      hi = Math.max(hi, bars[j]?.h ?? -Infinity);
      lo = Math.min(lo, bars[j]?.l ?? Infinity);
    }
    const c = bars[i]?.c ?? lo;
    rawK[i] = hi > lo ? ((c - lo) / (hi - lo)) * 100 : 50;
  }
  const smooth = (src: Series, period: number): Series => {
    const out: Series = new Array(src.length).fill(null);
    for (let i = 0; i < src.length; i++) {
      let sum = 0;
      let n = 0;
      for (let j = Math.max(0, i - period + 1); j <= i; j++) {
        const v = src[j];
        if (v != null) { sum += v; n++; }
      }
      if (n === period) out[i] = sum / n;
    }
    return out;
  };
  const k = smooth(rawK, dPeriod);
  const d = smooth(k, dPeriod);
  return { k, d };
}


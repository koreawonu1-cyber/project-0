export function fmtPrice(v: number | null | undefined, currency = ""): string {
  if (v == null || !Number.isFinite(v)) return "-";
  const abs = Math.abs(v);
  // Magnitude-based digits: a flat 4 decimals printed SHIB
  // (0.00000319) as 0.0000 everywhere — header, axis, targets.
  // Sub-0.01 prices keep ~3 significant figures instead. KRW
  // integer pricing applies only at won-stock magnitudes so
  // 엔/원 (~8.6) does not round to 9.
  const digits =
    abs === 0
      ? 0
      : (currency === "KRW" && abs >= 100) || abs >= 1000
        ? 0
        : abs >= 100
          ? 1
          : abs >= 1
            ? 2
            : abs >= 0.01
              ? 4
              : Math.min(10, Math.ceil(-Math.log10(abs)) + 2);
  return v.toLocaleString("ko-KR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "-";
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;
}

export function fmtVolume(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "-";
  if (v >= 1e12) return `${(v / 1e12).toFixed(2)}조`;
  if (v >= 1e8) return `${(v / 1e8).toFixed(2)}억`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1)}만`;
  return v.toLocaleString("ko-KR");
}

export type Timeframe = "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d" | "1wk" | "1mo";

export const TF_LABELS: Record<Timeframe, string> = {
  "1m": "1분",
  "5m": "5분",
  "15m": "15분",
  "30m": "30분",
  "1h": "1시간",
  "4h": "4시간",
  "1d": "일봉",
  "1wk": "주봉",
  "1mo": "월봉",
};

export function isIntraday(tf: Timeframe): boolean {
  return tf === "1m" || tf === "5m" || tf === "15m" || tf === "30m" || tf === "1h" || tf === "4h";
}

export function fmtBarTime(tSec: number, tf: Timeframe, tz: string): string {
  const d = new Date(tSec * 1000);
  try {
    if (isIntraday(tf)) {
      return new Intl.DateTimeFormat("ko-KR", {
        timeZone: tz,
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);
    }
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: tz,
      year: "2-digit",
      month: "numeric",
      day: "numeric",
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export function dayKeyInTz(tSec: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(tSec * 1000));
  } catch {
    return new Date(tSec * 1000).toISOString().slice(0, 10);
  }
}

export function fmtAsOf(tSec: number | null | undefined): string {
  if (!tSec) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(tSec * 1000));
}

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
anchoredVwap,
atrPct,
bollinger,
composeDegrees,
decompositionVerdict,
elliott,
elliottHistoryBest,
nestedChildCount,
referenceSensitivityReadings,
referenceStabilityReadings,
walkForwardElliott,
walkForwardReference,
walkForwardSignal,
wavePhase,
ema,
macd,
rsi,
sessionVwap,
sma,
stochastic,
snapWavePoint,
swingLevels,
tradeSignal,
trix,
detrendedPriceOscillator,
relativeVigorIndex,
trueStrengthIndex,
wavePointIsHigh,
idxAtTimeInBars,
vwma,
vwmaBand,
type Bar,
type ComposedWave,
type ElliottCycle,
type ElliottResult,
type ReferenceWalkForwardResult,
type Sensitivity,
type SensitivityReading,
type SignalWalkForwardResult,
type StabilityReading,
type WalkForwardResult,
} from "./analysis";
import { ChartView, type ChartSettings, type DrawTool, type Drawing, type IndicatorBundle, type OverlayWave } from "./ChartView";
import {
  fmtProjectionDate,
  fmtProjectionRange,
  fmtWaveDuration,
  projectWaveEnd,
  waveInProgress,
  type TimeProjection,
} from "./timeProjection";
import {
  ELECTION_STYLE,
  fmtElectionDate,
  nextElections,
  type MacroData,
} from "./macro";
import {
dayKeyInTz,
fmtAsOf,
fmtPct,
fmtPrice,
isIntraday,
TF_LABELS,
type Timeframe,
} from "./format";

const FIELDS = actionFields<typeof Actions>();

// ------------------------------------------------------------- symbol catalog

interface SymbolInfo {
  symbol: string;
  name: string;
  group: string;
}

// Curated catalog: every symbol verified to return Yahoo chart
// bars (2026-12-13). Search covers the long tail (all KOSPI/KOSDAQ
// names via Naver autocomplete, arbitrary tickers via Yahoo).
const CATALOG: SymbolInfo[] = [
  { symbol: "^KS11", name: "코스피", group: "주요 지수" },
  { symbol: "^KQ11", name: "코스닥", group: "주요 지수" },
  { symbol: "^IXIC", name: "나스닥 종합", group: "주요 지수" },
  { symbol: "^NDX", name: "나스닥 100", group: "주요 지수" },
  { symbol: "^GSPC", name: "S&P 500", group: "주요 지수" },
  { symbol: "^DJI", name: "다우존스", group: "주요 지수" },
  { symbol: "^RUT", name: "러셀 2000", group: "주요 지수" },
  { symbol: "^VIX", name: "VIX 변동성지수", group: "주요 지수" },
  { symbol: "^N225", name: "닛케이 225", group: "주요 지수" },
  { symbol: "^HSI", name: "항셍지수", group: "주요 지수" },
  { symbol: "000001.SS", name: "상하이종합지수", group: "주요 지수" },
  { symbol: "^TWII", name: "대만 가권지수", group: "주요 지수" },
  { symbol: "^STOXX50E", name: "유로스톡스 50", group: "주요 지수" },
  { symbol: "^GDAXI", name: "독일 DAX", group: "주요 지수" },
  { symbol: "^FTSE", name: "영국 FTSE 100", group: "주요 지수" },
  { symbol: "^FCHI", name: "프랑스 CAC 40", group: "주요 지수" },
  { symbol: "^AXJO", name: "호주 ASX 200", group: "주요 지수" },
  { symbol: "^BSESN", name: "인도 센섹스", group: "주요 지수" },
  { symbol: "^BVSP", name: "브라질 보베스파", group: "주요 지수" },
  { symbol: "^GSPTSE", name: "캐나다 TSX", group: "주요 지수" },
  { symbol: "005930.KS", name: "삼성전자", group: "한국 주식" },
  { symbol: "000660.KS", name: "SK하이닉스", group: "한국 주식" },
  { symbol: "373220.KS", name: "LG에너지솔루션", group: "한국 주식" },
  { symbol: "207940.KS", name: "삼성바이오로직스", group: "한국 주식" },
  { symbol: "005380.KS", name: "현대차", group: "한국 주식" },
  { symbol: "000270.KS", name: "기아", group: "한국 주식" },
  { symbol: "012330.KS", name: "현대모비스", group: "한국 주식" },
  { symbol: "068270.KS", name: "셀트리온", group: "한국 주식" },
  { symbol: "105560.KS", name: "KB금융", group: "한국 주식" },
  { symbol: "055550.KS", name: "신한지주", group: "한국 주식" },
  { symbol: "005490.KS", name: "POSCO홀딩스", group: "한국 주식" },
  { symbol: "035420.KS", name: "NAVER", group: "한국 주식" },
  { symbol: "035720.KS", name: "카카오", group: "한국 주식" },
  { symbol: "051910.KS", name: "LG화학", group: "한국 주식" },
  { symbol: "006400.KS", name: "삼성SDI", group: "한국 주식" },
  { symbol: "028260.KS", name: "삼성물산", group: "한국 주식" },
  { symbol: "066570.KS", name: "LG전자", group: "한국 주식" },
  { symbol: "003670.KS", name: "포스코퓨처엠", group: "한국 주식" },
  { symbol: "096770.KS", name: "SK이노베이션", group: "한국 주식" },
  { symbol: "034730.KS", name: "SK", group: "한국 주식" },
  { symbol: "086520.KQ", name: "에코프로", group: "한국 주식" },
  { symbol: "247540.KQ", name: "에코프로비엠", group: "한국 주식" },
  { symbol: "196170.KQ", name: "알테오젠", group: "한국 주식" },
  { symbol: "263750.KQ", name: "펄어비스", group: "한국 주식" },
  { symbol: "069500.KS", name: "KODEX 200", group: "한국 ETF" },
  { symbol: "360750.KS", name: "TIGER 미국S&P500", group: "한국 ETF" },
  { symbol: "133690.KS", name: "TIGER 미국나스닥100", group: "한국 ETF" },
  { symbol: "379810.KS", name: "KODEX 미국나스닥100", group: "한국 ETF" },
  { symbol: "122630.KS", name: "KODEX 레버리지", group: "한국 ETF" },
  { symbol: "114800.KS", name: "KODEX 인버스", group: "한국 ETF" },
  { symbol: "102110.KS", name: "TIGER 200", group: "한국 ETF" },
  { symbol: "459580.KS", name: "KODEX CD금리액티브", group: "한국 ETF" },
  { symbol: "305720.KS", name: "KODEX 2차전지산업", group: "한국 ETF" },
  { symbol: "251340.KS", name: "KODEX 코스닥150인버스", group: "한국 ETF" },
  { symbol: "NVDA", name: "엔비디아", group: "미국 주식" },
  { symbol: "AAPL", name: "애플", group: "미국 주식" },
  { symbol: "MSFT", name: "마이크로소프트", group: "미국 주식" },
  { symbol: "GOOGL", name: "알파벳", group: "미국 주식" },
  { symbol: "AMZN", name: "아마존", group: "미국 주식" },
  { symbol: "META", name: "메타", group: "미국 주식" },
  { symbol: "TSLA", name: "테슬라", group: "미국 주식" },
  { symbol: "AVGO", name: "브로드컴", group: "미국 주식" },
  { symbol: "AMD", name: "AMD", group: "미국 주식" },
  { symbol: "PLTR", name: "팔란티어", group: "미국 주식" },
  { symbol: "BRK-B", name: "버크셔 해서웨이 B", group: "미국 주식" },
  { symbol: "JPM", name: "JP모건", group: "미국 주식" },
  { symbol: "V", name: "비자", group: "미국 주식" },
  { symbol: "MA", name: "마스터카드", group: "미국 주식" },
  { symbol: "UNH", name: "유나이티드헬스", group: "미국 주식" },
  { symbol: "XOM", name: "엑슨모빌", group: "미국 주식" },
  { symbol: "LLY", name: "일라이릴리", group: "미국 주식" },
  { symbol: "COST", name: "코스트코", group: "미국 주식" },
  { symbol: "NFLX", name: "넷플릭스", group: "미국 주식" },
  { symbol: "CRM", name: "세일즈포스", group: "미국 주식" },
  { symbol: "ORCL", name: "오라클", group: "미국 주식" },
  { symbol: "BAC", name: "뱅크오브아메리카", group: "미국 주식" },
  { symbol: "WMT", name: "월마트", group: "미국 주식" },
  { symbol: "HD", name: "홈디포", group: "미국 주식" },
  { symbol: "PG", name: "P&G", group: "미국 주식" },
  { symbol: "JNJ", name: "존슨앤드존슨", group: "미국 주식" },
  { symbol: "KO", name: "코카콜라", group: "미국 주식" },
  { symbol: "PEP", name: "펩시코", group: "미국 주식" },
  { symbol: "CVX", name: "셰브런", group: "미국 주식" },
  { symbol: "MCD", name: "맥도날드", group: "미국 주식" },
  { symbol: "CSCO", name: "시스코", group: "미국 주식" },
  { symbol: "QCOM", name: "퀄컴", group: "미국 주식" },
  { symbol: "INTC", name: "인텔", group: "미국 주식" },
  { symbol: "IBM", name: "IBM", group: "미국 주식" },
  { symbol: "GE", name: "GE에어로스페이스", group: "미국 주식" },
  { symbol: "CAT", name: "캐터필러", group: "미국 주식" },
  { symbol: "BA", name: "보잉", group: "미국 주식" },
  { symbol: "DIS", name: "디즈니", group: "미국 주식" },
  { symbol: "NKE", name: "나이키", group: "미국 주식" },
  { symbol: "SBUX", name: "스타벅스", group: "미국 주식" },
  { symbol: "PYPL", name: "페이팔", group: "미국 주식" },
  { symbol: "UBER", name: "우버", group: "미국 주식" },
  { symbol: "ABNB", name: "에어비앤비", group: "미국 주식" },
  { symbol: "COIN", name: "코인베이스", group: "미국 주식" },
  { symbol: "MSTR", name: "스트래티지", group: "미국 주식" },
  { symbol: "HOOD", name: "로빈후드", group: "미국 주식" },
  { symbol: "ARM", name: "ARM", group: "미국 주식" },
  { symbol: "SMCI", name: "슈퍼마이크로", group: "미국 주식" },
  { symbol: "MU", name: "마이크론", group: "미국 주식" },
  { symbol: "AMAT", name: "어플라이드머티어리얼즈", group: "미국 주식" },
  { symbol: "LRCX", name: "램리서치", group: "미국 주식" },
  { symbol: "SPY", name: "SPY (S&P500)", group: "미국 ETF" },
  { symbol: "QQQ", name: "QQQ (나스닥100)", group: "미국 ETF" },
  { symbol: "DIA", name: "DIA (다우)", group: "미국 ETF" },
  { symbol: "IWM", name: "IWM (러셀2000)", group: "미국 ETF" },
  { symbol: "VTI", name: "VTI (미국 전체)", group: "미국 ETF" },
  { symbol: "VOO", name: "VOO (S&P500)", group: "미국 ETF" },
  { symbol: "SCHD", name: "SCHD (배당)", group: "미국 ETF" },
  { symbol: "JEPI", name: "JEPI (커버드콜)", group: "미국 ETF" },
  { symbol: "JEPQ", name: "JEPQ (나스닥 커버드콜)", group: "미국 ETF" },
  { symbol: "TLT", name: "TLT (장기국채)", group: "미국 ETF" },
  { symbol: "IEF", name: "IEF (중기국채)", group: "미국 ETF" },
  { symbol: "SHY", name: "SHY (단기국채)", group: "미국 ETF" },
  { symbol: "LQD", name: "LQD (투자등급 회사채)", group: "미국 ETF" },
  { symbol: "HYG", name: "HYG (하이일드)", group: "미국 ETF" },
  { symbol: "GLD", name: "GLD (금)", group: "미국 ETF" },
  { symbol: "SLV", name: "SLV (은)", group: "미국 ETF" },
  { symbol: "USO", name: "USO (원유)", group: "미국 ETF" },
  { symbol: "UNG", name: "UNG (천연가스)", group: "미국 ETF" },
  { symbol: "SOXX", name: "SOXX (반도체)", group: "미국 ETF" },
  { symbol: "SMH", name: "SMH (반도체)", group: "미국 ETF" },
  { symbol: "XLK", name: "XLK (기술)", group: "미국 ETF" },
  { symbol: "XLF", name: "XLF (금융)", group: "미국 ETF" },
  { symbol: "XLE", name: "XLE (에너지)", group: "미국 ETF" },
  { symbol: "XLV", name: "XLV (헬스케어)", group: "미국 ETF" },
  { symbol: "ARKK", name: "ARKK (혁신)", group: "미국 ETF" },
  { symbol: "IBIT", name: "IBIT (비트코인 현물)", group: "미국 ETF" },
  { symbol: "ETHA", name: "ETHA (이더리움 현물)", group: "미국 ETF" },
  { symbol: "TQQQ", name: "TQQQ (나스닥 3배)", group: "미국 ETF" },
  { symbol: "SQQQ", name: "SQQQ (나스닥 인버스 3배)", group: "미국 ETF" },
  { symbol: "SOXL", name: "SOXL (반도체 3배)", group: "미국 ETF" },
  { symbol: "BTC-USD", name: "비트코인", group: "코인" },
  { symbol: "ETH-USD", name: "이더리움", group: "코인" },
  { symbol: "SOL-USD", name: "솔라나", group: "코인" },
  { symbol: "XRP-USD", name: "리플", group: "코인" },
  { symbol: "DOGE-USD", name: "도지코인", group: "코인" },
  { symbol: "ADA-USD", name: "카르다노", group: "코인" },
  { symbol: "AVAX-USD", name: "아발란체", group: "코인" },
  { symbol: "LINK-USD", name: "체인링크", group: "코인" },
  { symbol: "DOT-USD", name: "폴카닷", group: "코인" },
  { symbol: "LTC-USD", name: "라이트코인", group: "코인" },
  { symbol: "BCH-USD", name: "비트코인캐시", group: "코인" },
  { symbol: "NEAR-USD", name: "니어프로토콜", group: "코인" },
  { symbol: "ATOM-USD", name: "코스모스", group: "코인" },
  { symbol: "FIL-USD", name: "파일코인", group: "코인" },
  { symbol: "ARB-USD", name: "아비트럼", group: "코인" },
  { symbol: "OP-USD", name: "옵티미즘", group: "코인" },
  { symbol: "INJ-USD", name: "인젝티브", group: "코인" },
  { symbol: "SHIB-USD", name: "시바이누", group: "코인" },
  { symbol: "TRX-USD", name: "트론", group: "코인" },
  { symbol: "TON-USD", name: "톤코인", group: "코인" },
  { symbol: "XLM-USD", name: "스텔라루멘", group: "코인" },
  { symbol: "HBAR-USD", name: "헤데라", group: "코인" },
  { symbol: "ETC-USD", name: "이더리움클래식", group: "코인" },
  { symbol: "ICP-USD", name: "인터넷컴퓨터", group: "코인" },
  { symbol: "RENDER-USD", name: "렌더", group: "코인" },
  { symbol: "FET-USD", name: "인공지능연합(FET)", group: "코인" },
  { symbol: "KRW=X", name: "달러/원", group: "환율" },
  { symbol: "JPY=X", name: "달러/엔", group: "환율" },
  { symbol: "EURUSD=X", name: "유로/달러", group: "환율" },
  { symbol: "GBPUSD=X", name: "파운드/달러", group: "환율" },
  { symbol: "AUDUSD=X", name: "호주달러/달러", group: "환율" },
  { symbol: "CAD=X", name: "달러/캐나다달러", group: "환율" },
  { symbol: "CNY=X", name: "달러/위안", group: "환율" },
  { symbol: "HKD=X", name: "달러/홍콩달러", group: "환율" },
  { symbol: "TWD=X", name: "달러/대만달러", group: "환율" },
  { symbol: "INR=X", name: "달러/루피", group: "환율" },
  { symbol: "CHF=X", name: "달러/스위스프랑", group: "환율" },
  { symbol: "NZDUSD=X", name: "뉴질랜드달러/달러", group: "환율" },
  { symbol: "DX-Y.NYB", name: "달러 인덱스", group: "환율" },
  { symbol: "EURKRW=X", name: "유로/원", group: "환율" },
  { symbol: "JPYKRW=X", name: "엔/원", group: "환율" },
  { symbol: "GC=F", name: "금 선물", group: "원자재" },
  { symbol: "SI=F", name: "은 선물", group: "원자재" },
  { symbol: "HG=F", name: "구리 선물", group: "원자재" },
  { symbol: "PL=F", name: "백금 선물", group: "원자재" },
  { symbol: "PA=F", name: "팔라듐 선물", group: "원자재" },
  { symbol: "ALI=F", name: "알루미늄 선물", group: "원자재" },
  { symbol: "CL=F", name: "WTI 원유 선물", group: "원자재" },
  { symbol: "BZ=F", name: "브렌트유 선물", group: "원자재" },
  { symbol: "NG=F", name: "천연가스 선물", group: "원자재" },
  { symbol: "RB=F", name: "휘발유 선물", group: "원자재" },
  { symbol: "HO=F", name: "난방유 선물", group: "원자재" },
  { symbol: "ZC=F", name: "옥수수 선물", group: "원자재" },
  { symbol: "ZW=F", name: "밀 선물", group: "원자재" },
  { symbol: "ZS=F", name: "대두 선물", group: "원자재" },
  { symbol: "KC=F", name: "커피 선물", group: "원자재" },
  { symbol: "SB=F", name: "설탕 선물", group: "원자재" },
  { symbol: "CC=F", name: "코코아 선물", group: "원자재" },
  { symbol: "CT=F", name: "면화 선물", group: "원자재" },
  { symbol: "LE=F", name: "생우 선물", group: "원자재" },
  { symbol: "^IRX", name: "미국 3개월 국채금리", group: "채권금리" },
  { symbol: "^FVX", name: "미국 5년물 국채금리", group: "채권금리" },
  { symbol: "^TNX", name: "미국 10년물 국채금리", group: "채권금리" },
  { symbol: "^TYX", name: "미국 30년물 국채금리", group: "채권금리" },
];
const GROUPS = [
  "주요 지수", "한국 주식", "한국 ETF", "미국 주식", "미국 ETF",
  "코인", "환율", "원자재", "채권금리", "내 종목",
];
/** Default watchlist subset whose quotes load without a group
 *  filter — the full catalog would hammer the quote source. */
const CORE_SYMBOLS = new Set([
  "^KS11", "^KQ11", "^IXIC", "^NDX", "^GSPC", "^DJI",
  "005930.KS", "000660.KS", "373220.KS", "207940.KS", "005380.KS",
  "035420.KS", "035720.KS", "069500.KS",
  "NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "AVGO",
  "AMD", "PLTR",
  "BTC-USD", "ETH-USD", "SOL-USD", "INJ-USD", "XRP-USD",
]);
const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1wk", "1mo"];
const TF_SHORT: Record<Timeframe, string> = {
  "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h",
  "4h": "4h", "1d": "일", "1wk": "주", "1mo": "월",
};

// ------------------------------------------------------------------- state

interface AlertItem {
  id: string;
  ts: number;
  symbol: string;
  name: string;
  type: string;
  message: string;
  read: boolean;
}

interface SeenState {
  wave: string;
  verdict: string;
  aboveVwma: boolean | null;
  aboveVwap: boolean | null;
  zStage: number;
  invViolated: boolean;
  /** Previous count's invalidation line. The scan rejects counts whose
   *  line is already violated, so `invViolated` on the CURRENT count
   *  can never be true — the alert must compare the live price against
   *  the PREVIOUS scan's line instead. Optional for old saved state. */
  invPrice?: number | null;
  invBreakDir?: number | null;
  /** Anchored-VWAP anchor time; when the wave origin jumps, aboveVwap
   *  flips without any price crossing and must not alert. */
  anchorT?: number | null;
  /** Sensitivity the state was computed with; changing it recounts
   *  everything and must not fire wave/verdict change alerts. */
  sensitivity?: Sensitivity;
  /** Count-engine version: v3 alerts use the unified 기준 카운트
   *  (weekly). A version change recounts everything, so wave/verdict/
   *  invalidation comparisons against older state must not alert. */
  countVersion?: number;
  /** Indicator settings the verdict was computed with; changing
   *  VWMA/RSI/MACD/MA periods changes the verdict without any price
   *  move and must not fire a verdict-change alert. */
  settingsKey?: string;
}

interface Persisted {
  symbol: string;
  tf: Timeframe;
  settings: ChartSettings;
  sensitivity: Sensitivity;
  custom: SymbolInfo[];
  favorites: string[];
  alertSymbols: string[];
  alertConditions: Record<string, boolean>;
  alerts: AlertItem[];
  lastSeen: Record<string, SeenState>;
  drawings: Record<string, Drawing[]>;
  autoRefresh: boolean;
  layouts: Layout[];
  showParentWave: boolean;
  showChildWave: boolean;
  showHistoryWave: boolean;
  showAltWave?: boolean;
  /** One-time migration: rate/liquidity lines default ON (bold) even
   *  for state saved when 미국 10년물 defaulted off. */
  macroDefaultsV2?: boolean;
}

interface Layout {
  name: string;
  symbol: string;
  tf: Timeframe;
  settings: ChartSettings;
  sensitivity: Sensitivity;
}

const DEFAULT_SETTINGS: ChartSettings = {
  chartType: "candle",
  vwmaPeriod: 100,
  vwmaShortPeriod: 20,
  maPeriods: [20, 60, 120],
  emaPeriods: [20, 50],
  bbPeriod: 20,
  bbMult: 2,
  rsiPeriod: 14,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  stochPeriod: 14,
  logScale: false,
  logScaleAuto: true,
  showBand: true,
  showVwma20: false,
  showMa: false,
  showEma: false,
  showBb: false,
  showVwap: true,
  showVolume: true,
  showRsi: true,
  showMacd: false,
  showStoch: false,
  showElliott: true,
  showTargets: true,
  showNetLiq: true,
  showFedAssets: false,
  showRate: true,
  showTenYear: true,
  showRateRegime: true,
  showUsElection: true,
  showKrElection: true,
};

const ALERT_CONDITIONS: { key: string; label: string; desc: string }[] = [
  { key: "vwmaCross", label: "VWMA선 돌파/이탈", desc: "가격이 설정한 VWMA선(기본 100)을 넘거나 아래로 깨질 때" },
  { key: "vwapCross", label: "VWAP 돌파/이탈", desc: "가격이 VWAP를 넘거나 아래로 깨질 때" },
  { key: "stage", label: "과매수·과매도 단계 진입", desc: "VWMA 밴드 ±1σ/±2σ 단계에 새로 진입할 때" },
  { key: "waveChange", label: "엘리엇 파동 전환", desc: "현재 파동 판정이 바뀔 때 (예: 5파 → A파)" },
  { key: "invalidation", label: "무효화선 이탈", desc: "파동 카운트 무효화선을 이탈할 때" },
  { key: "verdict", label: "매수/매도 제안 발생", desc: "종합 제안이 매수 또는 매도로 바뀔 때" },
];

const DEFAULTS: Persisted = {
  symbol: "^KS11",
  tf: "1d",
  settings: DEFAULT_SETTINGS,
  sensitivity: "normal",
  custom: [],
  favorites: [],
  alertSymbols: ["^KS11", "005930.KS", "NVDA", "SOL-USD"],
  alertConditions: Object.fromEntries(ALERT_CONDITIONS.map((c) => [c.key, true])),
  alerts: [],
  lastSeen: {},
  drawings: {},
  autoRefresh: true,
  layouts: [],
  showParentWave: true,
  showChildWave: true,
  showHistoryWave: true,
  showAltWave: false,
  macroDefaultsV2: true,
};

function nameOf(symbol: string, custom: SymbolInfo[]): string {
  return (
    CATALOG.find((s) => s.symbol === symbol)?.name ??
    custom.find((s) => s.symbol === symbol)?.name ??
    symbol
  );
}

/** Anchored-VWAP anchor bar: wave origin, capped to the last 250 bars. */
function anchorIdxFor(bars: Bar[], waveStartIdx: number | null): number {
  const floor = Math.max(0, bars.length - 250);
  const wanted = waveStartIdx ?? floor;
  return Math.max(floor, Math.min(wanted, Math.max(0, bars.length - 1)));
}

function buildIndicators(
  bars: Bar[],
  tf: Timeframe,
  tz: string,
  waveStartIdx: number | null,
  st: ChartSettings = DEFAULT_SETTINGS,
): IndicatorBundle {
  const band = vwmaBand(bars, st.vwmaPeriod);
  const bb = bollinger(bars, st.bbPeriod, st.bbMult);
  const m = macd(bars, st.macdFast, st.macdSlow, st.macdSignal);
  const stoch = stochastic(bars, st.stochPeriod, 3);
  const intraday = isIntraday(tf);
  // Anchor at the wave origin, but at most 250 bars back: a grand-degree
  // origin years ago makes the anchored VWAP an ancient average that
  // price is permanently above, and the signal factor then votes +8
  // forever regardless of current action.
  const anchorIdx = anchorIdxFor(bars, waveStartIdx);
  const anchorCapped =
    waveStartIdx != null && waveStartIdx < bars.length - 250;
  return {
    bandMid: band.mid,
    bandSigma: band.sigma,
    bandZ: band.z,
    vwma20: vwma(bars, st.vwmaShortPeriod),
    ma20: sma(bars, st.maPeriods[0]),
    ma60: sma(bars, st.maPeriods[1]),
    ma120: sma(bars, st.maPeriods[2]),
    ema20: ema(bars, st.emaPeriods[0]),
    ema50: ema(bars, st.emaPeriods[1]),
    bbUpper: bb.upper,
    bbLower: bb.lower,
    bbMid: bb.mid,
    vwap: intraday
      ? sessionVwap(bars, (t) => dayKeyInTz(t, tz))
      : anchoredVwap(bars, anchorIdx),
    vwapLabel: intraday
      ? "VWAP"
      : anchorCapped
        ? "앵커 VWAP(250봉)"
        : "앵커 VWAP",
    rsiSeries: rsi(bars, st.rsiPeriod),
    macdLine: m.macd,
    macdSignal: m.signal,
    macdHist: m.hist,
    stochK: stoch.k,
    stochD: stoch.d,
  };
}


/**
 * The unified 기준 카운트 (weekly 큰 파동) re-anchored onto the chart
 * timeframe's bars: same origin, same wave labels, same invalidation
 * line on every timeframe — only the bar coordinates change. Each
 * point snaps to the displayed candle that actually printed the
 * swing extreme (see snapWavePoint); `price` keeps the true weekly
 * pivot price for the panel/signal, `dispPrice` is the candle tip
 * the dot is drawn on. Lower timeframes show subdivision inside its
 * current leg, never an independent recount as the main count.
 */
function adaptReferenceCount(
  reference: ElliottResult,
  bars: Bar[],
  sourceBars?: Bar[],
): ElliottResult {
  return {
    ...reference,
    points: reference.points.map((pt, i) => {
      const snapped = snapWavePoint(
        bars,
        sourceBars,
        pt.t,
        pt.price,
        wavePointIsHigh(reference.points, i),
      );
      return { ...pt, idx: snapped.idx, dispPrice: snapped.price };
    }),
    nested: {
      parentLabel: "기준 카운트",
      legLabel: reference.points[reference.points.length - 1]?.label ?? "",
      nested: true,
      structure: "주봉 큰 파동 · 전 시간봉 공통",
      // Preserve the reference count's degree state (agreeing /
      // standalone-conflict / ...): forcing "nested" hid conflicts
      // from the panel color and dropped the agreeing state the
      // signal calibrates on.
      state: reference.nested?.state ?? ("nested" as const),
    },
  };
}

/** Strict subdivision badge: "세분 검증" only when every completed
 *  leg was checked and passed; anything less is partial/unverified. */
function SubdivisionBadge({ el, className = "" }: { el: ElliottResult; className?: string }) {
  if (el.subdivisionGrade === "verified") {
    return (
      <span className={`font-bold text-teal-300 ${className}`}>
        세분 검증 (전 구간 통과 {el.subdivisionPass}/{el.subdivisionCompleted})
      </span>
    );
  }
  if (el.subdivisionGrade === "partial") {
    return (
      <span className={`font-bold text-amber-300 ${className}`}>
        부분 검증 (통과 {el.subdivisionPass}/{el.subdivisionCompleted} · 확인 {el.subdivisionChecked}/{el.subdivisionCompleted}구간
        {el.subdivisionFail > 0 ? ` · 모순 ${el.subdivisionFail}` : ""})
      </span>
    );
  }
  return (
    <span className={`font-bold text-amber-300 ${className}`}>
      {el.subdivisionGrade === "unknown"
        ? "세분 확인 불가"
        : `세분 미검증 (통과 ${el.subdivisionPass}/${el.subdivisionCompleted} · 확인 ${el.subdivisionChecked}/${el.subdivisionCompleted}구간)`}
    </span>
  );
}

/**
 * Evaluate one symbol's daily bars into alert-comparable state + verdict.
 * Wave/invalidation state comes from the unified 기준 카운트 (weekly
 * 큰 파동 nested in monthly) — the same count every timeframe shows —
 * so alerts fire on transitions the chart actually displays.
 */
function evaluateDaily(
  bars: Bar[],
  price: number,
  sensitivity: Sensitivity,
  weeklyBars?: Bar[],
  fineBars?: Bar[],
  settings: ChartSettings = DEFAULT_SETTINGS,
  monthlyBars?: Bar[],
) {
  const monthly = monthlyBars?.length
    ? elliott(monthlyBars, sensitivity, { fineBars: weeklyBars })
    : null;
  const weekly = weeklyBars?.length
    ? nestedChildCount(
        weeklyBars,
        monthly,
        "월봉 최상위 파동",
        monthlyBars,
        bars,
        sensitivity,
      )
    : null;
  const el = weekly ?? elliott(bars, sensitivity, { fineBars });
  const ind = buildIndicators(
    bars,
    "1d",
    "UTC",
    el ? idxAtTimeInBars(bars, el.points[0]?.t ?? 0) : null,
    settings,
  );
  const i = bars.length - 1;
  const levels = swingLevels(bars, sensitivity);
  const signal = tradeSignal({
    bars,
    band: { mid: ind.bandMid, sigma: ind.bandSigma, z: ind.bandZ },
    vwap: ind.vwap,
    rsiSeries: ind.rsiSeries,
    macdHist: ind.macdHist,
    ma20: ind.ma20,
    ma60: ind.ma60,
    elliott: el,
    support: levels.support,
    resistance: levels.resistance,
    vwapLabel: ind.vwapLabel,
    vwmaLabel: `VWMA${settings.vwmaPeriod}`,
    tsi: trueStrengthIndex(bars, 25, 13)[bars.length - 1] ?? null,
    trix: trix(bars, 15)[bars.length - 1] ?? null,
    rvi: relativeVigorIndex(bars, 10)[bars.length - 1] ?? null,
    dpo: detrendedPriceOscillator(bars, 20)[bars.length - 1] ?? null,
  });
  const vwma100 = ind.bandMid[i] ?? null;
  const vwapNow = ind.vwap[i] ?? null;
  const z = ind.bandZ[i] ?? 0;
  const seen: SeenState = {
    wave: el?.currentWave ?? "",
    verdict: signal.verdict,
    aboveVwma: vwma100 != null ? price >= vwma100 : null,
    aboveVwap: vwapNow != null ? price >= vwapNow : null,
    zStage: z >= 2 ? 2 : z >= 1 ? 1 : z <= -2 ? -2 : z <= -1 ? -1 : 0,
    invViolated:
      el?.invalidation?.kind === "invalidation" &&
      (el.invalidation.breakDir === 1
        ? price > el.invalidation.price
        : price < el.invalidation.price),
    invPrice:
      el?.invalidation?.kind === "invalidation" ? el.invalidation.price : null,
    invBreakDir:
      el?.invalidation?.kind === "invalidation"
        ? el.invalidation.breakDir
        : null,
    anchorT: el?.points[0]?.t ?? null,
    sensitivity,
    // v19: the risk/reward 0.7 verdict downgrade was removed
    // after two fresh-universe walk-forwards showed the blocked
    // samples beating the directional proposals (see
    // tradeSignal). Verdict changes from this rule must not fire
    // alerts as if price moved.
    countVersion: 19,
    settingsKey: [
      settings.vwmaPeriod,
      settings.rsiPeriod,
      settings.macdFast,
      settings.macdSlow,
      settings.macdSignal,
      ...settings.maPeriods,
    ].join("/"),
  };
  return { seen, signal, elliott: el, z };
}

export function App() {
  const stateQuery = useQuery({
    queryKey: ["user-state"],
    queryFn: () => api.getState({}),
  });
  if (stateQuery.isPending) {
    return (
      <div className="flex h-[100dvh] items-center justify-center bg-[var(--bg)] text-[var(--dim)]">
        차트 불러오는 중…
      </div>
    );
  }
  let initial = DEFAULTS;
  if (stateQuery.data?.payload) {
    try {
      const parsed = JSON.parse(stateQuery.data.payload) as Partial<Persisted>;
      initial = {
        ...DEFAULTS,
        ...parsed,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
        alertConditions: { ...DEFAULTS.alertConditions, ...(parsed.alertConditions ?? {}) },
      };
      if (!parsed.macroDefaultsV2) {
        // 금리선이 안 보인다는 지적 반영: 저장된 설정이 있어도 한 번은
        // 순유동성·기준금리·미국 10년물을 기본 표시로 켠다. 이후 토글은 존중.
        initial.settings = {
          ...initial.settings,
          showNetLiq: true,
          showRate: true,
          showTenYear: true,
        };
        initial.macroDefaultsV2 = true;
      }
    } catch {
      initial = DEFAULTS;
    }
  }
  return <Terminal initial={initial} />;
}

// ---------------------------------------------------------------- terminal

type Tab = "chart" | "signal" | "wave" | "watch" | "indicators" | "alerts";

function Terminal({ initial }: { initial: Persisted }) {
  const [symbol, setSymbol] = useState(initial.symbol);
  const [tf, setTf] = useState<Timeframe>(initial.tf);
  const [settings, setSettings] = useState<ChartSettings>(initial.settings);
  const [sensitivity, setSensitivity] = useState<Sensitivity>(initial.sensitivity);
  const [custom, setCustom] = useState<SymbolInfo[]>(initial.custom);
  const [favorites, setFavorites] = useState<string[]>(initial.favorites);
  const [alertSymbols, setAlertSymbols] = useState<string[]>(initial.alertSymbols);
  const [alertConditions, setAlertConditions] = useState(initial.alertConditions);
  const [alerts, setAlerts] = useState<AlertItem[]>(initial.alerts);
  const [lastSeen, setLastSeen] = useState<Record<string, SeenState>>(initial.lastSeen);
  const [drawings, setDrawings] = useState<Record<string, Drawing[]>>(initial.drawings);
  const [autoRefresh, setAutoRefresh] = useState(initial.autoRefresh);
  const [layouts, setLayouts] = useState<Layout[]>(initial.layouts ?? []);
  const [showParentWave, setShowParentWave] = useState(initial.showParentWave ?? true);
  const [showChildWave, setShowChildWave] = useState(initial.showChildWave ?? true);
  const [showHistoryWave, setShowHistoryWave] = useState(initial.showHistoryWave ?? true);
  const [showAltWave, setShowAltWave] = useState(initial.showAltWave ?? false);
  const [fitNonce, setFitNonce] = useState(0);
  const [fitMode, setFitMode] = useState<"all" | "recent">("recent");
  const [showTools, setShowTools] = useState(false);
  // Mobile chart-first layout: summary starts as one line, and
  // chartFocus hides header/summary/tab bar so the chart fills
  // the whole screen (user request 2026-12-16).
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [chartFocus, setChartFocus] = useState(false);
  const [textPlace, setTextPlace] = useState<{ idx: number; price: number; t: number } | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [tab, setTab] = useState<Tab>("chart");
  const [tool, setTool] = useState<DrawTool>("none");
  const [favOnly, setFavOnly] = useState(false);
  const [watchGroup, setWatchGroup] = useState("주요");
  const [infoOpen, setInfoOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState("");
  const [saveError, setSaveError] = useState("");
  const stateRef = useRef({ lastSeen, alerts, alertConditions });
  stateRef.current = { lastSeen, alerts, alertConditions };

  const save = useMutation({
    mutationFn: (payload: string) => api.saveState({ payload }),
    // A failed save used to be swallowed: drawings/layouts silently
    // stopped persisting once the payload outgrew the server cap.
    onError: () =>
      setSaveError("설정 저장에 실패했습니다 — 작도·레이아웃이 너무 많을 수 있습니다."),
    onSuccess: () => setSaveError(""),
  });
  const saveRef = useRef(save.mutate);
  saveRef.current = save.mutate;
  useEffect(() => {
    const t = setTimeout(() => {
      const payload: Persisted = {
        symbol, tf, settings, sensitivity, custom, favorites, alertSymbols,
        alertConditions, alerts: alerts.slice(0, 80), lastSeen, drawings, autoRefresh, layouts,
        showParentWave, showChildWave, showHistoryWave, showAltWave,
        macroDefaultsV2: true,
      };
      saveRef.current(JSON.stringify(payload));
    }, 900);
    return () => clearTimeout(t);
  }, [symbol, tf, settings, sensitivity, custom, favorites, alertSymbols,
    alertConditions, alerts, lastSeen, drawings, autoRefresh, layouts,
    showParentWave, showChildWave, showHistoryWave, showAltWave]);

  const chartQuery = useQuery({
    queryKey: ["chart", symbol, tf],
    queryFn: () => api.getChart({ symbol, timeframe: tf, force: false }),
    refetchInterval: autoRefresh ? 60_000 : false,
    staleTime: 30_000,
  });
  const allSymbols = useMemo(
    () => [...CATALOG, ...custom.filter((c) => !CATALOG.some((s) => s.symbol === c.symbol))],
    [custom],
  );
  // Quote loading is scoped: core subset + favorites/alerts/custom/
  // current + the selected watchlist group. The full ~200-symbol
  // catalog refreshing every minute would hammer the quote source.
  const quoteSymbols = useMemo(() => {
    const set = new Set<string>([symbol, ...favorites, ...alertSymbols]);
    for (const s of allSymbols) {
      if (
        CORE_SYMBOLS.has(s.symbol) ||
        custom.some((c) => c.symbol === s.symbol) ||
        (watchGroup !== "주요" && s.group === watchGroup)
      ) {
        set.add(s.symbol);
      }
    }
    return [...set];
  }, [allSymbols, symbol, favorites, alertSymbols, custom, watchGroup]);
  const quotesQuery = useQuery({
    queryKey: ["quotes", quoteSymbols.join(",")],
    queryFn: async () => {
      const chunks: string[][] = [];
      for (let i = 0; i < quoteSymbols.length; i += 48) {
        chunks.push(quoteSymbols.slice(i, i + 48));
      }
      const parts = await Promise.all(
        chunks.map((symbols) => api.getQuotes({ symbols, force: false })),
      );
      return { quotes: parts.flatMap((part) => part.quotes) };
    },
    refetchInterval: autoRefresh ? 60_000 : false,
    staleTime: 30_000,
  });
  const quotes = useMemo(() => {
    const map = new Map<string, NonNullable<typeof quotesQuery.data>["quotes"][number]>();
    for (const q of quotesQuery.data?.quotes ?? []) map.set(q.symbol, q);
    return map;
  }, [quotesQuery.data]);

  // Weekly net-liquidity / rates overlay (NY Fed + Treasury + ^TNX).
  // Loads independently so the price chart never waits on it.
  const macroQuery = useQuery({
    queryKey: ["macro"],
    queryFn: () => api.getMacro({ force: false }),
    staleTime: 3_600_000,
    refetchInterval: autoRefresh ? 1_800_000 : false,
    retry: 1,
  });
  const macro: MacroData | null = macroQuery.data ?? null;

  const chart = chartQuery.data;
  const bars: Bar[] = chart?.bars ?? [];
  // ---- multi-timeframe Elliott degrees: 큰 파동(주봉) · 중간(일봉) · 작은(4시간)
  const q4h = useQuery({
    queryKey: ["chart", symbol, "4h"],
    queryFn: () => api.getChart({ symbol, timeframe: "4h", force: false }),
    refetchInterval: autoRefresh ? 120_000 : false,
    staleTime: 60_000,
  });
  const qDay = useQuery({
    queryKey: ["chart", symbol, "1d"],
    queryFn: () => api.getChart({ symbol, timeframe: "1d", force: false }),
    refetchInterval: autoRefresh ? 120_000 : false,
    staleTime: 60_000,
  });
  const qWk = useQuery({
    queryKey: ["chart", symbol, "1wk"],
    queryFn: () => api.getChart({ symbol, timeframe: "1wk", force: false }),
    refetchInterval: autoRefresh ? 120_000 : false,
    staleTime: 60_000,
  });
  const qMo = useQuery({
    queryKey: ["chart", symbol, "1mo"],
    queryFn: () => api.getChart({ symbol, timeframe: "1mo", force: false }),
    refetchInterval: autoRefresh ? 120_000 : false,
    staleTime: 60_000,
  });
  // 1h bars exist only to resolve 4h legs' internal subdivision.
  const q1h = useQuery({
    queryKey: ["chart", symbol, "1h"],
    queryFn: () => api.getChart({ symbol, timeframe: "1h", force: false }),
    refetchInterval: autoRefresh ? 120_000 : false,
    staleTime: 60_000,
  });
  const degreeBars: Partial<Record<Timeframe, Bar[]>> = {
    "1h": q1h.data?.bars,
    "4h": q4h.data?.bars,
    "1d": qDay.data?.bars,
    "1wk": qWk.data?.bars,
    "1mo": qMo.data?.bars,
  };
  // Unified 기준 카운트: ONE reference count (weekly 큰 파동, nested in
  // the monthly background) is the main count on EVERY timeframe —
  // same origin, same wave labels, same invalidation line. Daily/4h
  // counts are strict subdivisions inside its current leg only; when
  // no rule-satisfying subdivision exists they stay null and the leg
  // is marked 세분 미확정 instead of recounting independently.
  const nestedChild = (
    childBars: Bar[] | undefined,
    parent: ElliottResult | null,
    parentLabel: string,
    parentBars: Bar[] | undefined,
    fineBars: Bar[] | undefined,
    strict = false,
  ): ElliottResult | null =>
    nestedChildCount(
      childBars,
      parent,
      parentLabel,
      parentBars,
      fineBars,
      sensitivity,
      strict,
    );
  const degreeEls = useMemo(() => {
    const monthly = degreeBars["1mo"]?.length
      ? elliott(degreeBars["1mo"], sensitivity, { fineBars: degreeBars["1wk"] })
      : null;
    const weekly = nestedChild(
      degreeBars["1wk"], monthly, "월봉 최상위 파동", degreeBars["1mo"], degreeBars["1d"],
    );
    const daily = nestedChild(
      degreeBars["1d"], weekly, "기준 카운트", degreeBars["1wk"], degreeBars["4h"], true,
    );
    const h4 = daily
      ? nestedChild(
          degreeBars["4h"], daily, "일봉 세분", degreeBars["1d"], degreeBars["1h"], true,
        )
      : nestedChild(
          degreeBars["4h"], weekly, "기준 카운트", degreeBars["1wk"], degreeBars["1h"], true,
        );
    const out: Partial<Record<Timeframe, ReturnType<typeof elliott>>> = {
      "1mo": monthly,
      "1wk": weekly,
      "1d": daily,
      "4h": h4,
    };
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q1h.data, q4h.data, qDay.data, qWk.data, qMo.data, sensitivity]);
  const referenceEl = degreeEls["1wk"] ?? degreeEls["1mo"] ?? null;
  const referenceBars = degreeEls["1wk"]
    ? degreeBars["1wk"]
    : degreeBars["1mo"];
  // Main count = the reference count on every timeframe. Only while
  // weekly bars are still loading does a temporary free count show.
  const el = useMemo(() => {
    if (!bars.length) return null;
    if (referenceEl) return adaptReferenceCount(referenceEl, bars, referenceBars);
    return elliott(bars, sensitivity, {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, sensitivity, referenceEl]);
  const ind = useMemo(
    () =>
      buildIndicators(bars, tf, chart?.exchangeTz ?? "UTC", el?.points[0]?.idx ?? null, settings),
    [bars, tf, chart?.exchangeTz, el, settings],
  );
  const levels = useMemo(
    () => (bars.length ? swingLevels(bars, sensitivity) : { support: [], resistance: [] }),
    [bars, sensitivity],
  );
  const signal = useMemo(
    () =>
      bars.length
        ? tradeSignal({
            bars,
            band: { mid: ind.bandMid, sigma: ind.bandSigma, z: ind.bandZ },
            vwap: ind.vwap,
            rsiSeries: ind.rsiSeries,
            macdHist: ind.macdHist,
            ma20: ind.ma20,
            ma60: ind.ma60,
            elliott: el,
            support: levels.support,
            resistance: levels.resistance,
            vwapLabel: ind.vwapLabel,
            vwmaLabel: `VWMA${settings.vwmaPeriod}`,
            tsi: trueStrengthIndex(bars, 25, 13)[bars.length - 1] ?? null,
            trix: trix(bars, 15)[bars.length - 1] ?? null,
            rvi: relativeVigorIndex(bars, 10)[bars.length - 1] ?? null,
            dpo: detrendedPriceOscillator(bars, 20)[bars.length - 1] ?? null,
          })
        : null,
    [bars, ind, el, levels],
  );

  const degrees = (
    [
      {
        tf: "1mo" as Timeframe,
        label: "월봉",
        degree:
          degreeEls["1wk"]?.nested?.state === "standalone"
            ? "대안 배경 · 기준 카운트와 충돌"
            : "최상위 배경",
        loading: qMo.isPending,
      },
      { tf: "1wk" as Timeframe, label: "주봉", degree: "기준 카운트", loading: qWk.isPending },
      { tf: "1d" as Timeframe, label: "일봉", degree: "기준 내부 세분", loading: qDay.isPending },
      { tf: "4h" as Timeframe, label: "4시간봉", degree: "기준 내부 세분", loading: q4h.isPending },
    ] as const
  ).map((d) => ({ ...d, el: degreeEls[d.tf] ?? null, bars: degreeBars[d.tf] ?? [] }));
  const alignment = useMemo(() => {
    const monthlyConflicts =
      degreeEls["1wk"]?.nested?.state === "standalone";
    const parts = degrees
      .filter((d) => d.el && !(monthlyConflicts && d.tf === "1mo"))
      .map((d) => ({ ...d, phase: wavePhase(d.el as NonNullable<typeof d.el>) }));
    const biasSum = parts.reduce((acc, d) => acc + d.phase.bias, 0);
    const ratio = parts.length ? biasSum / parts.length : 0;
    const verdict =
      parts.length < 2
        ? "판정 중"
        : ratio >= 0.66
          ? "상승 방향 일치"
          : ratio <= -0.66
            ? "하락 방향 일치"
            : "방향 엇갈림 (혼조)";
    return { parts, biasSum, verdict };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [degreeEls]);
  // Past cycles chained from the very beginning of the data into the
  // current count: weekly = grand degree since listing, daily = last 10y.
  // Depend on the origin primitives, not the whole degreeEls object:
  // history is the most expensive compute here and must not rerun
  // when an unrelated timeframe (e.g. 1h fine bars) refreshes.
  const wkOriginIdx = degreeEls["1wk"]?.points[0]?.idx ?? -1;
  const wkOriginPrice = degreeEls["1wk"]?.points[0]?.price ?? 0;
  // Fine bars resolve subdivisions inside history legs: if they load
  // after the coarse bars, history must recompute once they arrive.
  // Key on length+last-bar time so routine refreshes of the same
  // forming bar do not recompute, but first arrival / a new bar does.
  const fineKeyOf = (b: Bar[] | undefined) =>
    b?.length ? `${b.length}:${b[b.length - 1]?.t ?? 0}` : "none";
  const wkFineKey = fineKeyOf(degreeBars["1d"]);
  const historyWeekly = useMemo(() => {
    const b = degreeBars["1wk"];
    if (!b?.length || wkOriginIdx < 0) return [];
    return elliottHistoryBest(b, wkOriginIdx, wkOriginPrice, degreeBars["1d"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qWk.data, wkOriginIdx, wkOriginPrice, wkFineKey]);
  const dyOriginT = referenceEl?.points[0]?.t ?? 0;
  const dyOriginIdx =
    degreeBars["1d"]?.length && dyOriginT
      ? Math.round(idxAtTimeInBars(degreeBars["1d"], dyOriginT))
      : -1;
  const dyOriginPrice = referenceEl?.points[0]?.price ?? 0;
  const dyFineKey = fineKeyOf(degreeBars["4h"]);
  const historyDaily = useMemo(() => {
    const b = degreeBars["1d"];
    if (!b?.length || dyOriginIdx < 0) return [];
    return elliottHistoryBest(b, dyOriginIdx, dyOriginPrice, degreeBars["4h"]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qDay.data, dyOriginIdx, dyOriginPrice, dyFineKey]);
  // Overlay: monthly background + subdivision inside the reference
  // count's current leg (daily on daily-and-up, 4h below that). The
  // main labels never change with timeframe; only this subdivision
  // detail does. When subdivision nesting fails, the reference leg
  // is marked 세분 미확정 instead of showing an independent recount.
  const overlayWaves = useMemo<OverlayWave[]>(() => {
    const roman: Record<string, string> = {
      "0": "·", "1": "i", "2": "ii", "3": "iii", "4": "iv", "5": "v",
      A: "a", B: "b", C: "c", D: "d", E: "e", W: "w", X: "x", Y: "y", Z: "z",
    };
    const out: OverlayWave[] = [];
    // Every overlay point snaps to the displayed candle that printed
    // the swing extreme — never the source bar's first candle at the
    // source extreme price (see snapWavePoint).
    const snapPts = (
      points: { t: number; price: number; label: string }[],
      sourceBars: Bar[] | undefined,
      labelOf: (label: string) => string,
    ) =>
      points.map((pt, i) => {
        const s = snapWavePoint(
          bars,
          sourceBars,
          pt.t,
          pt.price,
          wavePointIsHigh(points, i),
        );
        return { t: pt.t, price: s.price, idx: s.idx, label: labelOf(pt.label) };
      });
    const monthlyEl = degreeEls["1mo"];
    if (showParentWave && monthlyEl && referenceEl && monthlyEl !== referenceEl) {
      out.push({
        id: "parent-1mo",
        caption:
          referenceEl.nested?.state === "standalone"
            ? "월봉 배경 · 기준 카운트와 충돌"
            : "월봉 최상위 배경",
        color: "#f5b544",
        labelDy: -24,
        points: snapPts(monthlyEl.points, degreeBars["1mo"], (label) =>
          label === "0" ? "(0)" : `(${label})`,
        ),
        // 기간 추정 음영 for the monthly background wave (e.g. BTC
        // 월봉 Y파 예상 종료 구간), drawn in the overlay color.
        projection:
          countTimeProjection(monthlyEl.points, monthlyEl.currentWave) ??
          undefined,
      });
    }
    const subTf: Timeframe =
      tf === "1mo" || tf === "1wk" || tf === "1d" ? "1d" : "4h";
    const subEl = degreeEls[subTf];
    if (showChildWave && subEl) {
      out.push({
        id: `child-${subTf}`,
        caption: `${TF_LABELS[subTf]} 세분 · 기준 카운트 내부`,
        color: "#c084fc",
        labelDy: 34,
        points: snapPts(subEl.points, degreeBars[subTf], (label) =>
          roman[label] ?? label,
        ),
      });
    } else if (showChildWave && referenceEl && referenceEl.points.length >= 2) {
      const a = referenceEl.points[referenceEl.points.length - 2];
      const b = referenceEl.points[referenceEl.points.length - 1];
      if (a && b) {
        out.push({
          id: "child-uncertain",
          caption: "세분 미확정 구간 · 기준 카운트 유지",
          color: "#fbbf24",
          labelDy: 34,
          dashed: true,
          opacity: 0.9,
          points: [a, b].map((pt, k) => {
            const s = snapWavePoint(
              bars,
              referenceBars,
              pt.t,
              pt.price,
              wavePointIsHigh(
                referenceEl.points,
                referenceEl.points.length - 2 + k,
              ),
            );
            return {
              t: pt.t,
              price: s.price,
              idx: s.idx,
              label: k === 0 ? "" : "세분 미확정",
            };
          }),
        });
      }
    }
    // Strongest alternate count, dashed: Elliott practice keeps the
    // alternate visible, especially when its rule fit beats the
    // primary's and only recency/magnitude ranking demoted it.
    if (showAltWave && el && el.alternates.length > 0) {
      const alt = el.alternates.reduce((acc, a) =>
        a.score > acc.score ? a : acc,
      );
      out.push({
        id: "alternate",
        caption: `대안 카운트 · 적합 ${alt.score}`,
        color: "#fb7185",
        labelDy: 18,
        dashed: true,
        opacity: 0.85,
        points: snapPts(alt.points, referenceBars, (label) =>
          label === "0" ? "0'" : `${label}'`,
        ),
      });
    }
    // Past cycles from the beginning, chained into the reference
    // count's origin — the same chain on every timeframe.
    if (showHistoryWave && historyWeekly.length > 0) {
      const pts: {
        t: number;
        price: number;
        idx: number;
        label: string;
        breakBefore?: boolean;
      }[] = [];
      for (const cycle of historyWeekly) {
        cycle.points.forEach((pt, i) => {
          const prev = pts[pts.length - 1];
          if (prev && prev.t === pt.t) return;
          const s = snapWavePoint(
            bars,
            degreeBars["1wk"],
            pt.t,
            pt.price,
            wavePointIsHigh(cycle.points, i),
          );
          pts.push({
            t: pt.t,
            price: s.price,
            idx: s.idx,
            label:
              i === 0
                ? `'${String(new Date(pt.t * 1000).getFullYear()).slice(2)}`
                : "",
            // A new cycle starting more than ~1 weekly bar after
            // the previous cycle ended is a chain gap (no complete
            // cycle counted in between — KOSPI 2022-09 → 2026-02):
            // break the polyline instead of drawing a fabricated
            // straight leg across the gap.
            breakBefore:
              i === 0 && prev != null && pt.t - prev.t > 10 * 86_400,
          });
        });
      }
      const origin = referenceEl?.points[0];
      if (origin && pts[pts.length - 1]?.t !== origin.t) {
        const s = snapWavePoint(
          bars,
          referenceBars,
          origin.t,
          origin.price,
          wavePointIsHigh(referenceEl?.points ?? [], 0),
        );
        const prev = pts[pts.length - 1];
        pts.push({
          t: origin.t,
          price: s.price,
          idx: s.idx,
          label: "",
          breakBefore: prev != null && origin.t - prev.t > 10 * 86_400,
        });
      }
      out.unshift({
        id: "history",
        caption: "과거 사이클 · 처음부터",
        color: "#2dd4bf",
        labelDy: -14,
        points: pts,
        dashed: false,
        opacity: 0.55,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tf, bars, degreeEls, referenceEl, el, showParentWave, showChildWave, showHistoryWave, showAltWave, historyWeekly]);
  const childTfLabel = overlayWaves.find((o) => o.id.startsWith("child"))?.caption;

  const displayName = nameOf(symbol, custom);
  // Log scale defaults ON for long-history views (weekly/monthly or
  // fit-all) until the user toggles it explicitly.
  const effectiveLogScale = settings.logScaleAuto
    ? tf === "1wk" || tf === "1mo" || fitMode === "all"
    : settings.logScale;
  const chartSettings: ChartSettings = { ...settings, logScale: effectiveLogScale };
  const unread = alerts.filter((a) => !a.read).length;

  // ------------------------------------------------------------ alert scan
  const scanAlerts = async (manual: boolean) => {
    if (scanning || alertSymbols.length === 0) {
      if (manual && alertSymbols.length === 0) {
        setScanNote("알림 켠 종목이 없습니다. 종목 목록에서 종 아이콘을 눌러 켜세요.");
      }
      return;
    }
    setScanning(true);
    try {
      const { lastSeen: seenMap, alerts: curAlerts, alertConditions: cond } = stateRef.current;
      const nextSeen = { ...seenMap };
      const newAlerts: AlertItem[] = [];
      for (const sym of alertSymbols) {
        try {
          const [data, weeklyData, fineData, monthlyData] = await Promise.all([
            api.getChart({ symbol: sym, timeframe: "1d", force: manual }),
            api.getChart({ symbol: sym, timeframe: "1wk", force: false }).catch(() => null),
            api.getChart({ symbol: sym, timeframe: "4h", force: false }).catch(() => null),
            api.getChart({ symbol: sym, timeframe: "1mo", force: false }).catch(() => null),
          ]);
          const price = data.price ?? data.bars[data.bars.length - 1]?.c ?? 0;
          if (!price || data.bars.length < 120) continue;
          // Same indicator settings as the chart signal: with
          // defaults here, a user who changed VWMA/RSI/MACD periods
          // got verdict alerts for a signal the chart never showed.
          const { seen, z } = evaluateDaily(
            data.bars,
            price,
            sensitivity,
            weeklyData?.bars,
            fineData?.bars,
            settings,
            monthlyData?.bars,
          );
          const prev = seenMap[sym];
          nextSeen[sym] = seen;
          if (!prev) continue; // first scan only sets the baseline
          const name = nameOf(sym, custom);
          const push = (type: string, message: string) => {
            const dup = [...curAlerts, ...newAlerts].some(
              (a) => a.symbol === sym && a.type === type && Date.now() - a.ts < 3_600_000,
            );
            if (!dup) {
              newAlerts.push({
                id: `${Date.now()}-${sym}-${type}`,
                ts: Date.now(),
                symbol: sym,
                name,
                type,
                message,
                read: false,
              });
            }
          };
          if (cond.vwmaCross && prev.aboveVwma != null && seen.aboveVwma != null && prev.aboveVwma !== seen.aboveVwma) {
            push("vwmaCross", seen.aboveVwma
              ? `가격이 VWMA${settings.vwmaPeriod}선을 상향 돌파했습니다 (${fmtPrice(price, data.currency)})`
              : `가격이 VWMA${settings.vwmaPeriod}선 아래로 이탈했습니다 (${fmtPrice(price, data.currency)})`);
          }
          // Same anchor only: a wave-origin jump moves the anchored
          // VWAP itself and flips aboveVwap without any crossing.
          if (cond.vwapCross && prev.aboveVwap != null && seen.aboveVwap != null && prev.aboveVwap !== seen.aboveVwap && prev.anchorT != null && prev.anchorT === seen.anchorT) {
            push("vwapCross", seen.aboveVwap
              ? "가격이 앵커 VWAP를 상향 돌파했습니다"
              : "가격이 앵커 VWAP 아래로 이탈했습니다");
          }
          // Entry into a deeper stage, or a sign flip into the
          // opposite stage: 2단계 -> 1단계 is leaving the extreme,
          // but +2 -> -1 IS entering oversold 1단계.
          if (
            cond.stage &&
            seen.zStage !== 0 &&
            (Math.abs(seen.zStage) > Math.abs(prev.zStage) ||
              Math.sign(seen.zStage) !== Math.sign(prev.zStage))
          ) {
            push("stage", seen.zStage > 0
              ? `과매수 ${seen.zStage}단계 진입 (VWMA${settings.vwmaPeriod} 대비 +${z.toFixed(1)}σ)`
              : `과매도 ${-seen.zStage}단계 진입 (VWMA${settings.vwmaPeriod} 대비 ${z.toFixed(1)}σ)`);
          }
          const sameSensitivity =
            prev.sensitivity == null || prev.sensitivity === seen.sensitivity;
          const sameCountVersion = prev.countVersion === seen.countVersion;
          if (cond.waveChange && sameSensitivity && sameCountVersion && prev.wave && seen.wave && prev.wave !== seen.wave) {
            push("waveChange", `엘리엇 파동 전환: ${prev.wave} → ${seen.wave}`);
          }
          // Compare the live price against the PREVIOUS count's line:
          // the current count by construction never shows a violated
          // invalidation (the scan rejects those), so the old check
          // could never fire.
          const prevLineCrossed =
            prev.invPrice != null &&
            prev.invBreakDir != null &&
            (prev.invBreakDir === 1
              ? price >= prev.invPrice
              : price <= prev.invPrice);
          if (cond.invalidation && sameCountVersion && prevLineCrossed) {
            push(
              "invalidation",
              `무효화선 ${fmtPrice(prev.invPrice ?? price, data.currency)}를 이탈해 기존 파동 카운트가 깨졌습니다`,
            );
            // Consume the line: if the recount keeps the same line
            // (live price crossed it but the bar close has not), the
            // same break must not re-alert every hour.
            if (seen.invPrice === prev.invPrice) {
              nextSeen[sym] = { ...seen, invPrice: null, invBreakDir: null };
            }
          }
          const sameSettings =
            prev.settingsKey == null || prev.settingsKey === seen.settingsKey;
          if (
            cond.verdict &&
            sameSensitivity &&
            sameSettings &&
            sameCountVersion &&
            prev.verdict !== seen.verdict &&
            (seen.verdict.includes("매수") || seen.verdict.includes("매도"))
          ) {
            push("verdict", `종합 제안이 '${seen.verdict}'로 바뀌었습니다`);
          }
        } catch {
          // one symbol failing must not block the rest
        }
      }
      setLastSeen(nextSeen);
      if (newAlerts.length) {
        setAlerts((cur) => [...newAlerts, ...cur].slice(0, 80));
        setScanNote(`새 알림 ${newAlerts.length}건이 발생했습니다.`);
      } else if (manual) {
        setScanNote("검사 완료 — 새로 발생한 신호가 없습니다.");
      }
    } finally {
      setScanning(false);
    }
  };
  const scanRef = useRef(scanAlerts);
  scanRef.current = scanAlerts;
  useEffect(() => {
    const t = setTimeout(() => void scanRef.current(false), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(() => void scanRef.current(false), 180_000);
    return () => clearInterval(t);
  }, [autoRefresh]);

  useEffect(() => {
    setFitMode("recent");
    setShowTools(false);
  }, [symbol, tf]);

  const openSymbol = (sym: string, name?: string, group?: string) => {
    if (name && !CATALOG.some((s) => s.symbol === sym) && !custom.some((s) => s.symbol === sym)) {
      setCustom((cur) => [
        ...cur,
        { symbol: sym, name, group: group && GROUPS.includes(group) ? group : "내 종목" },
      ]);
    }
    setSymbol(sym);
    setTool("none");
    setTab("chart");
  };
  const toggleIn = (list: string[], set: (v: string[]) => void, sym: string) =>
    set(list.includes(sym) ? list.filter((s) => s !== sym) : [...list, sym]);

  const changePct = chart?.changePct ?? quotes.get(symbol)?.changePct ?? null;
  const price = chart?.price ?? quotes.get(symbol)?.price ?? null;
  const currency = chart?.currency ?? quotes.get(symbol)?.currency ?? "";
  const up = (changePct ?? 0) >= 0;

  const watchlist = (
    <Watchlist
      symbols={allSymbols}
      quotes={quotes}
      current={symbol}
      favorites={favorites}
      alertSymbols={alertSymbols}
      favOnly={favOnly}
      onFavOnly={setFavOnly}
      group={watchGroup}
      onGroup={setWatchGroup}
      customSymbols={custom.map((c) => c.symbol)}
      onOpen={(sym) => openSymbol(sym)}
      onToggleFav={(sym) => toggleIn(favorites, setFavorites, sym)}
      onToggleAlert={(sym) => toggleIn(alertSymbols, setAlertSymbols, sym)}
      onRemoveCustom={(sym) => setCustom((cur) => cur.filter((s) => s.symbol !== sym))}
      loading={quotesQuery.isPending}
      onPick={openSymbol}
    />
  );
  const signalPanel = signal && chart ? (
    <SignalPanel
      signal={signal}
      currency={currency}
      name={displayName}
      tfLabel={TF_LABELS[tf]}
      z={ind.bandZ[bars.length - 1] ?? null}
      vwma100={ind.bandMid[bars.length - 1] ?? null}
      price={price}
      rsiValue={ind.rsiSeries[bars.length - 1] ?? null}
      rsiPeriod={settings.rsiPeriod}
      vwmaPeriod={settings.vwmaPeriod}
      atr={bars.length ? atrPct(bars) : null}
      support={levels.support}
      resistance={levels.resistance}
      alignment={
        alignment.parts.length
          ? `${alignment.verdict} — ${alignment.parts
              .map((d) => `${d.label} ${d.phase.label}`)
              .join(" · ")}`
          : null
      }
    />
  ) : (
    <EmptyPanel text="차트 데이터를 불러오면 매수/매도 제안이 표시됩니다." />
  );
  const wavePanel = (
    <>
      <WaveMap
        degrees={degrees}
        alignment={alignment}
        chains={[
          {
            key: "weekly",
            title: "기준 카운트(주봉) · 처음부터 현재까지",
            cycles: historyWeekly,
            currentEl: degreeEls["1wk"] ?? null,
            dataStartT: degreeBars["1wk"]?.[0]?.t ?? null,
            defaultOpen: true,
          },
          {
            key: "daily",
            title: "일봉 중간 파동 · 최근 10년",
            cycles: historyDaily,
            currentEl: degreeEls["1d"] ?? null,
            dataStartT: degreeBars["1d"]?.[0]?.t ?? null,
            defaultOpen: false,
          },
        ]}
        currentEl={el}
        currentTf={tf}
        currency={currency}
        price={price}
        showParentWave={showParentWave}
        showChildWave={showChildWave}
        showHistoryWave={showHistoryWave}
        onToggleParent={setShowParentWave}
        onToggleChild={setShowChildWave}
        onToggleHistory={setShowHistoryWave}
        onJump={(dtf) => {
          setTf(dtf);
          setTab("chart");
        }}
      />
      <div className="border-t border-[var(--border)]">
        <WavePanel
          el={el}
          currency={currency}
          sensitivity={sensitivity}
          onSensitivity={setSensitivity}
          bars={bars}
          weeklyBars={degreeBars["1wk"]}
          monthlyBars={degreeBars["1mo"]}
          dailyBars={degreeBars["1d"]}
        />
      </div>
    </>
  );
  const indicatorsPanel = (
    <IndicatorsPanel
      macro={macro}
      macroError={macroQuery.isError}
      settings={chartSettings}
      onChange={(s) =>
        setSettings(
          s.logScale !== effectiveLogScale
            ? { ...s, logScaleAuto: false }
            : { ...s, logScale: settings.logScale, logScaleAuto: settings.logScaleAuto },
        )
      }
      tool={tool}
      onTool={setTool}
      drawings={drawings[symbol] ?? []}
      currency={currency}
      onDeleteDrawing={(id) =>
        setDrawings((cur) => ({
          ...cur,
          [symbol]: (cur[symbol] ?? []).filter((d) => d.id !== id),
        }))
      }
      layouts={layouts}
      onSaveLayout={(name) =>
        setLayouts((cur) => [
          ...cur.filter((l) => l.name !== name),
          { name, symbol, tf, settings, sensitivity },
        ])
      }
      onLoadLayout={(l) => {
        setSymbol(l.symbol);
        setTf(l.tf);
        setSettings({ ...DEFAULT_SETTINGS, ...l.settings });
        setSensitivity(l.sensitivity);
      }}
      onDeleteLayout={(name) => setLayouts((cur) => cur.filter((l) => l.name !== name))}
    />
  );
  const alertsPanel = (
    <AlertsPanel
      alerts={alerts}
      conditions={alertConditions}
      onCondition={(key, v) => setAlertConditions((cur) => ({ ...cur, [key]: v }))}
      alertCount={alertSymbols.length}
      scanning={scanning}
      scanNote={scanNote}
      onScan={() => void scanAlerts(true)}
      onOpen={(a) => {
        setAlerts((cur) => cur.map((x) => (x.id === a.id ? { ...x, read: true } : x)));
        openSymbol(a.symbol);
      }}
      onReadAll={() => setAlerts((cur) => cur.map((a) => ({ ...a, read: true })))}
      onClear={() => setAlerts([])}
    />
  );

  return (
    <div className="flex h-[100dvh] flex-col bg-[var(--bg)] text-[var(--text)]">
      {saveError && (
        <p className="bg-rose-500/15 px-3 py-1.5 text-xs text-rose-200">
          {saveError}
        </p>
      )}
      {/* header */}
      <header className={`${chartFocus ? "hidden" : ""} border-b border-[var(--border)] bg-[var(--surface)] px-3 pb-1.5 pt-safe sm:pb-2`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1.5 sm:gap-y-2 sm:pt-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 sm:block">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-black sm:font-bold">{displayName}</h1>
              <span className="num hidden text-xs text-[var(--dim)] sm:inline">{symbol}</span>
              <button
                type="button"
                aria-label={favorites.includes(symbol) ? "즐겨찾기 해제" : "즐겨찾기 추가"}
                className="hidden px-1 py-1 text-lg leading-none sm:block"
                onClick={() => toggleIn(favorites, setFavorites, symbol)}
              >
                <span style={{ color: favorites.includes(symbol) ? "#f5b544" : "#737373" }}>★</span>
              </button>
              <button
                type="button"
                aria-label={alertSymbols.includes(symbol) ? "이 종목 알림 끄기" : "이 종목 알림 켜기"}
                className="relative hidden px-1 py-1 text-base leading-none sm:block"
                onClick={() => toggleIn(alertSymbols, setAlertSymbols, symbol)}
              >
                <span style={{ color: alertSymbols.includes(symbol) ? "#22d3ee" : "#737373" }}>🔔</span>
              </button>
            </div>
            <div className="num flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="text-xl font-black sm:font-bold">{fmtPrice(price, currency)}</span>
              <span style={{ color: up ? "var(--up)" : "var(--down)" }} className="text-sm font-bold sm:font-semibold">
                {up ? "▲" : "▼"} {fmtPct(changePct)}
              </span>
              <span className="hidden text-xs text-[var(--dim)] min-[430px]:inline">
                {currency} · {fmtAsOf(chart?.asOf)} 기준
                {chart?.stale ? " · 이전 데이터 (갱신 실패)" : ""}
              </span>
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden sm:block"><SymbolSearch onPick={openSymbol} /></span>
            <button
              type="button"
              aria-label="알림 목록 열기"
              className="relative mr-1 hidden whitespace-nowrap rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm sm:block"
              onClick={() => setTab("alerts")}
            >
              알림
              {unread > 0 && (
                <span className="absolute -right-1 -top-1.5 rounded-full bg-[var(--up)] px-1.5 text-[11px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>
            <button
              type="button"
              aria-label="사이트 정보 열기"
              className="whitespace-nowrap rounded-lg bg-[var(--surface2)] px-2.5 py-1.5 text-sm sm:px-3 sm:py-2"
              onClick={() => setInfoOpen(true)}
            >
              ⓘ<span className="hidden sm:inline"> 정보</span>
            </button>
            <button
              type="button"
              aria-label="시세 새로고침"
              className="whitespace-nowrap rounded-lg bg-[var(--surface2)] px-2.5 py-1.5 text-sm sm:px-3 sm:py-2"
              onClick={() => {
                void chartQuery.refetch();
                void quotesQuery.refetch();
              }}
            >
              ↻<span className="hidden sm:inline"> 새로고침</span>
            </button>
            <label className="hidden items-center gap-1.5 whitespace-nowrap text-xs text-[var(--dim)] sm:flex">
              <input
                type="checkbox"
                aria-label="자동 새로고침"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
              자동
            </label>
          </div>
        </div>
        <div className="mt-1 flex items-center gap-1 pb-0.5 sm:mt-2">
          <div className="flex flex-1 items-center gap-0.5 overflow-x-auto pb-0.5 sm:gap-1 sm:overflow-visible [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TIMEFRAMES.map((t) => (
            <button
              key={t}
              type="button"
              aria-label={`${TF_LABELS[t]} 차트`}
              aria-pressed={tf === t}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-semibold sm:px-3.5 sm:py-2 sm:font-medium ${
                tf === t ? "bg-cyan-600 text-white" : "bg-[var(--surface2)] text-[var(--dim)]"
              }`}
              onClick={() => setTf(t)}
            >
              <span className="sm:hidden">{TF_SHORT[t]}</span>
              <span className="hidden sm:inline">{TF_LABELS[t]}</span>
            </button>
          ))}
          </div>
          <span className="ml-2 hidden shrink-0 text-xs text-[var(--dim)] xl:inline">
            드래그 이동 · 휠/핀치 확대 · VWMA{settings.vwmaPeriod} 밴드: 과매수 빨강 / 과매도 파랑
          </span>
          {signal && (
            <span
              className="ml-auto hidden shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white sm:inline-block"
              style={{ background: verdictColor(signal.verdict) }}
            >
              {signal.verdict}
              <span className="hidden sm:inline">
                {" "}
                {signal.score > 0 ? "+" : ""}
                {signal.score}
              </span>
            </span>
          )}
        </div>
      </header>

      {/* mobile core summary: 한 줄로 접힌 상태가 기본, 탭하면
          제안·파동·무효화선 세 줄로 펼쳐진다 (차트 공간 확보) */}
      {tab === "chart" && !chartFocus && (
        <div className="border-b border-[var(--border)] bg-black px-3 py-1.5 lg:hidden">
          {signal || el ? (
            !summaryOpen ? (
              <button
                type="button"
                aria-expanded={false}
                aria-label="제안 파동 요약 펼치기"
                className="flex w-full items-center gap-2 text-left text-sm"
                onClick={() => setSummaryOpen(true)}
              >
                {signal && (
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-black text-white"
                    style={{ background: verdictColor(signal.verdict) }}
                  >
                    {signal.verdict} {signal.score > 0 ? "+" : ""}
                    {signal.score}
                  </span>
                )}
                {el && (
                  <span className="min-w-0 truncate font-semibold">
                    {el.currentWave.replace(" 추진 · ", " · ").replace("(조정)", "")}
                  </span>
                )}
                {el?.invalidation && (
                  <span className="num shrink-0 text-[13px] font-semibold" style={{ color: "#fda4af" }}>
                    {el.invalidation.kind === "form" ? "형태선" : "무효화선"}{" "}
                    {fmtPrice(el.invalidation.price, currency)}
                  </span>
                )}
                <span aria-hidden="true" className="ml-auto shrink-0 text-[var(--dim)]">▾</span>
              </button>
            ) : (
            <div className="space-y-1.5 text-[15px] leading-6">
              {signal && (
                <button
                  type="button"
                  aria-label="매수 매도 제안 자세히 보기"
                  className="flex w-full items-center gap-2.5 text-left"
                  onClick={() => setTab("signal")}
                >
                  <span className="w-14 shrink-0 text-[13px] font-bold text-[var(--dim)]">
                    제안
                  </span>
                  <span
                    className="shrink-0 rounded-full px-2.5 py-0.5 text-sm font-black text-white"
                    style={{ background: verdictColor(signal.verdict) }}
                  >
                    {signal.verdict} {signal.score > 0 ? "+" : ""}
                    {signal.score}
                  </span>
                  <span className="num min-w-0 truncate text-sm text-neutral-300">
                    {[
                      signal.target && `목표 ${fmtPrice(signal.target.price, currency)}`,
                      signal.stop && `손절 ${fmtPrice(signal.stop.price, currency)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </button>
              )}
              {el && (
                <button
                  type="button"
                  aria-label="엘리엇 파동 자세히 보기"
                  className="flex w-full items-center gap-2.5 text-left"
                  onClick={() => setTab("wave")}
                >
                  <span className="w-14 shrink-0 text-[13px] font-bold text-[var(--dim)]">
                    파동
                  </span>
                  <span className="min-w-0 truncate font-semibold">
                    기준 카운트{" "}
                    {el.currentWave.replace(" 추진 · ", " · ").replace("(조정)", "")}
                  </span>
                </button>
              )}
              {el &&
                (() => {
                  const timeProj = countTimeProjection(el.points, el.currentWave);
                  if (!timeProj) return null;
                  return (
                    <button
                      type="button"
                      aria-label="파동 기간 추정 자세히 보기"
                      className="flex w-full items-center gap-2.5 text-left"
                      onClick={() => setTab("wave")}
                    >
                      <span className="w-14 shrink-0 text-[13px] font-bold text-[var(--dim)]">
                        기간 추정
                      </span>
                      <span className="num min-w-0 truncate text-sm font-semibold text-cyan-200">
                        {timeProj.waveLabel}파 예상 종료{" "}
                        {fmtProjectionRange(
                          timeProj.coreStartT,
                          timeProj.coreEndT,
                          timeProj.granularity,
                        )}
                        <span className="font-normal text-[var(--dim)]">
                          {" "}
                          · 보조 지표
                        </span>
                      </span>
                    </button>
                  );
                })()}
              {el?.invalidation && (
                <button
                  type="button"
                  aria-label="파동 기준선 자세히 보기"
                  className="flex w-full items-center gap-2.5 text-left"
                  onClick={() => setTab("wave")}
                >
                  <span className="w-14 shrink-0 text-[13px] font-bold text-[var(--dim)]">
                    {el.invalidation.kind === "form" ? "형태선" : "무효화선"}
                  </span>
                  <span
                    className="num min-w-0 truncate font-semibold"
                    style={{
                      color:
                        el.invalidation.violated && el.invalidation.kind === "form"
                          ? "#5eead4"
                          : el.invalidation.violated
                            ? "#fb7185"
                            : "#fda4af",
                    }}
                  >
                    {fmtPrice(el.invalidation.price, currency)}
                    {price != null &&
                      ` (${el.invalidation.price >= price ? "+" : "-"}${Math.abs(((el.invalidation.price - price) / price) * 100).toFixed(1)}% ${el.invalidation.price >= price ? "위" : "아래"})`}
                    <span className="font-normal text-[var(--dim)]">
                      {el.invalidation.kind === "form"
                        ? el.invalidation.violated
                          ? " · 이탈! 확정"
                          : " · 이탈 시 확정"
                        : el.invalidation.violated
                          ? " · 이탈! 무효"
                          : " · 이탈 시 무효"}
                    </span>
                  </span>
                </button>
              )}
              <button
                type="button"
                aria-expanded={true}
                aria-label="제안 파동 요약 접기"
                className="w-full py-0.5 text-right text-[13px] font-semibold text-[var(--dim)]"
                onClick={() => setSummaryOpen(false)}
              >
                접기 ▴
              </button>
            </div>
            )
          ) : (
            <p className="text-sm text-[var(--dim)]">제안·파동 계산 중…</p>
          )}
        </div>
      )}

      {/* main */}
      <main className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[296px_minmax(0,1fr)_348px]">
        <aside className="hidden min-h-0 overflow-y-auto border-r border-[var(--border)] bg-[var(--surface)] lg:block">
          {watchlist}
        </aside>

        <section className={`${tab === "chart" ? "flex" : "hidden"} ${chartFocus ? "pb-safe" : ""} min-h-0 min-w-0 flex-1 flex-col lg:flex`}>
          <div className="relative min-h-0 min-w-0 flex-1">
            {chartQuery.isPending ? (
              <div className="flex h-full items-center justify-center text-[var(--dim)]">
                {displayName} 차트 불러오는 중…
              </div>
            ) : chartQuery.isError ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                <p className="text-[var(--dim)]">
                  {chartQuery.error instanceof Error
                    ? chartQuery.error.message
                    : "차트를 불러오지 못했습니다."}
                </p>
                <button
                  type="button"
                  className="rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white"
                  onClick={() => void chartQuery.refetch()}
                >
                  다시 시도
                </button>
              </div>
            ) : (
              <ChartView
                key={`${symbol}-${tf}`}
                bars={bars}
                tf={tf}
                tz={chart?.exchangeTz ?? "UTC"}
                currency={currency}
                symbolLabel={displayName}
                ind={ind}
                elliott={el}
                overlayWaves={overlayWaves}
                settings={chartSettings}
                drawings={drawings[symbol] ?? []}
                tool={tool}
                onAddDrawing={(d) =>
                  setDrawings((cur) => ({
                    ...cur,
                    [symbol]: [...(cur[symbol] ?? []), d],
                  }))
                }
                onTextPlace={(idx, price, t) => {
                  setTextPlace({ idx, price, t });
                  setTextDraft("");
                }}
                fitNonce={fitNonce}
                fitMode={fitMode}
                macro={macro}
                macroError={macroQuery.isError}
              />
            )}
            {/* chart focus: hide header/summary/tab bar, chart fills screen */}
            <button
              type="button"
              aria-pressed={chartFocus}
              aria-label={chartFocus ? "차트 원래 크기로" : "차트 크게 보기"}
              className="absolute bottom-10 left-2 z-20 rounded-full border border-neutral-700 bg-black/85 px-3.5 py-2 text-sm font-bold text-neutral-100 backdrop-blur-sm lg:hidden"
              onClick={() => setChartFocus(!chartFocus)}
            >
              {chartFocus ? "✕ 작게" : "⤢ 크게"}
            </button>
            {/* chart chrome: phones get one "표시" menu, desktop gets chips */}
            <div className="absolute right-2 top-2 z-20 sm:hidden">
              <button
                type="button"
                aria-expanded={showTools}
                aria-label="차트 표시 도구 열기"
                className="rounded-full border border-neutral-700 bg-black/85 px-3.5 py-2 text-sm font-bold text-neutral-100 backdrop-blur-sm"
                onClick={() => setShowTools(!showTools)}
              >
                표시 {showTools ? "▴" : "▾"}
              </button>
              {showTools && (
                <div className="absolute right-0 top-full mt-1.5 w-56 rounded-2xl border border-neutral-800 bg-black/95 p-2 shadow-2xl">
                  <p className="px-2 pb-1 pt-1 text-xs font-bold text-[var(--dim)]">파동 겹쳐 보기</p>
                  {(
                    [
                      ["과거 사이클 (처음부터)", showHistoryWave, setShowHistoryWave],
                      ["월봉 최상위 배경 ( )", showParentWave, setShowParentWave],
                      ["기준 내부 세분 i·ii (미확정 포함)", showChildWave, setShowChildWave],
                      ["대안 카운트 (점선)", showAltWave, setShowAltWave],
                    ] as [string, boolean, (v: boolean) => void][]
                  ).map(([label, on, set]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-semibold ${on ? "bg-[var(--surface2)] text-white" : "text-[var(--dim)]"}`}
                      onClick={() => set(!on)}
                    >
                      {label}
                      <span aria-hidden="true">{on ? "✓" : ""}</span>
                    </button>
                  ))}
                  <p className="px-2 pb-1 pt-2.5 text-xs font-bold text-[var(--dim)]">유동성 · 금리 · 선거</p>
                  {(
                    [
                      ["순유동성 (연준−역레포−TGA)", settings.showNetLiq, (v: boolean) => setSettings({ ...settings, showNetLiq: v })],
                      ["기준금리 (EFFR) · 굵은 주황선", settings.showRate, (v: boolean) => setSettings({ ...settings, showRate: v })],
                      ["미국 10년물 · 굵은 분홍선", settings.showTenYear, (v: boolean) => setSettings({ ...settings, showTenYear: v })],
                      ["금리 상승기·하락기 띠 (차트 아래)", settings.showRateRegime, (v: boolean) => setSettings({ ...settings, showRateRegime: v })],
                      ["미국 대선 표시선", settings.showUsElection, (v: boolean) => setSettings({ ...settings, showUsElection: v })],
                      ["한국 선거 표시선", settings.showKrElection, (v: boolean) => setSettings({ ...settings, showKrElection: v })],
                    ] as [string, boolean, (v: boolean) => void][]
                  ).map(([label, on, set]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm font-semibold ${on ? "bg-[var(--surface2)] text-white" : "text-[var(--dim)]"}`}
                      onClick={() => set(!on)}
                    >
                      {label}
                      <span aria-hidden="true">{on ? "✓" : ""}</span>
                    </button>
                  ))}
                  {(tf === "1d" || tf === "1wk" || tf === "1mo") && (
                    <button
                      type="button"
                      className="mt-1 w-full rounded-lg bg-teal-500 px-3 py-2.5 text-sm font-black text-black"
                      onClick={() => {
                        setFitMode(fitMode === "all" ? "recent" : "all");
                        setFitNonce(fitNonce + 1);
                        setShowTools(false);
                      }}
                    >
                      {fitMode === "all" ? "최근 구간 보기" : "처음부터 전체 보기"}
                    </button>
                  )}
                  <p className="px-2 pb-1 pt-2.5 text-xs font-bold text-[var(--dim)]">작도</p>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ["trend", "추세선"],
                        ["fib", "피보나치"],
                        ["hline", "수평선"],
                        ["text", "메모"],
                      ] as [DrawTool, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={tool === key}
                        aria-label={`${label} 작도`}
                        className={`rounded-lg px-2 py-2.5 text-sm font-semibold ${tool === key ? "bg-yellow-500 text-black" : "bg-[var(--surface2)] text-neutral-200"}`}
                        onClick={() => {
                          setTool(tool === key ? "none" : key);
                          setShowTools(false);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="absolute right-2 top-2 z-10 hidden flex-col items-end gap-1 sm:flex">
              {(tf === "1d" || tf === "1wk" || tf === "1mo") && (
                <button
                  type="button"
                  aria-label="처음부터 전체 기간 보기 토글"
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur-sm ${fitMode === "all" ? "bg-teal-500/90 text-black" : "border border-neutral-800 bg-black/80 text-neutral-300"}`}
                  onClick={() => {
                    setFitMode(fitMode === "all" ? "recent" : "all");
                    setFitNonce(fitNonce + 1);
                  }}
                >
                  {fitMode === "all" ? "최근 보기" : "처음부터 보기"}
                </button>
              )}
              <button
                type="button"
                aria-pressed={showHistoryWave}
                aria-label="과거 사이클 겹쳐 보기 토글"
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur-sm ${showHistoryWave ? "bg-teal-500/90 text-black" : "border border-neutral-800 bg-black/80 text-neutral-400"}`}
                onClick={() => setShowHistoryWave(!showHistoryWave)}
              >
                과거 사이클
              </button>
              <button
                type="button"
                aria-pressed={showParentWave}
                aria-label="월봉 최상위 배경 겹쳐 보기 토글"
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur-sm ${showParentWave ? "bg-amber-500/90 text-black" : "border border-neutral-800 bg-black/80 text-neutral-400"}`}
                onClick={() => setShowParentWave(!showParentWave)}
              >
                ( ) 월봉 배경
              </button>
              <button
                type="button"
                aria-pressed={showChildWave}
                aria-label="기준 내부 세분 겹쳐 보기 토글"
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur-sm ${showChildWave ? "bg-purple-500/90 text-white" : "border border-neutral-800 bg-black/80 text-neutral-400"}`}
                onClick={() => setShowChildWave(!showChildWave)}
              >
                i·ii 세분{childTfLabel?.includes("미확정") ? " · 미확정" : ""}
              </button>
            </div>
            {/* quick drawing bar (desktop; phones use the 표시 menu) */}
            <div className="absolute bottom-9 left-2 z-10 hidden gap-1 sm:flex">
              {(
                [
                  ["trend", "추세선"],
                  ["fib", "피보나치"],
                  ["hline", "수평선"],
                  ["text", "메모"],
                ] as [DrawTool, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tool === key}
                  aria-label={`${label} 작도`}
                  className={`rounded-lg px-2.5 py-2 text-xs font-semibold backdrop-blur-sm ${tool === key ? "bg-yellow-500 text-black" : "border border-neutral-800 bg-black/85 text-neutral-200"}`}
                  onClick={() => setTool(tool === key ? "none" : key)}
                >
                  {label}
                </button>
              ))}
            </div>
            {textPlace && (
              <form
                className="absolute left-1/2 top-14 z-20 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-yellow-500/50 bg-neutral-950 p-1.5 shadow-2xl"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (textDraft.trim()) {
                    setDrawings((cur) => ({
                      ...cur,
                      [symbol]: [
                        ...(cur[symbol] ?? []),
                        {
                          id: `d${Date.now()}`,
                          type: "text" as const,
                          aIdx: textPlace.idx,
                          aPrice: textPlace.price,
                          aT: textPlace.t,
                          text: textDraft.trim(),
                        },
                      ],
                    }));
                  }
                  setTextPlace(null);
                  setTool("none");
                }}
              >
                <input
                  aria-label="차트 메모 텍스트"
                  autoFocus
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="메모 입력 (예: 여기서 분할 매수)"
                  className="w-56 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm outline-none"
                />
                <button type="submit" className="rounded-lg bg-yellow-500 px-3 py-2 text-sm font-bold text-black">
                  쓰기
                </button>
                <button
                  type="button"
                  aria-label="메모 취소"
                  className="rounded-lg bg-[var(--surface2)] px-2.5 py-2 text-sm"
                  onClick={() => setTextPlace(null)}
                >
                  취소
                </button>
              </form>
            )}
          </div>

        </section>

        {/* mobile full-screen panel (bottom tab bar switches views) */}
        {tab !== "chart" && (
          <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--surface)] lg:hidden">
            {tab === "signal" && (
              <>
                {signalPanel}
                <AdSlot slotId="mobile-signal" />
              </>
            )}
            {tab === "wave" && wavePanel}
            {tab === "watch" && watchlist}
            {tab === "indicators" && indicatorsPanel}
            {tab === "alerts" && alertsPanel}
          </div>
        )}

        <aside className="hidden min-h-0 flex-col border-l border-[var(--border)] bg-[var(--surface)] lg:flex">
          <nav className="flex border-b border-[var(--border)]" aria-label="분석 탭">
            {(
              [
                ["signal", "매매 제안"],
                ["wave", "파동"],
                ["indicators", "지표·작도"],
                ["alerts", `알림${unread ? ` (${unread})` : ""}`],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key || ((tab === "watch" || tab === "chart") && key === "signal")}
                className={`flex-1 px-1 py-2.5 text-[13px] font-semibold ${
                  tab === key ? "border-b-2 border-cyan-400 text-white" : "text-[var(--dim)]"
                }`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto pb-safe">
            {(tab === "signal" || tab === "watch" || tab === "chart") && (
              <>
                {signalPanel}
                <AdSlot slotId="desktop-signal" />
                <div className="border-t border-[var(--border)]">{wavePanel}</div>
              </>
            )}
            {tab === "wave" && wavePanel}
            {tab === "indicators" && indicatorsPanel}
            {tab === "alerts" && alertsPanel}
          </div>
        </aside>
      </main>

      {infoOpen && <InfoModal onClose={() => setInfoOpen(false)} />}

      {/* mobile bottom tab bar */}
      <nav
        className={`${chartFocus ? "hidden" : "flex"} border-t border-[var(--border)] bg-[var(--surface)] pb-safe lg:hidden`}
        aria-label="주요 화면"
      >
        {(
          [
            ["chart", "📈", "차트"],
            ["wave", "〰️", "파동"],
            ["watch", "★", "종목"],
            ["signal", "◎", "제안"],
            ["indicators", "⚙️", "지표"],
            ["alerts", "🔔", unread ? `알림 ${unread}` : "알림"],
          ] as [Tab, string, string][]
        ).map(([key, icon, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={tab === key}
            aria-label={`${label} 화면`}
            className={`flex flex-1 flex-col items-center gap-0 py-1.5 text-xs font-semibold ${
              tab === key ? "text-cyan-300" : "text-[var(--dim)]"
            }`}
            onClick={() => setTab(key)}
          >
            <span className="text-base leading-none" aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function verdictColor(v: string): string {
  if (v === "강한 매수") return "#d81b45";
  if (v === "매수") return "#f6465d";
  if (v === "강한 매도") return "#1d4ed8";
  if (v === "매도") return "#3b82f6";
  return "#475569";
}

function EmptyPanel({ text }: { text: string }) {
  return <p className="px-4 py-6 text-sm text-[var(--dim)]">{text}</p>;
}

// --------------------------------------------------------------- components

/** Public-release contact address. Set when the own domain is
 *  connected; empty renders a "등록 예정" notice instead of an
 *  invented address. */
const CONTACT_EMAIL = "";

/** Reserved AdSense slot. No ad code yet — fixed height so the
 *  layout does not shift when the real unit is inserted later. */
function AdSlot({ slotId }: { slotId: string }) {
  return (
    <div
      data-ad-slot={slotId}
      aria-label="광고 영역"
      className="mx-3 my-3 flex min-h-[90px] items-center justify-center rounded-xl border border-dashed border-neutral-800 bg-neutral-950 text-xs text-neutral-600"
    >
      광고 영역
    </div>
  );
}

const INFO_TABS = [
  ["disclaimer", "투자 고지"],
  ["privacy", "개인정보처리방침"],
  ["terms", "이용약관"],
  ["contact", "문의"],
  ["sources", "데이터 출처"],
] as const;

function InfoModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<(typeof INFO_TABS)[number][0]>("disclaimer");
  const body: Record<string, string[]> = {
    disclaimer: [
      "이 사이트의 차트, 엘리엇 파동 카운트, 매수·매도 제안, 목표가·무효화선은 정보 제공과 학습 목적의 자동 계산 결과이며, 투자 조언·투자 권유·수익 보장이 아닙니다.",
      "엘리엇 파동 카운트는 규칙 적합도를 점수화한 하나의 해석일 뿐 확률이 아니며, 가격이 움직이면 라벨이 다시 그려질 수 있습니다(repaint). 대안 카운트와 세분 검증 등급을 함께 확인하세요.",
      "시세와 거시 데이터는 지연·오류·조정·제공 중단이 있을 수 있습니다. 투자 판단과 그 결과에 대한 책임은 이용자 본인에게 있습니다.",
    ],
    privacy: [
      "이 사이트는 회원가입·결제 정보를 수집하지 않습니다.",
      "관심종목, 즐겨찾기, 작도, 레이아웃, 알림 설정과 같은 이용자 설정은 서비스 제공을 위해 서버 데이터베이스에 저장됩니다.",
      "시세·거시 데이터 조회 과정에서 외부 데이터 제공처(Yahoo Finance, 네이버 자동완성, 뉴욕연방준비은행, 미국 재무부)에 종목 코드 등 조회에 필요한 정보가 전송될 수 있습니다.",
      "향후 Google AdSense 광고를 연결하는 경우, 광고 제공을 위해 쿠키 등 식별자가 사용될 수 있으며 그때 본 방침을 갱신해 고지합니다. 현재 광고 코드는 연결되어 있지 않습니다.",
    ],
    terms: [
      "이용자는 이 사이트의 정보를 개인적인 투자 판단의 참고 자료로만 사용할 수 있습니다.",
      "자동 계산된 파동 카운트와 제안은 오류가 있을 수 있으며, 운영자는 그 정확성·완전성을 보장하지 않습니다.",
      "데이터 제공처의 정책 변경 등에 따라 일부 종목·기능이 예고 없이 중단될 수 있습니다.",
      "시세 데이터의 재배포 등 상업적 이용은 각 데이터 제공처의 라이선스 조건을 따라야 합니다.",
    ],
    contact: [
      CONTACT_EMAIL
        ? `문의 이메일: ${CONTACT_EMAIL}`
        : "문의 이메일은 공개 도메인 연결 시 등록 예정입니다.",
      "종목이 검색되지 않거나 차트가 비어 있으면 종목 코드(예: 005930, NVDA, SOL-USD, GC=F)를 함께 알려주세요.",
    ],
    sources: [
      "시세·차트·종목 검색(영문·티커): Yahoo Finance",
      "한글 종목명 검색: 네이버 증권 자동완성",
      "연준 SOMA 보유자산·역레포(ON RRP)·기준금리(EFFR): 뉴욕연방준비은행(NY Fed)",
      "재무부 일반계정(TGA) 잔고: 미국 재무부 FiscalData",
      "미국 10년물 국채금리: Yahoo Finance (^TNX)",
      "선거일: 미국 대통령 선거 규칙 계산, 한국 선거일 일정 기준",
      "순유동성 = 연준 SOMA 보유자산 − 역레포 − TGA. 금리 상승기·하락기는 EFFR 추세(0.30%p 반전 기준)로 판정합니다.",
    ],
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="사이트 정보"
      onClick={onClose}
    >
      <div
        className="max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-neutral-800 bg-neutral-950 p-4 pb-safe sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">사이트 정보</h2>
          <button
            type="button"
            aria-label="사이트 정보 닫기"
            className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm"
            onClick={onClose}
          >
            닫기
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {INFO_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              className={`rounded-full px-3 py-2 text-xs font-bold ${tab === key ? "bg-cyan-600 text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="mt-3 space-y-2.5 text-sm leading-6 text-neutral-300">
          {(body[tab] ?? []).map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
        <p className="mt-4 border-t border-neutral-800 pt-3 text-xs leading-5 text-[var(--dim)]">
          투자 조언이 아닙니다. 파동 카운트와 제안은 자동 계산된 참고 정보이며,
          투자 판단의 책임은 이용자에게 있습니다.
        </p>
      </div>
    </div>
  );
}

function SymbolSearch({ onPick, fullWidth }: { onPick: (symbol: string, name?: string, group?: string) => void; fullWidth?: boolean }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  const search = useQuery({
    queryKey: ["search", debounced],
    queryFn: () => api.searchSymbols({ query: debounced }),
    enabled: debounced.length >= 1,
    staleTime: 60_000,
  });
  return (
    <div className="relative">
      <input
        {...FIELDS.searchSymbols.query}
        aria-label="종목 검색"
        placeholder="검색: 삼성전자·엔비디아·SPY·금·달러원·10년물"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
        className={`${fullWidth ? "w-full" : "w-36 sm:w-56"} rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2.5 text-sm outline-none placeholder:text-[var(--dim)] focus:border-cyan-500`}
      />
      {open && debounced && (
        <div className={`absolute right-0 top-full z-30 mt-1 max-h-80 ${fullWidth ? "w-full" : "w-72"} overflow-y-auto rounded-xl border border-[var(--border)] bg-neutral-950 shadow-2xl`}>
          {search.isPending ? (
            <p className="px-3 py-3 text-sm text-[var(--dim)]">검색 중…</p>
          ) : (search.data?.results.length ?? 0) === 0 ? (
            <button
              type="button"
              className="w-full px-3 py-3 text-left text-sm hover:bg-white/5"
              onClick={() => {
                onPick(debounced.toUpperCase(), debounced.toUpperCase(), "내 종목");
                setQ("");
                setOpen(false);
              }}
            >
              '{debounced.toUpperCase()}' 코드로 직접 열기
            </button>
          ) : (
            search.data?.results.map((r) => (
              <button
                key={r.symbol}
                type="button"
                className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-white/5"
                onClick={() => {
                  onPick(r.symbol, r.name, r.group);
                  setQ("");
                  setOpen(false);
                }}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.name}</span>
                  <span className="block text-xs text-[var(--dim)]">
                    {r.exchange} · {r.type}
                  </span>
                </span>
                <span className="num shrink-0 text-xs text-cyan-300">{r.symbol}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

interface QuoteRow {
  symbol: string;
  price: number | null;
  changePct: number | null;
  currency: string;
  spark: number[];
  stale: boolean;
}

function Sparkline({ values, up }: { values: number[]; up: boolean }) {
  // Mobile rows only: the 296px desktop sidebar needs the width for
  // the name + price (삼성바이오로직스 / 1,224,000 both broke).
  if (values.length < 2) return <span className="block w-10 shrink-0 lg:hidden" />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const range = hi - lo || 1;
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 40},${20 - ((v - lo) / range) * 18}`)
    .join(" ");
  return (
    <svg width={40} height={22} aria-hidden="true" className="block shrink-0 lg:hidden">
      <polyline points={pts} fill="none" stroke={up ? "#f6465d" : "#3b82f6"} strokeWidth={1.4} />
    </svg>
  );
}

function Watchlist(props: {
  symbols: SymbolInfo[];
  quotes: Map<string, QuoteRow>;
  current: string;
  favorites: string[];
  alertSymbols: string[];
  favOnly: boolean;
  onFavOnly: (v: boolean) => void;
  onOpen: (sym: string) => void;
  onToggleFav: (sym: string) => void;
  onToggleAlert: (sym: string) => void;
  onRemoveCustom: (sym: string) => void;
  loading: boolean;
  onPick?: (symbol: string, name?: string, group?: string) => void;
  group: string;
  onGroup: (g: string) => void;
  customSymbols: string[];
}) {
  return (
    <div className="py-2">
      {props.onPick && (
        <div className="px-3 pb-2 lg:hidden">
          <SymbolSearch onPick={props.onPick} fullWidth />
        </div>
      )}
      <div className="flex items-center justify-between px-3 pb-1">
        <h2 className="text-base font-bold">관심종목</h2>
        <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
          <input
            type="checkbox"
            aria-label="즐겨찾기만 보기"
            checked={props.favOnly}
            onChange={(e) => props.onFavOnly(e.target.checked)}
            className="h-4 w-4 accent-amber-400"
          />
          즐겨찾기만
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5 px-3 pb-1 pt-1">
        {["주요", ...GROUPS].map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={props.group === g}
            aria-label={`관심종목 그룹 ${g}`}
            className={`rounded-full px-2.5 py-1.5 text-xs font-bold ${props.group === g ? "bg-cyan-600 text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}
            onClick={() => props.onGroup(g)}
          >
            {g}
          </button>
        ))}
      </div>
      {props.loading && <p className="px-3 py-2 text-xs text-[var(--dim)]">시세 불러오는 중…</p>}
      {GROUPS.map((group) => {
        const rows = props.symbols.filter(
          (s) =>
            s.group === group &&
            (props.group === "주요"
              ? CORE_SYMBOLS.has(s.symbol) ||
                props.customSymbols.includes(s.symbol) ||
                props.favorites.includes(s.symbol)
              : props.group === group) &&
            (!props.favOnly || props.favorites.includes(s.symbol)),
        );
        if (!rows.length) return null;
        return (
          <div key={group}>
            <h3 className="px-3 pb-0.5 pt-3 text-[11px] font-bold tracking-wide text-[var(--dim)]">
              {group}
            </h3>
            {rows.map((s) => {
              const q = props.quotes.get(s.symbol);
              const up = (q?.changePct ?? 0) >= 0;
              const active = s.symbol === props.current;
              return (
                <div
                  key={s.symbol}
                  className={`flex items-center gap-1 px-2 py-1.5 ${active ? "bg-cyan-500/10" : ""}`}
                >
                  <button
                    type="button"
                    aria-label={`${s.name} 차트 열기`}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1.5 text-left hover:bg-white/5"
                    onClick={() => props.onOpen(s.symbol)}
                  >
                    <span className="min-w-[84px] flex-1">
                      <span className={`block truncate text-[15px] lg:text-sm ${active ? "font-bold text-cyan-200" : ""}`}>
                        {s.name}
                      </span>
                      <span className="num block text-[11px] text-[var(--dim)]">{s.symbol}</span>
                    </span>
                    <Sparkline values={q?.spark ?? []} up={up} />
                    <span className="num w-[84px] shrink-0 text-right">
                      <span className="block whitespace-nowrap text-sm">{fmtPrice(q?.price, q?.currency)}</span>
                      <span
                        className="block text-[11px] font-semibold"
                        style={{ color: up ? "var(--up)" : "var(--down)" }}
                      >
                        {fmtPct(q?.changePct)}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${s.name} 즐겨찾기 ${props.favorites.includes(s.symbol) ? "해제" : "추가"}`}
                    className="w-9 shrink-0 py-1 text-lg"
                    onClick={() => props.onToggleFav(s.symbol)}
                  >
                    <span style={{ color: props.favorites.includes(s.symbol) ? "#f5b544" : "#525252" }}>★</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`${s.name} 알림 ${props.alertSymbols.includes(s.symbol) ? "끄기" : "켜기"}`}
                    className="w-9 shrink-0 py-1 text-base"
                    onClick={() => props.onToggleAlert(s.symbol)}
                  >
                    <span style={{ opacity: props.alertSymbols.includes(s.symbol) ? 1 : 0.3 }}>🔔</span>
                  </button>
                  {props.customSymbols.includes(s.symbol) && (
                    <button
                      type="button"
                      aria-label={`${s.name} 내 종목에서 삭제`}
                      className="w-6 shrink-0 text-[var(--dim)]"
                      onClick={() => props.onRemoveCustom(s.symbol)}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
      <p className="px-3 pt-3 text-[11px] leading-4 text-[var(--dim)]">
        ★ 즐겨찾기 · 🔔 신호 알림 켜기. 검색으로 추가한 종목은 해당 자산 그룹에 저장되고 ×로 지울 수 있습니다. 한국 주식 전체·미국 주식·ETF·코인·환율·원자재·채권금리는 검색으로 불러올 수 있습니다.
      </p>
    </div>
  );
}

function SignalPanel(props: {
  signal: ReturnType<typeof tradeSignal>;
  currency: string;
  name: string;
  tfLabel: string;
  z: number | null;
  vwma100: number | null;
  price: number | null;
  rsiValue: number | null;
  rsiPeriod: number;
  vwmaPeriod: number;
  atr: number | null;
  support: number[];
  resistance: number[];
  alignment?: string | null;
}) {
  const s = props.signal;
  const gaugePct = ((s.score + 100) / 200) * 100;
  const row = (
    label: string,
    item: { price: number; label: string } | null,
    color: string,
  ) =>
    item ? (
      <div className="flex items-baseline justify-between gap-2 py-1">
        <span className="shrink-0 whitespace-nowrap text-[13px] text-[var(--dim)]">{label}</span>
        <span className="min-w-0 text-right">
          <span className="num text-base font-bold" style={{ color }}>
            {fmtPrice(item.price, props.currency)}
            {s.entry && item.price !== s.entry.price && (
              <span className="ml-1.5 text-xs font-semibold text-[var(--dim)]">
                {item.price >= s.entry.price ? "+" : ""}
                {(((item.price - s.entry.price) / s.entry.price) * 100).toFixed(1)}%
              </span>
            )}
          </span>
          <span className="block text-[11px] text-[var(--dim)]">{item.label}</span>
        </span>
      </div>
    ) : null;
  return (
    <section className="px-4 py-4" aria-label="매수 매도 제안">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold">
          종합 제안 <span className="font-normal text-[var(--dim)]">· {props.name} {props.tfLabel}</span>
        </h2>
        <span className="num text-xs text-[var(--dim)]">점수 {s.score > 0 ? "+" : ""}{s.score}</span>
      </div>
      <div
        className="mt-2 rounded-xl px-4 py-3 text-center text-white"
        style={{ background: verdictColor(s.verdict) }}
      >
        <div className="text-2xl font-black tracking-wide">{s.verdict}</div>
        <div className="mt-1.5 text-sm leading-6 opacity-95">{s.summary}</div>
      </div>
      {props.alignment && (
        <p className="mt-2 rounded-lg bg-cyan-500/10 px-3 py-2 text-[13px] leading-5 text-cyan-100">
          <b>다중 시간프레임 파동</b> · {props.alignment}
        </p>
      )}
      <div className="relative mt-3 h-2 rounded-full bg-gradient-to-r from-blue-600 via-neutral-600 to-rose-500">
        <div
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-neutral-900"
          style={{ left: `${gaugePct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-[var(--dim)]">
        <span>강한 매도</span>
        <span>관망</span>
        <span>강한 매수</span>
      </div>

      <div className="mt-3 divide-y divide-[var(--border)] rounded-xl bg-[var(--surface2)] px-3 py-1">
        {row("진입가", s.entry, "#e6e9f2")}
        {row(s.verdict.includes("매도") ? "반등 매도가" : "눌림목 진입가", s.pullbackEntry, "#67e8f9")}
        {row("목표가", s.target, "#f6465d")}
        {row("2차 목표가", s.target2, "#fb7185")}
        {row("손절가", s.stop, "#60a5fa")}
        {s.riskReward != null && (
          <div className="flex items-baseline justify-between py-1.5">
            <span className="text-xs text-[var(--dim)]">손익비 (목표/손절)</span>
            <span className="num text-sm font-bold">{s.riskReward.toFixed(2)} : 1</span>
          </div>
        )}
      </div>

      <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">판단 근거</h3>
      <ul className="mt-1.5 space-y-1.5">
        {s.factors.map((f) => (
          <li key={f.label} className="flex gap-2 text-sm leading-6">
            <span
              className="num mt-0.5 shrink-0 rounded px-1.5 text-[11px] font-bold text-white"
              style={{
                background: f.weight > 0 ? "#f6465d" : f.weight < 0 ? "#3b82f6" : "#525252",
              }}
            >
              {f.weight > 0 ? `+${f.weight}` : f.weight}
            </span>
            <span>
              <b>{f.label}</b> — {f.detail}
            </span>
          </li>
        ))}
      </ul>

      <div className="num mt-4 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-lg bg-[var(--surface2)] px-1 py-2">
          <div className="text-[var(--dim)]">VWMA{props.vwmaPeriod} 이격</div>
          <div className="mt-0.5 text-sm font-bold">
            {props.z != null ? `${props.z >= 0 ? "+" : ""}${props.z.toFixed(1)}σ` : "-"}
          </div>
        </div>
        <div className="rounded-lg bg-[var(--surface2)] px-1 py-2">
          <div className="text-[var(--dim)]">RSI {props.rsiPeriod}</div>
          <div className="mt-0.5 text-sm font-bold">{props.rsiValue?.toFixed(0) ?? "-"}</div>
        </div>
        <div className="rounded-lg bg-[var(--surface2)] px-1 py-2">
          <div className="text-[var(--dim)]">ATR 변동성</div>
          <div className="mt-0.5 text-sm font-bold">{props.atr != null ? `${props.atr.toFixed(1)}%` : "-"}</div>
        </div>
      </div>
      {(props.support.length > 0 || props.resistance.length > 0) && (
        <p className="num mt-3 text-xs leading-5 text-[var(--dim)]">
          저항 {props.resistance.map((v) => fmtPrice(v, props.currency)).join(" · ") || "-"}
          <br />
          지지 {props.support.map((v) => fmtPrice(v, props.currency)).join(" · ") || "-"}
        </p>
      )}
      <p className="mt-3 text-[11px] leading-4 text-[var(--dim)]">
        제안은 VWMA{props.vwmaPeriod}·VWAP·엘리엇 파동·RSI·MACD 신호를 기계적으로 합산한 참고 정보이며,
        투자 조언이 아닙니다. 진입 전 무효화선과 손절가를 꼭 확인하세요.
      </p>
    </section>
  );
}

// ------------------------------------------------------------ wave map

function fmtWaveDate(tSec: number): string {
  if (!tSec) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    year: "2-digit",
    month: "numeric",
    day: "numeric",
  }).format(new Date(tSec * 1000));
}

function spanLabel(fromT: number, toT: number): string {
  const days = Math.max(0, Math.round((toT - fromT) / 86_400));
  if (days < 1) return "하루 미만";
  if (days < 45) return `약 ${days}일`;
  if (days < 730) return `약 ${(days / 30.4).toFixed(1)}개월`;
  return `약 ${(days / 365).toFixed(1)}년`;
}

/** 기간 추정 for a count, or null when its current wave is not forming
 *  (완료/직전 구조) or no completed prior wave exists to measure. */
function countTimeProjection(
  points: { label: string; t: number }[],
  currentWave: string,
): TimeProjection | null {
  if (!waveInProgress(currentWave)) return null;
  return projectWaveEnd(points);
}

/** One-line 기간 추정 for compact rows (파동 지도 카드·대안 카운트). */
function projectionLine(p: TimeProjection): string {
  return `예상 종료 ${fmtProjectionRange(p.coreStartT, p.coreEndT, p.granularity)} (${p.waveLabel}파 기간 추정 · 보조 지표)`;
}

/** Full 기간 추정 block under the Fibonacci targets in the wave panel:
 *  headline window, both methods' arithmetic, and the reliability
 *  caveat. Always a range — never a single promised date. */
function TimeProjectionView({ p }: { p: TimeProjection }) {
  const g = p.granularity;
  return (
    <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-[13px] leading-5">
      <div>
        <b>
          예상 종료: {fmtProjectionRange(p.coreStartT, p.coreEndT, g)}
        </b>{" "}
        <span className="text-xs text-[var(--dim)]">
          ({p.waveLabel}파 · 기간 동등성·피보나치 시간)
        </span>
      </div>
      <p className="num mt-0.5 text-xs leading-5 text-[var(--dim)]">
        기간 동등성:{" "}
        {p.equality
          .map(
            (e) =>
              `${e.label}파 ${fmtWaveDuration(e.durationSec)} → ${fmtProjectionDate(e.endT, g)}`,
          )
          .join(" · ")}
        <br />
        피보나치 시간 (직전 {p.prevLabel}파 {fmtWaveDuration(p.prevDurationSec)}{" "}
        기준):{" "}
        {p.fib
          .map((f) => `×${f.ratio} ${fmtProjectionDate(f.endT, g)}`)
          .join(" · ")}{" "}
        — 확장 구간 {fmtProjectionRange(p.extStartT, p.extEndT, g)}
        <br />
        {p.waveLabel}파 시작 {fmtProjectionDate(p.startT, g)} ·{" "}
        {fmtWaveDuration(Math.max(0, p.elapsedSec))} 경과
        {p.state === "in"
          ? " · 지금 핵심 구간 안입니다"
          : p.state === "overdue"
            ? " · 핵심 구간을 이미 지났습니다 — 파동 연장 중이거나 카운트가 바뀔 수 있습니다"
            : ""}
      </p>
      <p className="mt-0.5 text-xs leading-5 text-amber-200/80">
        기간 추정은 보조 지표입니다 — 가격 목표보다 신뢰도가 낮고, 파동이
        연장되거나 잘리면 크게 어긋날 수 있습니다.
      </p>
    </div>
  );
}

interface DegreeInfo {
  tf: Timeframe;
  label: string;
  degree: string;
  loading: boolean;
  el: ElliottResult | null;
  bars: Bar[];
}

interface WaveChain {
  key: string;
  title: string;
  cycles: ElliottCycle[];
  currentEl: ElliottResult | null;
  dataStartT: number | null;
  defaultOpen: boolean;
}

/** One timeframe's full chain: first data → past cycles → current count. */
function CycleChainView(props: { chain: WaveChain; currency: string; nowT: number }) {
  const { chain, currency, nowT } = props;
  const { cycles, currentEl } = chain;
  if (cycles.length === 0 && !currentEl) return null;
  const first = cycles[0]?.points[0];
  const lastHist = cycles[cycles.length - 1];
  const curStart = currentEl?.points[0];
  const lastEnd = lastHist?.points[lastHist.points.length - 1];
  const connected =
    lastEnd && curStart
      ? Math.abs((curStart.price - lastEnd.price) / (curStart.price || 1)) < 0.04
      : false;
  const gapCount =
    cycles.filter((c, i) => {
      const prev = cycles[i - 1];
      const prevEnd = prev?.points[prev.points.length - 1];
      const f = c.points[0];
      return (
        prevEnd != null &&
        f != null &&
        Math.abs((f.price - prevEnd.price) / prevEnd.price) >= 0.01
      );
    }).length + (lastEnd && curStart && !connected ? 1 : 0);
  // Coverage: how much of the whole span the rule-fitting cycles
  // actually explain vs connector gaps (time share + log-price share).
  const coverage = (() => {
    let gapTime = 0;
    let totalTime = 0;
    let gapLog = 0;
    let totalLog = 0;
    const segs: { t0: number; t1: number; p0: number; p1: number; gap: boolean }[] = [];
    cycles.forEach((c, i) => {
      const f = c.points[0];
      const l = c.points[c.points.length - 1];
      if (!f || !l) return;
      const prev = cycles[i - 1];
      const prevEnd = prev?.points[prev.points.length - 1];
      if (prevEnd && Math.abs(Math.log(f.price / prevEnd.price)) >= 0.01) {
        segs.push({ t0: prevEnd.t, t1: f.t, p0: prevEnd.price, p1: f.price, gap: true });
      }
      segs.push({ t0: f.t, t1: l.t, p0: f.price, p1: l.price, gap: false });
    });
    if (lastEnd && curStart && !connected) {
      segs.push({ t0: lastEnd.t, t1: curStart.t, p0: lastEnd.price, p1: curStart.price, gap: true });
    }
    for (const s of segs) {
      totalTime += Math.max(0, s.t1 - s.t0);
      totalLog += Math.abs(Math.log(s.p1 / s.p0));
      if (s.gap) {
        gapTime += Math.max(0, s.t1 - s.t0);
        gapLog += Math.abs(Math.log(s.p1 / s.p0));
      }
    }
    return {
      gapTimePct: totalTime > 0 ? (gapTime / totalTime) * 100 : 0,
      gapLogPct: totalLog > 0 ? (gapLog / totalLog) * 100 : 0,
    };
  })();
  const summary = first
    ? `${fmtWaveDate(first.t)}부터 완성 사이클 ${cycles.length}개가 전체 기간의 ${Math.max(0, 100 - coverage.gapTimePct).toFixed(0)}%를 설명하고, 나머지는 규칙에 안 맞는 연결 구간 ${gapCount}곳(기간 ${coverage.gapTimePct.toFixed(0)}% · 가격 움직임 ${coverage.gapLogPct.toFixed(0)}%)입니다${
        chain.dataStartT && first.t - chain.dataStartT < 150 * 86_400
          ? " (데이터 시작 부근부터)"
          : ""
      }.`
    : "과거 사이클을 찾지 못했습니다.";
  // Higher-degree composition: consecutive cycles as legs of a bigger
  // 1~5 (+A~C), recursively. Only rule-satisfying compositions show.
  const composed: ComposedWave[] = useMemo(
    () => composeDegrees(cycles),
    [cycles],
  );
  return (
    <details open={chain.defaultOpen} className="mt-5">
      <summary className="cursor-pointer list-none text-base font-bold [&::-webkit-details-marker]:hidden">
        과거 파동이 현재까지 이어진 경로{" "}
        <span className="text-[13px] font-normal text-[var(--dim)]">· {chain.title}</span>
        <span className="mt-1 block text-sm font-normal leading-6 text-[var(--dim)]">
          {summary} 눌러서 {chain.defaultOpen ? "접기/펼치기" : "펼치기"}.
        </span>
      </summary>
      {composed.length === 0 && cycles.length >= 4 && (
        <p className="mt-3 rounded-xl bg-[var(--surface2)] px-3.5 py-2.5 text-[13px] leading-6 text-[var(--dim)]">
          등급 합성 · 사이클들을 상위 등급 1~5파로 묶는 규칙 만족 구조를 찾지
          못했습니다. 연결 구간이 많아 억지로 묶지 않은 것입니다.
        </p>
      )}
      {composed.length > 0 && (
        <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3.5 py-2.5">
          <p className="text-sm font-bold">
            등급 합성 · 사이클을 상위 등급 파동으로 묶은 구조
          </p>
          <ul className="num mt-1.5 space-y-1.5 text-[13px] leading-6 text-[var(--dim)]">
            {composed.map((w, i) => {
              const f = w.points[0];
              const l = w.points[w.points.length - 1];
              const paren = (label: string) =>
                w.degree >= 2 ? `[${label}]` : `(${label})`;
              return (
                <li key={`${w.degree}-${f?.t}-${i}`}>
                  <b className="text-[var(--text)]">
                    {"상위 ".repeat(w.degree)}등급 {w.direction === 1 ? "상승" : "하락"}{" "}
                    추진 {w.complete ? "1~5파 + A~C 완료" : "1~5파 완료"}
                    {w.correctionType ? ` · ${w.correctionType}` : ""}
                    {w.diagonal ? ` · ${w.diagonalType ?? "대각삼각형"}` : ""}
                  </b>{" "}
                  {f ? fmtWaveDate(f.t) : "-"} ~ {l ? fmtWaveDate(l.t) : "-"} · 규칙
                  적합 {w.score} (구성 사이클 평균 {w.constituentScore}
                  {w.gapCount > 0 ? ` · 연결 구간 ${w.gapCount}곳 건넘` : ""})
                  <br />
                  {w.points
                    .map(
                      (pt) =>
                        `${paren(pt.label)} ${fmtWaveDate(pt.t)} ${fmtPrice(pt.price, currency)}`,
                    )
                    .join(" → ")}
                </li>
              );
            })}
          </ul>
          <p className="mt-1.5 text-xs leading-5 text-[var(--dim)]">
            완료된 사이클의 추진·조정 구간을 상위 등급의 한 파동으로 보고 다시
            1~5파 규칙(2파 100% 되돌림 금지, 3파 최단 금지, 4파 겹침 금지)으로
            묶은 것입니다. 한 다리가 추진+조정을 통째로 건너는 합성은 탈락시키고,
            구성 사이클의 규칙 적합과 연결 구간 개수를 점수에 반영합니다. 비율은
            로그 기준입니다.
          </p>
        </div>
      )}
      <ol className="relative mt-3 space-y-2 border-l border-[var(--border)] pl-4">
        {cycles.map((c, i) => {
          const f = c.points[0];
          const l = c.points[c.points.length - 1];
          const p5 = c.points[5];
          const ch = f && l ? ((l.price - f.price) / f.price) * 100 : null;
          const impulseCh =
            f && p5 ? ((p5.price - f.price) / f.price) * 100 : null;
          const endLabel = l?.label ?? "";
          const completion =
            endLabel === "E"
              ? "1~5파 + 삼각형 조정 A~E 완료"
              : endLabel === "C"
                ? "1~5파 + A~C 조정 완료"
                : "1~5파 완료";
          const prevCycle = cycles[i - 1];
          const prevEnd = prevCycle?.points[prevCycle.points.length - 1];
          const gapPct =
            prevEnd && f ? ((f.price - prevEnd.price) / prevEnd.price) * 100 : null;
          const hasGap = gapPct != null && Math.abs(gapPct) >= 1;
          return (
            <li key={`${f?.t}-${i}`} className="relative">
              {hasGap && prevEnd && f && (
                <p className="num mb-2 rounded-lg border border-dashed border-neutral-700 px-3 py-2 text-[13px] leading-5 text-[var(--dim)]">
                  ↕ 연결 구간 {fmtWaveDate(prevEnd.t)} {fmtPrice(prevEnd.price, currency)} →{" "}
                  {fmtWaveDate(f.t)} {fmtPrice(f.price, currency)} (
                  {gapPct >= 0 ? "+" : ""}
                  {gapPct.toFixed(1)}%) — 규칙에 맞는 사이클로 잡히지 않은 구간입니다.
                </p>
              )}
              <span className="absolute -left-[21px] top-2 h-2.5 w-2.5 rounded-full bg-teal-500" />
              <div className="rounded-xl bg-[var(--surface2)] px-3.5 py-2.5">
                <p className="text-sm font-bold">
                  {c.direction === 1 ? "상승" : "하락"} 추진 사이클 {completion}
                  {c.correctionType ? ` · ${c.correctionType}` : ""}
                  {c.diagonal ? ` · ${c.diagonalType ?? "대각삼각형"}` : ""}
                  <span className="num ml-2 text-[13px] font-normal text-[var(--dim)]">
                    {f ? fmtWaveDate(f.t) : "-"} ~ {l ? fmtWaveDate(l.t) : "-"} ·{" "}
                    {f && l ? spanLabel(f.t, l.t) : ""}
                  </span>
                </p>
                <p className="num mt-1 text-[13px] leading-6 text-[var(--dim)]">
                  {fmtPrice(f?.price, currency)} → {fmtPrice(l?.price, currency)}
                  {impulseCh != null && endLabel !== "5" ? (
                    <>
                      {" "}
                      (추진{" "}
                      <span
                        style={{ color: impulseCh >= 0 ? "var(--up)" : "var(--down)" }}
                      >
                        {impulseCh >= 0 ? "+" : ""}
                        {impulseCh.toFixed(1)}%
                      </span>
                      {ch != null && (
                        <>
                          {" · 조정 포함 "}
                          <span style={{ color: ch >= 0 ? "var(--up)" : "var(--down)" }}>
                            {ch >= 0 ? "+" : ""}
                            {ch.toFixed(1)}%
                          </span>
                        </>
                      )}
                      )
                    </>
                  ) : (
                    ch != null && (
                      <span style={{ color: ch >= 0 ? "var(--up)" : "var(--down)" }}>
                        {" "}
                        ({ch >= 0 ? "+" : ""}
                        {ch.toFixed(1)}%)
                      </span>
                    )
                  )}{" "}
                  · 규칙 적합 {c.score}
                  <br />
                  {c.points
                    .map((pt) => `${pt.label} ${fmtPrice(pt.price, currency)}`)
                    .join(" → ")}
                </p>
              </div>
            </li>
          );
        })}
        {currentEl && curStart && (
          <li className="relative">
            {lastEnd && !connected && (
              <p className="num mb-2 rounded-lg border border-dashed border-neutral-700 px-3 py-2 text-[13px] leading-5 text-[var(--dim)]">
                ↕ 연결 구간 {fmtWaveDate(lastEnd.t)} {fmtPrice(lastEnd.price, currency)} →{" "}
                {fmtWaveDate(curStart.t)} {fmtPrice(curStart.price, currency)} — 이 구간을
                거쳐 현재 카운트가 시작됐습니다.
              </p>
            )}
            <span className="absolute -left-[21px] top-2 h-2.5 w-2.5 rounded-full bg-cyan-400" />
            <div className="rounded-xl bg-cyan-500/10 px-3.5 py-2.5 ring-1 ring-cyan-500/50">
              <p className="text-sm font-bold text-cyan-100">
                현재 · {currentEl.currentWave}
                <span className="num ml-2 text-[13px] font-normal text-cyan-200/70">
                  {fmtWaveDate(curStart.t)} 시작 · {spanLabel(curStart.t, nowT)}째
                </span>
              </p>
              <p className="num mt-1 text-[13px] leading-6 text-cyan-100/80">
                {currentEl.points
                  .map(
                    (pt) =>
                      `${pt.label} ${fmtWaveDate(pt.t)} ${fmtPrice(pt.price, currency)}`,
                  )
                  .join(" → ")}
                {connected && lastEnd && (
                  <span className="block">
                    직전 사이클 종점 {fmtPrice(lastEnd.price, currency)} 부근에서 그대로
                    이어집니다.
                  </span>
                )}
              </p>
            </div>
          </li>
        )}
      </ol>
    </details>
  );
}

function WaveMap(props: {
  degrees: DegreeInfo[];
  alignment: {
    parts: (DegreeInfo & { phase: ReturnType<typeof wavePhase> })[];
    biasSum: number;
    verdict: string;
  };
  chains: WaveChain[];
  currentEl: ElliottResult | null;
  currentTf: Timeframe;
  currency: string;
  price: number | null;
  showParentWave: boolean;
  showChildWave: boolean;
  showHistoryWave: boolean;
  onToggleParent: (v: boolean) => void;
  onToggleChild: (v: boolean) => void;
  onToggleHistory: (v: boolean) => void;
  onJump: (tf: Timeframe) => void;
}) {
  const { alignment, currency } = props;
  const nowT = Math.floor(Date.now() / 1000);
  const verdictColor =
    alignment.verdict === "상승 방향 일치" ? "#f6465d" : alignment.verdict === "하락 방향 일치" ? "#3b82f6" : "#475569";
  const narrative =
    alignment.parts.length < 2
      ? "월봉·주봉·일봉·4시간봉 파동을 불러오는 중입니다."
      : alignment.verdict === "상승 방향 일치"
        ? "기준 카운트와 그 내부 세분이 상승 쪽으로 정렬돼 있습니다. 기준 카운트가 배경 방향, 세분은 진입 타이밍으로 보세요."
        : alignment.verdict === "하락 방향 일치"
          ? "기준 카운트와 그 내부 세분이 하락 쪽으로 정렬돼 있습니다. 반등이 나와도 기준 방향에 역행하는 구간인지 먼저 확인하세요."
          : "기준 카운트와 내부 세분의 방향이 엇갈립니다. 시간봉을 바꿔도 기준 카운트(원점·라벨·무효화선)는 같고, 세분은 그 안의 조정·반등일 수 있으니 기준 카운트를 우선하세요.";
  return (
    <section className="px-4 py-4" aria-label="다중 시간프레임 파동 지도">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">파동 지도 · 기준 카운트 하나, 세분만 시간봉별</h2>
        <span
          className="shrink-0 rounded-full px-2.5 py-1 text-xs font-bold text-white"
          style={{ background: verdictColor }}
        >
          {alignment.verdict}
        </span>
      </div>
      <p className="mt-2 text-sm leading-6 text-[var(--dim)]">{narrative}</p>
      <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
        주 카운트는 주봉 큰 파동 하나로 고정됩니다 — 시간봉을 바꿔도 같은
        원점·같은 파동 라벨·같은 무효화선을 유지하고, 일봉·4시간봉은 기준
        카운트 현재 구간 내부의 세분으로만 표시됩니다. 세분을 규칙대로 셀 수
        없으면 별도 카운트로 바꾸지 않고 세분 미확정 구간으로 표시합니다.
        다만 월봉 구간 안에 세분하면 작은 구조만 남고 구간 밖 큰 구조가 훨씬
        강하면 그 큰 구조를 기준 카운트로 표시하고 충돌을 알립니다. 규칙 적합
        점수는 확률이 아닙니다.
      </p>

      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
        {props.degrees.map((d) => {
          const el = d.el;
          const phase = el ? wavePhase(el) : null;
          const start = el?.points[0];
          const lastBar = d.bars[d.bars.length - 1];
          const cur = props.price ?? lastBar?.c ?? null;
          const change =
            start && cur ? ((cur - start.price) / start.price) * 100 : null;
          const invDist =
            el?.invalidation && cur
              ? ((el.invalidation.price - cur) / cur) * 100
              : null;
          const strongAlt = el
            ? el.alternates.reduce<(typeof el.alternates)[number] | null>(
                (acc, a) => (acc == null || a.score > acc.score ? a : acc),
                null,
              )
            : null;
          const timeProj = el
            ? countTimeProjection(el.points, el.currentWave)
            : null;
          return (
            <article
              key={d.tf}
              className={`rounded-xl px-3 py-2.5 ${
                d.tf === props.currentTf
                  ? "bg-cyan-500/10 ring-1 ring-cyan-500/50"
                  : "bg-[var(--surface2)]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <h3 className="text-[13px] font-bold">
                  {d.degree} <span className="font-normal text-[var(--dim)]">· {d.label}</span>
                </h3>
                {phase && (
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold text-white"
                    style={{
                      background:
                        phase.bias > 0 ? "#f6465d" : phase.bias < 0 ? "#3b82f6" : "#475569",
                    }}
                  >
                    {phase.label}
                  </span>
                )}
              </div>
              {d.loading && !el ? (
                <p className="py-3 text-[13px] text-[var(--dim)]">파동 계산 중…</p>
              ) : !el ? (
                <p className="py-3 text-[13px] leading-5 text-amber-300">
                  {d.tf === "1d" || d.tf === "4h"
                    ? "세분 미확정 — 기준 카운트 현재 구간 안에서 규칙 세분을 찾지 못했습니다. 기준 카운트는 그대로 유지됩니다."
                    : "규칙을 만족하는 카운트를 찾지 못했습니다."}
                </p>
              ) : (
                <>
                  <p className="mt-1.5 text-base font-black leading-6">{el.currentWave}</p>
                  {el.nested && (
                    <p
                      className={`mt-0.5 text-xs leading-5 ${
                        el.nested.state === "nested" ||
                        el.nested.state === "agreeing"
                          ? "text-teal-300"
                          : el.nested.state === "parent-complete"
                            ? "text-[var(--dim)]"
                            : "text-amber-300"
                      }`}
                    >
                      {el.nested.parentLabel === "기준 카운트"
                        ? "기준 카운트 (주봉 큰 파동) — 모든 시간봉에서 같은 원점·라벨·무효화선 유지"
                        : el.nested.state === "nested"
                          ? `↳ ${el.nested.parentLabel} ${el.nested.legLabel}파 구간 안에서 ${el.nested.structure}로 중첩 카운트`
                        : el.nested.state === "agreeing"
                          ? `↳ ${el.nested.parentLabel} 카운트와 같은 구조를 이 시간봉 해상도로 다시 센 카운트 — 위치 판단 일치`
                        : el.nested.state === "parent-complete"
                          ? `상위 카운트 완료 후의 새 구조를 기준 카운트로 고정`
                          : `⚠ ${el.nested.parentLabel} ${el.nested.legLabel}파 구간과 중첩되지 않지만, 이 카운트를 전 시간봉 공통 기준 카운트로 고정해 표시 중입니다`}
                    </p>
                  )}
                  {el.diagonal && (
                    <p className="mt-0.5 text-xs leading-5 text-amber-300">
                      {el.diagonalType ?? "대각삼각형"} — 4파 겹침 검증 통과
                    </p>
                  )}
                  <p className="num mt-1 text-[13px] leading-6 text-[var(--dim)]">
                    시작 {start ? fmtWaveDate(start.t) : "-"} ·{" "}
                    {fmtPrice(start?.price, currency)} → 현재 {fmtPrice(cur, currency)}
                    {change != null && (
                      <span style={{ color: change >= 0 ? "var(--up)" : "var(--down)" }}>
                        {" "}
                        ({change >= 0 ? "+" : ""}
                        {change.toFixed(1)}%)
                      </span>
                    )}
                    <br />
                    {start ? `${spanLabel(start.t, nowT)}째 이어지는 중` : ""}
                    {el.invalidation &&
                      ` · ${el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"} ${fmtPrice(el.invalidation.price, currency)}${
                        invDist != null ? ` (${invDist >= 0 ? "+" : ""}${invDist.toFixed(1)}%)` : ""
                      }${el.invalidation.violated ? (el.invalidation.kind === "form" ? " 이탈 · 확정" : " 이탈!") : ""}`}
                    {el.targets[0] &&
                      ` · 다음 목표 ${fmtPrice(el.targets[0].price, currency)}`}
                  </p>
                  {timeProj && (
                    <p className="num mt-0.5 text-[13px] leading-6 text-cyan-200/90">
                      {projectionLine(timeProj)}
                      {timeProj.state === "overdue"
                        ? " · 구간 경과 — 연장 중일 수 있음"
                        : timeProj.state === "in"
                          ? " · 지금 구간 안"
                          : ""}
                    </p>
                  )}
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 rounded-full bg-neutral-800">
                      <div
                        className="h-full rounded-full bg-cyan-400"
                        style={{ width: `${el.score}%` }}
                      />
                    </div>
                    <span className="num text-[11px] text-[var(--dim)]">
                      규칙 적합 {el.score} ·{" "}
                      <SubdivisionBadge el={el} />
                      {!el.provisionalLast &&
                        (el.staleBars >= 15 ||
                          el.unexplainedMovePct > el.thresholdPct * 1.5) && (
                          <span className="font-bold text-rose-300">
                            {" "}· 직전 구조 ({el.staleBars}봉 전 피벗 후 {el.unexplainedMovePct.toFixed(0)}% 이동)
                          </span>
                        )}
                    </span>
                  </div>
                  {el.alternates[0] && (
                    <p className="num mt-1 text-[11px] leading-4 text-[var(--dim)]">
                      대안: {el.alternates[0].currentWave} · 적합 {el.alternates[0].score}
                      {el.alternates[0].invalidation
                        ? ` · ${el.alternates[0].invalidation.kind === "form" ? "형태 확정선" : "무효화선"} ${fmtPrice(el.alternates[0].invalidation.price, currency)}`
                        : ""}
                      {strongAlt && strongAlt.score > el.score &&
                        (strongAlt.total > el.scoreParts.total
                          ? ` — 적합·순위값 모두 더 높은 대안(${strongAlt.currentWave} · 적합 ${strongAlt.score} · 순위값 ${strongAlt.total} vs 선택 ${Math.round(el.scoreParts.total)})이 있습니다. 선택 카운트는 상위 등급 중첩 정합성 때문에 우선 표시한 것이니 대안을 함께 보세요 (파동 탭에서 내역 확인)`
                          : ` — 적합이 더 높은 대안(${strongAlt.currentWave} · 적합 ${strongAlt.score})도 있지만 순위값은 선택 ${Math.round(el.scoreParts.total)} vs 대안 ${strongAlt.total}로, 선택 카운트가 최근성·크기·완성도 등 순위 구성요소로 현재 구간을 설명해 우선 표시합니다 (구성요소는 적합 점수에 미포함, 파동 탭에서 내역 확인)`)}
                    </p>
                  )}
                  {d.tf !== props.currentTf && (
                    <button
                      type="button"
                      aria-label={`${d.label} 차트로 이동`}
                      className="mt-2 w-full rounded-lg bg-[var(--surface)] px-2 py-1.5 text-xs font-semibold text-cyan-200"
                      onClick={() => props.onJump(d.tf)}
                    >
                      {d.label} 차트에서 보기 →
                    </button>
                  )}
                </>
              )}
            </article>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5 text-[13px]">
        <span className="text-[var(--dim)]">차트에 겹쳐 보기:</span>
        <button
          type="button"
          aria-pressed={props.showHistoryWave}
          className={`rounded-full px-3 py-2 font-bold ${props.showHistoryWave ? "bg-teal-500 text-black" : "bg-[var(--surface2)] text-[var(--dim)]"}`}
          onClick={() => props.onToggleHistory(!props.showHistoryWave)}
        >
          과거 사이클
        </button>
        <button
          type="button"
          aria-pressed={props.showParentWave}
          className={`rounded-full px-3 py-2 font-bold ${props.showParentWave ? "bg-amber-500 text-black" : "bg-[var(--surface2)] text-[var(--dim)]"}`}
          onClick={() => props.onToggleParent(!props.showParentWave)}
        >
          (1)(2) 월봉 배경
        </button>
        <button
          type="button"
          aria-pressed={props.showChildWave}
          className={`rounded-full px-3 py-2 font-bold ${props.showChildWave ? "bg-purple-500 text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}
          onClick={() => props.onToggleChild(!props.showChildWave)}
        >
          i·ii·iii 세분
        </button>
        <span className="text-[var(--dim)]">숫자 1·2·3은 전 시간봉 공통 기준 카운트입니다.</span>
      </div>

      {props.chains.map((chain) => (
        <CycleChainView
          key={chain.key}
          chain={chain}
          currency={currency}
          nowT={nowT}
        />
      ))}

      {props.currentEl && props.currentEl.points.length > 1 && (
        <>
          <h3 className="mt-5 text-sm font-bold">
            현재 카운트 구간별 경로{" "}
            <span className="text-xs font-normal text-[var(--dim)]">
              · {TF_LABELS[props.currentTf]} 기준
            </span>
          </h3>
          <ul className="num mt-2 divide-y divide-[var(--border)] text-[13px]">
            {props.currentEl.points.slice(1).map((pt, i) => {
              const prev = props.currentEl?.points[i];
              if (!prev) return null;
              const ch = ((pt.price - prev.price) / prev.price) * 100;
              return (
                <li key={`${pt.label}-${pt.t}`} className="flex items-baseline justify-between gap-2 py-1.5">
                  <span>
                    <b>
                      {prev.label} → {pt.label}파
                    </b>{" "}
                    <span className="text-xs text-[var(--dim)]">
                      {fmtWaveDate(prev.t)} ~ {fmtWaveDate(pt.t)}
                      {pt.provisional ? " · 진행 중" : ""}
                    </span>
                  </span>
                  <span className="shrink-0">
                    {fmtPrice(pt.price, currency)}{" "}
                    <span style={{ color: ch >= 0 ? "var(--up)" : "var(--down)" }}>
                      {ch >= 0 ? "+" : ""}
                      {ch.toFixed(1)}%
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * Pre-registered decomposition of the walk-forward excess (bins and
 * verdict thresholds fixed before measurement — see
 * DecompositionResult in analysis.ts). Shows where the excess is
 * negative by wave label / direction / distance ratio / leg
 * progress, plus alternate-count, random-placebo, drift-baseline,
 * and next-wave-direction contrasts on the same cutoffs. The
 * scenario contrast separately scores the form-line /
 * same-direction states (5파·B파·2·4·D·X파) the headline test
 * structurally excludes, so their signal weights are checkable too.
 */
function DecompositionView(props: { wf: WalkForwardResult }) {
  const wf = props.wf;
  const dec = wf.decomposition;
  const verdict = decompositionVerdict(wf);
  const signed = (x: number, digits = 1) =>
    `${x >= 0 ? "+" : ""}${x.toFixed(digits)}`;
  const axisLine = (
    title: string,
    rows: WalkForwardResult["buckets"],
  ) => {
    const shown = rows.filter((r) => r.resolved > 0);
    if (!shown.length) return null;
    return (
      <p className="text-xs text-[var(--dim)]">
        {title}:{" "}
        {shown
          .map((r) => {
            const excess = r.targetFirst - r.expectedTargetFirst;
            const per = excess / r.resolved;
            const z =
              r.variance > 0 ? excess / Math.sqrt(r.variance) : null;
            return `${r.label} ${r.targetFirst}/${r.resolved} (기대 ${r.expectedTargetFirst.toFixed(1)}, 초과 ${signed(excess)}, 건당 ${signed(per, 3)}${z != null && r.resolved >= 5 ? `, z=${signed(z)}` : ""})`;
          })
          .join(" · ")}
      </p>
    );
  };
  const alt = dec.alternate;
  const paired = alt.paired;
  const placebo = dec.placebo;
  return (
    <div className="mt-2 rounded-lg bg-black/30 px-2.5 py-2">
      <p className="text-[13px] font-bold">사전등록 분해 검정</p>
      <p className="text-xs leading-5">
        <b>{verdict.headline}</b>
        <span className="block text-[var(--dim)]">{verdict.detail}</span>
      </p>
      {axisLine("파동 라벨별", dec.waveLabels)}
      {axisLine("방향별", dec.directions)}
      {axisLine("목표/무효화 거리비별", dec.distanceRatios)}
      {axisLine("다리 진행률별", dec.legProgress)}
      <p className="text-xs text-[var(--dim)]">
        대안 카운트 대조: 평가 가능 {alt.evaluated}건 중 해결 {alt.resolved}
        건, 목표 선행 {alt.targetFirst} (기대 {alt.expectedTargetFirst.toFixed(1)},
        초과 {signed(alt.excess)}
        {alt.zScore != null ? `, z=${signed(alt.zScore)}` : ""})
        {paired.resolved > 0 &&
          ` · 주·대안 모두 해결된 쌍 ${paired.resolved}건에서는 주 카운트 초과 ${signed(paired.primaryTargetFirst - paired.primaryExpected)} vs 대안 초과 ${signed(paired.altTargetFirst - paired.altExpected)}`}
        {alt.exclusions.length > 0 &&
          ` · 대안 평가 제외: ${alt.exclusions.map((e) => `${e.label} ${e.count}`).join(" · ")}`}
      </p>
      <p className="text-xs text-[var(--dim)]">
        무작위 플레이시보 (같은 거리, 목표 방향만 동전, {placebo.draws}회
        평균): 해결 {placebo.meanResolved.toFixed(1)}건, 목표 선행{" "}
        {placebo.meanTargetFirst.toFixed(1)} (기대 {placebo.meanExpected.toFixed(1)},
        초과 {signed(placebo.meanExcess)} ± {placebo.sdExcess.toFixed(1)}
        {placebo.excessPerResolved != null &&
          `, 건당 ${signed(placebo.excessPerResolved, 3)}`}
        )
        {placebo.shareDrawsAtOrBelowPrimary != null &&
          ` · 플레이시보 중 주 카운트보다 나쁘거나 같은 비율 ${Math.round(placebo.shareDrawsAtOrBelowPrimary * 100)}%`}
        {" "}— 플레이시보까지 음수면 파동이 아니라 기준선/도달 판정을
        의심해야 합니다.
      </p>
      <p className="text-xs text-[var(--dim)]">
        드리프트 포함 기준선: 기대 {dec.drift.expectedTargetFirst.toFixed(1)}건,
        초과 {signed(dec.drift.excess)}
        {dec.drift.zScore != null ? ` (z=${signed(dec.drift.zScore)})` : ""}
        {dec.drift.meanMuTowardTargetSigma != null &&
          ` · 목표 방향 평균 드리프트 ${signed(dec.drift.meanMuTowardTargetSigma, 2)}σ/봉`}
        {" "}— 무드리프트 초과 {signed(wf.excessTargetFirst)}와 비교하세요.
      </p>
      <p className="text-xs text-[var(--dim)]">
        다음 파동 방향 검정: 방향 판정 {dec.nextWave.evaluated}건 중 적중{" "}
        {dec.nextWave.correct} (드리프트 기준선 기대{" "}
        {dec.nextWave.expectedCorrect.toFixed(1)}, 초과 {signed(dec.nextWave.excess)}
        {dec.nextWave.zScore != null ? `, z=${signed(dec.nextWave.zScore)}` : ""})
        {dec.nextWave.excludedNoBias > 0 &&
          ` · 방향 판정 없음 ${dec.nextWave.excludedNoBias}건 제외`}
        {dec.nextWave.alternate.evaluated > 0 &&
          ` · 대안 방향은 ${dec.nextWave.alternate.evaluated}건 중 적중 ${dec.nextWave.alternate.correct} (기대 ${dec.nextWave.alternate.expectedCorrect.toFixed(1)}, 초과 ${signed(dec.nextWave.alternate.excess)})`}
      </p>
      {dec.scenario.evaluated > 0 && (
        <p className="text-xs text-[var(--dim)]">
          형태선·같은방향 상태 시나리오 검정: 본 검정에서 형태 확정선만
          있거나(5파·B파) 목표·무효화가 같은 방향이라(2·4·D·X파) 빠진
          상태 {dec.scenario.evaluated}건을, 목표와 반대쪽 시나리오선
          (형태 확정선 또는 현재 다리 시작점 돌파) 중 어느 쪽이 먼저
          닿는지로 따로 채점했습니다. 해결 {dec.scenario.resolved}건 중
          목표 선행 {dec.scenario.targetFirst} (기대{" "}
          {dec.scenario.expectedTargetFirst.toFixed(1)}, 초과{" "}
          {signed(dec.scenario.excess)}
          {dec.scenario.zScore != null
            ? `, z=${signed(dec.scenario.zScore)}`
            : ""}
          )
          {dec.scenario.rows
            .filter((r) => r.resolved > 0)
            .map(
              (r) =>
                ` · ${r.label} ${r.targetFirst}/${r.resolved} (기대 ${r.expectedTargetFirst.toFixed(1)}, 건당 ${signed((r.targetFirst - r.expectedTargetFirst) / r.resolved, 3)})`,
            )
            .join("")}
          {" "}— 형태선은 무효화선이 아니므로 본 검정 초과와 합산하지
          않습니다. 이 상태들의 신호 가중치가 검정을 받는 건 이 줄이
          처음입니다.
        </p>
      )}
      <p className="text-[11px] leading-4 text-[var(--dim)]">
        구간 경계와 판정 기준은 결과를 보기 전에 고정했습니다. 특정 구간만
        음수로 나와도 그 구간 조정은 새 종목 홀드아웃으로 다시 검증하기
        전에는 과적합이니, 이 표는 진단용으로만 보세요.
      </p>
    </div>
  );
}

/** One walk-forward result block (기준 카운트 or standalone). */
function WfResultView(props: {
  wf: WalkForwardResult;
  title: string;
  horizonLabel: string;
  /** Fixed repaint lookback the stability breakdown compares over. */
  stabilityLookback: string;
  extraRows?: WalkForwardResult["buckets"];
  note: string;
}) {
  const wf = props.wf;
  const rowLine = (rows: WalkForwardResult["buckets"]) =>
    rows
      .filter((g) => g.resolved > 0)
      .map(
        (g) =>
          `${g.label}: 목표 선행 ${g.targetFirst}/${g.resolved} (기대 ${g.expectedTargetFirst.toFixed(1)}, 초과 ${g.targetFirst - g.expectedTargetFirst >= 0 ? "+" : ""}${(g.targetFirst - g.expectedTargetFirst).toFixed(1)})`,
      )
      .join(" · ");
  return (
    <div className="num mt-2 space-y-1 text-[13px] leading-5">
      <p className="font-bold">{props.title}</p>
      <p>
        평가 가능 {wf.evaluated}건 (표본 {wf.sampled}개 시점) · 목표 선행{" "}
        {wf.targetFirst} · 무효화 선행 {wf.invalidationFirst} · 동시 도달{" "}
        {wf.ambiguous} · {props.horizonLabel} 내 미결 {wf.unresolved}
      </p>
      {wf.targetFirst + wf.invalidationFirst > 0 && (
        <p>
          해결된 {wf.targetFirst + wf.invalidationFirst}건 중 목표 선행{" "}
          {wf.targetFirst}건 — 신호가 없는 무작위 행보(목표·무효화 거리,
          검증 기간, 시점 이전 변동성만 반영)라면 기대되는 값은 약{" "}
          {wf.expectedTargetFirst.toFixed(1)}건 (초과{" "}
          {wf.excessTargetFirst >= 0 ? "+" : ""}
          {wf.excessTargetFirst.toFixed(1)}
          {wf.zScore != null &&
            `, z=${wf.zScore >= 0 ? "+" : ""}${wf.zScore.toFixed(1)}`}
          )입니다.
          {wf.zScore != null && Math.abs(wf.zScore) < 2
            ? " |z|가 2 미만이라 무신호 기준선과 구분되지 않습니다."
            : ""}
        </p>
      )}
      {wf.evaluated > 0 && (
        <p className="text-xs text-[var(--dim)]">
          기간 내 어느 선이든 도달: 실제{" "}
          {wf.targetFirst + wf.invalidationFirst + wf.ambiguous}건 vs
          변동성 기준선 기대 약 {wf.expectedResolved.toFixed(1)}건 — 차이가
          크면 기준선의 변동성 가정이 어긋난 것이니 초과값도 그만큼
          할인해서 보세요.
        </p>
      )}
      {wf.avgScoreTargetFirst != null && wf.avgScoreInvalidationFirst != null && (
        <p>
          평균 규칙 적합: 목표 선행 {wf.avgScoreTargetFirst.toFixed(0)}점 vs
          무효화 선행 {wf.avgScoreInvalidationFirst.toFixed(0)}점
        </p>
      )}
      {props.extraRows && rowLine(props.extraRows) && (
        <p className="text-xs text-[var(--dim)]">{rowLine(props.extraRows)}</p>
      )}
      <p className="text-xs text-[var(--dim)]">{rowLine(wf.buckets)}</p>
      {rowLine(wf.grades) && (
        <p className="text-xs text-[var(--dim)]">{rowLine(wf.grades)}</p>
      )}
      {rowLine(wf.subdivParts) && (
        <p className="text-xs text-[var(--dim)]">{rowLine(wf.subdivParts)}</p>
      )}
      {rowLine(wf.eras) && (
        <p className="text-xs text-[var(--dim)]">
          시대별: {rowLine(wf.eras)} — 한 시대에만 기대를 넘으면 현재
          우위로 읽지 마세요.
        </p>
      )}
      {rowLine(wf.voteParts) && (
        <p className="text-xs text-[var(--dim)]">
          신호 할인 상태별: {rowLine(wf.voteParts)} — 완료 카운트 60%·강한
          반대 대안 절반 할인(둘 다면 30%)이 실제 성적과 맞는지도 여기서
          확인하세요. 세분 등급 할인은 위 등급별 줄에서 따로 봅니다.
        </p>
      )}
      {rowLine(wf.stability) && (
        <p className="text-xs text-[var(--dim)]">
          구조 안정성: {rowLine(wf.stability)} — {props.stabilityLookback}{" "}
          전과 같은 구조(방향·시작점 동일)였던 카운트와, 그 사이 구조가
          바뀐 카운트(리페인트)의 성적입니다.
        </p>
      )}
      <DecompositionView wf={wf} />
      {wf.exclusions.length > 0 && (
        <p className="text-xs text-[var(--dim)]">
          평가 제외 {wf.sampled - wf.evaluated}건:{" "}
          {wf.exclusions.map((e) => `${e.label} ${e.count}`).join(" · ")}
        </p>
      )}
      <p className="text-[11px] leading-4 text-[var(--dim)]">{props.note}</p>
    </div>
  );
}

/**
 * Whole-proposal walk-forward: past verdicts replayed with default
 * indicator settings (pre-registered 2026-12-13, see
 * walkForwardSignal in analysis.ts). Shows whether 매수/매도 calls
 * actually preceded moves in their direction on THIS symbol, and
 * whether the wave/RR gates blocked good or bad trades.
 */
function SignalWfView(props: { signal: SignalWalkForwardResult }) {
  const s = props.signal;
  const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
  const meanAll = s.meanFwdAll ?? 0;
  const verdictLine = s.verdictRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const mean = r.sumFwd / r.n;
      const dir = r.label.includes("매수") ? 1 : r.label.includes("매도") ? -1 : 0;
      const base = `${r.label} ${r.n}건 · 이후 ${s.horizonBars}일 평균 ${pct(mean)}`;
      const hit =
        dir !== 0 ? ` · 방향 적중 ${Math.round((r.hits / r.n) * 100)}% · 전체 평균 대비 방향 초과 ${pct(dir * (mean - meanAll))}` : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved} (기대 ${r.barrierExpected.toFixed(1)})`
          : "";
      const rExp =
        r.rN > 0
          ? ` · R 기대값 ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return base + hit + barrier + rExp;
    })
    .join(" / ");
  const gateLine = s.gateRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const mean = r.sumFwd / r.n;
      if (r.label === "순수 관망") return `${r.label} ${r.n}건 · 평균 ${pct(mean)}`;
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved} (기대 ${r.barrierExpected.toFixed(1)})`
          : "";
      const rExp =
        r.rN > 0
          ? ` · R 기대값 ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(mean)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${barrier}${rExp}`;
    })
    .join(" / ");
  const scoreLine = s.scoreRows
    .filter((r) => r.n > 0)
    .map((r) => `${r.label} ${r.n}건 ${pct(r.sumFwd / r.n)}`)
    .join(" · ");
  const confirmLine = s.confirmRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const planLine = s.planRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  const sourceLine = s.sourceRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  const rrLine = s.rrRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  const pairedLine = s.pairedRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const entryLine = s.entryRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const gradeLine = s.gradeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  const meanrevLine = s.meanrevRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  const exitLine = s.exitRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const partialLine = s.partialRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const timeLine = s.timeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const phaseLine = s.phaseRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  const gateSplitLine = s.gateSplitRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const agreeLine = s.agreeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const trendLine = s.trendRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const marginLine = s.marginRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const stopDistLine = s.stopDistRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const targetDistLine = s.targetDistRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const chaseLine = s.chaseRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const volLine = s.volRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const volSurgeLine = s.volSurgeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const pivotAgeLine = s.pivotAgeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const altLine = s.altRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const trailingLine = s.trailingRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const fixedTargetLine = s.fixedTargetRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const stopWidthLine = s.stopWidthRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      const barrier =
        r.barrierResolved > 0
          ? ` · 목표 선행 ${r.barrierTargetFirst}/${r.barrierResolved}`
          : "";
      return `${r.label} ${r.n}건${barrier}${rExp}`;
    })
    .join(" / ");
  const stretchLine = s.stretchRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const climaxLine = s.climaxRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const streakLine = s.streakRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const closeLine = s.closeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const gapLine = s.gapRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const maDistLine = s.maDistRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const maSlopeLine = s.maSlopeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const rsiLine = s.rsiRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const vwapDistLine = s.vwapDistRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const macdLine = s.macdRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const vwmaSlopeLine = s.vwmaSlopeRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const maCrossLine = s.maCrossRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const breakoutLine = s.breakoutRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const zLine = s.zRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const vwmaSideLine = s.vwmaSideRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const invLine = s.invRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const volFactorLine = s.volFactorRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const ma200Line = s.ma200Rows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const stochLine = s.stochRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const adxLine = s.adxRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const bbLine = s.bbRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const cciLine = s.cciRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const sarLine = s.sarRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const ichiLine = s.ichiRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const dmiLine = s.dmiRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const mfiLine = s.mfiRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const aroonLine = s.aroonRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const cmfLine = s.cmfRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const forceLine = s.forceRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const tsiLine = s.tsiRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const chaikinLine = s.chaikinRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const aoLine = s.aoRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const vortexLine = s.vortexRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const obvLine = s.obvRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const trixLine = s.trixRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const uoLine = s.uoRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const kstLine = s.kstRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const cmoLine = s.cmoRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const rviLine = s.rviRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const demLine = s.demRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const elderLine = s.elderRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const stcLine = s.stcRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const dpoLine = s.dpoRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const supertrendLine = s.supertrendRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const smiLine = s.smiRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const emvLine = s.emvRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const klingerLine = s.klingerRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const fisherLine = s.fisherRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const wavetrendLine = s.wavetrendRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)} (${r.rN}건)`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)} · 적중 ${Math.round((r.hits / r.n) * 100)}%${rExp}`;
    })
    .join(" / ");
  const rp = s.repaint;
  const rpCounted =
    rp.same + rp.advanced + rp.originChanged + rp.directionFlipped;
  const repaintLine =
    rpCounted > 0
      ? `전이 ${rp.transitions}건 중 양쪽 시점 카운트 존재 ${rpCounted}건 — 동일 ${rp.same} · 라벨 전진 ${rp.advanced} · 기점 교체 ${rp.originChanged} · 방향 반전 ${rp.directionFlipped} · 바이어스 반전 ${rp.biasFlips} · 소실 ${rp.vanished} · 신규 ${rp.appeared}` +
        (rp.groups.some((g) => g.n > 0)
          ? ` / 원인별 교체율: ${rp.groups
              .filter((g) => g.n > 0)
              .map(
                (g) =>
                  `${g.label} ${Math.round((g.repaint / g.n) * 100)}% (${g.repaint}/${g.n})`,
              )
              .join(" · ")}`
          : "")
      : "";
  const ac = s.altConfidence;
  const altConfLine =
    ac.base > 0
      ? `방향 주장 ${ac.base}건 — 현행(A) 적중 ${Math.round((ac.baseHits / ac.base) * 100)}% · 리페인트 ${Math.round((ac.baseRepaint / ac.base) * 100)}% · 바이어스 방향 4주 평균 ${pct(ac.baseSignedSum / ac.base)}` +
        (ac.claimed > 0
          ? ` / 근접 반대 대안 보류(B) 주장 ${ac.claimed}건(커버리지 ${Math.round((ac.claimed / ac.base) * 100)}%) · 적중 ${Math.round((ac.claimedHits / ac.claimed) * 100)}% · 리페인트 ${Math.round((ac.claimedRepaint / ac.claimed) * 100)}% · 보류 0으로 센 주장당 평균 ${pct(ac.claimedSignedSum / ac.base)}`
          : "") +
        (ac.near > 0
          ? ` / 근접 구간 ${ac.near}건 · 적중 ${Math.round((ac.nearHits / ac.near) * 100)}% · 리페인트 ${Math.round((ac.nearRepaint / ac.near) * 100)}% · 평균 ${pct(ac.nearSignedSum / ac.near)}`
          : "")
      : "";
  const nestedLine = s.nestedRows
    .filter((r) => r.n > 0)
    .map((r) => {
      const rExp =
        r.rN > 0
          ? ` · R ${(r.sumR / r.rN) >= 0 ? "+" : ""}${(r.sumR / r.rN).toFixed(2)}`
          : "";
      return `${r.label} ${r.n}건 · 원래 방향 평균 ${pct(r.sumFwd / r.n)}${rExp}`;
    })
    .join(" / ");
  return (
    <div className="num mt-2 space-y-1 text-[13px] leading-5">
      <p className="font-bold">
        매매 제안 전체 검증 (판정 재생 · 이후 {s.horizonBars}일)
      </p>
      <p>
        표본 {s.sampled}개 시점 중 평가 {s.evaluated}건 · 전체 평균 이후
        수익률 {pct(meanAll)} (무신호 기준선)
      </p>
      {verdictLine && <p className="text-xs text-[var(--dim)]">판정별: {verdictLine}</p>}
      {gateLine && (
        <p className="text-xs text-[var(--dim)]">
          게이트 대조: {gateLine} — 강등된 표본의 원래 방향 평균이 음수면
          게이트가 나쁜 진입을 막은 것이고, 양수면 좋은 진입까지 막은
          것입니다. R 기대값은 목표 선행 시 +손익비, 손절 선행 시 -1,
          기간 내 어느 쪽에도 닿지 않으면 기간 종료 가격 기준으로
          환산한 건당 기대 배수입니다.
        </p>
      )}
      {gateSplitLine && (
        <p className="text-xs text-[var(--dim)]">
          게이트 강등 사유별: {gateSplitLine} — 반대 강등은 파동
          가중치가 점수 방향과 정반대라 막힌 경우, 침묵 강등은
          가중치가 0이라(카운트 없음·미검증) 확인이 없어 막힌
          경우입니다. 침묵 쪽 R이 방향 제안만큼 나오면 확인 없음만으로
          막는 게 과하다는 뜻이라 게이트를 반대만 막도록 완화하는
          근거가 됩니다.
        </p>
      )}
      {confirmLine && (
        <p className="text-xs text-[var(--dim)]">
          파동 확인 강도별: {confirmLine} — 파동 가중치 절댓값 4 이하는
          약한 확인, 5 이상은 강한 확인입니다. 약한 확인이 강한 확인보다
          계속 못 미치면 게이트를 조이는 근거가 됩니다.
        </p>
      )}
      {planLine && (
        <p className="text-xs text-[var(--dim)]">
          목표·손절 장치별: {planLine} — 목표 승격은 가까운 목표의
          손익비가 낮을 때 먼 목표로 바꾸는 장치, 손절 캡은 너무 먼
          손절을 변동성 기준으로 당기는 장치입니다. 적용 표본의 R이
          미적용보다 계속 낮으면 장치를 제거하는 근거가 됩니다.
        </p>
      )}
      {sourceLine && (
        <p className="text-xs text-[var(--dim)]">
          목표·손절 출처별: {sourceLine} — 목표는 원칙적으로 파동
          목표와 스윙 저항/지지 중 가까운 쪽을 고르되 손익비가 너무
          낮으면 다음 목표로 승격할 수 있고, 손절은 무효화선
          우선으로 정해집니다.
          한쪽 출처의 R이 다른 쪽보다 계속 낮으면 선택 순서를 바꾸는
          근거가 됩니다.
        </p>
      )}
      {rrLine && (
        <p className="text-xs text-[var(--dim)]">
          손익비 구간별: {rrLine} — 손익비가 낮은 구간도 R이 양수면
          가까운 목표가 먼저 닿는 것으로 보상받는다는 뜻입니다.
        </p>
      )}
      {pairedLine && (
        <p className="text-xs text-[var(--dim)]">
          출처 쌍대 비교: {pairedLine} — 두 후보가 모두 있던 표본에서
          같은 미래에 두 계획을 모두 채점한 것입니다. 선택되지 않은
          쪽까지 재므로 출처 우열을 같은 조건에서 비교할 수 있습니다.
          캡 후 행은 실제 제안처럼 먼 손절을 변동성 기준으로 당긴 뒤의
          비교입니다.
        </p>
      )}
      {entryLine && (
        <p className="text-xs text-[var(--dim)]">
          진입 쌍대 비교: {entryLine} — 눌림 진입은 목표보다 먼저
          눌림목에 닿아야 체결되고, 목표가 먼저 닿으면 놓친 거래로
          R 0으로 셉니다. 기다리는 쪽이 공짜로 보이지 않게 한
          비교입니다.
        </p>
      )}
      {meanrevLine && (
        <p className="text-xs text-[var(--dim)]">
          평균회귀 반대 강도별 제안: {meanrevLine} — 과열·과매도와
          RSI가 제안 방향에 강하게 반대할 때(반대 강함) 성적이
          계속 못 미치면, 추세 신호만으로 낸 제안에 경고를 붙이는
          근거가 됩니다.
        </p>
      )}
      {exitLine && (
        <p className="text-xs text-[var(--dim)]">
          청산 쌍대 비교: {exitLine} — 본전 손절은 유리한 방향으로
          손절 거리만큼(1R) 움직이면 손절을 진입가로 옮기는
          계획입니다. 같은 표본·같은 미래에서 고정 손절과
          비교하므로, 본전 쪽 R이 계속 높으면 손실을 0으로
          바꾸는 대가로 포기하는 목표 도달보다 얻는 게 많다는
          뜻입니다. 목표 절반 행은 관찰용이며, 순서가 모호한
          표본을 따로 제외해 건수가 다른 행과 다를 수 있습니다.
        </p>
      )}
      {partialLine && (
        <p className="text-xs text-[var(--dim)]">
          분할 청산 쌍대 비교: {partialLine} — 1차 목표에서 전량
          청산하는 계획과, 절반만 청산하고 나머지를 손절을 본전으로
          옮긴 채 2차 목표까지 들고 가는 계획을 같은 표본·같은
          미래에서 비교한 것입니다. 분할 쪽 R이 계속 높으면 2차
          목표까지 들고 가는 대가가 본전 청산으로 포기하는 몫보다
          크다는 뜻입니다. 손절 유지 행은 관찰용입니다.
        </p>
      )}
      {timeLine && (
        <p className="text-xs text-[var(--dim)]">
          시간 청산 쌍대 비교: {timeLine} — 20봉 안에 목표·손절에
          닿지 않으면 그때 종가로 접는 계획과 60봉까지 들고 가는
          계획을 같은 표본·같은 미래에서 비교한 것입니다. 시간
          청산 쪽 R이 계속 높으면 근거가 식은 제안을 접는 편이
          낫다는 뜻이고, 보유 쪽이 높으면 늦게 닿는 목표가 그
          기다림을 보상한다는 뜻입니다. 40봉 행은 관찰용입니다.
        </p>
      )}
      {trailingLine && (
        <p className="text-xs text-[var(--dim)]">
          트레일링 손절 쌍대 비교: {trailingLine} — 손절을 고정하는
          계획과, 유리한 방향 극값에서 초기 손절 거리(1R)만큼 뒤로
          손절을 따라 옮기는 계획을 같은 표본·같은 미래에서 비교한
          것입니다. 트레일링 쪽 R이 계속 높으면 중간 이익을 잠그는
          몫이 정상 눌림에 먼저 털려 포기하는 목표보다 크다는
          뜻입니다. 2R 행은 관찰용입니다.
        </p>
      )}
      {fixedTargetLine && (
        <p className="text-xs text-[var(--dim)]">
          고정 배수 목표 쌍대 비교: {fixedTargetLine} — 스윙·파동
          레벨로 잡은 선택 목표와, 손절 거리의 1.5배 지점에 목표를
          고정하는 계획을 같은 표본·같은 미래에서 비교한 것입니다.
          고정 배수 쪽 R이 계속 높으면 가까운 레벨 목표가 먼저
          닿는 보상보다 배수를 키우는 몫이 크다는 뜻입니다. 2R 행은
          관찰용입니다.
        </p>
      )}
      {stopWidthLine && (
        <p className="text-xs text-[var(--dim)]">
          손절 폭 쌍대 비교: {stopWidthLine} — 현행 손절 폭과
          1.5배 넓힌 폭을 같은 표본·같은 미래에서 비교한 것입니다.
          R은 각 계획의 자기 손절 거리로 나눈 값이라(위험 기준
          포지션 크기 전제), 넓은 쪽 R이 계속 높으면 노이즈에
          털리지 않는 몫이 목표 도달 배수가 줄어드는 대가보다
          크다는 뜻입니다. 0.75배 행은 관찰용입니다.
        </p>
      )}
      {phaseLine && (
        <p className="text-xs text-[var(--dim)]">
          파동 국면별 제안: {phaseLine} — 말단·조정 시작(5·A·B·W·X·Y파)
          국면의 제안은 추진과 반대 방향을 노리는 역추세 제안입니다.
          그 행의 R이 추세 동행 국면보다 계속 낮으면 말단 국면
          제안에 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {agreeLine && (
        <p className="text-xs text-[var(--dim)]">
          신호 그룹 일치 수별 제안: {agreeLine} — 추세·평균회귀·파동·
          거래량 네 그룹 중 몇 개가 제안 방향과 같은 쪽인지로 나눈
          것입니다. 일치 1개 이하는 사실상 파동 혼자 낸 제안이라,
          그 행의 R이 계속 낮으면 근거 쏠림 경고를 붙이는 근거가
          됩니다.
        </p>
      )}
      {trendLine && (
        <p className="text-xs text-[var(--dim)]">
          추세 반대 강도별 제안: {trendLine} — 추세 신호(VWMA 위치·
          기울기, 앵커 VWAP, MACD, 이동평균 배열)가 제안 방향과
          강하게 반대인 경우는 파동·평균회귀가 추세를 거슬러 낸
          역추세 제안입니다. 그 행의 R이 계속 낮으면 역추세 경고를
          붙이는 근거가 됩니다.
        </p>
      )}
      {marginLine && (
        <p className="text-xs text-[var(--dim)]">
          점수 문턱 여유별 제안: {marginLine} — 판정 문턱(±18)을
          간신히 넘은 제안과 여유 있게 넘은 제안의 성적입니다.
          18~24 구간의 R이 계속 낮으면 문턱 근처 제안에 경고를
          붙이는 근거가 됩니다.
        </p>
      )}
      {stopDistLine && (
        <p className="text-xs text-[var(--dim)]">
          손절 거리별 제안: {stopDistLine} — 손절선이 하루 변동폭
          (ATR)보다 좁으면 방향이 맞아도 노이즈에 먼저 털릴 수
          있습니다. 1×ATR 미만 구간의 R이 계속 낮으면 좁은 손절
          경고를 붙이는 근거가 됩니다. 캡이 걸린 손절은 정확히
          2×ATR라 마지막 구간에 들어갑니다.
        </p>
      )}
      {targetDistLine && (
        <p className="text-xs text-[var(--dim)]">
          목표 거리별 제안: {targetDistLine} — 목표가 하루 변동폭
          (ATR)의 4배 이상 떨어져 있으면 기간 안에 닿지 못하고
          시간 청산으로 끝나기 쉽습니다. 4×ATR 이상 구간의 R이
          계속 낮으면 먼 목표 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {chaseLine && (
        <p className="text-xs text-[var(--dim)]">
          가격 위치별 제안: {chaseLine} — 최근 250일 고저 범위에서
          현재가가 제안 방향 쪽 끝(매수는 고점권, 매도는 저점권)에
          붙어 있으면 이미 움직인 만큼을 추격하는 제안입니다.
          추격 구간의 R이 계속 낮으면 추격 경고를 붙이는 근거가
          됩니다.
        </p>
      )}
      {volLine && (
        <p className="text-xs text-[var(--dim)]">
          변동성 국면별 제안: {volLine} — 최근 20일 진폭 중앙값이
          최근 250일 중앙값(손절 캡 기준 ATR)의 1.2배 이상이면
          고변동·준고변동 국면이라, 캡이 걸린 손절조차 현재 하루 변동폭에
          비해 좁아 노이즈에 먼저 털릴 수 있습니다. 고변동·준고변동
          구간의 R이 계속 낮으면 고변동 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {volSurgeLine && (
        <p className="text-xs text-[var(--dim)]">
          거래량 국면별 제안: {volSurgeLine} — 최근 5일 평균
          거래량이 그 이전 55일 평균의 1.2배 이상이면 거래량이
          몰린 국면이라 클라이맥스·군중 쏠림으로 제안이 움직임
          뒤늦게 나온 것일 수 있습니다. 급증·준급증 구간의 R이
          계속 낮으면 거래량 급증 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {pivotAgeLine && (
        <p className="text-xs text-[var(--dim)]">
          피벗 경과 기간별 제안: {pivotAgeLine} — 기준 카운트의
          마지막 확정 피벗이 오래전이면 진행 중인 다리가 이미 길게
          연장됐거나 카운트 차수가 어긋났을 수 있어, 같은 파동
          라벨이라도 제안이 뒤늦게 나온 것일 수 있습니다. 5주
          이상 구간의 R이 계속 낮으면 오래된 카운트 경고를 붙이는
          근거가 됩니다.
        </p>
      )}
      {altLine && (
        <p className="text-xs text-[var(--dim)]">
          반대 대안 근접도별 제안: {altLine} — 제안 방향과 반대
          방향인 대안 카운트의 순위값이 선택 카운트와 6점 이내로
          근접하면 어느 해석이 맞는지는 다음 피벗 확정으로 갈릴
          수 있습니다. 근접 구간의 R이 계속 낮으면 근접 대안
          경고를 제안 요약에 붙이는 근거가 됩니다.
        </p>
      )}
      {stretchLine && (
        <p className="text-xs text-[var(--dim)]">
          단기 연장도별 제안: {stretchLine} — 최근 5일 동안 가격이
          제안 방향으로 하루 변동폭(ATR)의 2배 이상 이미 달렸으면
          연장 구간이라, 추세·파동 확인이 늦게 붙어 제안이 움직임
          뒤늦게 나온 것일 수 있습니다. 연장 구간의 R이 계속
          낮으면 단기 연장 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {climaxLine && (
        <p className="text-xs text-[var(--dim)]">
          마지막 봉 진폭별 제안: {climaxLine} — 제안이 찍힌 마지막
          봉이 하루 변동폭(ATR)의 2배 이상 움직인 클라이맥스 봉이면
          그 봉을 추격하는 진입이거나 손절선이 그 봉의 노이즈 범위
          안에 들어와 방향이 맞아도 먼저 털릴 수 있습니다.
          클라이맥스 구간의 R이 계속 낮으면 클라이맥스 봉 경고를
          붙이는 근거가 됩니다.
        </p>
      )}
      {streakLine && (
        <p className="text-xs text-[var(--dim)]">
          연속 방향 봉별 제안: {streakLine} — 제안 방향으로 종가가
          4일 이상 연속 움직인 뒤의 제안은 이동 크기가 작아도 단기
          과열·소진 구간일 수 있습니다. 연속 4봉 이상 구간의 R이
          계속 낮으면 연속 이동 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {closeLine && (
        <p className="text-xs text-[var(--dim)]">
          마지막 봉 종가 위치별 제안: {closeLine} — 매수 제안인데
          종가가 그날 범위의 아래쪽 1/3에 마감했거나 매도 제안인데
          위쪽 1/3에 마감한 거부 마감은 장중 제안 방향 움직임이
          마감 전에 거부된 그림이라 출발점이 약할 수 있습니다.
          거부 구간의 R이 계속 낮으면 종가 거부 경고를 붙이는
          근거가 됩니다.
        </p>
      )}
      {gapLine && (
        <p className="text-xs text-[var(--dim)]">
          마지막 봉 갭별 제안: {gapLine} — 제안 방향으로 하루
          변동폭(ATR)의 절반 이상 점프해 시작한 봉 직후의 제안은
          이미 벌어진 가격을 추격하는 진입이라 남은 여지가 줄었을
          수 있습니다. 방향 갭 구간의 R이 계속 낮으면 갭 추격
          경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {maDistLine && (
        <p className="text-xs text-[var(--dim)]">
          20일선 이격도별 제안: {maDistLine} — 종가가 20일
          이동평균에서 하루 변동폭(ATR)의 1.5배 이상 제안 방향으로
          벌어진 이격 큼 구간은 평균으로 되돌리는 눌림이 목표보다
          먼저 올 자리에서 추격하는 진입일 수 있습니다. 이격 큼
          구간의 R이 계속 낮으면 20일선 이격 경고를 붙이는 근거가
          됩니다.
        </p>
      )}
      {maSlopeLine && (
        <p className="text-xs text-[var(--dim)]">
          20일선 기울기별 제안: {maSlopeLine} — 20일 이동평균
          자체가 제안 반대 방향으로 기울어진 역기울기 구간은
          단기 추세의 바닥 확인 없이 역추세로 들어가는 진입일
          수 있습니다. 역기울기 구간의 R이 계속 낮으면 20일선
          역기울기 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {rsiLine && (
        <p className="text-xs text-[var(--dim)]">
          RSI 과열 구간별 제안: {rsiLine} — RSI 요인이 과매수에
          이미 감점을 주지만, 그 감점을 뚫고 나온 과열 구간
          제안(매수인데 RSI 70 이상, 매도인데 RSI 30 이하)이
          실제로 더 나쁜지 보는 행입니다. 과열 구간의 R이 계속
          낮으면 RSI 과열 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {vwapDistLine && (
        <p className="text-xs text-[var(--dim)]">
          앵커 VWAP 이격도별 제안: {vwapDistLine} — 종가가 파동
          기점 이후 평균 매수가(앵커 VWAP)에서 하루 변동폭(ATR)의
          2배 이상 제안 방향으로 벌어진 이격 큼 구간은 기점부터의
          이동이 이미 크게 진행된 자리에서 추격하는 진입일 수
          있습니다. 이격 큼 구간의 R이 계속 낮으면 앵커 VWAP
          이격 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {macdLine && (
        <p className="text-xs text-[var(--dim)]">
          MACD 히스토그램 반대 구간별 제안: {macdLine} — MACD
          요인이 반대 부호에 이미 감점을 주지만, 그 감점을 뚫고
          나온 반대 구간 제안(매수인데 히스토그램 음수, 매도인데
          양수)이 실제로 더 나쁜지 보는 행입니다. 반대 구간의 R이
          계속 낮으면 MACD 반대 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {vwmaSlopeLine && (
        <p className="text-xs text-[var(--dim)]">
          VWMA100 기울기 반대 구간별 제안: {vwmaSlopeLine} —
          VWMA100 기울기 요인이 반대 기울기에 이미 감점을 주지만,
          그 감점을 뚫고 나온 반대 구간 제안(매수인데 VWMA100이
          하락 기울기, 매도인데 상승 기울기)이 실제로 더 나쁜지
          보는 행입니다. 반대 구간의 R이 계속 낮으면 VWMA100
          역기울기 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {maCrossLine && (
        <p className="text-xs text-[var(--dim)]">
          이동평균 배열 반대 구간별 제안: {maCrossLine} — 이동평균
          배열 요인이 반대 배열에 이미 감점을 주지만, 그 감점을
          뚫고 나온 반대 구간 제안(매수인데 20일선이 60일선 아래,
          매도인데 위)이 실제로 더 나쁜지 보는 행입니다. 반대
          구간의 R이 계속 낮으면 이동평균 역배열 경고를 붙이는
          근거가 됩니다.
        </p>
      )}
      {breakoutLine && (
        <p className="text-xs text-[var(--dim)]">
          20일 경계 돌파 구간별 제안: {breakoutLine} — 종가가 직전
          20봉 고점(매수) 또는 저점(매도)을 이미 넘은 돌파 구간은
          추세 확인일 수도 있지만, 경계를 넘은 뒤에야 제안이 나와
          되돌림이 먼저 오는 늦은 진입일 수도 있습니다. 돌파 구간의
          R이 계속 낮으면 돌파 추격 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {zLine && (
        <p className="text-xs text-[var(--dim)]">
          VWMA100 과열 구간별 제안: {zLine} — 과열 단계 요인이
          방향 z 1 이상에 이미 감점을 주지만, 그 감점을 뚫고 나온
          과열 구간 제안(매수인데 과매수 구름, 매도인데 과매도
          구름)이 실제로 더 나쁜지 보는 행입니다. 과열 구간의 R이
          계속 낮으면 VWMA100 과열 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {vwmaSideLine && (
        <p className="text-xs text-[var(--dim)]">
          VWMA100 위치 반대 구간별 제안: {vwmaSideLine} — VWMA100
          위치 요인이 반대편에 이미 감점을 주지만, 그 감점을 뚫고
          나온 반대 구간 제안(매수인데 VWMA100 아래, 매도인데
          위)이 실제로 더 나쁜지 보는 행입니다. 반대 구간의 R이
          계속 낮으면 VWMA100 위치 반대 경고를 붙이는 근거가
          됩니다.
        </p>
      )}
      {invLine && (
        <p className="text-xs text-[var(--dim)]">
          무효화선·형태 확정선 근접/이탈 요인 구간별 제안: {invLine} —
          선에 근접하거나 선을 이탈하면 그 방향으로 투표하는 요인이
          있는데, 그 요인이 제안 반대 방향으로 투표하는데도 나온 반대
          요인 구간 제안이 실제로 더 나쁜지 보는 행입니다. 반대 요인
          구간의 R이 계속 낮으면 반대 요인 경고를 붙이는 근거가
          됩니다.
        </p>
      )}
      {volFactorLine && (
        <p className="text-xs text-[var(--dim)]">
          거래량 요인 구간별 제안: {volFactorLine} — 마지막 봉 거래량이
          직전 20봉 평균의 1.8배를 넘으면 그 봉의 방향으로 투표하는
          요인이 있는데, 급증 봉이 제안 반대 방향인데도 나온 반대 요인
          구간 제안(매수인데 급증 음봉, 매도인데 급증 양봉)이 실제로 더
          나쁜지 보는 행입니다. 반대 요인 구간의 R이 계속 낮으면 거래량
          반대 요인 경고를 붙이는 근거가 됩니다.
        </p>
      )}
      {ma200Line && (
        <p className="text-xs text-[var(--dim)]">
          200일선 위치 반대 구간별 제안: {ma200Line} — 200일선은
          투표 요인이 아니라서 장기 추세 반대편에서 나온 제안(매수인데
          200일선 아래, 매도인데 위)이 감점 없이 나올 수 있습니다.
          반대 구간의 R이 계속 낮으면 200일선 반대 경고를 붙이는
          근거가 됩니다.
        </p>
      )}
      {stochLine && (
        <p className="text-xs text-[var(--dim)]">
          스토캐스틱 과열 구간별 제안: {stochLine} — 스토캐스틱은
          투표 요인이 아니라서 과열 구간 제안(매수인데 %K 80 이상,
          매도인데 %K 20 이하)이 감점 없이 나올 수 있습니다. 다만
          확대 종목군 검증에서 과열 구간의 R 격차가 기준에 못 미쳐
          스토캐스틱 과열 경고는 붙이지 않았습니다.
        </p>
      )}
      {adxLine && (
        <p className="text-xs text-[var(--dim)]">
          ADX 추세 강도 구간별 제안: {adxLine} — 추세 요인은 방향만
          투표하고 강도는 보지 않으며 ADX 자체는 투표 요인이 아니라서,
          ADX 20 미만의 횡보 국면에서도 방향 제안이 감점 없이 나올 수
          있습니다. 다만 확대 종목군 검증에서 약한 추세 구간이 오히려
          나쁘지 않아 ADX 약한 추세 경고는 붙이지 않았습니다.
        </p>
      )}
      {bbLine && (
        <p className="text-xs text-[var(--dim)]">
          볼린저 %B 과열 구간별 제안: {bbLine} — 볼린저밴드는 투표
          요인이 아니라서 밴드 밖 마감 구간 제안(매수인데 상단 밴드
          위, 매도인데 하단 밴드 아래)이 감점 없이 나올 수 있습니다.
          다만 확대 종목군 검증에서 밴드 밖 제안 자체가 방향 제안
          169건 중 4건뿐이라 볼린저 밴드 밖 과열 경고는 붙이지
          않았습니다.
        </p>
      )}
      {cciLine && (
        <p className="text-xs text-[var(--dim)]">
          CCI 과열 구간별 제안: {cciLine} — CCI는 투표 요인이
          아니라서 과열 구간 제안(매수인데 CCI 100 이상, 매도인데
          CCI -100 이하)이 감점 없이 나올 수 있습니다. 다만 확대
          종목군 검증에서 과열 구간의 R 격차가 기준에 못 미쳐 CCI
          과열 경고는 붙이지 않았습니다.
        </p>
      )}
      {sarLine && (
        <p className="text-xs text-[var(--dim)]">
          파라볼릭 SAR 반대 구간별 제안: {sarLine} — SAR은 투표
          요인이 아니라서 반대 구간 제안(매수인데 SAR이 종가 위,
          매도인데 SAR이 종가 아래)이 감점 없이 나올 수
          있습니다. 다만 확대 종목군 검증에서 반대 구간의 R이
          동행 구간보다 오히려 좋아 SAR 반대 경고는 붙이지
          않았습니다.
        </p>
      )}
      {ichiLine && (
        <p className="text-xs text-[var(--dim)]">
          일목 구름대 위치 구간별 제안: {ichiLine} — 구름대는 투표
          요인이 아니라서 반대편 제안(매수인데 구름 아래, 매도인데
          구름 위)이 감점 없이 나올 수 있습니다. 다만 확대 종목군
          검증에서 반대편 제안 자체가 방향 제안 189건 중 14건뿐이고
          R도 동행편보다 오히려 좋아 일목 구름대 반대 경고는 붙이지
          않았습니다.
        </p>
      )}
      {dmiLine && (
        <p className="text-xs text-[var(--dim)]">
          DMI 방향 반대 구간별 제안: {dmiLine} — +DI/-DI 배열은 투표
          요인이 아니라서 반대 배열 제안(매수인데 -DI가 위, 매도인데
          +DI가 위)이 감점 없이 나올 수 있습니다. 다만 확대 종목군
          검증에서 반대 구간의 R이 동행 구간보다 오히려 좋아 DMI
          방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {mfiLine && (
        <p className="text-xs text-[var(--dim)]">
          MFI 과열 구간별 제안: {mfiLine} — MFI는 거래량을 가중한
          과열 게이지로 투표 요인이 아니라서 과열 구간 제안(매수인데
          MFI 80 이상, 매도인데 MFI 20 이하)이 감점 없이 나올 수
          있습니다. 다만 확대 종목군 검증에서 과열 구간 제안 자체가
          방향 제안 143건 중 4건뿐이라 MFI 과열 경고는 붙이지
          않았습니다.
        </p>
      )}
      {aroonLine && (
        <p className="text-xs text-[var(--dim)]">
          아룬 방향 반대 구간별 제안: {aroonLine} — 아룬 배열은 투표
          요인이 아니라서 반대 배열 제안(매수인데 Aroon Down이 위,
          매도인데 Aroon Up이 위)이 감점 없이 나올 수 있습니다. 다만
          확대 종목군 검증에서 반대 구간의 R이 동행 구간보다 오히려
          좋아 아룬 방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {cmfLine && (
        <p className="text-xs text-[var(--dim)]">
          CMF 방향 반대 구간별 제안: {cmfLine} — CMF(종가 위치×거래량
          자금 흐름) 부호는 투표 요인이 아니라서 반대 부호
          제안(매수인데 CMF 음수, 매도인데 CMF 양수)이 감점 없이
          나올 수 있습니다. 다만 확대 종목군 검증에서 반대 구간과
          동행 구간의 R 격차가 기준에 못 미쳐 CMF 방향 반대 경고는
          붙이지 않았습니다.
        </p>
      )}
      {forceLine && (
        <p className="text-xs text-[var(--dim)]">
          포스 인덱스 방향 반대 구간별 제안: {forceLine} — 포스
          인덱스(종가 변화×거래량 흐름) 부호는 투표 요인이 아니라서
          반대 부호 제안(매수인데 포스 인덱스 음수, 매도인데 양수)이
          감점 없이 나올 수 있습니다. 다만 확대 종목군 검증에서 반대
          구간의 R이 동행 구간보다 오히려 좋아 포스 인덱스 방향 반대
          경고는 붙이지 않았습니다.
        </p>
      )}
      {tsiLine && (
        <p className="text-xs text-[var(--dim)]">
          TSI 방향 반대 구간별 제안: {tsiLine} — TSI(이중 평활
          모멘텀) 부호는 투표 요인이 아니라서 반대 부호
          제안(매수인데 TSI 음수, 매도인데 양수)이 감점 없이 나올 수
          있습니다. 확대 종목군 두 곳(BZ+CA·CB+CC) 검증에서 반대
          구간의 R이 동행 구간보다 각각 약 0.21·0.22 낮아, 반대
          부호 제안 요약에 TSI 방향 반대 경고를 붙였습니다(점수·판정
          변경 없음).
        </p>
      )}
      {chaikinLine && (
        <p className="text-xs text-[var(--dim)]">
          차이킨 오실레이터 방향 반대 구간별 제안: {chaikinLine} —
          차이킨 오실레이터(A/D선 EMA 차이, 자금 흐름 모멘텀) 부호는
          투표 요인이 아니라서 반대 부호 제안(매수인데 음수, 매도인데
          양수)이 감점 없이 나올 수 있습니다. 다만 확대 종목군
          검증에서 반대 구간의 R이 동행 구간보다 오히려 좋아 차이킨
          오실레이터 방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {aoLine && (
        <p className="text-xs text-[var(--dim)]">
          어썸 오실레이터 방향 반대 구간별 제안: {aoLine} — 어썸
          오실레이터(중간값 5봉·34봉 단순평균 차이, 중간값 모멘텀)
          부호는 투표 요인이 아니라서 반대 부호 제안(매수인데 음수,
          매도인데 양수)이 감점 없이 나올 수 있습니다. 다만 확대
          종목군 검증에서 반대 구간의 R이 동행 구간보다 오히려 좋아
          어썸 오실레이터 방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {vortexLine && (
        <p className="text-xs text-[var(--dim)]">
          볼텍스 방향 반대 구간별 제안: {vortexLine} — 볼텍스
          지표(VI+·VI- 배열, 봉 간 극값 거리) 배열은 투표
          요인이 아니라서 반대 배열 제안(매수인데 VI-가 위,
          매도인데 VI+가 위)이 감점 없이 나올 수 있습니다.
          다만 확대 종목군 검증에서 반대 구간과 동행 구간의 R
          격차가 기준에 못 미쳐 볼텍스 방향 반대 경고는 붙이지
          않았습니다.
        </p>
      )}
      {obvLine && (
        <p className="text-xs text-[var(--dim)]">
          OBV 방향 반대 구간별 제안: {obvLine} — OBV(누적거래량)
          배열은 투표 요인이 아니라서 반대 배열 제안(매수인데
          OBV가 자기 20봉 평균 아래, 매도인데 위)이 감점 없이
          나올 수 있습니다. 다만 확대 종목군 검증에서 첫
          종목군의 R 격차가 복제 종목군에서 사라져 OBV 방향
          반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {trixLine && (
        <p className="text-xs text-[var(--dim)]">
          TRIX 방향 반대 구간별 제안: {trixLine} — TRIX(종가
          삼중 평활 모멘텀) 부호는 투표 요인이 아니라서 반대
          부호 제안(매수인데 TRIX 음수, 매도인데 양수)이 감점
          없이 나올 수 있습니다. 확대 종목군 두
          곳(CN+CO·CP+CQ) 검증에서 반대 구간의 R이 동행
          구간보다 각각 약 0.76·0.30 낮아, 반대 부호 제안
          요약에 TRIX 방향 반대 경고를 붙였습니다(점수·판정
          변경 없음).
        </p>
      )}
      {uoLine && (
        <p className="text-xs text-[var(--dim)]">
          얼티밋 오실레이터 방향 반대 구간별 제안: {uoLine} —
          얼티밋 오실레이터(7·14·28봉 매수압력 비중) 50선
          위치는 투표 요인이 아니라서 반대편 제안(매수인데
          50 아래, 매도인데 50 위)이 감점 없이 나올 수
          있습니다. 다만 확대 종목군 검증에서 반대 구간과
          동행 구간의 R 격차가 기준에 못 미쳐 얼티밋
          오실레이터 방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {kstLine && (
        <p className="text-xs text-[var(--dim)]">
          KST 방향 반대 구간별 제안: {kstLine} — KST(10·15·
          20·30봉 변화율 평활 가중합) 부호는 투표 요인이
          아니라서 반대 부호 제안(매수인데 KST 음수, 매도인데
          양수)이 감점 없이 나올 수 있습니다. 다만 확대
          종목군 검증에서 첫 종목군의 R 격차가 복제
          종목군에서 반대 방향으로 뒤집혀 KST 방향 반대
          경고는 붙이지 않았습니다.
        </p>
      )}
      {cmoLine && (
        <p className="text-xs text-[var(--dim)]">
          CMO 방향 반대 구간별 제안: {cmoLine} — CMO(최근
          14봉 종가 변화의 상승·하락 균형, 평활 없음) 부호는
          투표 요인이 아니라서 반대 부호 제안(매수인데 CMO
          음수, 매도인데 양수)이 감점 없이 나올 수 있습니다.
          다만 확대 종목군 검증에서 반대 구간의 R이 동행
          구간보다 오히려 좋아 CMO 방향 반대 경고는 붙이지
          않았습니다.
        </p>
      )}
      {rviLine && (
        <p className="text-xs text-[var(--dim)]">
          RVI 방향 반대 구간별 제안: {rviLine} — RVI(봉 몸통
          활력, 종가-시가를 고가-저가로 나눈 10봉 비율) 부호는
          투표 요인이 아니라서 반대 부호 제안(매수인데 RVI 음수,
          매도인데 양수)이 감점 없이 나올 수 있습니다. 확대
          종목군 두 곳(DB+DC·DD+DE) 검증에서 반대 구간의 R이
          동행 구간보다 각각 약 0.27·0.29 낮아, 반대 부호 제안
          요약에 RVI 방향 반대 경고를 붙였습니다(점수·판정
          변경 없음).
        </p>
      )}
      {demLine && (
        <p className="text-xs text-[var(--dim)]">
          DeMarker 방향 반대 구간별 제안: {demLine} —
          DeMarker(고가 확장과 저가 확장의 14봉 균형, 0.5선이
          중립)는 투표 요인이 아니라서 반대 구간 제안(매수인데
          0.5 아래, 매도인데 위)이 감점 없이 나올 수 있습니다.
          다만 확대 종목군 검증에서 반대 구간의 R이 동행
          구간보다 오히려 좋아 DeMarker 방향 반대 경고는
          붙이지 않았습니다.
        </p>
      )}
      {elderLine && (
        <p className="text-xs text-[var(--dim)]">
          Elder Ray 방향 반대 구간별 제안: {elderLine} — Elder
          Ray(불 파워 고가-EMA13와 베어 파워 저가-EMA13의
          합산) 부호는 투표 요인이 아니라서 반대 부호
          제안(매수인데 음수, 매도인데 양수)이 감점 없이 나올
          수 있습니다. 다만 확대 종목군 검증에서 반대 구간과
          동행 구간의 R 격차가 기준에 못 미쳐 Elder Ray 방향
          반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {stcLine && (
        <p className="text-xs text-[var(--dim)]">
          STC 방향 반대 구간별 제안: {stcLine} — Schaff Trend
          Cycle(MACD를 스토캐스틱으로 두 번 정규화한 추세
          사이클 위치, 50선이 중립)는 투표 요인이 아니라서
          반대 구간 제안(매수인데 50 아래, 매도인데 위)이
          감점 없이 나올 수 있습니다. 확대 종목군 첫
          검증에서는 반대 구간의 R이 동행 구간보다 약
          0.30 낮았지만, 복제 종목군에서는 격차가 약
          0.09로 기준에 못 미쳐 STC 방향 반대 경고는
          붙이지 않았습니다.
        </p>
      )}
      {dpoLine && (
        <p className="text-xs text-[var(--dim)]">
          DPO 방향 반대 구간별 제안: {dpoLine} — DPO(종가에서
          11봉 전 20봉 이동평균을 뺀 추세 제거 사이클 위치)
          부호는 투표 요인이 아니라서 반대 부호 제안(매수인데
          음수, 매도인데 양수)이 감점 없이 나올 수 있습니다.
          확대 종목군 두 곳(DN+DO·DP+DQ) 검증에서 반대 구간의
          R이 동행 구간보다 각각 약 0.16·0.23 낮아, 반대 부호
          제안 요약에 DPO 방향 반대 경고를 붙였습니다(점수·판정
          변경 없음).
        </p>
      )}
      {supertrendLine && (
        <p className="text-xs text-[var(--dim)]">
          슈퍼트렌드 방향 반대 구간별 제안: {supertrendLine} —
          슈퍼트렌드(ATR 변동성 밴드를 래칫으로 조인 추세선,
          종가가 선 위면 상승·아래면 하락 방향)는 투표 요인이
          아니라서 반대 방향 제안(매수인데 선 아래, 매도인데
          위)이 감점 없이 나올 수 있습니다. 확대 종목군
          검증에서는 반대 구간의 R이 동행 구간보다 오히려 약
          0.06 높아 가설과 반대 방향이라, 슈퍼트렌드 방향 반대
          경고는 붙이지 않았습니다.
        </p>
      )}
      {smiLine && (
        <p className="text-xs text-[var(--dim)]">
          SMI 방향 반대 구간별 제안: {smiLine} — SMI(최근 13봉
          범위 중간값 대비 종가 거리를 이중 평활한 범위 내 위치
          모멘텀) 부호는 투표 요인이 아니라서 반대 부호
          제안(매수인데 SMI 음수, 매도인데 양수)이 감점 없이
          나올 수 있습니다. 다만 확대 종목군 검증에서 반대
          구간과 동행 구간의 R 격차가 약 0.02로 기준에 못 미쳐
          SMI 방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {emvLine && (
        <p className="text-xs text-[var(--dim)]">
          EMV 방향 반대 구간별 제안: {emvLine} — EMV(봉 중간값
          이동 거리를 거래량/범위 비율로 나눈 단위 거래량당
          가격 이동 효율) 부호는 투표 요인이 아니라서 반대 부호
          제안(매수인데 EMV 음수, 매도인데 양수)이 감점 없이
          나올 수 있습니다. 다만 확대 종목군 검증에서는 반대
          구간의 R이 동행 구간보다 오히려 약 0.38 높아 가설과
          반대 방향이라, EMV 방향 반대 경고는 붙이지
          않았습니다.
        </p>
      )}
      {klingerLine && (
        <p className="text-xs text-[var(--dim)]">
          클링거 방향 반대 구간별 제안: {klingerLine} —
          클링거(전형가격 추세 부호에 거래량을 곱하고 누적
          범위 비율로 가중한 거래량 포스의 EMA34-EMA55 차이)
          부호는 투표 요인이 아니라서 반대 부호 제안(매수인데
          클링거 음수, 매도인데 양수)이 감점 없이 나올 수
          있습니다. 다만 확대 종목군 검증에서 반대 구간과
          동행 구간의 R 격차가 약 0.05로 기준에 못 미쳐
          클링거 방향 반대 경고는 붙이지 않았습니다.
        </p>
      )}
      {fisherLine && (
        <p className="text-xs text-[var(--dim)]">
          피셔 변환 방향 반대 구간별 제안: {fisherLine} — 피셔
          변환(봉 중간값이 최근 10봉 중간값 범위의 어디에
          있는지를 가우스 변환으로 벌려 읽는 값) 부호는 투표
          요인이 아니라서 반대 부호 제안(매수인데 피셔 음수,
          매도인데 양수)이 감점 없이 나올 수 있습니다. 다만
          확대 종목군 검증에서 반대 구간과 동행 구간의 R
          격차가 약 0.11로 기준에 못 미쳐 피셔 변환 방향 반대
          경고는 붙이지 않았습니다.
        </p>
      )}
      {wavetrendLine && (
        <p className="text-xs text-[var(--dim)]">
          웨이브트렌드 방향 반대 구간별 제안: {wavetrendLine} —
          웨이브트렌드(전형가격이 그 EMA10에서 벗어난 정도를
          평균 절대편차로 정규화해 EMA21로 평활한 값) 부호는
          투표 요인이 아니라서 반대 부호 제안(매수인데
          웨이브트렌드 음수, 매도인데 양수)이 감점 없이 나올
          수 있습니다. 다만 확대 종목군 검증에서 반대 구간과
          동행 구간의 R 격차가 약 0.26으로 복제 조건을
          넘었으나, 복제 종목군에서는 격차가 약 0.03으로
          기준에 못 미쳐 웨이브트렌드 방향 반대 경고는
          붙이지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          기준 카운트 안정성(리페인트): {repaintLine} — 과거 시점의
          기준 카운트와 4주봉 뒤 같은 방식으로 다시 센 카운트를
          비교한 것입니다. 기점·방향이 같고 라벨만 움직인 전진은
          정상 진행이고, 기점 교체·방향 반전이 리페인트입니다.
          원인별 교체율은 전이 직전 카운트의 상태(형성 중 피벗,
          대안과의 순위값 격차, 세분 등급, 상위 중첩)별로 나눈
          값입니다. 확대 종목군 검증(25종목·전이 628건)에서는
          4주봉 뒤 리페인트율이 57.8%였고, 형성 중 피벗보다
          확정 피벗 카운트가 오히려 더 자주 교체됐으며(67% 대
          55%), 대안과의 격차가 작을수록 교체율이 높았지만
          (격차 6 미만 64%) 지배적인 단일 원인은 없었습니다.
          이어서 4주 전 카운트와 같은 기점·구조 후보에 순위
          보너스 +6점을 주는 기존 카운트 유지(히스테리시스)
          방식을 새 종목군 쌍대 A/B(24종목·전이 582건)로
          검증했는데, 리페인트율은 55.0%에서 50.3%로 상대
          8.4%만 줄어 사전등록 기준(상대 20% 이상 감소)에
          못 미쳤고 방향 적중은 44.2%에서 44.9%, 바이어스
          방향 4주 수익률은 -2.65%에서 -2.93%라 보너스는
          적용하지 않았습니다.
        </p>
      )}
      {altConfLine && (
        <p className="text-xs text-[var(--dim)]">
          대안 카운트 판별(근접 반대 대안 신뢰도 하향 A/B):{" "}
          {altConfLine} — 반대 방향 대안 카운트의 규칙 적합이
          주 카운트와 6점 이내로 근접하면 어느 해석이 맞는지는
          다음 피벗 확정으로 갈릴 수 있어, 그 상태의 방향
          주장을 보류하는 가중(B)이 현행(A)보다 방향 적중과
          리페인트를 개선하는지 같은 컷오프에서 쌍대로 잰
          값입니다. 새 종목군 사전등록 검증(25종목·방향 주장
          531건)에서는 보류 쪽 적중이 49.9%로 현행 50.5%보다
          낮고 리페인트도 55.7%로 현행 55.6%보다 높아,
          사전등록 기준(적중 +3%p·리페인트 -3%p)에 못 미쳐
          신뢰도 하향 표시·가중은 적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          피보나치 비율 근접도(로그 상대 밴드 A/B): 현재
          근접도는 비율 크기와 무관하게 절대 오차 0.18을
          깎아 0.236 되돌림에서는 ±76% 상대 오차까지
          부분 점수를 주고 2.618 확장에서는 ±7%만
          허용합니다. 이를 레벨 대비 1.18배를 벗어나면
          0점인 로그 상대 밴드(B)로 바꾸는 안을 새
          종목군 사전등록 쌍대 A/B(22종목·전이 540건)로
          검증했는데, B 카운트는 컷오프의 41.9%에서
          현행과 달라졌지만 리페인트율은 56.1%에서
          55.6%로 상대 1.0%만 줄었고 방향 적중은 49.4%에서
          48.3%, 바이어스 방향 4주 수익률은 -0.07%에서
          +0.00%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 로그 상대 밴드는
          적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          채널링 5파 종점 허용폭(채널 폭 스케일 A/B):
          현재 판정은 채널선에서 5파 종점이 벗어난
          거리를 1파 길이의 0.18배와 비교해, 3파가
          연장된 구조에서는 허용폭이 좁아 체계적으로
          감점받고 1파 연장 구조에서는 넓어져 보너스를
          받습니다. 허용폭을 채널 폭(두 평행선 사이
          거리)의 0.18배로 바꾸는 안(B)을 새 종목군
          사전등록 쌍대 A/B(14종목·전이 354건)로
          검증했는데, B 카운트는 컷오프의 2.5%에서만
          현행과 달라졌고 리페인트율은 56.5%에서
          55.9%로 상대 1.0%만 줄었으며 방향 적중은
          50.5%에서 50.8%, 바이어스 방향 4주 수익률은
          -0.25%에서 -0.07%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          채널 폭 스케일은 적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 검증 이중 반영(순위 세분 항 제거 A/B): 세분
          증거는 규칙 적합 안의 다리별 세분 점수와 순위값의
          세분 항에 두 번 들어가 사실상 두 배 가중을
          받습니다. 순위값의 세분 항만 0으로 두는 안(B)을
          새 종목군 사전등록 쌍대 A/B(17종목·전이 377건)로
          검증했는데, B 카운트는 컷오프의 11.1%에서
          현행과 달라졌고 리페인트율은 58.4%에서 57.8%로
          상대 0.9%만 줄었으며 방향 적중은 46.4%에서
          44.9%, 바이어스 방향 4주 수익률은 -0.35%에서
          -1.27%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소, 수익률 -0.3%p 이내)에 못 미쳐
          이중 반영 제거는 적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          가이드라인 점수의 거래량·RSI 항(점수 제거 A/B):
          규칙 적합에는 교대·채널링 같은 엘리엇
          가이드라인과 함께 거래량(3파 최대·5파 감소)과
          RSI 다이버전스 점수가 섞여 있어, 거래량이 없는
          자산은 항 자체가 빠지고 지표가 흔들리면 카운트
          순위도 함께 흔들립니다. 두 항의 점수 기여만
          0으로 두는 안(B)을 새 종목군 사전등록 쌍대
          A/B(15종목·전이 383건)로 검증했는데, B 카운트는
          컷오프의 6.0%에서 현행과 달라졌지만 리페인트율은
          54.3%로 현행과 동일했고 방향 적중은 51.9%에서
          52.5%, 바이어스 방향 4주 수익률은 +0.12%에서
          -0.11%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 거래량·RSI 점수 제거는
          적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          교대 법칙 깊이 교대(항 추가 A/B): 2·4파 내부
          형태가 모두 분류되면 형태 차이만으로 교대
          점수를 주고 깊이 교대(깊은 2파 뒤 얕은 4파)는
          보지 않습니다. 실제 형태 분기에 깊이 차이 항
          (0.25 이상 +2점, 0.08 이하 -2점)을 더하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(11종목·
          전이 280건)로 검증했는데, B 카운트는 컷오프의
          1.1%에서만 현행과 달라졌고 리페인트율은
          56.1%에서 57.1%로 오히려 늘었으며 방향 적중은
          46.3%로 동일, 바이어스 방향 4주 수익률은
          -0.55%에서 -0.47%였습니다. 전이 수도
          사전등록 최소 300건에 못 미쳐 깊이 교대 항은
          적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          순위 최근성 양수부(절반 축소 A/B): 최근성은
          품질 보너스가 아니라 일관성 필터라고 설계됐지만
          양수부가 최대 36점이라 규칙 적합 차이를
          압도해, 형성 중 피벗에서 끝나는 도전 카운트가
          기존 구조를 근소하게 교체할 수 있습니다.
          양수부만 절반으로 줄이는 안(B)을 새 종목군
          사전등록 쌍대 A/B(12종목·전이 295건)로
          검증했는데, B 카운트는 컷오프의 7.8%에서
          현행과 달라졌고 리페인트율은 65.4%에서
          64.7%로 상대 1.0%만 줄었으며 방향 적중은
          50.2%에서 49.8%, 바이어스 방향 4주 수익률은
          -0.73%에서 -0.40%였습니다. 전이 수도
          사전등록 최소 300건에 못 미쳐 최근성 양수부
          축소는 적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          해상도 감점 비대칭(가는 해상도 감점 대칭화
          A/B): 다중 해상도 스캔은 기준 해상도보다 굵은
          해상도에서만 찾힌 상위 차수 카운트에 감점을
          주지만, 가는 해상도에서만 찾힌 하위 차수
          재카운트는 감점이 없어 기준 차수 카운트를
          근소하게 교체할 수 있습니다. 감점을 기준
          해상도 양쪽으로 대칭화하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(9종목·전이 227건)로
          검증했는데, B 카운트는 컷오프의 6.2%에서
          현행과 달라졌고 리페인트율은 55.9%에서
          55.5%로 상대 0.8%만 줄었으며 방향 적중은
          55.0%로 동일, 바이어스 방향 4주 수익률은
          +1.29%에서 +1.24%였습니다. 전이 수도
          사전등록 최소 300건에 못 미쳐 해상도 감점
          대칭화는 적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          순위 완결성 항(라벨 개수 보너스 제거 A/B):
          순위값은 피벗 수에 비례해 완결성 보너스를
          줘서(9점 사이클 +8.8점, 4점 부분 카운트
          +2.5점), 라벨을 더 강제하는 해석이 규칙
          적합·세분 증거와 무관하게 앞설 수 있습니다.
          완결성 항만 제거하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(13종목·전이 323건)로
          검증했는데, B 카운트는 컷오프의 9.9%에서
          현행과 달라졌고 리페인트율은 57.9%에서
          57.6%로 상대 0.5%만 줄었으며 방향 적중은
          51.2%에서 50.7%, 바이어스 방향 4주 수익률은
          +0.70%에서 +0.34%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소, 수익률
          -0.3%p 이내)에 못 미쳐 완결성 항 제거는
          적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파 연장 보너스(이중 반영 제거 A/B): 3파/1파
          비율은 피보나치 근접도(최대 +7점)로 이미
          반영되는데 그 위에 3파가 1파 이상이면 +4점,
          1.618배 이상이면 +3점이 더 쌓여 연장된 3파가
          같은 증거로 최대 +14점을 받습니다. 보너스만
          제거하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(14종목·전이 358건)로 검증했는데, B
          카운트는 컷오프의 18.7%에서 현행과 달라졌지만
          리페인트율은 53.9%에서 56.7%로 오히려
          늘었고 방향 적중은 52.2%에서 54.1%, 바이어스
          방향 4주 수익률은 +0.55%에서 +0.25%였습니다.
          사전등록 기준(리페인트 상대 20% 이상 감소)과
          반대 방향이라 연장 보너스 제거는 적용하지
          않았습니다. 보너스가 카운트 안정화에 실제로
          기여한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          균등성 가이드라인 보너스(이중 반영 제거 A/B):
          5파/1파 비율은 피보나치 근접도(최대 +6점)로
          이미 반영되는데 그 위에 5파≈1파면 가이드라인
          보너스 +1.5점, 3파 연장까지 겹치면 +3점이 더
          쌓입니다. 보너스만 제거하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(11종목·전이 278건)로
          검증했는데, B 카운트는 컷오프의 1.8%에서만
          현행과 달라졌고 리페인트율은 57.6%에서
          56.8%로 상대 1.3%만 줄었으며 방향 적중은
          49.2%에서 49.6%, 바이어스 방향 4주 수익률은
          +0.49%에서 +0.66%였습니다. 전이 수도
          사전등록 최소 300건에 못 미쳐 균등성 보너스
          제거는 적용하지 않았습니다. 보너스가 순위
          결정에 거의 닿지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          깊이 가이드라인 보너스(이중 반영 제거 A/B):
          4파 되돌림 비율은 피보나치 근접도(최대 +6점)로
          이미 반영되는데 그 위에 38.2% 부근이면
          가이드라인 보너스 +2점이 더 쌓입니다. 보너스만
          제거하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(20종목·전이 493건)로 검증했는데, B
          카운트는 컷오프의 3.4%에서만 현행과 달라졌고
          리페인트율은 55.8%로 동일했으며 방향 적중은
          48.1%에서 48.0%, 바이어스 방향 4주 수익률은
          -0.54%에서 -0.25%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          깊이 보너스 제거는 적용하지 않았습니다. 승자
          교체가 카운트 안정성과 무관하다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          채널 평행 보너스(이중 반영 제거 A/B): 1-3선·
          2-4선 기울기가 평행하면 +2점이 붙는데, 2-4선
          기울기는 5파 채널 종점 항에서도 같은 기하로
          다시 쓰입니다. 보너스만 제거하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(6종목·전이 156건)로
          검증했는데, B 카운트는 컷오프의 1.9%에서만
          현행과 달라졌고 리페인트율은 46.8%에서
          45.5%로 상대 2.7%만 줄었으며 방향 적중은
          53.1%로 동일, 바이어스 방향 4주 수익률은
          -0.02%에서 -0.03%였습니다. 전이 수도 사전등록
          최소 300건에 못 미쳐 평행 보너스 제거는
          적용하지 않았습니다. 보너스가 순위 결정에
          거의 닿지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          교대 법칙 실제 형태 보너스(축소 A/B): 2·4파
          내부 형태가 모두 분류되면 형태 차이로 +5/-3점
          (8점 스윙)이 붙는데, 형태 미확정 추정 분기는
          같은 가이드라인에 +3/+1/-1점만 줍니다. 실제
          형태 분기를 추정 분기와 같은 +3/-1점으로
          줄이는 안(B)을 새 종목군 사전등록 쌍대
          A/B(4종목·전이 101건)로 검증했는데, B
          카운트는 컷오프의 3.0%에서만 현행과 달라졌고
          리페인트율은 60.4%에서 58.4%로 상대 3.3%만
          줄었으며 방향 적중은 51.1%에서 51.7%,
          바이어스 방향 4주 수익률은 +1.00%에서
          +1.02%였습니다. 전이 수도 사전등록 최소
          300건에 못 미쳐 형태 보너스 축소는 적용하지
          않았습니다. 8점 스윙이 순위 결정에 거의
          닿지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          교대 법칙 추정 분기 점수(제거 A/B): 2·4파 내부
          형태가 분류되지 않으면 깊이·기간 프록시로
          급격형/횡보형을 추정해 +3/+1/-1점을 주는데,
          깊이는 피보나치 근접도로 기간은 시간 비례
          항으로 이미 반영돼 있습니다. 추정 분기의 점수
          기여만 0으로 두는 안(B)을 새 종목군 사전등록
          쌍대 A/B(6종목·전이 148건)로 검증했는데, B
          카운트는 컷오프의 8.8%에서 현행과 달라졌지만
          리페인트율은 63.5%로 동일했고 방향 적중은
          49.2%에서 49.6%, 바이어스 방향 4주 수익률은
          +0.52%에서 +0.55%였습니다. 전이 수도
          사전등록 최소 300건에 못 미쳐 추정 분기 점수
          제거는 적용하지 않았습니다. 승자는 바뀌되
          바꾼 승자의 안정성은 같다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          시간 비례 감점(제거 A/B): 3파/1파 기간 비율이
          0.3~3.5를 벗어나면 -2점, 조정 기간이 추진의
          0.2배 미만이면 -2점이 더 붙는데, 기간은 교대
          추정 프록시와 최근성 감쇠에 이미 반영돼
          있습니다. 감점 기여만 0으로 두는 안(B)을 새
          종목군 사전등록 쌍대 A/B(49종목·전이
          1,248건)로 검증했는데, B 카운트는 컷오프의
          3.4%에서만 현행과 달라졌고 리페인트율은
          54.2%에서 53.6%로 상대 1.2%만 줄었으며 방향
          적중은 52.1%에서 51.6%, 바이어스 방향 4주
          수익률은 -0.16%에서 -0.30%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          시간 비례 감점 제거는 적용하지 않았습니다.
          감점이 순위 결정에 거의 닿지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          채널링 5파 종점 항(점수 제거 A/B): 5파가 채널
          상단 부근에서 끝나면 +3점, throw-over면
          -1점(4파 삼각형이면 +2점), throw-under면
          -2점이 붙는데, 5파 종점 위치는 피보나치
          근접도·균등성·절단 감점으로 이미 반영돼
          있습니다. 종점 항의 점수 기여만 0으로 두는
          안(B)을 새 종목군 사전등록 쌍대 A/B(51종목·
          전이 1,307건)로 검증했는데, B 카운트는
          컷오프의 5.7%에서 현행과 달라졌지만
          리페인트율은 52.2%에서 52.0%로 상대 0.3%만
          줄었고 방향 적중은 49.2%에서 48.7%, 바이어스
          방향 4주 수익률은 +0.32%에서 +0.40%였습니다.
          사전등록 기준(리페인트 상대 20% 이상 감소)에
          못 미쳐 종점 항 제거는 적용하지 않았습니다.
          기점 교체는 줄고 방향 반전은 늘어 교체
          형태만 바뀐다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          깊이 영역 항(점수 제거 A/B): 4파가 직전 하위
          차수 4파 영역에서 끝나면 +2점, 영역보다
          깊으면 -2점이 붙는데, 4파 깊이는 피보나치
          근접도와 38.2% 보너스로 이미 반영돼 있고
          항의 존재 자체가 3파 세분 해상도에 달려
          있습니다. 영역 항의 점수 기여만 0으로 두는
          안(B)을 새 종목군 사전등록 쌍대 A/B(55종목·
          전이 1,376건)로 검증했는데, B 카운트는
          컷오프의 2.4%에서만 현행과 달라졌고
          리페인트율은 51.4%에서 51.3%로 상대 0.1%만
          줄었으며 방향 적중은 51.3%에서 51.4%,
          바이어스 방향 4주 수익률은 +0.15%에서
          +0.18%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 영역 항 제거는
          적용하지 않았습니다. 기점 교체는 줄고 방향
          반전은 늘어 교체 형태만 바뀐다는
          확인입니다. 가이드라인 점수 항은 이제 전부
          단독 검증을 마쳤습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          노후 감점 시간 항(절반 축소 A/B): 마지막 피벗
          이후 봉 수와 경과 연수에 비례하는 노후 감점은
          후보 순위에서 가장 큰 힘이라, 구조가
          무효화되지 않아도 오래된 카운트가 달력만으로
          신선한 재카운트에 교체될 수 있습니다. 시간
          항만 절반으로 줄이는 안(B, 미설명 이동 감점과
          최근성 양수부는 유지)을 새 종목군 사전등록
          쌍대 A/B(52종목·전이 1,320건)로 검증했는데, B
          카운트는 컷오프의 6.8%에서 현행과 달라졌고
          리페인트율은 56.5%에서 54.4%로 절대 2.1%p·
          상대 3.8% 줄었으며 방향 적중은 50.3%에서
          50.0%, 바이어스 방향 4주 수익률은 +0.49%에서
          +0.54%였습니다. 절대 감소와 가드레일은
          통과했지만 사전등록 기준(리페인트 상대 20%
          이상 감소)에 못 미쳐 절반 축소는 적용하지
          않았습니다. 노후 감점이 기점 교체를 만드는
          통로임은 확인됐으나 절반으로는 기준에 닿지
          않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          미설명 이동 감점(절반 축소 A/B): 마지막 피벗
          이후 가격이 멀어진 만큼 붙는 미설명 이동
          감점은 노후 감점의 가격 항이라, 구조가
          무효화되지 않아도 가격 이동만으로 기준
          카운트가 교체될 수 있습니다. 감점만 절반으로
          줄이는 안(B, 시간 항과 최근성 양수부는
          유지)을 새 종목군 사전등록 쌍대 A/B(44종목·
          전이 1,112건)로 검증했는데, B 카운트는
          컷오프의 1.9%에서만 현행과 달라졌고
          리페인트율은 53.3%에서 53.2%로 상대 0.3%만
          줄었으며 방향 적중은 48.7%에서 48.4%,
          바이어스 방향 4주 수익률은 -0.50%로
          동일했습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 절반 축소는
          적용하지 않았습니다. 시간 항 절반과 달리
          가격 항은 순위 결정의 변두리에 있어 승자를
          거의 바꾸지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          순위 규모 항(절반 축소 A/B): 추진 크기에 따라
          최대 28점까지 자라는 규모 항은 후보 순위에서
          가장 큰 힘이라, 오래된 상위 차수 카운트가 현재
          차수 카운트를 눌러 있다가 한 번에 교체될 수
          있습니다. 규모 항만 절반으로 줄이는 안(B)을 새
          종목군 사전등록 쌍대 A/B(45종목·전이 1,140건)로
          검증했는데, B 카운트는 컷오프의 11.6%에서
          현행과 달라졌지만 리페인트율은 50.2%에서
          52.2%로 상대 4.0% 오히려 늘었고 방향 적중은
          47.9%에서 48.7%, 바이어스 방향 4주 수익률은
          -0.25%에서 -0.24%였습니다. 사전등록 기준
          (리페인트 상대 20% 이상 감소)과 반대 방향이라
          절반 축소는 적용하지 않았습니다. 규모 항이 큰
          구조가 작은 재카운트에 교체되는 것을 막아
          카운트 안정화에 실제로 기여한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          순위 해상도 감점(절반 축소 A/B): 굵은
          해상도에서만 찾힌 상위 차수 카운트에는 최대
          약 8.7점의 해상도 감점이 붙어, 실제로는 상위
          차수가 맞는 구조가 가는 해상도 재카운트에
          눌려 있다가 한 번에 교체될 수 있습니다.
          감점만 절반으로 줄이는 안(B)을 새 종목군
          사전등록 쌍대 A/B(54종목·전이 1,346건)로
          검증했는데, B 카운트는 컷오프의 2.5%에서만
          현행과 달라졌고 리페인트율은 51.4%에서
          50.8%로 상대 1.2%만 줄었으며 방향 적중은
          47.9%에서 47.7%, 바이어스 방향 4주 수익률은
          -0.17%에서 -0.21%였습니다. 사전등록 기준
          (리페인트 상대 20% 이상 감소)에 못 미쳐 절반
          축소는 적용하지 않았습니다. 해상도 감점이
          순위 결정의 변두리에 있어 승자를 거의
          바꾸지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          순위 병합 감점(절반 축소 A/B): 가장 작은
          다리가 추진 다리 내부 되돌림보다 작은 구조는
          피벗 병합으로만 보이는데, 병합 1회당 -1.2점
          (최대 -8.4점)의 감점 때문에 병합 구조가 단순
          재카운트에 눌려 있다가 한 번에 교체될 수
          있습니다. 감점만 절반으로 줄이는 안(B)을 새
          종목군 사전등록 쌍대 A/B(55종목·전이
          1,375건)로 검증했는데, B 카운트는 컷오프의
          5.5%에서 현행과 달라졌고 리페인트율은 54.5%에서
          53.5%로 상대 1.9%만 줄었으며 방향 적중은
          48.7%에서 48.8%, 바이어스 방향 4주 수익률은
          -0.81%에서 -0.78%였습니다. 사전등록 기준
          (리페인트 상대 20% 이상 감소)에 못 미쳐 절반
          축소는 적용하지 않았습니다. 기점 교체는 줄고
          방향 반전이 늘어 교체 형태만 일부 옮겨간다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          순위 약한 적합 절벽(절반 축소 A/B): 규칙 적합
          35점 미만 구간에는 부족분 1점당 -1.5점의
          절벽이 붙어, 실제로는 맞는 약한 적합 구조가
          강한 적합 재카운트에 눌려 있다가 한 번에
          교체될 수 있습니다. 계수만 절반으로 줄이는
          안(B)을 새 종목군 사전등록 쌍대 A/B(55종목·
          전이 1,366건)로 검증했는데, B 카운트는
          컷오프의 0.4%에서만 현행과 달라졌고
          리페인트율은 52.5%에서 52.4%로 상대 0.1%만
          줄었으며 방향 적중은 48.9%로 같고 바이어스
          방향 4주 수익률은 +0.04%에서 +0.01%였습니다.
          사전등록 기준(리페인트 상대 20% 이상 감소)에
          못 미쳐 절반 축소는 적용하지 않았습니다.
          승자 카운트의 평균 규칙 적합이 62.7이라 절벽이
          승자 결정에 닿는 경우 자체가 드물다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          피보나치 근접 보너스(절반 축소 A/B): 추진
          후보 규칙 적합의 최대 약 42점이 2·4파 되돌림과
          3·5·A·B·C 비율의 피보나치 근접도에서 나와,
          형성 중 피벗이 연장되며 종점 비율이 흔들릴
          때 순위가 끌려다닐 수 있습니다. 보너스 계수만
          절반으로 줄이는 안(B)을 새 종목군 사전등록
          쌍대 A/B(51종목·전이 1,276건)로 검증했는데,
          B 카운트는 컷오프의 26.0%에서 현행과 달라졌고
          리페인트율은 52.0%에서 54.2%로 상대 4.4%
          오히려 늘었으며 방향 적중은 50.3%에서 50.2%,
          바이어스 방향 4주 수익률은 -0.10%에서
          -0.07%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)과 반대 방향이라 절반 축소는
          적용하지 않았습니다. 피보나치 근접도가 기점
          교체를 막아 카운트 정체성을 붙잡는 닻으로
          작동한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          가이드라인 점수 총가중(절반 축소 A/B): 교대·
          채널링·균등성·깊이·시간 비례·거래량·RSI
          가이드라인 합계는 최대 약 +22점이 규칙 적합에
          들어가, 형성 중 피벗이 연장되며 채널 종점·
          깊이 비율이 흔들릴 때 순위가 끌려다닐 수
          있습니다. 총합만 절반으로 줄이는 안(B)을 새
          종목군 사전등록 쌍대 A/B(52종목·전이
          1,301건)로 검증했는데, B 카운트는 컷오프의
          11.0%에서 현행과 달라졌지만 리페인트율은
          54.6%로 동일했고 방향 적중은 50.1%에서
          49.3%, 바이어스 방향 4주 수익률은 -0.37%에서
          -0.39%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 절반 축소는 적용하지
          않았습니다. 가이드라인 총가중은 기점 교체를
          막는 대신 방향 반전을 늘려 교체 형태만 옮길
          뿐이라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 점수 총가중(절반 축소 A/B): 다리별 세분
          판정 합계는 추진 후보 규칙 적합에 -28~+14점,
          조정 후보에 -16~+12점이 들어가고, 그 위에
          순위값 세분 항과 커버리지·모순 상한으로 다시
          반영됩니다. 합계만 절반으로 줄이는 안(B)을 새
          종목군 사전등록 쌍대 A/B(47종목·전이
          1,178건)로 검증했는데, B 카운트는 컷오프의
          17.4%에서 현행과 달라졌지만 리페인트율은
          51.9%에서 52.0%로 사실상 동일했고 방향 적중은
          51.5%에서 51.2%, 바이어스 방향 4주 수익률은
          -0.09%에서 -0.14%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          절반 축소는 적용하지 않았습니다. 세분 점수
          총가중은 기점 교체를 막는 대신 방향 반전을
          늘려 교체 형태만 옮길 뿐이라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          형태 비례 감점 총가중(절반 축소 A/B): 얕은
          2·4파, 깊은 2파, 3파 미돌파·과연장, 5파 절단,
          B·C·Z파 과잉 같은 비례 감점은 임계에서
          계단식으로 붙어, 형성 중 피벗이 연장되며
          비율이 임계를 넘나들 때 순위가 흔들릴 수
          있습니다. 감점만 전부 절반으로 줄이는 안(B)을
          새 종목군 사전등록 쌍대 A/B(51종목·전이
          1,271건)로 검증했는데, B 카운트는 컷오프의
          11.2%에서 현행과 달라졌지만 리페인트율은
          50.7%로 동일했고 방향 적중은 50.2%에서
          51.0%, 바이어스 방향 4주 수익률은 -0.34%에서
          -0.22%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 절반 축소는 적용하지
          않았습니다. 기점 교체·방향 반전 건수는 한 건도
          줄지 않아 임계 통과 흔들림이 구조 교체로
          이어지지는 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          희귀 형태 감점 총가중(절반 축소 A/B): 대각·
          러닝/배리어/확장 삼각형·복합 조정 감점은 형태
          판정이 바뀌는 순간 한 번에 붙어, 형성 중
          다리가 연장되며 형태 경계를 넘나들 때 순위가
          흔들릴 수 있습니다. 감점만 전부 절반으로
          줄이는 안(B)을 새 종목군 사전등록 쌍대
          A/B(45종목·전이 1,127건)로 검증했는데, B
          카운트는 컷오프의 5.2%에서 현행과 달라졌고
          리페인트율은 53.7%에서 53.1%로 소폭 줄었지만
          방향 적중은 50.0%에서 49.2%, 바이어스 방향
          4주 수익률은 -0.45%에서 -0.32%였습니다.
          사전등록 기준(리페인트 상대 20% 이상 감소)에
          못 미쳐 절반 축소는 적용하지 않았습니다. 방향
          반전을 막는 대신 기점 교체가 늘어 전체
          리페인트는 거의 그대로라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          붕괴 조정 과잉 감점(절반 축소 A/B): 마지막
          조정 다리의 내부 극값이 다리 시작점을 1.5%
          넘게 돌파하면 규칙 적합에서 6~16점이 한 번에
          빠져, 형성 중 다리가 연장되며 임계를 넘을 때
          순위가 흔들릴 수 있습니다. 감점만 절반으로
          줄이는 안(B)을 새 종목군 사전등록 쌍대
          A/B(41종목·전이 1,032건)로 검증했는데, B
          카운트는 컷오프의 0.5%에서만 현행과 달라졌고
          리페인트율은 49.0%로 동일했으며 방향 적중
          51.6%와 바이어스 방향 4주 수익률 +0.19%도
          그대로였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 절반 축소는 적용하지
          않았습니다. 과잉 감점이 승자 결정에 닿는
          경우 자체가 드물다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 커버리지 캡(제거 A/B): 완료 다리 중 세분
          검증이 가능한 비율이 낮으면 규칙 적합을 64나
          74로 캡하는데, 다리가 완료될 때마다 캡이
          계단식으로 떨어져 순위가 흔들릴 수 있습니다.
          캡만 제거하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(47종목·전이 1,168건)로 검증했는데, B
          카운트는 컷오프에서 현행과 한 번도 달라지지
          않았고 리페인트율은 51.2%에서 51.3%로 사실상
          동일했으며 방향 적중 50.4%와 바이어스 방향
          4주 수익률 +0.22%도 그대로였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          캡 제거는 적용하지 않았습니다. 캡에 걸리는
          후보는 이미 세분 점수로 밀려나 있어 캡이
          승자 결정에 닿지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 모순 캡(제거 A/B): 완료 다리 중 하나라도
          세분이 깨끗이 모순이면 규칙 적합을 50~70으로
          캡하는데, 다리가 완료되며 모순이 확정되는
          순간 적합이 계단식으로 떨어져 순위가 흔들릴
          수 있습니다. 캡만 제거하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(37종목·전이 915건)로
          검증했는데, B 카운트는 컷오프의 19.8%에서
          현행과 달라졌지만 리페인트율은 61.1%에서
          60.9%로 거의 동일했고 방향 적중은 46.6%에서
          46.4%, 바이어스 방향 4주 수익률은 -0.12%에서
          -0.02%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 캡 제거는 적용하지
          않았습니다. 모순 캡은 실제로 승자를 바꾸는
          장치지만 방향 반전을 막는 대신 기점 교체가
          늘어 전체 리페인트는 그대로라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          규칙 적합 기본점 라벨 가산(제거 A/B): 규칙 적합은
          34점에서 시작해 라벨이 많을수록 최대 6점까지
          자동으로 오르는데, 순위 완결성 항과 겹치는 이중
          라벨 보너스라 다리가 완료될 때마다 적합이
          계단식으로 올라 순위가 흔들릴 수 있습니다.
          가산만 제거하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(52종목·전이 1,288건)로 검증했는데, B
          카운트는 컷오프의 12.0%에서 현행과 달라졌지만
          리페인트율은 53.6%에서 54.6%로 오히려 늘었고
          방향 적중은 51.3%에서 51.7%, 바이어스 방향
          4주 수익률은 +0.48%에서 +0.46%였습니다.
          사전등록 기준(리페인트 상대 20% 이상 감소)에
          못 미쳐 가산 제거는 적용하지 않았습니다. 라벨이
          많은 카운트를 밀어 주는 가산이 오히려 구조
          연속성에 기여한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          최근성 라이브 피벗 보너스(감쇠화 A/B): 마지막
          미확정 피벗을 포함하는 후보는 경과 봉 수와
          무관하게 고정 +14점을 받고 피벗이 확정되는
          순간 그만큼을 한 번에 잃는데, 완결 사이클과
          같은 감쇠식으로 바꾸는 안(B)을 새 종목군
          사전등록 쌍대 A/B(51종목·전이 1,266건)로
          검증했는데, B 카운트는 컷오프의 0.6%에서만
          현행과 달라졌고 리페인트율은 56.5%에서
          56.4%로 사실상 동일했으며 방향 적중은
          50.7%에서 50.6%, 바이어스 방향 4주 수익률은
          +0.15%에서 +0.14%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          감쇠화는 적용하지 않았습니다. 기준 카운트의
          라이브 피벗은 대개 최근 봉이라 감쇠식이 고정
          보너스와 거의 같다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          최근성 감쇠 다리 길이 연동(decay 40 고정 A/B):
          다리가 긴 후보는 최근성 감쇠가 최대 4배 느리고
          노후 감점도 최대 1/4로 줄어 오래된 상위 차수
          카운트가 과보호될 수 있는데, 감쇠를 40으로
          고정하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(12종목·전이 302건, 조회 실패 44종목 제외)로
          검증했는데, B 카운트는 컷오프의 1.3%에서만
          현행과 달라졌고 리페인트율은 51.3%에서
          52.3%로 오히려 늘었으며 방향 적중은 46.1%에서
          46.2%, 바이어스 방향 4주 수익률은 -0.31%에서
          -0.35%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 고정은 적용하지
          않았습니다. 후보들의 평균 다리 길이가 비슷해
          감쇠 연동이 순위 차이를 만드는 경우 자체가
          드물다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          최근성 양수부 규칙 적합 스케일(제거 A/B): 최근성
          양수부는 규칙 적합이 55 미만이면 적합/55로
          축소되는데, 적합이 순위값과 약한 적합 절벽에
          이미 반영되는 이중 반영이라 스케일만 제거하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(54종목·전이
          1,347건)로 검증했는데, B 카운트는 컷오프의
          8.2%에서 현행과 달라졌지만 리페인트율은
          53.2%에서 55.2%로 오히려 늘었고 방향 적중은
          50.6%에서 49.8%, 바이어스 방향 4주 수익률은
          +0.23%에서 +0.11%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          제거는 적용하지 않았습니다. 적합 스케일은
          약한 카운트가 최근성만으로 기존 구조를
          밀어내는 것을 막는 일관성 필터로 작동한다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          완결 사이클 신선도 크레딧(제거 A/B): 완결된
          카운트(L=9·11)는 라이브 피벗과 거의 같은
          신선도 크레딧을 받아 끝난 구조가 새 구조의
          등장을 막을 수 있는데, 크레딧만 제거하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(54종목·전이
          1,350건)로 검증했는데, B 카운트는 컷오프의
          9.6%에서 현행과 달라졌지만 리페인트율은
          54.8%에서 56.0%로 오히려 늘었고 방향 적중은
          49.5%로 같았으며 바이어스 방향 4주 수익률은
          +0.12%에서 -0.06%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          제거는 적용하지 않았습니다. 크레딧은 끝난
          구조의 과보호가 아니라 완결 직후 약한
          재카운트의 성급한 교체를 막는 완충으로
          작동한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 형태 정제 조정(절반 축소 A/B): 지그재그·
          플랫·삼각형 형태 판정은 B파 구간과 A·C 세분
          증거로 규칙 적합에 -6~+4점을 계단식으로
          더하는데, 이 조정만 절반으로 줄이는 안(B)을
          새 종목군 사전등록 쌍대 A/B(52종목·전이
          1,303건)로 검증했는데, B 카운트는 컷오프의
          4.1%에서 현행과 달라졌지만 리페인트율은
          54.2%에서 54.6%로 오히려 늘었고 방향 적중은
          49.5%에서 49.2%, 바이어스 방향 4주 수익률은
          +0.27%에서 +0.19%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          축소는 적용하지 않았습니다. 형태 정제 조정은
          세분 증거의 중복 반영이 아니라 형태 판별
          자체로 작동한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파 최장 보너스(제거 A/B): 3파가 1·5파 모두
          이상이면 규칙 적합에 +5점이 붙는데, 5파 연장
          경계에서 이 점수가 한 번에 떨어지는 계단이라
          보너스만 제거하는 안(B)을 새 종목군 사전등록
          쌍대 A/B(55종목·전이 1,379건)로 검증했는데, B
          카운트는 컷오프의 13.0%에서 현행과 달라졌지만
          리페인트율은 54.8%에서 54.7%로 사실상
          동일했고 방향 적중은 48.5%에서 48.9%,
          바이어스 방향 4주 수익률은 약 -0.70%에서 약
          -0.49%였습니다. 사전등록 기준(리페인트 상대
          20% 이상 감소)에 못 미쳐 제거는 적용하지
          않았습니다. 기점 교체를 막는 만큼 방향 반전이
          늘어 교체 형태만 옮긴다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          1봉 노이즈 감점(제거 A/B): 기간이 2봉 미만이고
          이동이 작은 다리마다 규칙 적합에서 1.5점씩
          빼는데, 형성 중 다리가 2봉으로 연장되는 순간
          감점이 사라지는 계단이라 감점만 제거하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(53종목·전이
          1,328건)로 검증했는데, B 카운트는 컷오프의
          6.4%에서 현행과 달라졌지만 리페인트율은
          53.8%에서 54.3%로 오히려 늘었고 방향 적중은
          51.1%에서 51.4%, 바이어스 방향 4주 수익률은
          약 -0.08%에서 약 -0.09%였습니다. 사전등록
          기준(리페인트 상대 20% 이상 감소)에 못 미쳐
          제거는 적용하지 않았습니다. 1봉 감점은 짧은
          다리 카운트의 성급한 승격을 막는 필터로
          작동한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          C파 약세 보너스(제거 A/B): 추진+조정 카운트는
          C파가 B파보다 짧고 A 종점을 넘지 않으면 규칙
          적합에 +2를 더하는데, 이 증거는 C/A 피보나치와
          형태 정제에 이미 반영되고 독립 조정 카운트에는
          없어 보너스만 제거하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(39종목·전이 981건)로
          검증했는데, B 카운트는 컷오프의 1.7%에서만
          현행과 달라졌고 리페인트율은 52.4%에서 52.2%로
          소폭 줄었으며 방향 적중은 47.7%에서 47.5%,
          바이어스 방향 4주 수익률은 약 -0.53%에서 약
          -0.54%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐 제거는
          적용하지 않았습니다. 기점 교체는 줄고 방향
          반전은 늘어 교체 형태만 옮길 뿐이라는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          B파 과잉 감점(대칭화 A/B): 같은 B파 과잉
          되돌림이 추진+조정 카운트에서는 -10/-6,
          독립 조정 카운트에서는 -8/-5로 다르게
          채점되는데, 추진 쪽만 조정 수준으로 맞추는
          안(B)을 새 종목군 사전등록 쌍대 A/B(46종목·
          전이 1,163건)로 검증했는데, B 카운트는
          컷오프의 1.3%에서만 현행과 달라졌고
          리페인트율은 56.1%에서 55.9%로 소폭 줄었으며
          방향 적중은 50.5%에서 50.8%, 바이어스 방향
          4주 수익률은 약 +0.45%에서 약 +0.52%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 대칭화는 적용하지
          않았습니다. 컨테이너 비대칭이 안정성을 해치는
          통로는 아니라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          이중 복합 조정 희귀 감점(제거 A/B): W-X-Y
          희귀 감점 -2는 추진+조정 카운트에만 있고 독립
          조정 카운트에는 없어 감점만 제거하는 안(B)을
          새 종목군 사전등록 쌍대 A/B(43종목·전이
          1,061건)로 검증했는데, B 카운트는 컷오프의
          0.8%에서만 현행과 달라졌고 리페인트율은
          53.4%에서 53.7%로 오히려 늘었으며 방향 적중은
          50.2%에서 50.4%, 바이어스 방향 4주 수익률은
          약 +0.61%에서 약 +0.65%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 제거는 적용하지 않았습니다.
          -2 감점이 W-X-Y 확정 순간의 성급한 승격을
          막는 필터로 작동한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          독립 조정 붕괴 과잉 감점(대칭화 A/B): 마지막
          조정 다리 내부에서 다음 등급 다리가 이미
          시작된 붕괴 구조 감점(최대 16점)은
          추진+조정 카운트에만 있고 독립 조정
          카운트에는 없어, 조정 쪽에도 같은 감점을
          넣는 안(B)을 새 종목군 사전등록 쌍대
          A/B(48종목·전이 1,199건)로 검증했는데, B
          카운트는 컷오프의 0.7%에서만 현행과 달라졌고
          리페인트율은 53.0%에서 53.1%로 오히려
          늘었으며 방향 적중은 50.0%로 같았고 바이어스
          방향 4주 수익률은 약 +0.06%에서 약
          +0.05%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          대칭화는 적용하지 않았습니다. 기점 교체를
          막는 만큼 방향 반전이 늘어 컨테이너
          비대칭이 안정성을 해치는 통로는 아니라는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          B파 피보나치 보너스 가중(대칭화 A/B): 같은
          B파 되돌림의 피보나치 근접 보너스가
          추진+조정 카운트에서는 5배, 독립 조정
          카운트에서는 6배로 채점되는데, 조정 쪽만
          5배로 맞추는 안(B)을 새 종목군 사전등록
          쌍대 A/B(48종목·전이 1,164건)로 검증했는데,
          B 카운트는 컷오프의 2.4%에서 현행과
          달라졌고 리페인트율은 54.8%에서 55.1%로
          오히려 늘었으며 방향 적중은 53.2%에서
          53.0%, 바이어스 방향 4주 수익률은 약
          +1.48%에서 약 +1.37%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 대칭화는 적용하지
          않았습니다. 방향 반전을 막는 대신 기점
          교체가 늘어 조정 쪽 +1 가중이 기점 안정을
          돕는 쪽이라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          독립 조정 1봉 노이즈 감점(대칭화 A/B): 기간
          2봉 미만이고 이동이 작은 다리마다 1.5점을 빼는
          감점은 추진+조정 카운트에만 있고 독립 조정
          카운트에는 없어, 조정 쪽에도 같은 감점을 넣는
          안(B)을 새 종목군 사전등록 쌍대 A/B(45종목·
          전이 1,114건)로 검증했는데, B 카운트는
          컷오프의 1.3%에서만 현행과 달라졌고
          리페인트율은 52.1%에서 52.2%로 오히려
          늘었으며 방향 적중은 46.9%로 같았고 바이어스
          방향 4주 수익률은 약 -0.31%에서 약
          -0.34%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          대칭화는 적용하지 않았습니다. 기점 교체를
          막는 만큼 방향 반전이 늘어 컨테이너 비대칭이
          안정성을 해치는 통로는 아니라는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          독립 조정 C파 약세 보너스(대칭화 A/B): C파가
          B파보다 짧고 A 종점을 넘지 못하는 약한 C파
          보너스 +2는 추진+조정 카운트에만 있고 독립
          조정 카운트에는 없어, 조정 쪽에도 같은
          보너스를 넣는 안(B)을 새 종목군 사전등록 쌍대
          A/B(42종목·전이 1,040건)로 검증했는데, B
          카운트는 컷오프의 0.6%에서만 현행과 달라졌고
          리페인트율은 53.2%에서 53.8%로 오히려
          늘었으며 방향 적중은 47.9%로 같았고 바이어스
          방향 4주 수익률은 약 -0.37%에서 약
          -0.38%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          대칭화는 적용하지 않았습니다. 추진 쪽
          보너스가 안정 쪽으로 작동한다는 확인이 조정
          쪽 대칭화로 이어지지는 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          독립 조정 규모 항(전체 폭 대칭화 A/B): 순위
          규모 항은 추진 카운트에서는 추진 구간 전체
          폭으로 재지만 독립 조정 카운트에서는 A파
          길이만으로 재, 조정 전체 폭(max-min)으로
          바꾸는 안(B)을 새 종목군 사전등록 쌍대
          A/B(42종목·전이 1,052건)로 검증했는데, B
          카운트는 컷오프의 2.7%에서 현행과 달라졌고
          리페인트율은 52.1%에서 52.9%로 오히려
          늘었으며 방향 적중은 48.1%에서 47.9%,
          바이어스 방향 4주 수익률은 약 -0.30%에서 약
          -0.32%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          대칭화는 적용하지 않았습니다. A파 길이 기준
          규모가 조정 카운트 등급을 오히려 안정시키는
          쪽으로 작동한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          독립 조정 세분 점수 클램프(대칭화 A/B): 세분
          점수가 규칙 적합에 들어갈 때 추진 카운트는
          [-28, 14]로, 독립 조정 카운트는 [-16, 12]로
          잘려, 조정 쪽 클램프를 추진 쪽과 같게 넓히는
          안(B)을 새 종목군 사전등록 쌍대 A/B(35종목·전이
          882건)로 검증했는데, B 카운트는 컷오프의
          0.1%에서만 현행과 달라졌고 리페인트율은
          53.6%로 현행과 같았으며 방향 적중은 50.3%에서
          50.4%, 바이어스 방향 4주 수익률은 약 +0.31%에서
          약 +0.32%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          대칭화는 적용하지 않았습니다. 조정 카운트에서
          세분 점수가 기존 클램프 밖으로 나가는 경우가
          기준 카운트 경쟁에 닿을 만큼 드물다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 채널링(C파 채널 종점 보너스 A/B):
          채널링 가이드라인은 추진 카운트에만 있어,
          조정 기점과 B파 종점을 잇는 선에 평행하게
          A파 종점을 지나는 채널선 부근에서 C파가
          끝나면 +3을 주는 안(B)을 새 종목군
          사전등록 쌍대 A/B(23종목·전이 552건)로
          검증했는데, B 카운트는 컷오프의 1.8%에서
          현행과 달라졌고 리페인트율은 51.3%에서
          51.8%로 오히려 늘었으며 방향 적중은
          52.9%에서 53.4%, 바이어스 방향 4주
          수익률은 약 +0.56%에서 약
          +0.60%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 보너스는 적용하지 않았습니다. 기점
          교체를 막는 대신 방향 반전이 늘어 채널
          종점 전형이 조정 카운트 등급을 안정시키는
          쪽으로 작동하지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 시간 비례(A·B 기간 감점 A/B): 시간
          비례는 추진 쪽에만 점수가 있고 조정 A·B
          기간 비율은 표시 가이드라인만 있어, B파
          기간이 A파 기간의 0.382~2.618배를 벗어나면
          -2를 주는 안(B)을 새 종목군 사전등록 쌍대
          A/B(44종목·전이 1,100건)로 검증했는데, B
          카운트는 컷오프의 4.6%에서 현행과 달라졌고
          리페인트율은 54.1%에서 54.7%로 오히려
          늘었으며 방향 적중은 52.0%에서 51.8%,
          바이어스 방향 4주 수익률은 약 +0.06%에서
          약 -0.02%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 감점은 적용하지 않았습니다. 동일 전이를
          기점 교체·방향 반전으로 바꿔 A·B 기간
          전형이 조정 카운트 등급을 안정시키는 쪽으로
          작동하지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파 1~3파 거리 피보나치(보너스 A/B): 5파
          길이는 1파 대비 비율로만 평가돼, 5파가
          1파 시작점부터 3파 종점까지 거리의
          0.382·0.618배 부근에서 끝나면 최대 +4를
          주는 안(B)을 새 종목군 사전등록 쌍대
          A/B(49종목·전이 1,193건)로 검증했는데, B
          카운트는 컷오프의 5.7%에서 현행과 달라졌고
          리페인트율은 58.0%에서 58.2%로 오히려
          늘었으며 방향 적중은 50.2%에서 49.5%,
          바이어스 방향 4주 수익률은 약 -0.03%에서
          약 -0.45%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 보너스는 적용하지 않았습니다. 동일
          전이를 늘리는 대신 라벨 전진을 방향
          반전으로 바꿔 1~3파 거리 앵커가 5파 종점
          전형으로 카운트 등급을 안정시키는 쪽으로
          작동하지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파 시간 비례(5파/1파 기간 감점 A/B): 시간
          비례는 3파/1파 기간과 조정/추진 기간에만
          점수가 있어, 5파 기간이 1파 기간의
          0.3~3.5배를 벗어나면 -2를 주는 안(B)을 새
          종목군 사전등록 쌍대 A/B(29종목·전이
          704건)로 검증했는데, B 카운트는 컷오프의
          2.1%에서 현행과 달라졌고 리페인트율은
          58.5%로 현행과 같았으며 방향 적중은
          52.3%에서 51.8%, 바이어스 방향 4주
          수익률은 약 +1.22%에서 약
          +1.07%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 감점은 적용하지 않았습니다. 동일
          전이를 라벨 전진·기점 교체로 바꾸는 데
          그쳐 5파 기간 전형이 추진 카운트 등급을
          안정시키는 쪽으로 작동하지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          교대 법칙 기간 교대(2·4파 기간 비율 ±2점 A/B):
          교대는 형태·깊이로만 채점돼, 2파와 4파 기간
          비율이 1.618배 이상 갈리면 +2, 1.15배
          이하이면 -2를 주는 안(B)을 새 종목군
          사전등록 쌍대 A/B(35종목·전이 858건)로
          검증했는데, B 카운트는 컷오프의 5.9%에서
          현행과 달라졌고 리페인트율은 58.2%에서
          56.9%로 절대 1.3%p·상대 2.2% 줄었으며 방향
          적중은 48.0%에서 47.7%, 바이어스 방향 4주
          수익률은 약 -0.29%에서 약
          -0.23%였습니다. 방향은 맞았지만 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 항은 적용하지 않았습니다.
          동일 전이를 늘리고 기점 교체·방향 반전을
          줄였으나 기간 교대 전형만으로는 카운트
          등급을 기준만큼 안정시키지 못한다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 전체 깊이 피보나치(완결 조정 보너스 A/B):
          조정 깊이는 A파 깊이와 C/A 비율로만 평가돼,
          조정 전체가 추진의 38.2·50·61.8% 부근을
          되돌리면 최대 +4를 주는 안(B)을 새 종목군
          사전등록 쌍대 A/B(44종목·전이 1,039건)로
          검증했는데, B 카운트는 컷오프의 2.8%에서
          현행과 달라졌고 리페인트율은 59.2%에서
          58.7%로 절대 0.5%p·상대 0.8% 줄었으며 방향
          적중은 50.2%에서 50.7%, 바이어스 방향 4주
          수익률은 약 -0.73%에서 약
          -0.66%였습니다. 방향은 맞았지만 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 보너스는 적용하지
          않았습니다. 동일·라벨 전진 전이를 늘리고
          방향 반전을 줄였으나 전체 깊이 전형만으로는
          카운트 등급을 기준만큼 안정시키지 못한다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파 세분 검증 추가 가중(추진 카운트 보너스 A/B):
          세분 점수는 모든 구간이 같은 가중이라, 3파
          구간 세분이 통과하면 +2를 더 주는 안(B)을 새
          종목군 사전등록 쌍대 A/B(39종목·전이 983건)로
          검증했는데, B 카운트는 컷오프의 3.2%에서
          현행과 달라졌고 리페인트율은 56.2%에서
          56.7%로 오히려 늘었으며 방향 적중은 48.7%에서
          48.3%, 바이어스 방향 4주 수익률은 약 +0.02%에서
          약 -0.20%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 추가 가중은 적용하지 않았습니다. 동일
          전이를 기점 교체로 바꿔 3파 세분 확인만으로는
          카운트 등급을 안정시키는 쪽으로 작동하지
          않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          이중 연장 감점(균등성·연장 가이드라인 A/B):
          연장은 보통 한 파동에서만 일어난다는 전형에
          따라, 추진 파동 두 개 이상이 가장 짧은 추진
          파동의 1.618배 이상이면 -4를 주는 안(B)을 새
          종목군 사전등록 쌍대 A/B(37종목·전이 905건)로
          검증했는데, B 카운트는 컷오프의 8.3%에서
          현행과 달라졌고 리페인트율은 59.2%에서
          58.3%로 절대 0.9%p·상대 1.5% 줄었으며 방향
          적중은 53.1%에서 51.9%, 바이어스 방향 4주
          수익률은 약 +0.16%에서 약 -0.06%였습니다.
          방향은 맞았지만 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          감점은 적용하지 않았습니다. 라벨 전진 전이를
          늘리고 기점 교체·방향 반전을 줄였으나 이중
          연장 전형만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          교대 법칙 방향 비대칭(2파 급격·4파 횡보 전형
          가중 A/B): 교대는 형태가 다르면 방향과
          무관하게 같은 보너스를 받아, 2파 급격형·4파
          횡보형 전형 교대는 +5를 유지하고 역전형
          교대는 +2로 낮추는 안(B)을 새 종목군
          사전등록 쌍대 A/B(43종목·전이 1,048건)로
          검증했는데, B 카운트는 컷오프의 0.8%에서
          현행과 달라졌고 리페인트율은 54.0%에서
          53.9%로 절대 0.1%p·상대 0.2% 줄었으며 방향
          적중은 52.0%에서 51.9%, 바이어스 방향 4주
          수익률은 약 +0.58%에서 약
          +0.53%였습니다. 방향은 맞았지만 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 비대칭은 적용하지
          않았습니다. 역전형 교대가 승자 카운트에
          나타나는 경우 자체가 드물어 교대 전형의
          방향 비대칭만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          연장 위치별 균등성(1파 연장 시 3파≈5파, 5파
          연장 시 3파≈1파 A/B): 균등 보너스는 3파 연장
          시 5파≈1파에만 있어, 나머지 두 연장 위치의
          비연장 쌍 균등에도 +3을 주는 안(B)을 새
          종목군 사전등록 쌍대 A/B(35종목·전이 851건)로
          검증했는데, B 카운트는 컷오프의 0.2%에서
          현행과 달라졌고 리페인트율은 58.6%로
          동일했으며 방향 적중은 47.8%, 바이어스 방향
          4주 수익률은 약 -1.17%로 같았습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 보너스는 적용하지
          않았습니다. 1파·5파 연장 카운트에서 비연장
          쌍이 균등 구간에 드는 경우 자체가 승자
          카운트에 거의 나타나지 않아 균등성 전형의
          나머지 두 경우를 채우는 것만으로는 카운트
          등급을 기준만큼 안정시키지 못한다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          별도 카운트 우선 순위값 격차(+28→+15 A/B):
          중첩 카운트 대신 별도 카운트를 기준 카운트로
          우선 표시하는 조건은 규칙 적합 +15점과 순위값
          +28점을 동시에 요구해, 순위값에 이미 포함된
          적합 격차를 이중으로 셉니다. 순위값 격차를
          적합 격차와 같은 +15점으로 낮추는 안(B)을 새
          종목군 사전등록 쌍대 A/B(41종목·전이
          1,007건)로 검증했는데, B 카운트는 컷오프의
          6.1%에서 현행과 달라졌지만 리페인트율은
          54.6%로 동일했고 방향 적중은 49.5%에서
          49.8%, 바이어스 방향 4주 수익률은 약
          -0.16%에서 약 -0.08%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 격차 완화는 적용하지
          않았습니다. 동일 전이와 기점 교체 감소를
          라벨 전진 감소와 방향 반전 증가가 맞바꿔
          리페인트 총량이 그대로였다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          얕은 2파 감점 절벽 선형화(되돌림 5% 경계
          -9점→0점 A/B): 2파 깊이는 피보나치 근접도로
          연속 채점되지만 얕은 2파 감점만 5% 경계에서
          -9점과 0점으로 갈려, 되돌림 0%에서 -9점·
          10%에서 0점으로 선형 감쇠시키는 안(B)을 새
          종목군 사전등록 쌍대 A/B(36종목·전이
          880건)로 검증했는데, B 카운트는 컷오프의
          0.0%에서 현행과 달라졌고 리페인트율은
          52.8%, 방향 적중은 49.1%, 바이어스 방향 4주
          수익률은 약 -0.03%로 모두 같았습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 선형화는 적용하지
          않았습니다. 얕은 2파 후보가 승자 경쟁에서
          감점 형태가 결과를 가를 위치에 오는 경우가
          없어 절벽의 불연속성이 기준 카운트 안정성에
          닿지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파 과연장 감점 절벽 선형화(3파/1파 2.618
          경계 -7점→0점 A/B): 3파 길이는 피보나치 확장
          근접도로 연속 채점되지만 과연장 감점만 2.618
          경계에서 한 번에 붙어, 비율 2.618에서 0점·
          4.236에서 -7점으로 선형으로 키우는 안(B)을
          새 종목군 사전등록 쌍대 A/B(49종목·전이
          1,203건)로 검증했는데, B 카운트는 컷오프의
          3.7%에서 현행과 달라졌고 리페인트율은
          56.5%에서 56.0%로 절대 0.5%p·상대 0.9%
          줄었으며 방향 적중은 51.3%에서 51.1%,
          바이어스 방향 4주 수익률은 약 +1.10%로
          같았습니다. 방향은 맞았지만 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 선형화는 적용하지
          않았습니다. 기점 교체 감소를 방향 반전
          증가가 맞바꿔 2.618 경계의 불연속성을
          없애는 것만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          깊은 2파 감점 절벽 선형화(되돌림 78.6% 경계
          -6점→0점 A/B): 2파 깊이는 피보나치 근접도로
          연속 채점되지만 깊은 2파 감점만 78.6% 경계에서
          한 번에 붙어, 되돌림 78.6%에서 0점·100%에서
          -6점으로 선형으로 키우는 안(B)을 새 종목군
          사전등록 쌍대 A/B(41종목·전이 1,027건)로
          검증했는데, B 카운트는 컷오프의 4.1%에서
          현행과 달라졌고 리페인트율은 52.8%에서
          52.7%로 절대 0.1%p·상대 0.2% 줄었으며 방향
          적중은 49.6%에서 48.8%, 바이어스 방향 4주
          수익률은 약 -0.10%에서 약 -0.18%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 크게 못 미쳐 선형화는
          적용하지 않았습니다. 기점 교체 감소를 방향
          반전 증가가 맞바꿔, 얕은 2파·3파 과연장에
          이어 단일 가이드라인 절벽의 불연속성을
          없애는 것만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 세 번째 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          얕은 4파 감점 절벽 선형화(되돌림 3% 경계
          -7점→0점 A/B): 4파 깊이는 피보나치 근접도로
          연속 채점되지만 얕은 4파 감점만 3% 경계에서
          -7점과 0점으로 갈려, 되돌림 0%에서 -7점·
          6%에서 0점으로 선형 감쇠시키는 안(B)을 새
          종목군 사전등록 쌍대 A/B(48종목·전이
          1,172건)로 검증했는데, B 카운트는 컷오프의
          0.0%에서 현행과 달라졌고 리페인트율은
          56.6%, 방향 적중은 51.1%, 바이어스 방향 4주
          수익률은 약 -0.01%로 모두 같았습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 선형화는 적용하지
          않았습니다. 얕은 2파에 이어 얕은 4파 후보도
          승자 경쟁에서 감점 형태가 결과를 가를 위치에
          오는 경우가 없어 절벽의 불연속성이 기준
          카운트 안정성에 닿지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          B파 과잉 감점 절벽 선형화(B/A 1.05·1.25 경계
          -6·-10점→0점 A/B): B파 되돌림은 피보나치
          근접도로 연속 채점되지만 확장 플랫/복합 조정
          감점만 두 경계에서 한 번에 뛰어, B/A 1.05에서
          0점·1.45에서 -10점으로 선형으로 키우는 안(B)을
          새 종목군 사전등록 쌍대 A/B(42종목·전이
          1,054건)로 검증했는데, B 카운트는 컷오프의
          2.4%에서 현행과 달라졌고 리페인트율은
          52.9%에서 53.2%로 절대 0.3%p 늘었으며 방향
          적중은 47.5%에서 47.4%, 바이어스 방향 4주
          수익률은 약 -0.51%에서 약 -0.52%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 선형화는 적용하지
          않았습니다. 기점 교체는 그대로인 채 방향
          반전이 늘어, 얕은 2파·3파 과연장·깊은
          2파·얕은 4파에 이어 이중 절벽까지 단일
          가이드라인 절벽의 불연속성을 없애는
          것만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 다섯 번째 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파 절단 감점 절벽 선형화(3파 종점 경계
          -4점→0점 A/B): 5파 길이는 피보나치 근접도로
          연속 채점되지만 절단 감점만 3파 종점 경계에서
          한 번에 붙어, 부족분이 1파 길이의 38.2%에
          닿을 때 -4점이 되도록 선형으로 키우는 안(B)을
          새 종목군 사전등록 쌍대 A/B(37종목·전이
          887건)로 검증했는데, B 카운트는 컷오프의
          2.0%에서 현행과 달라졌고 리페인트율은
          58.3%에서 58.2%로 절대 0.1%p 줄었으며 방향
          적중은 51.7%로 동일, 바이어스 방향 4주
          수익률은 약 +0.83%에서 약 +0.73%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 크게 못 미쳐 선형화는
          적용하지 않았습니다. 방향 반전 감소를 기점
          교체 증가가 맞바꿔, 얕은 2파·3파 과연장·깊은
          2파·얕은 4파·B파 과잉에 이어 절단까지 단일
          가이드라인 절벽의 불연속성을 없애는
          것만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 여섯 번째 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          C파 과연장 감점 이중 절벽 선형화(C/A 1.9·2.618
          경계 -3·-8점→0점 A/B): C파 길이는 피보나치
          근접도로 연속 채점되지만 과연장 감점만 두
          경계에서 한 번에 뛰어, C/A 1.9에서 0점·2.618에서
          -8점으로 선형으로 키우는 안(B)을 새 종목군
          사전등록 쌍대 A/B(39종목·전이 968건)로
          검증했는데, B 카운트는 컷오프의 0.5%에서
          현행과 달라졌고 리페인트율은 57.6%에서
          57.4%로 절대 0.2%p 줄었으며 방향 적중은
          46.0%에서 46.1%, 바이어스 방향 4주 수익률은
          약 +0.08%에서 약 +0.09%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 선형화는 적용하지
          않았습니다. 승자가 컷오프의 0.5%에서만
          바뀌어, 얕은 2파·3파 과연장·깊은 2파·얕은
          4파·B파 과잉·5파 절단에 이어 C파 과연장
          이중 절벽까지 단일 가이드라인 절벽의
          불연속성을 없애는 것만으로는 카운트 등급을
          기준만큼 안정시키지 못한다는 일곱 번째
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파 연장 보너스 이중 절벽 선형화(3파/1파 1·1.618
          경계 +4·+3점→0점 A/B): 3파 길이는 피보나치
          근접도로 연속 채점되지만 연장 보너스만 두
          경계에서 한 번에 붙어, 비율 0.618에서 0점·1에서
          +4점, 1에서 0점·1.618에서 +3점으로 선형으로
          키우는 안(B)을 새 종목군 사전등록 쌍대
          A/B(35종목·전이 873건)로 검증했는데, B 카운트는
          컷오프의 2.7%에서 현행과 달라졌고 리페인트율은
          56.4%로 동일했으며 방향 적중은 48.6%에서
          48.9%, 바이어스 방향 4주 수익률은 약 +1.05%에서
          약 +1.04%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐 선형화는
          적용하지 않았습니다. 방향 반전 감소를 기점 교체
          증가가 정확히 맞바꿔, 감점 절벽 일곱 개에 이어
          양의 보너스 이중 절벽까지 단일 가이드라인
          절벽의 불연속성을 없애는 것만으로는 카운트
          등급을 기준만큼 안정시키지 못한다는 여덟 번째
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          채널링 5파 종점 항 절벽 선형화(허용폭 경계
          +3점→throw-over -1점·throw-under -2점 A/B):
          5파 종점이 채널선 허용폭 안에 들면 +3점, 벗어나면
          -1~-2점이 한 번에 붙어 경계에서 등급이 4~5점
          급변하므로, 이탈 비율에 따라 경계값 1.5점을 거쳐
          종착값까지 선형으로 잇는 안(B)을 새 종목군
          사전등록 쌍대 A/B(40종목·전이 979건)로
          검증했는데, B 카운트는 컷오프의 2.0%에서
          현행과 달라졌고 리페인트율은 56.5%에서
          56.2%로 절대 0.3%p 줄었으며 방향 적중은
          53.8%에서 54.0%, 바이어스 방향 4주 수익률은
          약 +1.94%에서 약 +1.95%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 선형화는 적용하지
          않았습니다. 가장 큰 가이드라인 절벽조차 승자를
          컷오프의 2.0%에서만 바꿔, 감점·보너스 절벽
          여덟 개에 이어 채널 종점 절벽까지 단일
          가이드라인 절벽의 불연속성을 없애는 것만으로는
          카운트 등급을 기준만큼 안정시키지 못한다는
          아홉 번째 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          채널 평행 보너스 절벽 선형화(기울기 비율
          0.4~2.5 안 +2점·밖 0점 A/B): 2-4선/1-3선
          기울기 비율이 경계 안이면 +2점, 밖이면 0점이
          한 번에 붙어 경계 양쪽 같은 구조가 2점 차이로
          갈리므로, 비율 1에서 +2점·0.4와 2.5에서 0점에
          닿는 로그 삼각형으로 잇는 안(B)을 새 종목군
          사전등록 쌍대 A/B(45종목·전이 1074건)로
          검증했는데, B 카운트는 컷오프의 3.0%에서
          현행과 달라졌고 리페인트율은 56.8%에서
          57.7%로 절대 0.9%p 나빠졌으며 방향 적중은
          52.4%에서 52.8%, 바이어스 방향 4주 수익률은
          약 +0.78%에서 약 +0.83%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 선형화는 적용하지 않았습니다.
          삼각형으로 바꾸면 완전 평행 근처만 만점을
          유지하고 경계 안쪽 대부분이 감점돼 승자 교체가
          오히려 늘어, 절벽 아홉 개에 이어 채널 평행
          절벽까지 단일 가이드라인 절벽의 불연속성을
          없애는 것만으로는 카운트 등급을 기준만큼
          안정시키지 못한다는 열 번째 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          균등성 보너스 절벽 선형화(5파/1파 0.8~1.25 안
          +3·+1.5점·밖 0점 A/B): 비율이 경계 안이면
          보너스가 한 번에 붙어 경계 양쪽 같은 구조가
          1.5~3점 차이로 갈리므로, 비율 1에서 최대·0.8과
          1.25에서 0점에 닿는 로그 삼각형으로 잇는 안(B)을
          새 종목군 사전등록 쌍대 A/B(49종목·전이
          1182건)로 검증했는데, B 카운트는 컷오프의
          1.1%에서 현행과 달라졌고 리페인트율은 56.5%에서
          56.7%로 절대 0.2%p 나빠졌으며 방향 적중은
          51.6%에서 51.3%, 바이어스 방향 4주 수익률은 약
          +1.03%에서 약 +1.00%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 선형화는 적용하지 않았습니다.
          삼각형으로 바꾸면 완전 균등 근처만 만점을
          유지하고 경계 안쪽 대부분이 감점돼, 절벽 열
          개에 이어 균등성 절벽까지 단일 가이드라인
          절벽의 불연속성을 없애는 것만으로는 카운트
          등급을 기준만큼 안정시키지 못한다는 열한 번째
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          깊이 가이드라인 38.2% 보너스 절벽 선형화(4파
          되돌림 23.2~53.2% 안 +2점·밖 0점 A/B): 되돌림이
          경계 안이면 보너스가 한 번에 붙어 경계 양쪽 같은
          구조가 2점 차이로 갈리므로, 38.2%에서 최대·양
          경계에서 0점에 닿는 삼각형으로 잇는 안(B)을 새
          종목군 사전등록 쌍대 A/B(45종목·전이 1113건)로
          검증했는데, B 카운트는 컷오프의 3.7%에서
          현행과 달라졌고 리페인트율은 55.6%에서
          56.4%로 절대 0.8%p 나빠졌으며 방향 적중은
          50.7%에서 50.6%, 바이어스 방향 4주 수익률은 약
          +0.23%에서 약 -0.05%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 선형화는 적용하지 않았습니다.
          삼각형으로 바꾸면 38.2% 근처만 만점을 유지하고
          경계 안쪽 대부분이 감점돼, 절벽 열한 개에 이어
          깊이 절벽까지 단일 가이드라인 절벽의
          불연속성을 없애는 것만으로는 카운트 등급을
          기준만큼 안정시키지 못한다는 열두 번째
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          무효화선 거리 취약성(순위 감점 추가 A/B): 순위값은
          무효화선까지 현재가가 얼마나 떨어져 있는지를 보지
          않아, 무효화선이 코앞인 카운트(1파 영역 경계에
          붙은 4파, 100% 되돌림에 붙은 깊은 2파)가 작은
          움직임에 무효화돼도 근소한 우위로 선택될 수
          있습니다. 무효화선이 해상도 임계 이동 1회 안에
          있는 후보에 최대 -6점 감점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(50종목·전이 1255건)로
          검증했는데, B 카운트는 컷오프의 5.3%에서
          현행과 달라졌고 리페인트율은 57.9%에서 57.7%로
          절대 0.2%p만 줄었으며 방향 적중은 50.9%에서
          51.6%, 바이어스 방향 4주 수익률은 약 -0.04%에서
          약 +0.02%였습니다. 방향 지표는 모두 B 쪽이
          좋았지만 사전등록 기준(리페인트 상대 20% 이상·
          절대 2%p 이상 감소)에 크게 못 미쳐 취약성
          감점은 적용하지 않았습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          다중 해상도 합의(순위 보너스 추가 A/B): 다중
          해상도 스캔은 같은 피벗 구조가 몇 개 임계에서
          동시에 보이는지를 버리는데, 넓은 임계 구간에서
          보이는 구조는 차수가 분명해("right look") 작은
          이동에도 피벗 집합이 유지될 것으로 봤습니다.
          유효 후보로 등장한 해상도 수에 비례해 추가
          해상도당 +2점(최대 +8점)을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(43종목·전이 1049건)로
          검증했는데, B 카운트는 컷오프의 8.0%에서
          현행과 달라졌지만 리페인트율은 55.7%에서
          56.7%로 절대 1.0%p 오히려 나빠졌으며 방향
          적중은 53.5%에서 53.2%, 바이어스 방향 4주
          수익률은 약 +0.57%에서 약 +0.36%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 합의 보너스는
          적용하지 않았습니다. 합의 수에 굵은 해상도가
          포함돼 보너스가 해상도 감점을 상쇄하며 상위
          차수 카운트를 끌어올리는데, 그렇게 교체된
          승자는 현재 구간 설명력이 약해 더 자주
          교체된다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          기점 극값(순위 보너스 추가 A/B): 리페인트의 가장
          큰 부류는 기점 교체로, 기점이 더 큰 구조 안의
          작은 피벗이면 상위 차수 카운트가 흡수하며
          교체되기 쉽습니다. 기점이 카운트 기간만큼의
          직전 구간에서도 극값을 유지하는 후보에 +5점을
          더하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(38종목·전이 907건)로 검증했는데, B 카운트는
          컷오프의 8.6%에서 현행과 달라졌고 리페인트율은
          60.1%에서 58.4%로 절대 1.7%p 줄었으며 방향
          적중은 51.2%에서 50.7%, 바이어스 방향 4주
          수익률은 약 -0.04%에서 약 -0.29%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못 미쳐
          보너스는 적용하지 않았습니다. 기점 교체는
          줄었지만 방향 반전이 늘어 상쇄돼, 기점
          안정성만으로는 등급 전체가 기준만큼
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          2-4 추세선 신속 돌파 확인(순위 보너스 추가
          A/B): 채널링은 5파 종점이 평행 채널 어디에
          닿았는지만 보고, 5파 완료 뒤 2-4선이 5파
          기간보다 짧은 시간에 깨졌는지(완료 확인
          규칙)는 보지 않습니다. 확정된 5파 종점 이후
          5파 기간 이내에 종가가 2-4선을 돌파한 후보에
          +5점을 더하는 안(B)을 새 종목군 사전등록
          쌍대 A/B(38종목·전이 920건)로 검증했는데, B
          카운트는 컷오프의 6.3%에서 현행과 달라졌지만
          리페인트율은 56.6%에서 57.2%로 절대 0.5%p
          오히려 나빠졌으며 방향 적중은 49.2%로 같고
          바이어스 방향 4주 수익률은 약 -0.01%에서 약
          -0.09%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          보너스는 적용하지 않았습니다. 기점 교체는
          그대로고 방향 반전이 늘어, 완료가 확인된
          카운트를 끌어올리면 반대 방향 상위 구조가
          그 완료를 흡수하는 교체가 늘어난다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파 가격 속도(파동 성격 순위 보너스 추가
          A/B): 파동 성격은 거래량·RSI로만 들어가고
          가격 속도(로그 길이/기간)는 점수에 없습니다.
          3파 속도가 1파보다 빠르고 5파가 있으면
          5파보다도 빠른 후보에 +5점을 더하는 안(B)을
          새 종목군 사전등록 쌍대 A/B(34종목·전이
          829건)로 검증했는데, B 카운트는 컷오프의
          4.3%에서 현행과 달라졌고 리페인트율은
          55.1%에서 54.9%로 절대 0.2%p만 줄었으며
          방향 적중은 45.5%에서 44.3%, 바이어스 방향
          4주 수익률은 약 -1.52%에서 약
          -1.90%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소, 수익률 악화
          0.3%p 이내)에 못 미쳐 보너스는 적용하지
          않았습니다. 방향 반전은 줄었지만 기점 교체가
          그대로여서, 3파 속도가 전형적인 카운트를
          끌어올려도 기점 정체성은 안정되지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 A·C파 시간 대칭(순위 보너스 추가 A/B):
          조정 시간 비례는 A·B 기간 감점만 검증했고,
          A파와 C파가 비슷한 기간에 형성되는 시간 대칭은
          점수에 없습니다. 확정된 C파 종점이 있고 C파
          기간이 A파 기간의 0.618~1.618배인 후보에
          +5점을 더하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(26종목·전이 611건)로 검증했는데, B 카운트는
          컷오프의 5.1%에서 현행과 달라졌고 리페인트율은
          56.8%에서 55.8%로 절대 1.0%p 줄었으며 방향
          적중은 48.5%에서 49.1%, 바이어스 방향 4주
          수익률은 약 -0.56%에서 약 -0.66%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못 미쳐
          보너스는 적용하지 않았습니다. 방향 반전은
          줄었지만 기점 교체가 늘어 일부 상쇄돼, 조정
          시간 대칭만으로는 등급 전체가 기준만큼
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파 종점 피보나치·채널 합류(순위 보너스 추가
          A/B): 5파 종점은 균등성(5파≈1파)과 채널 종점이
          각각 따로 점수에 들어가지만, 피보나치 목표와
          채널선이 같은 가격대에서 겹치는 합류
          (confluence)는 상호작용 항으로 점수에 없습니다.
          확정된 5파 종점이 두 기준 양쪽에 동시에 가까운
          후보에 +5점을 더하는 안(B)을 새 종목군 사전등록
          쌍대 A/B(26종목·전이 625건)로 검증했는데, B
          카운트는 컷오프의 0.5%에서만 현행과 달라졌고
          리페인트율은 54.9%에서 55.0%로 오히려 절대
          0.2%p 늘었으며 방향 적중은 52.4%에서 52.6%,
          바이어스 방향 4주 수익률은 약 +0.50%로
          같았습니다. 사전등록 기준(리페인트 상대 20%
          이상·절대 2%p 이상 감소)에 못 미쳐 보너스는
          적용하지 않았습니다. 두 기준이 동시에 맞는
          종점은 이미 각 항의 점수로 선택되고 있어 합류
          항이 순위를 바꿀 여지가 거의 없다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          베이스 채널(0-2선 평행선 3파 종점 순위 보너스
          추가 A/B): 채널링은 1-3선·2-4선 평행과 5파
          채널 종점만 점수에 있고, 0-2선과 평행하게
          1파 종점을 지나는 베이스 채널선 부근에서
          3파가 끝나는지는 보지 않습니다. 확정된 3파
          종점이 베이스 채널선에서 1파 길이의 0.18배
          안에 있는 후보에 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(41종목·전이
          1009건)로 검증했는데, B 카운트는 컷오프의
          5.1%에서 현행과 달라졌고 리페인트율은
          55.5%에서 55.0%로 절대 0.5%p 줄었으며 방향
          적중은 47.7%에서 47.2%, 바이어스 방향 4주
          수익률은 약 -0.25%에서 약 -0.23%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게
          못 미쳐 보너스는 적용하지 않았습니다. 기점
          교체는 줄었지만 방향 반전이 늘어 일부
          상쇄돼, 3파 종점의 베이스 채널 적합만으로는
          등급 전체가 기준만큼 안정되지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          2파 깊은 되돌림 전형(순위 보너스 추가 A/B): 2파
          되돌림은 피보나치 근접도와 얕은·깊은 2파 감점만
          점수에 있고, 2파는 깊게(대개 50~61.8%) 되돌리고
          4파는 얕게 끝나는 깊이 전형의 비대칭은 보지
          않습니다. 확정된 2파 종점이 1파의 50~85%를
          되돌린 후보에 +5점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(45종목·전이 1120건)로
          검증했는데, B 카운트는 컷오프의 6.3%에서
          현행과 달라졌고 리페인트율은 56.7%에서
          56.3%로 절대 0.4%p 줄었으며 방향 적중은
          49.0%에서 48.5%, 바이어스 방향 4주 수익률은
          약 +0.03%에서 약 -0.08%였습니다. 감소 방향은
          맞았지만 사전등록 기준(리페인트 상대 20%
          이상·절대 2%p 이상 감소)에 크게 못 미쳐
          보너스는 적용하지 않았습니다. 기점 교체와 방향
          반전이 각각 3건·1건만 줄어, 2파 깊이 전형만으로는
          등급 전체가 기준만큼 안정되지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파 가격 속도 둔화(순위 보너스 추가 A/B): 파동
          성격에서 3파는 가장 강한 추진이고 5파는
          추진력이 둔화되는 것이 전형인데, 점수에는 3파
          속도와 거래량·RSI 다이버전스만 있고 5파
          자체의 가격 속도(로그 길이/기간)가 3파보다
          느려졌는지는 보지 않습니다. 확정된 5파 속도가
          3파 속도의 0.8배 이하인 후보에 +5점을 더하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(42종목·전이
          1043건)로 검증했는데, B 카운트는 컷오프의
          4.7%에서 현행과 달라졌고 리페인트율은
          57.6%에서 57.3%로 절대 0.3%p 줄었으며 방향
          적중은 50.6%에서 51.2%, 바이어스 방향 4주
          수익률은 약 +0.88%에서 약 +0.85%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게
          못 미쳐 보너스는 적용하지 않았습니다. 기점
          교체는 줄었지만 방향 반전이 늘어 일부
          상쇄돼, 5파 속도 둔화만으로는 등급 전체가
          기준만큼 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파·1파 기간 균등성(순위 보너스 추가 A/B):
          균등성 가이드라인은 가격 길이(1파≈5파)만
          점수에 있고, 5파 기간이 1파 기간과 피보나치
          비례 범위인지는 보지 않습니다. 확정된 5파
          기간이 1파 기간의 0.618~1.618배인 후보에
          +5점을 더하는 안(B)을 새 종목군 사전등록
          쌍대 A/B(34종목·전이 795건)로 검증했는데, B
          카운트는 컷오프의 5.2%에서 현행과 달라졌고
          리페인트율은 56.9%에서 57.4%로 절대 0.5%p
          늘었으며 방향 적중은 52.1%에서 52.0%,
          바이어스 방향 4주 수익률은 약 +0.66%에서 약
          +0.64%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 크게 못 미쳐
          보너스는 적용하지 않았습니다. 기점 교체와
          방향 반전이 모두 늘어, 기간 균등성만으로는
          등급 전체가 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 C파 가격 속도(순위 보너스 추가 A/B): C파는
          조정 안의 추진파라 A파보다 빠르게 움직이는 것이
          전형인데, 점수에는 C파/A파 길이 비율과 시간
          대칭만 있고 C파 자체의 가격 속도(로그 길이/기간)가
          A파보다 빠른지는 보지 않습니다. 확정된 C파 속도가
          A파보다 빠른 후보에 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(36종목·전이 833건)로
          검증했는데, B 카운트는 컷오프의 2.0%에서 현행과
          달라졌고 리페인트율은 56.2%에서 56.5%로 절대
          0.4%p 늘었으며 방향 적중은 50.7%에서 50.8%,
          바이어스 방향 4주 수익률은 약 +0.52%에서 약
          +0.53%였습니다. 사전등록 기준(리페인트 상대 20%
          이상·절대 2%p 이상 감소)에 크게 못 미쳐 보너스는
          적용하지 않았습니다. 기점 교체와 방향 반전이 모두
          늘어, C파 속도 우위만으로는 등급 전체가
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 전체 되돌림 깊이(순위 보너스 추가 A/B): 조정
          깊이 가이드라인은 추진의 38.2~61.8% 되돌림이
          전형인데, 점수에는 A파 되돌림 비율과 C파/A파
          비율만 있고 완성된 A-B-C 조정 전체가 추진을
          얼마나 되돌렸는지(C 종점 기준)는 보지 않습니다.
          확정된 C파 종점 기준 조정 전체 되돌림 비율이
          0.382~0.786인 후보에 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(36종목·전이 847건)로
          검증했는데, B 카운트는 컷오프의 1.4%에서 현행과
          달라졌고 리페인트율은 54.1%에서 54.4%로 절대
          0.4%p 늘었으며 방향 적중은 50.5%에서 50.4%,
          바이어스 방향 4주 수익률은 약 -0.35%에서 약
          -0.52%였습니다. 사전등록 기준(리페인트 상대 20%
          이상·절대 2%p 이상 감소)에 크게 못 미쳐 보너스는
          적용하지 않았습니다. 기점 교체와 방향 반전이 모두
          늘어, 조정 깊이 전형만으로는 등급 전체가
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 B파 가격 속도 둔화(순위 보너스 추가 A/B):
          B파는 조정 안의 역추세 다리라 A파보다 느리고
          겹치며 움직이는 것이 전형인데, 점수에는 B파
          되돌림 비율과 과잉 감점만 있고 B파 자체의 가격
          속도(로그 길이/기간)가 A파보다 느려졌는지는 보지
          않습니다. 확정된 B파 속도가 A파보다 느린 후보에
          +5점을 더하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(31종목·전이 763건)로 검증했는데, B 카운트는
          컷오프의 5.8%에서 현행과 달라졌고 리페인트율은
          52.8%에서 52.0%로 절대 0.8%p 줄었으며 방향
          적중은 48.2%에서 48.5%, 바이어스 방향 4주
          수익률은 약 -0.30%에서 약 -0.39%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게 못
          미쳐 보너스는 적용하지 않았습니다. 기점 교체는
          줄었지만 방향 반전이 늘어 일부 상쇄돼, B파 속도
          전형만으로는 등급 전체가 기준만큼 안정되지
          않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          4파 가격 속도 둔화(교대·파동 성격 순위 보너스
          추가 A/B): 교대 법칙은 내부 형태와 2·4파 기간
          비율로만 채점돼, 급격한 2파와 달리 4파가
          횡보하며 느리게 움직이는 가격 속도(로그
          길이/기간) 자체의 둔화는 보지 않습니다. 확정된
          4파 속도가 2파보다 느린 후보에 +5점을 더하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(40종목·전이
          1,005건)로 검증했는데, B 카운트는 컷오프의
          7.7%에서 현행과 달라졌고 리페인트율은 54.7%에서
          53.9%로 절대 0.8%p 줄었으며 방향 적중은 49.2%에서
          49.0%, 바이어스 방향 4주 수익률은 약 +0.29%에서
          약 +0.15%였습니다. 감소 방향은 맞았지만 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 보너스는 적용하지
          않았습니다. 기점 교체는 줄었지만 방향 반전이
          늘어 일부 상쇄돼, 4파 속도 전형만으로는 등급
          전체가 기준만큼 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          2파 가격 속도 둔화(파동 성격 순위 보너스
          추가 A/B): 2파는 추진 뒤의 조정이라 1파보다
          느리게 되돌리는 것이 전형인데, 점수에는 2파
          되돌림 비율과 깊이 전형만 있고 2파 자체의
          가격 속도(로그 길이/기간)가 1파보다
          느려졌는지는 보지 않습니다. 확정된 2파 속도가
          1파보다 느린 후보에 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(23종목·전이
          566건)로 검증했는데, B 카운트는 컷오프의
          6.0%에서 현행과 달라졌고 리페인트율은 54.4%에서
          53.7%로 절대 0.7%p 줄었으며 방향 적중은 48.4%에서
          47.8%, 바이어스 방향 4주 수익률은 약 +1.09%로
          같았습니다. 감소 방향은 맞았지만 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 보너스는 적용하지
          않았습니다. 방향 반전은 줄었지만 기점 교체가
          늘어 일부 상쇄돼, 2파 속도 전형만으로는 등급
          전체가 기준만큼 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 A파 가격 속도 둔화(파동 성격 순위 보너스
          추가 A/B): A파는 추진이 끝난 뒤의 첫 역추세
          다리라 마지막 추진 다리인 5파보다 느리게
          움직이는 것이 전형인데, 점수에는 A파 되돌림
          비율만 있고 A파 자체의 가격 속도(로그
          길이/기간)가 5파보다 느려졌는지는 보지
          않습니다. 확정된 A파 속도가 5파보다 느린
          후보에 +5점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(33종목·전이 787건)로
          검증했는데, B 카운트는 컷오프의 6.9%에서
          현행과 달라졌고 리페인트율은 56.3%에서
          58.2%로 절대 1.9%p 오히려 늘었으며 방향
          적중은 51.1%에서 50.4%, 바이어스 방향 4주
          수익률은 약 -0.32%에서 약 -0.25%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 보너스는 적용하지
          않았습니다. 기점 교체는 줄었지만 방향 반전이
          늘어, 느린 A파는 조정 전형이라기보다 더 큰
          조정의 초입이라 구조 전체가 교체되는 경우가
          많다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정 깊이 영역(C파 종점이 직전 4파 영역에서
          종료하는 순위 보너스 추가 A/B): 깊이
          가이드라인은 4파가 38.2% 부근·직전 하위 4파
          영역에서 끝나는지만 채점하고, 완성된 A-B-C
          조정 전체가 직전 4파 종점 레벨 부근에서
          끝나는지는 보지 않습니다. 확정된 C파 종점이
          4파 종점 레벨의 추진 길이 ±18% 이내에서 끝난
          후보에 +5점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(35종목·전이 862건)로
          검증했는데, B 카운트는 컷오프의 1.0%에서
          현행과 달라졌고 리페인트율은 58.2%로 현행과
          같았으며 방향 적중은 50.1%에서 50.2%,
          바이어스 방향 4주 수익률은 약 +0.39%에서 약
          +0.31%였습니다. 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          보너스는 적용하지 않았습니다. 기점 교체
          증가와 방향 반전 감소가 정확히 상쇄돼, C파
          종점이 4파 영역에 닿았다는 사실만으로는 완성
          사이클 판정이 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          조정/추진 기간 피보나치 비례(순위 보너스 추가
          A/B): 시간 비례는 3파/1파 기간과 조정 기간이
          추진의 0.2배 미만인 경우만 채점하고, 완성된
          A-B-C 조정 전체 기간이 추진 기간과 피보나치
          비례(0.382·0.618·1배)를 이루는지는 보지
          않습니다. 확정된 C파 후보에 비율 근접도만큼
          최대 +5점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(24종목·전이 563건)로
          검증했는데, B 카운트는 컷오프의 1.1%에서
          현행과 달라졌고 리페인트율은 55.8%에서
          56.1%로 오히려 늘었으며 방향 적중은
          49.4%에서 49.0%, 바이어스 방향 4주 수익률은
          약 +0.81%에서 약 +0.73%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 보너스는 적용하지
          않았습니다. 기점 교체는 줄었지만 방향 반전이
          더 늘어, 기간 비례 전형만으로는 완성 사이클
          판정이 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          3파/1파 기간 피보나치 비례(순위 보너스 추가
          A/B): 시간 비례는 3파/1파 기간 비율이
          0.3~3.5배를 벗어날 때의 감점만 채점하고, 3파
          기간이 1파 기간과 피보나치 비례
          (0.618·1·1.618·2.618배)를 이루는지는 보지
          않습니다. 확정된 3파 종점 후보에 비율
          근접도만큼 최대 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(27종목·전이 667건)로
          검증했는데, B 카운트는 컷오프의 4.3%에서
          현행과 달라졌고 리페인트율은 57.1%에서
          57.7%로 오히려 늘었으며 방향 적중은
          47.7%에서 47.9%, 바이어스 방향 4주 수익률은
          약 -1.16%에서 약 -1.26%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 못 미쳐 보너스는 적용하지
          않았습니다. 기점 교체와 방향 반전이 모두
          늘어, 기간 비례 전형에 맞는 3파를 끌어올려도
          등급 전체가 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          2파/1파 기간 피보나치 비례(순위 보너스 추가
          A/B): 시간 비례는 3파/1파 기간 비율이
          0.3~3.5배를 벗어날 때의 감점만 채점하고, 2파
          기간이 1파 기간과 피보나치 비례
          (0.382·0.618·1·1.618배)를 이루는지는 보지
          않습니다. 확정된 2파 종점 후보에 비율
          근접도만큼 최대 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(47종목·전이
          1,166건)로 검증했는데, B 카운트는 컷오프의
          8.4%에서 현행과 달라졌고 리페인트율은
          57.1%에서 56.8%로 절대 0.3%p 줄었으며 방향
          적중은 49.7%로 같았고 바이어스 방향 4주
          수익률은 약 -0.73%에서 약 -0.79%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게
          못 미쳐 보너스는 적용하지 않았습니다. 기점
          교체·방향 반전이 각각 2건씩만 줄어, 기간
          비례 전형에 맞는 2파를 끌어올려도 등급
          전체가 기준만큼 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          4파/3파 기간 피보나치 비례(순위 보너스 추가
          A/B): 시간 비례는 3파/1파 기간 비율이
          0.3~3.5배를 벗어날 때의 감점만 채점하고, 4파
          기간이 3파 기간과 피보나치 비례
          (0.382·0.618·1배)를 이루는지는 보지
          않습니다. 확정된 4파 종점 후보에 비율
          근접도만큼 최대 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(37종목·전이 894건)로
          검증했는데, B 카운트는 컷오프의 5.3%에서
          현행과 달라졌고 리페인트율은 56.0%에서
          55.8%로 절대 0.2%p 줄었으며 방향 적중은
          49.7%에서 50.0%, 바이어스 방향 4주
          수익률은 약 -0.60%에서 약 -0.54%였습니다.
          감소 방향은 맞았지만 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게
          못 미쳐 보너스는 적용하지 않았습니다. 방향
          반전은 줄었지만 기점 교체가 늘어, 기간 비례
          전형에 맞는 4파를 끌어올려도 등급 전체가
          기준만큼 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파/3파 기간 피보나치 비례(순위 보너스 추가
          A/B): 시간 비례는 3파/1파 기간 비율이
          0.3~3.5배를 벗어날 때의 감점만 채점하고, 5파
          기간이 3파 기간과 피보나치 비례
          (0.382·0.618·1배)를 이루는지는 보지
          않습니다. 확정된 5파 종점 후보에 비율
          근접도만큼 최대 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(39종목·전이 891건)로
          검증했는데, B 카운트는 컷오프의 4.8%에서
          현행과 달라졌고 리페인트율은 56.7%에서
          55.7%로 절대 1.0%p 줄었으며 방향 적중은
          48.7%로 같았고 바이어스 방향 4주 수익률은
          약 -0.23%에서 약 -0.10%였습니다. 감소
          방향은 맞았지만 사전등록 기준(리페인트 상대
          20% 이상·절대 2%p 이상 감소)에 못 미쳐
          보너스는 적용하지 않았습니다. 기점 교체·
          방향 반전이 모두 줄고 라벨 전진이 늘었지만,
          기간 비례 전형에 맞는 5파를 끌어올려도 등급
          전체가 기준만큼 안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          B파/A파 기간 피보나치 비례(순위 보너스 추가
          A/B): 시간 비례는 3파/1파 기간 비율이
          0.3~3.5배를 벗어날 때의 감점만 채점하고,
          추진 뒤 조정에서 B파 기간이 A파 기간과
          피보나치 비례(0.382·0.618·1·1.618배)를
          이루는지는 보지 않습니다. 확정된 B파 종점
          후보에 비율 근접도만큼 최대 +5점을 더하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(44종목·
          전이 1,093건)로 검증했는데, B 카운트는
          컷오프의 5.4%에서 현행과 달라졌고
          리페인트율은 58.2%에서 58.6%로 오히려
          늘었으며 방향 적중은 50.5%에서 51.2%,
          바이어스 방향 4주 수익률은 약 -1.36%에서
          약 -1.10%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 보너스는 적용하지 않았습니다. 기점
          교체·방향 반전이 모두 늘어, 기간 비례
          전형에 맞는 B파를 끌어올려도 등급 전체가
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          C파/A파 기간 피보나치 비례(순위 보너스 추가
          A/B): 기간 피보나치 비례 쌍은 조정/추진·
          3파/1파·2파/1파·4파/3파·5파/3파·B파/A파까지
          측정됐고, 조정 내부의 두 추진성 다리인
          C파 기간이 A파 기간과 피보나치 비례
          (0.382·0.618·1·1.618배)를 이루는지는 보지
          않습니다. 확정된 C파 종점 후보에 비율
          근접도만큼 최대 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(35종목·전이
          874건)로 검증했는데, B 카운트는 컷오프의
          5.5%에서 현행과 달라졌고 리페인트율은
          54.7%에서 54.6%로 절대 0.1%p만 줄었으며
          방향 적중은 51.6%에서 50.9%, 바이어스
          방향 4주 수익률은 약 +1.48%에서 약
          +1.44%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 보너스는 적용하지 않았습니다. 기점
          교체는 늘고 방향 반전은 줄어, 기간 비례
          전형에 맞는 C파를 끌어올려도 등급 전체가
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          C파/B파 기간 피보나치 비례(순위 보너스 추가
          A/B): 기간 피보나치 비례 쌍은 조정/추진·
          3파/1파·2파/1파·4파/3파·5파/3파·B파/A파·
          C파/A파까지 측정됐고, 조정 내부에서 C파
          기간이 직전 B파 기간과 피보나치 비례
          (0.382·0.618·1·1.618배)를 이루는지는 보지
          않습니다. 확정된 C파 종점 후보에 비율
          근접도만큼 최대 +5점을 더하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(23종목·전이
          539건)로 검증했는데, B 카운트는 컷오프의
          4.5%에서 현행과 달라졌고 리페인트율은
          54.4%에서 54.5%로 오히려 늘었으며 방향
          적중은 50.4%에서 51.0%, 바이어스 방향
          4주 수익률은 약 +0.50%에서 약
          +0.61%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 보너스는 적용하지 않았습니다. 기점
          교체는 늘고 방향 반전은 줄어, 기간 비례
          전형에 맞는 C파를 끌어올려도 등급 전체가
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          교대 법칙 복잡도 교대(가이드라인 항 추가
          A/B): 교대 법칙은 형태(급격형 vs 횡보형)·
          깊이·기간 축이 측정됐지만, 2파가 단순한
          A-B-C(지그재그·플랫)면 4파는 복합한
          형태(삼각형·복합 조정)로 갈린다는 복잡도
          축은 보지 않습니다. 실제 형태가 모두
          분류된 후보에서 복잡도가 갈리면 +2점,
          같으면 -2점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(34종목·전이 838건)로
          검증했는데, B 카운트는 컷오프의 2.9%에서
          현행과 달라졌고 리페인트율은 56.0%에서
          56.2%로 오히려 늘었으며 방향 적중은
          51.1%로 같았고 바이어스 방향 4주
          수익률은 약 +0.68%에서 약 +0.65%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 항은 적용하지
          않았습니다. 방향 반전은 줄었지만 기점
          교체가 늘어, 복잡도 교대 전형에 맞는
          카운트를 끌어올려도 등급 전체가
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          C파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          조정의 종결 다리인 C파(추진성 5파동 또는
          종결 대각삼각형으로 세분되며 그 종료가 조정
          완료 판정의 중심)의 세분이 검증된 카운트와
          A·B파만 검증된 카운트가 같은 등급을
          받습니다. C파 세분 pass에 +2점을 더하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(33종목·
          전이 821건)로 검증했는데, B 카운트는
          컷오프의 3.4%에서 현행과 달라졌고
          리페인트율은 56.2%로 같았으며 방향 적중은
          48.5%에서 48.7%, 바이어스 방향 4주
          수익률은 약 -0.01%에서 약 0.00%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 가중은 적용하지
          않았습니다. 방향 반전은 줄었지만 기점
          교체가 늘어, 조정 종결 다리의 세분 확인
          만으로는 카운트 등급이 안정되지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          5파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          추진의 종결 다리인 5파(추진성 5파동 또는
          종결 대각삼각형으로 세분되며 그 종료가 추진
          완료 판정의 중심)의 세분이 검증된 카운트와
          다른 다리만 검증된 카운트가 같은 등급을
          받습니다. 5파 세분 pass에 +2점을 더하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(41종목·
          전이 1,018건)로 검증했는데, B 카운트는
          컷오프의 1.4%에서 현행과 달라졌고
          리페인트율은 56.8%에서 57.1%로 오히려
          늘었으며 방향 적중은 60.4%에서 60.2%,
          바이어스 방향 4주 수익률은 약 -0.50%에서
          약 -0.73%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 가중은 적용하지 않았습니다. 방향
          반전은 줄었지만 기점 교체가 늘어, 추진
          종결 다리의 세분 확인만으로는 카운트 등급이
          안정되지 않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          1파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          추진의 기점 다리인 1파(추진성 5파동 또는
          선행 대각삼각형으로 세분되며 그 구조 확인이
          기점 고정·2파 무효화선 판정의 중심)의 세분이
          검증된 카운트와 다른 다리만 검증된 카운트가
          같은 등급을 받습니다. 1파 세분 pass에 +2점을
          더하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(38종목·전이 907건)로 검증했는데, B
          카운트는 컷오프의 2.9%에서 현행과 달라졌고
          리페인트율은 57.1%에서 57.7%로 오히려
          늘었으며 방향 적중은 49.0%에서 48.9%,
          바이어스 방향 4주 수익률은 약 +0.11%에서
          약 +0.13%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 가중은 적용하지 않았습니다. 기점 교체와
          방향 반전이 모두 늘어, 기점 다리의 세분
          확인만으로는 카운트 등급이 안정되지 않는다는
          확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          2파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          추진의 첫 조정 다리인 2파(3파동으로 세분되며
          그 종료가 3파 개시와 2파 무효화선 판정의
          중심)의 세분이 검증된 카운트와 다른 다리만
          검증된 카운트가 같은 등급을 받습니다. 2파
          세분 pass에 +2점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(26종목·전이 623건)로
          검증했는데, B 카운트는 컷오프의 5.0%에서
          현행과 달라졌고 리페인트율은 58.4%에서
          58.1%로 절대 0.3%p만 줄었으며 방향 적중은
          48.9%에서 49.4%, 바이어스 방향 4주
          수익률은 약 -1.32%에서 약 -1.11%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 크게 못 미쳐 가중은
          적용하지 않았습니다. 기점 교체만 2건 줄고
          방향 반전은 같아, 첫 조정 다리의 세분 확인
          만으로는 카운트 등급이 기준만큼 안정되지
          않는다는 확인입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          4파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          추진의 둘째 조정 다리인 4파(3파동으로 세분되며
          그 종료가 5파 개시와 4파 무효화선 판정의
          중심이고 2파와의 교대 비교 대상)의 세분이
          검증된 카운트와 다른 다리만 검증된 카운트가
          같은 등급을 받습니다. 4파 세분 pass에 +2점을
          더하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(39종목·전이 984건)로 검증했는데, B
          카운트는 컷오프의 4.9%에서 현행과 달라졌고
          리페인트율은 52.3%에서 51.8%로 절대 0.5%p만
          줄었으며 방향 적중은 49.9%에서 50.2%,
          바이어스 방향 4주 수익률은 약 -0.16%에서
          약 +0.04%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게 못
          미쳐 가중은 적용하지 않았습니다. 기점 교체와
          방향 반전이 모두 조금 줄었지만 기준에는 한참
          모자라, 둘째 조정 다리의 세분 확인만으로는
          카운트 등급이 기준만큼 안정되지 않는다는
          확인입니다. 이로써 1·2·3·4·5·C파 전 구간의
          단독 세분 가중이 모두 같은 결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          A파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          조정의 첫 다리인 A파(지그재그·플랫에서는
          추진성 5파동, 삼각형에서는 3파동으로 세분되며
          그 구조 확인이 조정 개시 판정의 중심)의 세분이
          검증된 카운트와 다른 다리만 검증된 카운트가
          같은 등급을 받습니다. A파 세분 pass에 +2점을
          더하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(34종목·전이 854건)로 검증했는데, B
          카운트는 컷오프의 6.9%에서 현행과 달라졌고
          리페인트율은 49.2%에서 50.1%로 오히려
          늘었으며 방향 적중은 49.2%에서 49.7%,
          바이어스 방향 4주 수익률은 약 +0.44%에서
          약 +0.48%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 가중은 적용하지 않았습니다. 기점 교체와
          방향 반전이 모두 늘어, 조정 개시 다리의 세분
          확인만으로는 카운트 등급이 안정되지 않는다는
          확인입니다. 이로써 1·2·3·4·5·A·C파 단독
          세분 가중이 모두 같은 결론으로 닫혔고 남은
          구간은 B파뿐입니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          B파 세분 검증 추가 가중(세분 점수 항 추가
          A/B): 세분 점수는 모든 구간이 같은 가중이라,
          조정의 중간 다리인 B파(3파동으로 세분되며
          그 종료가 C파 개시와 조정 형태 판별의
          중심)의 세분이 검증된 카운트와 다른 다리만
          검증된 카운트가 같은 등급을 받습니다. B파
          세분 pass에 +2점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(33종목·전이 800건)로
          검증했는데, B 카운트는 컷오프의 5.3%에서
          현행과 달라졌고 리페인트율은 50.9%에서
          51.1%로 오히려 늘었으며 방향 적중은 48.6%에서
          48.5%, 바이어스 방향 4주 수익률은 약 -0.38%에서
          약 -0.42%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 가중은 적용하지 않았습니다. 방향
          반전은 줄었지만 기점 교체가 늘어, 조정
          중간 다리의 세분 확인만으로는 카운트 등급이
          안정되지 않는다는 확인입니다. 이로써
          1·2·3·4·5·A·B·C파 전 구간의 단독 세분
          가중이 모두 같은 결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 deep verified 추가 가중(세분 점수 항
          추가 A/B): 세분 pass 가중은 하위 다리까지
          재귀 검증된 deep verified가 +3.5점, 그 외
          pass가 +2.5점으로 차이 1점뿐이라, 1단계만
          확인된 카운트와 2단계까지 확인된 카운트가
          거의 같은 등급을 받습니다. deep verified
          pass에 +2점을 더하는 안(B)을 새 종목군
          사전등록 쌍대 A/B(39종목·전이 955건)로
          검증했는데, B 카운트는 컷오프의 10.8%에서
          현행과 달라졌고 리페인트율은 55.8%에서
          55.9%로 오히려 늘었으며 방향 적중은 49.1%로
          동일, 바이어스 방향 4주 수익률은 약 -0.25%에서
          약 -0.05%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 가중은 적용하지 않았습니다. 방향
          반전은 줄었지만 기점 교체가 늘어, 검증
          깊이를 더 무겁게 쳐도 카운트 등급이
          안정되지 않는다는 확인입니다. 이로써 세분
          가중 축은 구간·깊이 양쪽 모두 같은 결론으로
          닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 warn 완료 다리 감점 강화(세분 점수 항
          A/B): 세분 pass 추가 가중은 구간·깊이 양쪽
          모두 닫혔고, 남은 세분 축은 내부 구조가
          모호한 warn의 감점입니다. 완료 다리 warn
          감점은 -3점, 형성 중 다리는 -1.25점이라
          완료 다리의 구조가 모호한 카운트와 전
          다리가 확인된 카운트의 등급 차이가 작습니다.
          완료 다리 감점을 -5점으로 강화하는 안(B)을
          새 종목군 사전등록 쌍대 A/B(28종목·전이
          674건)로 검증했는데, B 카운트는 컷오프의
          16.8%에서 현행과 달라졌고 리페인트율은
          53.0%에서 54.7%로 오히려 늘었으며 방향
          적중은 51.3%에서 51.1%, 바이어스 방향 4주
          수익률은 약 -0.17%에서 약 +0.02%였습니다.
          사전등록 기준(리페인트 상대 20% 이상·절대
          2%p 이상 감소)에 못 미쳐 감점은 적용하지
          않았습니다. 방향 반전은 조금 줄었지만 기점
          교체가 늘어, 모호한 완료 다리를 더 무겁게
          벌해도 카운트 등급이 안정되지 않는다는
          확인입니다. 이로써 세분 점수 항의 가중
          조정은 pass·warn 양쪽 모두 같은 결론으로
          닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 fail 감점 강화(세분 점수 항 A/B): 세분
          pass 추가 가중과 warn 감점 강화는 모두
          닫혔고, 남은 세분 축은 내부 구조가 기대와
          정반대로 확정된 fail의 감점입니다. fail
          감점은 -10점에 모순 캡과 2개 이상 기각이
          함께 걸립니다. 감점을 -14점으로 강화하는
          안(B)을 새 종목군 사전등록 쌍대 A/B(31종목·
          전이 738건)로 검증했는데, B 카운트는
          컷오프의 6.8%에서 현행과 달라졌고
          리페인트율은 55.1%에서 55.4%로 오히려
          늘었으며 방향 적중은 51.0%에서 51.2%,
          바이어스 방향 4주 수익률은 약 +0.05%에서
          약 +0.07%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 감점은 적용하지 않았습니다. 방향
          반전은 조금 줄었지만 기점 교체가 늘어,
          모순 다리를 더 무겁게 벌해도 카운트 등급이
          안정되지 않는다는 확인입니다. 이로써 세분
          점수 항의 가중 조정은 pass·warn·fail 전부
          같은 결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 warn 형성 중 다리 감점 강화(세분 점수 항
          A/B): 세분 가중 조정은 pass·warn 완료 다리·
          fail 모두 닫혔고, 남은 세분 축은 내부 구조가
          모호한 형성 중 다리(마지막 피벗이 확정 전인
          다리)의 warn 감점입니다. 형성 중 다리 감점은
          -1.25점, 완료 다리는 -3점이라 형성 중 다리가
          모호한 카운트와 전 다리가 확인된 카운트의
          등급 차이가 작습니다. 형성 중 감점을 -2.5점으로
          강화하는 안(B)을 새 종목군 사전등록 쌍대
          A/B(28종목·전이 705건)로 검증했는데, B
          카운트는 컷오프의 3.7%에서 현행과 달라졌고
          리페인트율은 53.8%에서 54.3%로 오히려
          늘었으며 방향 적중은 54.4%에서 54.6%,
          바이어스 방향 4주 수익률은 약 +0.15%에서
          약 +0.22%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못
          미쳐 감점은 적용하지 않았습니다. 기점 교체와
          방향 반전이 모두 늘어, 형성 중 다리의
          모호함을 더 무겁게 벌해도 카운트 등급이
          안정되지 않는다는 확인입니다. 이로써 세분
          점수 항의 가중 조정은 형성 중 다리 warn까지
          전부 같은 결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 확인 불가 완료 다리 감점 강화(세분 점수 항
          A/B): 세분 가중 조정은 pass·warn·fail 모두
          닫혔고, 남은 세분 분기는 확인 불가입니다.
          8봉 이상 이어진 완료 다리인데 내부 구조를
          확인할 수 없으면 -1.5점, warn 완료 다리(-3점)의
          절반입니다. 이 감점을 -3점으로 강화하는 안(B)을
          새 종목군 사전등록 쌍대 A/B(45종목·전이
          1,130건)로 검증했는데, B 카운트는 컷오프의
          0.1%에서만 현행과 달라졌고 리페인트율은
          57.1%에서 57.2%로 오히려 늘었으며 방향 적중은
          49.5%에서 49.4%, 바이어스 방향 4주 수익률은
          약 -0.14%로 같았습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 못 미쳐
          감점은 적용하지 않았습니다. 확인 불가 다리
          감점은 카운트 선택을 거의 움직이지 못하는
          항이라는 확인입니다. 이로써 세분 점수 항의
          가중 조정은 확인 불가 분기까지 전부 같은
          결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 확인 불가 형성 중 다리 감점 추가(세분 점수
          항 A/B): 세분 가중 조정은 pass·warn·fail·확인
          불가 완료 다리 모두 닫혔고, 남은 세분 분기는
          확인 불가 형성 중 다리입니다. 마지막 피벗이
          확정 전인 다리의 내부 구조를 확인할 수 없으면
          감점이 0인데, 같은 형성 중 다리가 warn이면
          -1.25점이라 증거 없는 카운트가 모호함이 확인된
          카운트보다 등급에서 유리합니다. 형성 중 확인
          불가에 -1.25점 감점을 추가하는 안(B)을 새
          종목군 사전등록 쌍대 A/B(36종목·전이 890건)로
          검증했는데, B 카운트는 컷오프의 2.4%에서
          현행과 달라졌고 리페인트율은 58.1%에서
          57.8%로 조금 줄었으며 방향 적중은 48.4%에서
          48.8%, 바이어스 방향 4주 수익률은 약 -0.67%
          에서 약 -0.45%였습니다. 사전등록 기준(리페인트
          상대 20% 이상·절대 2%p 이상 감소)에 크게 못
          미쳐 감점은 적용하지 않았습니다. 기점 교체와
          방향 반전이 조금씩 줄어 방향은 가설과 같았으나
          크기가 작아, 증거 없는 형성 중 다리에 감점을
          매겨도 카운트 등급이 의미 있게 안정되지
          않는다는 확인입니다. 이로써 세분 점수 항의
          가중 조정은 형성 중 확인 불가까지 전부 같은
          결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 확인 불가 짧은 완료 다리 감점 강화(세분
          점수 항 A/B): 세분 가중 조정은 pass·warn·fail·
          확인 불가 긴 완료·형성 중 다리 모두 닫혔고,
          마지막으로 남은 세분 분기는 확인 불가 짧은
          완료 다리입니다. 8봉 미만 완료 다리의 내부
          구조를 확인할 수 없으면 -0.5점, 8봉 이상이면
          -1.5점이라 증거 없는 짧은 다리가 많은
          카운트(상위 다리의 하위 피벗 재카운트일 수
          있음)는 감점이 거의 쌓이지 않습니다. 짧은
          완료 다리 감점을 -1.5점으로 강화하는 안(B)을
          새 종목군 사전등록 쌍대 A/B(37종목·전이
          909건)로 검증했는데, B 카운트는 컷오프의
          5.9%에서 현행과 달라졌고 리페인트율은 56.5%
          에서 55.9%로 조금 줄었으며 방향 적중은
          50.1%로 같고 바이어스 방향 4주 수익률은 약
          -0.61%에서 약 -0.81%였습니다. 사전등록
          기준(리페인트 상대 20% 이상·절대 2%p 이상
          감소)에 크게 못 미쳐 감점은 적용하지
          않았습니다. 기점 교체는 줄었지만 방향 반전이
          늘어 상쇄돼, 증거 없는 짧은 완료 다리를 더
          무겁게 벌해도 카운트 등급이 의미 있게
          안정되지 않는다는 확인입니다. 이로써 세분
          점수 항의 가중 조정은 짧은 완료 다리까지 전부
          같은 결론으로 닫혔습니다.
        </p>
      )}
      {repaintLine && (
        <p className="text-xs text-[var(--dim)]">
          11라운드 규모 항 기울기 강화(순위 차수 선택
          A/B, 2026-12-16 사전등록): 완성도·세분·규칙·
          병합·후보 상한·사전순위·규모 7개 단일 변경을
          합성 정답 카운트 개발 시드 120개에서 선별해
          규모 항 기울기 8→10·상한 28→32만 기준
          (ΔF1 +0.015 이상)을 통과했고(ΔF1 +0.020,
          리페인트12 -2.5%p), 신선한 홀드아웃 300개에서
          F1 0.576→0.586(+0.010, 쌍대 CI +0.001..+0.021,
          6승 0패 294무), 리페인트12 22.0%→21.7%로
          채택했습니다. 합성 정답 기준의 작은 효과라
          전문가 라벨·실데이터 리페인트·방향 우위
          괴리는 그대로이며, 점수는 8.7점을 유지합니다.
          나머지 6개 변경은 기준 미달로 적용하지
          않았습니다.
        </p>
      )}
      {gradeLine && (
        <p className="text-xs text-[var(--dim)]">
          세분 등급별 제안: {gradeLine} — 파동 가중치는 이미 등급에 따라
          축소되므로, 축소 뒤에도 미검증·확인 불가 등급의 R이 계속
          낮으면 축소를 더 조이는 근거가 됩니다.
        </p>
      )}
      {nestedLine && (
        <p className="text-xs text-[var(--dim)]">
          상위 중첩 상태별 제안: {nestedLine} — 월봉 배경 카운트와
          어떻게 맞물린 상태에서 나온 제안인지에 따라 성적이 갈리는지
          보는 행입니다.
        </p>
      )}
      {scoreLine && (
        <p className="text-xs text-[var(--dim)]">
          게이트 전 점수 구간별 평균: {scoreLine} — 점수가 높을수록 평균이
          높아지는 단조성이 있어야 점수가 방향을 담고 있는 것입니다.
          구간 경계값(±18·±24·±30·±36·±45)은 강한 쪽 구간에 포함됩니다.
        </p>
      )}
      <p className="text-[11px] leading-4 text-[var(--dim)]">
        기본 지표 설정(VWMA100·RSI14·MACD 12/26/9)으로 재생한 성적이라
        설정을 바꾼 현재 제안과 다를 수 있습니다. 표본이 적고 서로 겹쳐
        확률로 읽으면 안 됩니다.
      </p>
    </div>
  );
}

function WavePanel(props: {
  el: ReturnType<typeof elliott>;
  currency: string;
  sensitivity: Sensitivity;
  onSensitivity: (s: Sensitivity) => void;
  bars: Bar[];
  /** Weekly/monthly bars for the 기준 카운트 walk-forward check. */
  weeklyBars?: Bar[];
  monthlyBars?: Bar[];
  /** Daily fine bars replayed into the 기준 카운트 check so its
   *  subdivision grading matches the displayed count. */
  dailyBars?: Bar[];
}) {
  const el = props.el;
  const [wf, setWf] = useState<WalkForwardResult | null>(null);
  const [wfRef, setWfRef] = useState<ReferenceWalkForwardResult | null>(null);
  const [wfSignal, setWfSignal] = useState<SignalWalkForwardResult | null>(null);
  const [wfBusy, setWfBusy] = useState(false);
  const [wfUnavailable, setWfUnavailable] = useState(false);
  // 기준 카운트 at the other sensitivities, computed after first
  // paint (two extra nested counts, ~0.1-0.4s) so the panel never
  // blocks on them; cleared whenever the inputs change.
  const [sensReadings, setSensReadings] = useState<SensitivityReading[]>([]);
  const [stabReadings, setStabReadings] = useState<StabilityReading[]>([]);
  useEffect(() => {
    setSensReadings([]);
    setStabReadings([]);
    const weeklyBars = props.weeklyBars;
    const monthlyBars = props.monthlyBars;
    const dailyBars = props.dailyBars;
    const sensitivity = props.sensitivity;
    if (!weeklyBars?.length || !monthlyBars?.length) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      const readings = referenceSensitivityReadings(
        weeklyBars,
        monthlyBars,
        dailyBars,
      );
      if (!cancelled) setSensReadings(readings);
      // Repaint check: the 기준 카운트 as of 4/8 weeks ago vs today
      // (three more nested counts, deferred like the readings above).
      const stability = referenceStabilityReadings(
        weeklyBars,
        monthlyBars,
        dailyBars,
        sensitivity,
      );
      if (!cancelled) setStabReadings(stability);
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [props.weeklyBars, props.monthlyBars, props.dailyBars, props.sensitivity]);
  // A result computed for another symbol/timeframe/sensitivity must
  // never sit under the current count.
  useEffect(() => {
    setWf(null);
    setWfRef(null);
    setWfSignal(null);
    setWfUnavailable(false);
  }, [props.bars, props.weeklyBars, props.monthlyBars, props.dailyBars, props.sensitivity]);
  const wfRunRef = useRef(0);
  useEffect(() => {
    wfRunRef.current++;
    setWfBusy(false);
  }, [props.bars, props.weeklyBars, props.monthlyBars, props.dailyBars, props.sensitivity]);
  const runWalkForward = () => {
    const run = ++wfRunRef.current;
    const bars = props.bars;
    const weeklyBars = props.weeklyBars;
    const monthlyBars = props.monthlyBars;
    const dailyBars = props.dailyBars;
    const sensitivity = props.sensitivity;
    setWfBusy(true);
    // Let the busy label paint before the synchronous scans (the
    // 기준 카운트 check replays ~25 nested counts and takes a few
    // seconds). If the symbol/timeframe/sensitivity changes
    // meanwhile, the run token moves and this result is discarded
    // instead of landing under the new count.
    setTimeout(() => {
      const ref =
        weeklyBars?.length && monthlyBars?.length
          ? walkForwardReference(weeklyBars, monthlyBars, sensitivity, dailyBars)
          : null;
      const result = walkForwardElliott(bars, sensitivity);
      // Whole-proposal replay: the displayed 매수/매도/관망 verdict
      // (group caps, wave gate, RR downgrade) had never been
      // walk-forward tested as a combination — only the count's
      // target/invalidation ordering was. Pre-registered
      // 2026-12-13 (DATA-PLAN.md); default indicator settings.
      const signal =
        dailyBars?.length && weeklyBars?.length && monthlyBars?.length
          ? walkForwardSignal(dailyBars, weeklyBars, monthlyBars, sensitivity)
          : null;
      if (wfRunRef.current !== run) return;
      setWfRef(ref);
      setWf(result);
      setWfSignal(signal);
      setWfUnavailable(result == null && ref == null && signal == null);
      setWfBusy(false);
    }, 30);
  };
  return (
    <section className="px-4 py-4" aria-label="엘리엇 파동 분석">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">엘리엇 파동 자동 분석</h2>
        <div className="flex rounded-lg bg-[var(--surface2)] p-0.5" role="group" aria-label="파동 민감도">
          {(
            [
              ["coarse", "큰 파동"],
              ["normal", "보통"],
              ["fine", "작은 파동"],
            ] as [Sensitivity, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={props.sensitivity === key}
              className={`rounded-md px-2 py-1 text-xs font-medium ${
                props.sensitivity === key ? "bg-cyan-600 text-white" : "text-[var(--dim)]"
              }`}
              onClick={() => props.onSensitivity(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!el ? (
        <p className="py-4 text-sm text-[var(--dim)]">
          규칙을 만족하는 파동 구조를 찾지 못했습니다. 민감도를 바꿔보세요.
        </p>
      ) : (
        <>
          <div className="mt-2 rounded-xl bg-cyan-500/10 px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span className="min-w-0 text-xl font-black text-cyan-200">{el.currentWave}</span>
              <span className="num text-xs text-cyan-300/80">
                규칙 적합 {el.score}점
                <SubdivisionBadge el={el} className="ml-1" />
              </span>
            </div>
            {el.nested && (
              <p
                className={`mt-1 text-xs leading-5 ${
                  el.nested.state === "nested" ||
                  el.nested.state === "agreeing"
                    ? "text-teal-300"
                    : el.nested.state === "parent-complete"
                      ? "text-cyan-200/60"
                      : "text-amber-300"
                }`}
              >
                {el.nested.parentLabel === "기준 카운트"
                  ? "기준 카운트 (주봉 큰 파동) — 모든 시간봉에서 같은 원점·라벨·무효화선 유지"
                  : el.nested.state === "nested"
                    ? `↳ ${el.nested.parentLabel} ${el.nested.legLabel}파 구간 안에서 ${el.nested.structure}로 중첩 카운트`
                  : el.nested.state === "agreeing"
                    ? `↳ ${el.nested.parentLabel} 카운트와 같은 구조를 이 시간봉 해상도로 다시 센 카운트 — 위치 판단 일치`
                  : el.nested.state === "parent-complete"
                    ? `상위 카운트 완료 후의 새 구조를 기준 카운트로 고정`
                    : `⚠ ${el.nested.parentLabel} ${el.nested.legLabel}파 구간과 중첩되지 않지만, 이 카운트를 전 시간봉 공통 기준 카운트로 고정해 표시 중입니다`}
              </p>
            )}
            <p className="num mt-1 text-[11px] leading-4 text-cyan-200/60">
              순위값 {el.scoreParts.total} = 규칙 적합 {el.scoreParts.rule}의 절반{" "}
              {el.scoreParts.ruleRank} · 최근성(¼ 반영){" "}
              {el.scoreParts.recency >= 0 ? "+" : ""}
              {el.scoreParts.recency} · 크기 +{el.scoreParts.magnitude}
              {el.scoreParts.completeness !== 0 &&
                ` · 다리 수 감점 ${el.scoreParts.completeness}`}
              {el.scoreParts.weakCliff !== 0 &&
                ` · 약한 적합 감점 ${el.scoreParts.weakCliff}`}
              {el.scoreParts.resolution !== 0 &&
                ` · 해상도 감점 ${el.scoreParts.resolution}`}
              {el.scoreParts.merge !== 0 &&
                ` · 피벗 병합 감점 ${el.scoreParts.merge}`}
              {el.scoreParts.subdivision !== 0 &&
                ` · 세분 검증 ${el.scoreParts.subdivision >= 0 ? "+" : ""}${el.scoreParts.subdivision}`}{" "}
              (적합 외 항목은 후보 순위용이며 적합 점수에 포함되지 않음)
            </p>
            <p className="mt-1.5 text-sm leading-6 text-cyan-100/90">{el.currentDetail}</p>
            <p className="num mt-2 text-xs text-cyan-200/70">
              {el.points.map((p) => `${p.label} ${fmtPrice(p.price, props.currency)}`).join(" → ")}
            </p>
          </div>

          {sensReadings.length > 1 && (
            <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
              <div className="text-sm font-bold">
                민감도 안정성{" "}
                <span className="text-xs font-normal text-[var(--dim)]">
                  방향 판정 일치{" "}
                  {
                    sensReadings.filter(
                      (r) =>
                        r.bias ===
                        sensReadings.find(
                          (x) => x.sensitivity === props.sensitivity,
                        )?.bias,
                    ).length
                  }
                  /{sensReadings.length} — 민감도를 바꾸면 라벨이 달라지는
                  카운트는 그만큼 덜 확정적입니다
                </span>
              </div>
              <ul className="num mt-1 space-y-0.5 text-[13px] leading-5">
                {sensReadings.map((r) => (
                  <li
                    key={r.sensitivity}
                    className={
                      r.sensitivity === props.sensitivity
                        ? "text-cyan-200"
                        : "text-[var(--dim)]"
                    }
                  >
                    {r.sensitivity === "coarse"
                      ? "큰 파동"
                      : r.sensitivity === "normal"
                        ? "보통"
                        : "작은 파동"}
                    {r.sensitivity === props.sensitivity ? " (선택 중)" : ""}:{" "}
                    {r.currentWave} · {r.phaseLabel} · 적합 {r.score}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {stabReadings.length > 0 && (
            <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
              <div className="text-sm font-bold">
                카운트 안정성{" "}
                <span className="text-xs font-normal text-[var(--dim)]">
                  최근에 구조가 바뀐 카운트(리페인트)는 그만큼 덜
                  확정적입니다
                </span>
              </div>
              <ul className="num mt-1 space-y-0.5 text-[13px] leading-5">
                {stabReadings.map((r) => (
                  <li
                    key={r.weeksAgo}
                    className={
                      r.sameStructure ? "text-[var(--dim)]" : "text-amber-200"
                    }
                  >
                    {r.weeksAgo}주 전: {r.currentWave} · {r.phaseLabel} —{" "}
                    {r.sameStructure
                      ? "지금과 같은 구조"
                      : r.sameBias
                        ? "구조는 바뀌었지만 방향 판정은 동일"
                        : "구조와 방향 판정이 모두 바뀜"}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {el.correction && (
            <div className="mt-3 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
              <div className="text-sm font-bold">조정 형태: {el.correction.type}</div>
              <p className="mt-0.5 text-[13px] leading-5 text-[var(--dim)]">{el.correction.detail}</p>
            </div>
          )}
          {el.flags.length > 0 && (
            <ul className="mt-3 space-y-1">
              {el.flags.map((f) => (
                <li key={f} className="rounded-lg bg-amber-500/10 px-3 py-1.5 text-[13px] text-amber-200">
                  ⚠ {f}
                </li>
              ))}
            </ul>
          )}

          {el.alternates.length > 0 && (
            <>
              <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">
                대안 카운트 (차순위 후보)
              </h3>
              <ul className="mt-1.5 space-y-1.5">
                {el.alternates.map((a, i) => (
                  <li
                    key={`${a.originT}-${i}`}
                    className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-[13px] leading-5"
                  >
                    <b>{a.currentWave}</b>{" "}
                    <span className="num text-xs text-[var(--dim)]">
                      규칙 적합 {a.score} · 순위값 {a.total} · 시작 {fmtWaveDate(a.originT)}{" "}
                      {fmtPrice(a.originPrice, props.currency)}
                      {a.invalidation
                        ? ` · ${a.invalidation.kind === "form" ? "형태 확정선" : "무효화선"} ${fmtPrice(a.invalidation.price, props.currency)}`
                        : ""}
                    </span>
                    {a.invalidation && (
                      <span className="block text-xs text-[var(--dim)]">
                        {a.invalidation.label}
                      </span>
                    )}
                    <span className="num block text-xs leading-5 text-[var(--dim)]">
                      순위 내역: 적합 {a.parts.rule}의 절반 {a.parts.ruleRank} · 최근성(¼){" "}
                      {a.parts.recency >= 0 ? "+" : ""}
                      {a.parts.recency} · 크기 +{a.parts.magnitude}
                      {a.parts.completeness !== 0 && ` · 다리 수 ${a.parts.completeness}`}
                      {a.parts.weakCliff !== 0 && ` · 약한 적합 ${a.parts.weakCliff}`}
                      {a.parts.resolution !== 0 && ` · 해상도 ${a.parts.resolution}`}
                      {a.parts.merge !== 0 && ` · 병합 ${a.parts.merge}`}
                      {a.parts.subdivision !== 0 &&
                        ` · 세분 ${a.parts.subdivision >= 0 ? "+" : ""}${a.parts.subdivision}`} ={" "}
                      {a.total}
                    </span>
                    <span className="num block text-xs leading-5 text-[var(--dim)]">
                      {a.points
                        .map(
                          (pt) =>
                            `${pt.label} ${fmtPrice(pt.price, props.currency)}`,
                        )
                        .join(" → ")}
                    </span>
                    {(() => {
                      const altProj = countTimeProjection(a.points, a.currentWave);
                      return altProj ? (
                        <span className="num block text-xs leading-5 text-cyan-200/80">
                          {projectionLine(altProj)}
                        </span>
                      ) : null;
                    })()}
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">
            하드 룰 (위반 시 카운트 탈락)
          </h3>
          <ul className="mt-1.5 space-y-1.5">
            {el.rules
              .filter((r) => r.group === "hard")
              .map((r) => (
                <li key={r.label} className="flex gap-2 text-[13px] leading-5">
                  <span aria-hidden="true">
                    {r.status === "pass" ? "✅" : r.status === "warn" ? "⚠️" : r.status === "fail" ? "❌" : "➖"}
                  </span>
                  <span>
                    {r.label}
                    <span className="block text-xs text-[var(--dim)]">{r.detail}</span>
                  </span>
                </li>
              ))}
          </ul>
          <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">
            가이드라인 (점수 반영)
          </h3>
          <ul className="mt-1.5 space-y-1.5">
            {el.rules
              .filter((r) => r.group === "guide")
              .map((r) => (
                <li key={r.label} className="flex gap-2 text-[13px] leading-5">
                  <span aria-hidden="true">
                    {r.status === "pass" ? "✅" : r.status === "warn" ? "⚠️" : r.status === "fail" ? "❌" : "➖"}
                  </span>
                  <span>
                    {r.label}
                    <span className="block text-xs text-[var(--dim)]">{r.detail}</span>
                  </span>
                </li>
              ))}
          </ul>

          {el.fib.length > 0 && (
            <>
              <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">피보나치 비율 (로그 기준)</h3>
              <div className="num mt-1.5 grid grid-cols-2 gap-1.5 text-[13px]">
                {el.fib.map((f) => (
                  <div key={f.label} className="flex justify-between rounded-lg bg-[var(--surface2)] px-2.5 py-1.5">
                    <span className="text-[var(--dim)]">{f.label}</span>
                    <b>{f.value}</b>
                  </div>
                ))}
              </div>
            </>
          )}

          {el.targets.length > 0 && (
            <>
              <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">피보나치 목표·되돌림 가격 (로그 기준)</h3>
              <ul className="num mt-1.5 space-y-1 text-[13px]">
                {el.targets.map((t) => (
                  <li key={t.label} className="flex justify-between">
                    <span className="text-[var(--dim)]">{t.label}</span>
                    <b className="text-cyan-200">{fmtPrice(t.price, props.currency)}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
          {(() => {
            const timeProj = countTimeProjection(el.points, el.currentWave);
            return timeProj ? <TimeProjectionView p={timeProj} /> : null;
          })()}
          {el.invalidation && (
            <div
              className={`mt-3 rounded-xl px-3 py-2.5 text-[13px] ${
                el.invalidation.violated && el.invalidation.kind !== "form"
                  ? "bg-rose-500/15 text-rose-200"
                  : el.invalidation.violated
                    ? "bg-teal-500/10 text-teal-100"
                    : "bg-[var(--surface2)]"
              }`}
            >
              <b>
                {el.invalidation.kind === "form" ? "형태 확정선" : "무효화선"}{" "}
                {fmtPrice(el.invalidation.price, props.currency)}
              </b>
              {el.invalidation.violated
                ? el.invalidation.kind === "form"
                  ? " — 이탈 · 형태 확정"
                  : " — 이탈 상태!"
                : ""}
              <span className="block text-xs text-[var(--dim)]">{el.invalidation.label}</span>
            </div>
          )}
          <div className="mt-4 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold">과거 워크포워드 검증</h3>
              <button
                type="button"
                className="shrink-0 rounded-md bg-cyan-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
                disabled={wfBusy}
                onClick={runWalkForward}
              >
                {wfBusy ? "검증 중… (수 초)" : wf || wfRef ? "다시 검증" : "검증 실행"}
              </button>
            </div>
            {wfUnavailable && (
              <p className="mt-1 text-[13px] leading-5 text-[var(--dim)]">
                과거 구간이 짧아 검증 표본을 만들 수 없습니다. 상장·상장
                이후 기간이 긴 종목에서 실행해 보세요.
              </p>
            )}
            {!wf && !wfRef && !wfUnavailable && (
              <p className="mt-1 text-[13px] leading-5 text-[var(--dim)]">
                과거 시점마다 그때까지의 데이터만으로 카운트를 다시 세고,
                이후 구간 안에 다음 목표와 무효화선 중 어느 쪽에 먼저
                닿았는지 셉니다. 화면에 표시되는 기준 카운트(주봉·월봉
                중첩, 이후 26주)와 이 시간봉 단독 카운트(이후 60봉)를
                함께 검증하고, 초과성과를 파동 라벨·방향·거리비·다리
                진행률별로 분해해 대안 카운트·무작위 플레이시보·드리프트
                기준선·다음 파동 방향 검정과 대조합니다. 매수·매도·관망
                제안 전체도 과거 시점마다 재생해 판정별 이후 수익률과
                파동 확인 게이트가 막은 표본의 성적을 따로 셉니다.
                손익비가 낮아도 판정을 강등하지 않습니다 — 강등이
                막던 표본이 통과한 제안보다 나쁘지 않다는 검증이
                두 번 나왔기 때문입니다.
              </p>
            )}
            {wfRef && (
              <WfResultView
                wf={wfRef}
                title="기준 카운트 검증 (주봉·월봉 중첩 · 이후 26주)"
                horizonLabel="26주"
                stabilityLookback="4주"
                extraRows={wfRef.states}
                note={`과거 시점마다 완료된 월봉만으로 월봉 배경을 다시 세고 주봉 카운트를 그 안에 중첩해, 지금 표시되는 기준 카운트와 같은 방식으로 검증한 값입니다. 일봉 세분 검증도 그 시점까지의 일봉만으로 재생했습니다 (표본 ${wfRef.sampled}개 시점 중 ${wfRef.fineReplayed}개; 일봉이 닿지 않는 오래된 시점은 주봉 내부 피벗 기준).`}
              />
            )}
            {wf && (
              <WfResultView
                wf={wf}
                title="이 시간봉 단독 카운트 검증 (이후 60봉)"
                horizonLabel="60봉"
                stabilityLookback="20봉"
                note="중첩·하위 시간봉 세분 없이 이 시간봉 단독 카운트로 검증한 값입니다."
              />
            )}
            {wfSignal && <SignalWfView signal={wfSignal} />}
            {(wf || wfRef) && (
              <p className="mt-2 text-[11px] leading-4 text-[var(--dim)]">
                목표와 무효화선이 가격을 양쪽에서 감싸는 카운트만
                평가합니다. 표본이 적고 서로 겹쳐 현재 카운트의 확률로
                읽으면 안 됩니다. 적합 점수·세분 등급·상위 일치 여부가
                실제로 잘 맞는지는 구간별 기대값과의 차이로 직접
                확인하세요.
              </p>
            )}
          </div>
          <p className="mt-3 text-[11px] leading-4 text-[var(--dim)]">
            자동 카운트는 지그재그 피벗에 파동 규칙을 적용한 추정이며, 모든
            길이·되돌림 비율은 로그 가격 기준으로 측정합니다. 2파 100% 되돌림,
            3파 최단, 전 구간 세분 구조까지 검증된 대각삼각형이 아닌 4파 겹침은
            카운트를 탈락시킵니다. 각 파동의 내부 세분 구조(추진 5파동·조정
            3파동)는 하위 시간프레임 데이터로 재귀 검증합니다. 주 카운트는 주봉
            기준 카운트 하나로 고정되고 일봉·4시간봉은 그 현재 구간 내부 세분으로만
            세며, 세분을 찾지 못하면 별도 카운트로 바꾸지 않고 세분 미확정 구간으로
            표시합니다. 규칙
            적합 점수는 확률이 아니며, 대안 카운트도 함께 보세요.
          </p>
        </>
      )}
    </section>
  );
}

function Toggle(props: {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-2">
      <span>
        <span className="block text-sm font-medium">{props.label}</span>
        {props.desc && <span className="block text-xs text-[var(--dim)]">{props.desc}</span>}
      </span>
      <input
        type="checkbox"
        aria-label={props.label}
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="h-5 w-5 shrink-0 accent-cyan-400"
      />
    </label>
  );
}

function ParamInput(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  // Local text state, committed on blur/Enter: clamping on every
  // keystroke made typing impossible (typing "1" for 100 with min 5
  // instantly became 5, and clearing the field snapped back).
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text == null) return;
    const v = Number(text);
    if (Number.isFinite(v) && text.trim() !== "") {
      props.onChange(Math.max(props.min, Math.min(props.max, v)));
    }
    setText(null);
  };
  return (
    <label className="flex items-center justify-between gap-2 py-1 text-[13px]">
      <span className="text-[var(--dim)]">{props.label}</span>
      <input
        type="number"
        aria-label={props.label}
        value={text ?? props.value}
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="num w-20 rounded-md border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-right text-sm outline-none focus:border-cyan-500"
      />
    </label>
  );
}

function IndicatorsPanel(props: {
  macro: MacroData | null;
  macroError: boolean;
  settings: ChartSettings;
  onChange: (s: ChartSettings) => void;
  tool: DrawTool;
  onTool: (t: DrawTool) => void;
  drawings: Drawing[];
  currency: string;
  onDeleteDrawing: (id: string) => void;
  layouts: Layout[];
  onSaveLayout: (name: string) => void;
  onLoadLayout: (l: Layout) => void;
  onDeleteLayout: (name: string) => void;
}) {
  const [layoutName, setLayoutName] = useState("");
  const s = props.settings;
  const set = (patch: Partial<ChartSettings>) => props.onChange({ ...s, ...patch });
  return (
    <section className="px-4 py-4" aria-label="지표와 작도">
      <h2 className="text-base font-bold">차트 형태</h2>
      <div className="mt-2 flex gap-1" role="group" aria-label="차트 형태 선택">
        {(
          [
            ["candle", "캔들"],
            ["bar", "바"],
            ["line", "라인"],
            ["area", "영역"],
          ] as [ChartSettings["chartType"], string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={s.chartType === key}
            className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ${
              s.chartType === key ? "bg-cyan-600 text-white" : "bg-[var(--surface2)] text-[var(--dim)]"
            }`}
            onClick={() => set({ chartType: key })}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-1 divide-y divide-[var(--border)]">
        <Toggle label="로그 스케일" desc="주봉·월봉·처음부터 보기에서는 자동 켜짐 (직접 바꾸면 고정). 파동 비율 계산은 항상 로그 기준" checked={s.logScale} onChange={(v) => set({ logScale: v })} />
      </div>

      <h2 className="mt-4 text-sm font-bold">지표</h2>
      <div className="divide-y divide-[var(--border)]">
        <Toggle label={`VWMA${s.vwmaPeriod} 밴드`} desc="거래량 가중 이동평균 ±2σ 구름 · 과매수 빨강/과매도 파랑 · 단계 마커" checked={s.showBand} onChange={(v) => set({ showBand: v })} />
        {s.showBand && (
          <ParamInput label="VWMA 기간" value={s.vwmaPeriod} min={5} max={400} onChange={(v) => set({ vwmaPeriod: v })} />
        )}
        <Toggle label="VWAP" desc="분봉은 세션 VWAP, 일봉 이상은 파동 시작점 앵커 VWAP" checked={s.showVwap} onChange={(v) => set({ showVwap: v })} />
        <Toggle label={`VWMA${s.vwmaShortPeriod}`} desc="단기 거래량 가중 이동평균" checked={s.showVwma20} onChange={(v) => set({ showVwma20: v })} />
        {s.showVwma20 && (
          <ParamInput label="단기 VWMA 기간" value={s.vwmaShortPeriod} min={2} max={200} onChange={(v) => set({ vwmaShortPeriod: v })} />
        )}
        <Toggle label={`이동평균 ${s.maPeriods.join("·")}`} checked={s.showMa} onChange={(v) => set({ showMa: v })} />
        {s.showMa && (
          <>
            <ParamInput label="MA 1 기간" value={s.maPeriods[0]} min={2} max={400} onChange={(v) => set({ maPeriods: [v, s.maPeriods[1], s.maPeriods[2]] })} />
            <ParamInput label="MA 2 기간" value={s.maPeriods[1]} min={2} max={400} onChange={(v) => set({ maPeriods: [s.maPeriods[0], v, s.maPeriods[2]] })} />
            <ParamInput label="MA 3 기간" value={s.maPeriods[2]} min={2} max={400} onChange={(v) => set({ maPeriods: [s.maPeriods[0], s.maPeriods[1], v] })} />
          </>
        )}
        <Toggle label={`EMA ${s.emaPeriods.join("·")}`} checked={s.showEma} onChange={(v) => set({ showEma: v })} />
        {s.showEma && (
          <>
            <ParamInput label="EMA 1 기간" value={s.emaPeriods[0]} min={2} max={400} onChange={(v) => set({ emaPeriods: [v, s.emaPeriods[1]] })} />
            <ParamInput label="EMA 2 기간" value={s.emaPeriods[1]} min={2} max={400} onChange={(v) => set({ emaPeriods: [s.emaPeriods[0], v] })} />
          </>
        )}
        <Toggle label={`볼린저밴드 (${s.bbPeriod}, ${s.bbMult}σ)`} checked={s.showBb} onChange={(v) => set({ showBb: v })} />
        {s.showBb && (
          <>
            <ParamInput label="볼린저 기간" value={s.bbPeriod} min={5} max={100} onChange={(v) => set({ bbPeriod: v })} />
            <ParamInput label="볼린저 배수 σ" value={s.bbMult} min={0.5} max={4} step={0.1} onChange={(v) => set({ bbMult: v })} />
          </>
        )}
        <Toggle label="거래량" checked={s.showVolume} onChange={(v) => set({ showVolume: v })} />
        <Toggle label={`RSI ${s.rsiPeriod}`} desc="70 과매수 / 30 과매도" checked={s.showRsi} onChange={(v) => set({ showRsi: v })} />
        {s.showRsi && (
          <ParamInput label="RSI 기간" value={s.rsiPeriod} min={2} max={50} onChange={(v) => set({ rsiPeriod: v })} />
        )}
        <Toggle label={`MACD ${s.macdFast}·${s.macdSlow}·${s.macdSignal}`} checked={s.showMacd} onChange={(v) => set({ showMacd: v })} />
        {s.showMacd && (
          <>
            <ParamInput label="MACD 단기" value={s.macdFast} min={2} max={50} onChange={(v) => set({ macdFast: v })} />
            <ParamInput label="MACD 장기" value={s.macdSlow} min={3} max={100} onChange={(v) => set({ macdSlow: v })} />
            <ParamInput label="MACD 시그널" value={s.macdSignal} min={2} max={50} onChange={(v) => set({ macdSignal: v })} />
          </>
        )}
        <Toggle label={`스토캐스틱 ${s.stochPeriod}·3·3`} desc="80 과매수 / 20 과매도" checked={s.showStoch} onChange={(v) => set({ showStoch: v })} />
        {s.showStoch && (
          <ParamInput label="스토캐스틱 기간" value={s.stochPeriod} min={3} max={50} onChange={(v) => set({ stochPeriod: v })} />
        )}
        <Toggle label="엘리엇 파동 1~5 · A~C" desc="자동 라벨, 채널선, 무효화선" checked={s.showElliott} onChange={(v) => set({ showElliott: v })} />
        <Toggle label="피보나치 목표선" checked={s.showTargets} onChange={(v) => set({ showTargets: v })} />
      </div>

      <h2 className="mt-4 text-sm font-bold">유동성 · 금리 · 선거</h2>
      <p className="mt-1 text-[11px] leading-4 text-[var(--dim)]">
        가격 캔들 뒤에 얇게 겹쳐 표시합니다. 선 높이는 보이는 구간 기준
        정규화라 실제 값은 차트 범례와 아래 수치를 보세요. 일봉 이상에서만
        표시됩니다.
      </p>
      {props.macro ? (
        <div className="num mt-2 grid grid-cols-2 gap-1.5 text-[13px]">
          {(
            [
              ["순유동성", props.macro.latest.net != null ? `$${props.macro.latest.net.toFixed(2)}T` : "-", "#34d399"],
              [
                "13주 변화",
                props.macro.latest.netChange13w != null
                  ? `${props.macro.latest.netChange13w >= 0 ? "+" : "−"}$${Math.abs(props.macro.latest.netChange13w * 1000).toFixed(0)}B`
                  : "-",
                (props.macro.latest.netChange13w ?? 0) >= 0 ? "#34d399" : "#fb7185",
              ],
              ["연준 SOMA 자산", props.macro.latest.fed != null ? `$${props.macro.latest.fed.toFixed(2)}T` : "-", "#a78bfa"],
              ["역레포 (ON RRP)", props.macro.latest.rrp != null ? `$${(props.macro.latest.rrp * 1000).toFixed(0)}B` : "-", "#94a3b8"],
              ["재무부 TGA", props.macro.latest.tga != null ? `$${(props.macro.latest.tga * 1000).toFixed(0)}B` : "-", "#94a3b8"],
              ["기준금리 EFFR", props.macro.latest.effr != null ? `${props.macro.latest.effr.toFixed(2)}%` : "-", "#ff9100"],
              ["미국 10년물", props.macro.latest.tenYear != null ? `${props.macro.latest.tenYear.toFixed(2)}%` : "-", "#e879f9"],
              [
                "기준일",
                new Date(props.macro.latest.t * 1000).toISOString().slice(0, 10) +
                  (props.macro.stale ? " (이전 데이터)" : ""),
                "#a8a8a8",
              ],
            ] as [string, string, string][]
          ).map(([label, value, color]) => (
            <div key={label} className="rounded-lg bg-[var(--surface2)] px-2.5 py-2">
              <span className="block text-[11px] text-[var(--dim)]">{label}</span>
              <b style={{ color }}>{value}</b>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-[13px] text-[var(--dim)]">
          {props.macroError
            ? "유동성 데이터를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요."
            : "유동성 데이터 불러오는 중…"}
        </p>
      )}
      <div className="divide-y divide-[var(--border)]">
        <Toggle label="순유동성 배경선" desc="연준 SOMA 보유자산 − 역레포(ON RRP) − 재무부 TGA 잔고" checked={s.showNetLiq} onChange={(v) => set({ showNetLiq: v })} />
        <Toggle label="연준 자산선" desc="SOMA 보유자산 총액 (점선)" checked={s.showFedAssets} onChange={(v) => set({ showFedAssets: v })} />
        <Toggle label="기준금리선 (굵은 주황선)" desc="EFFR 실효 연방기금금리 · 기본 표시 · 범례에 현재 수치" checked={s.showRate} onChange={(v) => set({ showRate: v })} />
        <Toggle label="미국 10년물 금리선 (굵은 분홍선)" desc="^TNX · 기본 표시 · 범례에 현재 수치" checked={s.showTenYear} onChange={(v) => set({ showTenYear: v })} />
        <Toggle label="금리 상승기·하락기 띠" desc="EFFR 추세 기준 · 상승기 붉은 띠 / 하락기 푸른 띠 · 차트 아래 별도 패널이라 캔들을 가리지 않음" checked={s.showRateRegime} onChange={(v) => set({ showRateRegime: v })} />
        <Toggle label="미국 대통령선거 표시선" desc="4년 주기 · 예정 선거 포함" checked={s.showUsElection} onChange={(v) => set({ showUsElection: v })} />
        <Toggle label="한국 선거 표시선" desc="대선(초록) · 총선(보라) · 지방선거(회색), 예정 포함" checked={s.showKrElection} onChange={(v) => set({ showKrElection: v })} />
      </div>
      <p className="mt-2 text-[11px] leading-4 text-[var(--dim)]">
        다음 선거:{" "}
        {nextElections()
          .map(
            (e) =>
              `${ELECTION_STYLE[e.kind].label} ${fmtElectionDate(e.t)}`,
          )
          .join(" · ")}
        <br />
        출처: 뉴욕연준(SOMA·역레포·EFFR), 미 재무부 FiscalData(TGA),
        Yahoo Finance(^TNX). 주간 단위라 일봉에서는 계단식으로 보입니다.
      </p>

      <h2 className="mt-4 text-sm font-bold">작도</h2>
      <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="작도 도구">
        {(
          [
            ["none", "선택 안 함"],
            ["trend", "추세선"],
            ["hline", "수평선"],
            ["fib", "피보나치"],
            ["rect", "사각형"],
            ["text", "텍스트 메모"],
          ] as [DrawTool, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={props.tool === key}
            className={`flex-1 basis-[30%] rounded-lg px-2 py-2 text-sm font-medium ${
              props.tool === key ? "bg-yellow-500 text-black" : "bg-[var(--surface2)] text-[var(--dim)]"
            }`}
            onClick={() => props.onTool(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {props.drawings.length > 0 && (
        <ul className="num mt-2 space-y-1 text-[13px]">
          {props.drawings.map((d) => (
            <li key={d.id} className="flex items-center justify-between rounded-lg bg-[var(--surface2)] px-2.5 py-1.5">
              <span className="min-w-0 truncate">
                {d.type === "hline"
                  ? `수평선 ${fmtPrice(d.aPrice, props.currency)}`
                  : d.type === "fib"
                    ? `피보나치 ${fmtPrice(d.aPrice, props.currency)} → ${fmtPrice(d.bPrice, props.currency)}`
                    : d.type === "rect"
                      ? `사각형 ${fmtPrice(d.aPrice, props.currency)} ~ ${fmtPrice(d.bPrice, props.currency)}`
                      : d.type === "text"
                        ? `메모: ${d.text ?? ""}`
                        : `추세선 ${fmtPrice(d.aPrice, props.currency)} → ${fmtPrice(d.bPrice, props.currency)}`}
              </span>
              <button
                type="button"
                aria-label="작도 삭제"
                className="px-2 text-[var(--dim)]"
                onClick={() => props.onDeleteDrawing(d.id)}
              >
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] leading-4 text-[var(--dim)]">
        작도는 종목별로 저장됩니다. 추세선·피보나치(되돌림 23.6~78.6% + 확장 127.2/161.8%)·
        사각형은 시작점과 끝점을 차례로 탭하고, 텍스트 메모는 위치를 탭한 뒤 내용을 입력하세요.
        마지막 캔들 오른쪽 미래 여백에도 작도할 수 있습니다.
        <br />
        차트 이동: 드래그로 좌우 이동(미래 구간까지 가능), 마우스 휠은 커서
        위치 중심 확대·축소, 모바일 핀치는 두 손가락 중심 확대·축소,
        가격축 드래그는 세로 스케일, 시간축 드래그는 가로 스케일,
        더블클릭·더블탭은 기본 화면 복귀입니다.
      </p>

      <h2 className="mt-5 text-sm font-bold">레이아웃 저장</h2>
      <p className="mt-1 text-xs text-[var(--dim)]">
        현재 종목·타임프레임·지표 설정을 이름 붙여 저장하고 불러옵니다. (설정은 자동 저장도 됩니다)
      </p>
      <form
        className="mt-2 flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (layoutName.trim()) {
            props.onSaveLayout(layoutName.trim());
            setLayoutName("");
          }
        }}
      >
        <input
          aria-label="레이아웃 이름"
          value={layoutName}
          onChange={(e) => setLayoutName(e.target.value)}
          placeholder="예: SOL 단타, 코스피 일봉"
          className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)]"
        />
        <button type="submit" className="shrink-0 rounded-lg bg-cyan-600 px-3 py-2 text-sm font-bold text-white">
          저장
        </button>
      </form>
      {props.layouts.length > 0 && (
        <ul className="mt-2 space-y-1">
          {props.layouts.map((l) => (
            <li key={l.name} className="flex items-center gap-1 rounded-lg bg-[var(--surface2)] px-2.5 py-1.5 text-[13px]">
              <button
                type="button"
                aria-label={`레이아웃 ${l.name} 불러오기`}
                className="min-w-0 flex-1 text-left"
                onClick={() => props.onLoadLayout(l)}
              >
                <b className="block truncate">{l.name}</b>
                <span className="num block text-[11px] text-[var(--dim)]">
                  {l.symbol} · {TF_LABELS[l.tf]}
                </span>
              </button>
              <button
                type="button"
                aria-label={`레이아웃 ${l.name} 삭제`}
                className="shrink-0 px-2 text-[var(--dim)]"
                onClick={() => props.onDeleteLayout(l.name)}
              >
                삭제
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AlertsPanel(props: {
  alerts: AlertItem[];
  conditions: Record<string, boolean>;
  onCondition: (key: string, v: boolean) => void;
  alertCount: number;
  scanning: boolean;
  scanNote: string;
  onScan: () => void;
  onOpen: (a: AlertItem) => void;
  onReadAll: () => void;
  onClear: () => void;
}) {
  return (
    <section className="px-4 py-4" aria-label="신호 알림">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">신호 알림</h2>
        <button
          type="button"
          className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          disabled={props.scanning}
          onClick={props.onScan}
        >
          {props.scanning ? "검사 중…" : "지금 검사"}
        </button>
      </div>
      <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
        알림 켠 종목 {props.alertCount}개를 앱을 열 때와 자동 새로고침 때 검사해, 신호가
        새로 발생하면 여기에 쌓입니다. 종목 목록의 🔔로 종목을 켜고 끌 수 있습니다.
      </p>
      {props.scanNote && (
        <p className="mt-2 rounded-lg bg-cyan-500/10 px-3 py-2 text-[13px] text-cyan-200" role="status">
          {props.scanNote}
        </p>
      )}

      <h3 className="mt-4 text-xs font-bold text-[var(--dim)]">알림 조건</h3>
      <div className="divide-y divide-[var(--border)]">
        {ALERT_CONDITIONS.map((c) => (
          <Toggle
            key={c.key}
            label={c.label}
            desc={c.desc}
            checked={props.conditions[c.key] ?? true}
            onChange={(v) => props.onCondition(c.key, v)}
          />
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between">
        <h3 className="text-xs font-bold text-[var(--dim)]">알림 목록 ({props.alerts.length})</h3>
        {props.alerts.length > 0 && (
          <span className="flex gap-2 text-xs">
            <button type="button" className="text-cyan-300" onClick={props.onReadAll}>
              모두 읽음
            </button>
            <button type="button" className="text-[var(--dim)]" onClick={props.onClear}>
              비우기
            </button>
          </span>
        )}
      </div>
      {props.alerts.length === 0 ? (
        <p className="py-4 text-sm text-[var(--dim)]">
          아직 발생한 알림이 없습니다. '지금 검사'를 눌러 현재 신호 상태를 기준점으로 잡아두면,
          이후 변화부터 알림이 옵니다.
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {props.alerts.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                aria-label={`${a.name} 알림 열기`}
                className={`w-full rounded-xl px-3 py-2.5 text-left ${
                  a.read ? "bg-[var(--surface2)] opacity-70" : "bg-cyan-500/12 ring-1 ring-cyan-500/40"
                }`}
                onClick={() => props.onOpen(a)}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <b className="text-sm">
                    {a.read ? "" : "● "}
                    {a.name}
                  </b>
                  <span className="num shrink-0 text-[11px] text-[var(--dim)]">
                    {new Intl.DateTimeFormat("ko-KR", {
                      month: "numeric", day: "numeric",
                      hour: "2-digit", minute: "2-digit", hour12: false,
                    }).format(new Date(a.ts))}
                  </span>
                </span>
                <span className="mt-0.5 block text-[13px] leading-5 text-neutral-200">{a.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

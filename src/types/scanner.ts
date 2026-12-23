export type AssetCategory = 'Commodities' | 'Forex' | 'Crypto' | 'Indices' | 'Synthetics';

export interface SymbolMeta {
  name: string;
  code: string;
  category: AssetCategory;
}

export interface Candle {
  t: number; // unix epoch seconds
  o: number;
  h: number;
  l: number;
  c: number;
}

export type SetupStatus = 'WAIT' | 'NEAR' | 'ENTERED' | 'WIN' | 'LOSS' | 'INVALID' | 'EXPIRED';
export type TradeDirection = 'BUY' | 'SELL';
export type LegStatus = 'OPEN' | 'WIN' | 'LOSS' | 'BE';

export interface TradeLeg {
  index: 1 | 2 | 3;
  targetPrice: number;
  targetR: number;
  /** Risk weight for this leg (defaults to 1.0 if omitted, e.g. 0.5 / 1.0 / 1.5 for H1 PDH/PDL) */
  weight?: number;
  status: LegStatus;
  slPrice: number;
  exitPrice?: number;
  exitT?: number;
  rResult?: number;
}

export interface ModelFilters {
  requireOverlap: boolean;
  requireMultiPoi: boolean;
  requireC1Expansion: boolean;
  /** Skip sweeps trading WITH both H4 & D1 SMA50 (keep Fade & Neutral HTF) */
  skipWithHtf: boolean;
}

export type IwrzTrend = -1 | 0 | 1;

export interface IwrzZone {
  side: -1 | 1;
  ip1: number;
  ip2: number;
  z382: number;
  z500: number;
  z618: number;
  zLo: number;
  zHi: number;
  tp1: number;
  tp2: number;
  sl: number;
  rr: number | null;
  /** 0 = wait, 1 = in-zone, 2 = target hit, 3 = stopped */
  state: 0 | 1 | 2 | 3;
  score: number;
  inZoneNow: boolean;
}

export interface IwrzTfSummary {
  tf: 'H1' | 'H4' | 'D1';
  bias: IwrzTrend;
  /** Normalized ADX trend-conviction strength (0..100) */
  strength: number;
  adxRaw: number;
  pivotCount: number;
  activeZone: IwrzZone | null;
  correctionPct: number | null;
}

export interface IwrzMtfHud {
  h1: IwrzTfSummary;
  h4: IwrzTfSummary;
  d1: IwrzTfSummary;
  /** Overall HTF bias driven strictly by Daily (D1) structure (1 bull, -1 bear, 0 flat) */
  htfBias: IwrzTrend;
  /** ADX strength (0..100) of the Daily (D1) timeframe */
  htfStrength: number;
  bullVotes: number;
  bearVotes: number;
  totalVotes: number;
  lowConviction: boolean;
  verdict: string;
  plan: string;
  /** Which timeframes currently contain price inside their active 0.382-0.618 golden zone */
  priceInGoldenZoneTfs: Array<'H1' | 'H4' | 'D1'>;
}

export interface M5PostSweepLeg {
  t1: number;
  p1: number;
  t2: number;
  p2: number;
  /** 1 = qualified impulse, 2 = correction, 0 = weak skeleton */
  cls: 0 | 1 | 2;
  score: number;
}

export interface M5PostSweepStructure {
  bias: IwrzTrend;
  aligned: boolean;
  strength: number;
  barsAfterSweep: number;
  pivotCount: number;
  legs: M5PostSweepLeg[];
  activeZone: (IwrzZone & { anchorT: number }) | null;
  correctionPct: number | null;
  impulseScore: number | null;
}

export interface CrtIwrzContext {
  h1Bias: IwrzTrend;
  h4Bias: IwrzTrend;
  d1Bias: IwrzTrend;
  htfBias: IwrzTrend;
  htfStrength: number;
  lowConviction: boolean;
  /** True when setup direction aligns with non-zero Daily (D1) bias */
  aligned: boolean;
  /** True when C1/C2/EZ overlaps an aligned H1, H4, or D1 0.382-0.618 golden zone */
  inGoldenZone: boolean;
  goldenZoneTfs: Array<'H1' | 'H4' | 'D1'>;
  verdict: string;
  plan: string;
  /** Compact M5 IWRZ post-sweep structure summary */
  m5PostSweep?: Omit<M5PostSweepStructure, 'legs'>;
}

export interface SetupLevels {
  c1h?: number;
  c1l?: number;
  sweep?: number;
  sl?: number;
  activeSl?: number;
  cisd?: number;
  fvg?: [number, number];
  ote?: [number, number];
  ez?: [number, number];
  ov?: boolean;
  low?: number;
  atr?: number;
  entry?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
}

export interface CrtSetup {
  f: 1 | -1;
  dir: TradeDirection;
  sym: string;
  t1: number;
  t2: number;
  sweepT?: number;
  dispT?: number;
  fvgT?: number;
  et?: number;
  tp1T?: number;
  tp2T?: number;
  exitT?: number;
  poi: string[];
  c1AtrRatio?: number;
  /** [C1 65% body, HTF POI, C2 sweep, CISD+FVG, Retest entry] */
  st: [number, number, number, number, number];
  status: SetupStatus;
  note: string;
  lv: SetupLevels;
  tp?: number;
  /** 3 sub-trade legs opened at entry (1 per TP). After TP2 closes, SL moves to entry for leg 3 */
  legs?: TradeLeg[];
  /** Number of legs still running (0..3) */
  openLegs?: number;
  /** True once TP2 is hit and SL for leg 3 moved to entry */
  beMoved?: boolean;
  /** True if leg 3 after TP2 stopped out at entry (breakeven) */
  beHit?: boolean;
  /** Sum of realized R across all closed legs (-3 full SL, -1 TP1+SL, +2.5 TP2+BE, +4.5 all TP3) */
  realizedR?: number;
  /** Highest favorable R multiple reached since entry before SL/BE (1R = 2× ATR) */
  peakR?: number;
  /** Realized R multiple summary on closed setups */
  exitR?: number;
  /** Non-repainting IWRZ HTF bias & Golden Zone context evaluated at C2 close */
  iwrz?: CrtIwrzContext;
  /** Optional non-blocking MACD+BB Leo confluence tag & H4/D1 SMA50 context */
  leo?: LeoConfluenceInfo;
}

export interface WeeklySymbolLevels {
  weekT: number;
  pwh: number;
  pwl: number;
  pwhInvalidated: boolean;
  pwlInvalidated: boolean;
  pwhSwept: boolean;
  pwlSwept: boolean;
}

export interface WeeklySweepSetup {
  sym: string;
  level: 'PWH' | 'PWL';
  dir: TradeDirection;
  f: 1 | -1;
  weekT: number;
  pwh: number;
  pwl: number;
  levelPrice: number;
  sweepH4T: number;
  sweepT: number;
  sweepPrice: number;
  cisdT?: number;
  cisdBreakT?: number;
  cisd?: number;
  fvgT?: number;
  fvg?: [number, number];
  et?: number;
  exitT?: number;
  entry?: number;
  sl?: number;
  activeSl?: number;
  atr?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  tp1R?: number;
  tp2R?: number;
  tp3R?: number;
  weekRangeOpposite?: number;
  tp2Label?: string;
  tp3Label?: string;
  tp: number;
  /** [H4 wick sweep, M15 CISD break, M15 FVG, Retest entry] */
  st: [number, number, number, number];
  status: SetupStatus;
  note: string;
  legs?: TradeLeg[];
  openLegs?: number;
  beMoved?: boolean;
  beHit?: boolean;
  realizedR?: number;
  exitR?: number;
  peakR?: number;
  /** Optional non-blocking MACD+BB Leo confluence tag & H4/D1 SMA50 context */
  leo?: LeoConfluenceInfo;
}

export type DailyExitPreset = 'classic_1r' | 'be_065';

export interface DailyModelSettings {
  /** Only trade exhaustion reversals: SELL PDH after GREEN prev D1, BUY PDL after RED prev D1 */
  exhaustionOnly: boolean;
  /** Minimum previous D1 range / D1 ATR(14) ratio (0 to disable, 0.7 recommended) */
  minPrevD1RangeAtr: number;
  /** Exit management preset (all normalized to 3R max loss, 0.5/1.0/1.5 weights) */
  exitPreset: DailyExitPreset;
  /** Stop-loss buffer beyond sweep extreme in M5 ATR(14) */
  bufferAtr: 0.1 | 0.2;
  /** Restrict alerts/setups to Forex pairs only */
  forexOnly: boolean;
  /** Skip sweeps trading WITH both H4 & D1 SMA50 (keep Fade & Neutral HTF) */
  skipWithHtf: boolean;
  /** Maximum M5 FVG width in M5 ATR(14) (0 to disable, 1.0 default) */
  maxFvgAtr: number;
  /** Maximum SL risk distance in M5 ATR(14) (0 to disable, 3.0 default) */
  maxRiskAtr: number;
}

export interface DailySweepLevels {
  dayT: number;
  pdh: number;
  pdl: number;
  prevD1Dir: 'GREEN' | 'RED' | 'FLAT';
  prevD1RangeAtr: number;
  prevStreak: number;
  passesRangeFilter: boolean;
  pdhInvalidated: boolean;
  pdlInvalidated: boolean;
  pdhSwept: boolean;
  pdlSwept: boolean;
  pdhArmed: boolean;
  pdlArmed: boolean;
}

export interface DailySweepSetup {
  sym: string;
  level: 'PDH' | 'PDL';
  dir: TradeDirection;
  f: 1 | -1;
  dayT: number;
  pdh: number;
  pdl: number;
  levelPrice: number;
  prevD1Dir: 'GREEN' | 'RED' | 'FLAT';
  prevD1RangeAtr: number;
  prevStreak: number;
  exhaustion: boolean;
  sweepH1T: number;
  sweepT: number;
  sweepPrice: number;
  cisdT?: number;
  cisdBreakT?: number;
  cisd?: number;
  fvgT?: number;
  fvg?: [number, number];
  et?: number;
  exitT?: number;
  entry?: number;
  sl?: number;
  activeSl?: number;
  atr?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  tp1R?: number;
  tp2R?: number;
  tp3R?: number;
  earlyBeR?: number;
  exitPreset: DailyExitPreset;
  bufferAtr: 0.1 | 0.2;
  tp: number;
  /** [H1 wick sweep, M5 CISD break, M5 FVG, Retest entry] */
  st: [number, number, number, number];
  status: SetupStatus;
  note: string;
  legs?: TradeLeg[];
  openLegs?: number;
  beMoved?: boolean;
  beHit?: boolean;
  realizedR?: number;
  exitR?: number;
  peakR?: number;
  /** Optional non-blocking MACD+BB Leo confluence tag & H4/D1 SMA50 context */
  leo?: LeoConfluenceInfo;
}

export type LeoHtfContext = 'fade' | 'neutral' | 'with';

export interface LeoMatchedSignal {
  tf: 'M5' | 'M15' | 'H1';
  dir: TradeDirection;
  /** Bar close / confirmation epoch seconds */
  sigT: number;
  /** Causal entry time (next bar open epoch seconds) */
  entryT: number;
  /** Causal entry price (next bar open, or close fallback) */
  entryPx: number;
  /** Seconds relative to setup entry/reference time (<= 0, causal) */
  offsetSec: number;
  /** Price distance from setup entry/zone midpoint expressed in R multiples */
  priceDiffR: number | null;
  /** Leo ATR(14) on the confirmed signal bar */
  atr?: number;
  /** 1R distance = 1.5× ATR(14) */
  risk?: number;
  /** Leo SL (-1R = 1.5× ATR from entry) */
  sl?: number;
  /** Leo TP1 (+1.5R) */
  tp1?: number;
  /** Leo TP2 (+2.0R) */
  tp2?: number;
  /** Leo TP3 (+3.0R) */
  tp3?: number;
}

export interface LeoConfluenceInfo {
  matched: boolean;
  htfContext: LeoHtfContext;
  match?: LeoMatchedSignal;
  windowLabel: string;
}

export interface IfvgModelSettings {
  /** Master toggle for showing M15 A+ iFVG across the main page, tabs, logs, and alerts */
  enabled: boolean;
  /** High-conviction Sniper mode: require iFVG to overlap the delivering FVG (requireMultiPoi) */
  sniperOnly: boolean;
  /** Skip sweeps trading WITH both H4 & D1 SMA50 (keep Fade & Neutral HTF) */
  skipWithHtf: boolean;
  /** Minimum previous D1 range / D1 ATR(14) ratio (0 to disable, 0.7 recommended) */
  minPrevD1RangeAtr: number;
  /** Maximum SL risk distance in M15 ATR(14) (0 to disable, 2.5 recommended) */
  maxRiskAtr: number;
  /** Require causal IWRZ D1 bias alignment with trade direction */
  requireIwrzD1: boolean;
  /** Minimum delivering opposing FVG size in M15 ATR(14) (0 to disable, 0.35 recommended) */
  minDelivSizeAtr: number;
}

export interface IfvgSetup {
  sym: string;
  dir: TradeDirection;
  f: 1 | -1;
  /** Unique candle timestamp for the inverted iFVG break bar (or forming bar when WAIT/NEAR) */
  invT: number;
  /** Timestamp when the inverted FVG originally formed */
  invFvgT: number;
  /** Price bounds [bottom, top] of the inverted FVG */
  invFvg: [number, number];
  /** Timestamp when the delivering opposing FVG originally formed */
  delivFvgT: number;
  /** Price bounds [bottom, top] of the delivering opposing FVG */
  delivFvg: [number, number];
  /** Delivering FVG size expressed in M15 ATR(14) */
  delivSizeAtr: number;
  /** True when iFVG overlaps the delivering FVG (high-conviction Sniper tag) */
  sniper: boolean;
  /** Swept swing price and timestamp */
  sweepLevel: number;
  sweepT: number;
  sweepPrice: number;
  sweepDepthAtr: number;
  /** Nearest clear liquidity target ahead (EQH/EQL/ITH/ITL/SH/SL) */
  liqTarget: number;
  liqR: number;
  liqType: string;
  /** Entry quality metrics */
  pdPct: number;
  bodyRatio: number;
  chopCount: number;
  reactionBars: number;
  riskAtr: number;
  prevD1RangeAtr: number;
  iwrzD1Aligned?: boolean;
  atr: number;
  /** Trade levels (0.1x M15 ATR SL buffer, classic_1r: 1R / 2R / 3R, BE@TP1, TP2->TP1) */
  et?: number;
  exitT?: number;
  entry?: number;
  sl?: number;
  activeSl?: number;
  tp1?: number;
  tp2?: number;
  tp3?: number;
  tp: number;
  /** [Liquidity Sweep, Delivery FVG, Singular iFVG Close, Target >= 1.5R] */
  st: [number, number, number, number];
  status: SetupStatus;
  note: string;
  legs?: TradeLeg[];
  openLegs?: number;
  beMoved?: boolean;
  beHit?: boolean;
  realizedR?: number;
  exitR?: number;
  peakR?: number;
  /** Optional non-blocking MACD+BB Leo confluence tag & H4/D1 SMA50 context */
  leo?: LeoConfluenceInfo;
}

export interface TimeFactorModelSettings {
  /** Master toggle for showing Time Factor across Scanner, Setups, Live Trades, Logs & Alerts */
  enabled: boolean;
  /** Restrict to the 11 real markets (Forex, Commodities, Crypto) */
  realMarketsOnly: boolean;
  /** Restrict marked H1 candle to hours 3–6 UTC */
  hours3To6Only: boolean;
  /** Require break M15 candle body >= 50% of its range */
  requireStrongBody: boolean;
  /** Require an M15 FVG formed on the break impulse */
  requireFvgOnBreak: boolean;
  /** Require an opposing M15 iFVG flip in the trade direction */
  requireIfvgFlip: boolean;
  /** Optional stricter filter: require Daily IWRZ bias alignment */
  requireIwrzD1: boolean;
}

export interface TimeFactorSetup {
  sym: string;
  dir: TradeDirection;
  f: 1 | -1;
  /** UTC start of the trading day */
  dayT: number;
  /** Previous day distribution time in hours (|t_high - t_low|) */
  distHours: number;
  /** (distHours / 360) * 90 hours */
  timeFactorHours: number;
  /** floor(timeFactorHours), 0..6 */
  markedHour: number;
  /** Timestamp of the marked H1 candle open */
  markedH1T: number;
  /** Marked H1 candle levels */
  markHigh: number;
  markLow: number;
  markMid: number;
  /** H1 ATR(14) at marked H1 close */
  h1Atr: number;
  /** Break confirmation M15 candle timestamp and metadata */
  breakT?: number;
  breakClose?: number;
  bodyRatio: number;
  breakDistAtr: number;
  /** Quality/filter flags evaluated causally */
  hasFvgOnBreak: boolean;
  fvgZone?: [number, number];
  fvgT?: number;
  hasIfvgFlip: boolean;
  ifvgZone?: [number, number];
  ifvgT?: number;
  iwrzD1Aligned: boolean;
  isRealMarket: boolean;
  /** Entry/SL/TP levels (50% pullback entry, 0.1x H1 ATR SL buffer, 1R/2R/3R, BE@TP1) */
  et?: number;
  exitT?: number;
  entry: number;
  sl: number;
  activeSl: number;
  tp1: number;
  tp2: number;
  tp3: number;
  tp: number;
  /** [Marked H1 + HTF SMA50, M15 Body Close Break, FVG + iFVG Flip, 50% Pullback Fill] */
  st: [number, number, number, number];
  status: SetupStatus;
  note: string;
  legs?: TradeLeg[];
  openLegs?: number;
  beMoved?: boolean;
  beHit?: boolean;
  realizedR?: number;
  exitR?: number;
  peakR?: number;
  /** Optional non-blocking MACD+BB Leo confluence tag & H4/D1 SMA50 context */
  leo?: LeoConfluenceInfo;
}

export interface SymbolState {
  h1: Candle[];
  m5: Candle[];
  d1: Candle[];
  h4: Candle[];
  m15: Candle[];
  px: number | null;
  pv: number | null;
  set: CrtSetup[];
  weeklySet: WeeklySweepSetup[];
  weeklyLevels?: WeeklySymbolLevels;
  dailySet: DailySweepSetup[];
  dailyLevels?: DailySweepLevels;
  ifvgSet: IfvgSetup[];
  timeFactorSet: TimeFactorSetup[];
  loadedH1: boolean;
  loadedM5: boolean;
  loadedD1: boolean;
  loadedH4: boolean;
  loadedM15: boolean;
  error?: string;
  iwrz?: IwrzMtfHud;
}

export interface WinRateStats {
  w: number;
  l: number;
  be: number;
  o: number;
  totalR: number;
  setups: number;
  wr: number | null;
}

export type ConnectionStatus = 'connecting' | 'live' | 'reconnecting';
export type ScannerPage =
  | 'scan'
  | 'cur'
  | 'live'
  | 'h1crt'
  | 'h4weekly'
  | 'h1daily'
  | 'm15ifvg'
  | 'timefactor'
  | 'obt'
  | 'log';

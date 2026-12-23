import type {
  Candle,
  CrtSetup,
  DailySweepSetup,
  IfvgSetup,
  LeoConfluenceInfo,
  LeoHtfContext,
  LeoMatchedSignal,
  TimeFactorSetup,
  TradeDirection,
  WeeklySweepSetup,
} from '../types/scanner';

export interface LeoRawSignal {
  tf: 'M5' | 'M15' | 'H1';
  dir: TradeDirection;
  sigT: number;
  entryT: number;
  entryPx: number;
  atr: number;
  risk: number;
  sl: number;
  tp1: number;
  tp2: number;
  tp3: number;
}

const MACD_FAST = 12;
const MACD_SLOW = 26;
const MACD_SIGNAL = 9;
const BB_LENGTH = 100;
const BB_MULT = 2.0;
const HTF_SMA_LEN = 50;
const LEO_ATR_LEN = 14;
const LEO_SL_ATR = 1.5;
const LEO_TP1_R = 1.5;
const LEO_TP2_R = 2.0;
const LEO_TP3_R = 3.0;

const H4_SEC = 14400;
const D1_SEC = 86400;

const CRT_WINDOW_SEC = 3600; // -1h..0 on M5
const WEEKLY_WINDOW_SEC = 14400; // -4h..0 on M5/M15/H1, <= 1.0R
const WEEKLY_MAX_DIFF_R = 1.0;
const DAILY_WINDOW_SEC = 7200; // -2h..0 on M5

function computeEmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;

  const alpha = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  out[period - 1] = ema;

  for (let i = period; i < values.length; i++) {
    ema = values[i] * alpha + ema * (1 - alpha);
    out[i] = ema;
  }
  return out;
}

function computeSmaAt(candles: Candle[], endIdx: number, length: number): number | null {
  if (endIdx < length - 1 || endIdx >= candles.length) return null;
  let sum = 0;
  for (let i = endIdx - length + 1; i <= endIdx; i++) {
    sum += candles[i].c;
  }
  return sum / length;
}

/** Wilder ATR(period) matching Pine Script ta.atr(). */
function computeAtrSeries(candles: Candle[], len: number, period: number): Array<number | null> {
  const out: Array<number | null> = new Array(len).fill(null);
  if (len < period || period <= 0) return out;

  const tr = new Array<number>(len);
  for (let i = 0; i < len; i++) {
    const c = candles[i];
    if (i === 0) {
      tr[i] = c.h - c.l;
    } else {
      const prevC = candles[i - 1].c;
      tr[i] = Math.max(c.h - c.l, Math.abs(c.h - prevC), Math.abs(c.l - prevC));
    }
  }

  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  let atr = sum / period;
  out[period - 1] = atr;

  for (let i = period; i < len; i++) {
    atr = (atr * (period - 1) + tr[i]) / period;
    out[i] = atr;
  }
  return out;
}

/** Last candle index whose close time (t + barSec) <= refT */
function findLastClosedIndex(candles: Candle[], barSec: number, refT: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].t + barSec <= refT) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

/**
 * Exact non-repainting port of raw (ungated) MACD(12,26,9) + BB(100,2.0) Leo signals.
 * Uses population stdev (dividing by N) to match Pine Script ta.bb().
 */
export function computeLeoSignals(
  candles: Candle[],
  tf: 'M5' | 'M15' | 'H1',
  barDurationSec: number,
  nowSec: number
): LeoRawSignal[] {
  if (!candles || candles.length < BB_LENGTH + 2) return [];

  const lastClosedIdx = findLastClosedIndex(candles, barDurationSec, nowSec);
  if (lastClosedIdx < BB_LENGTH) return [];

  const closedLen = lastClosedIdx + 1;
  const closes = new Array<number>(closedLen);
  for (let i = 0; i < closedLen; i++) closes[i] = candles[i].c;

  const emaFast = computeEmaSeries(closes, MACD_FAST);
  const emaSlow = computeEmaSeries(closes, MACD_SLOW);
  const atrSeries = computeAtrSeries(candles, closedLen, LEO_ATR_LEN);

  const macdLine: Array<number | null> = new Array(closedLen).fill(null);
  const macdCompact: number[] = [];
  const macdStartIdx = MACD_SLOW - 1;
  for (let i = macdStartIdx; i < closedLen; i++) {
    const f = emaFast[i];
    const s = emaSlow[i];
    if (f != null && s != null) {
      const m = f - s;
      macdLine[i] = m;
      macdCompact.push(m);
    }
  }

  const signalCompact = computeEmaSeries(macdCompact, MACD_SIGNAL);
  const signalLine: Array<number | null> = new Array(closedLen).fill(null);
  for (let j = 0; j < signalCompact.length; j++) {
    signalLine[macdStartIdx + j] = signalCompact[j];
  }

  const signals: LeoRawSignal[] = [];

  for (let i = BB_LENGTH - 1; i <= lastClosedIdx; i++) {
    const macd = macdLine[i];
    const prevMacd = i > 0 ? macdLine[i - 1] : null;
    const sig = signalLine[i];
    const prevSig = i > 0 ? signalLine[i - 1] : null;
    if (macd == null || prevMacd == null || sig == null || prevSig == null) continue;

    let sum = 0;
    for (let k = i - BB_LENGTH + 1; k <= i; k++) sum += closes[k];
    const basis = sum / BB_LENGTH;

    let sqSum = 0;
    for (let k = i - BB_LENGTH + 1; k <= i; k++) {
      const d = closes[k] - basis;
      sqSum += d * d;
    }
    const stdev = Math.sqrt(sqSum / BB_LENGTH); // population stdev matching Pine ta.bb
    const upper = basis + BB_MULT * stdev;
    const lower = basis - BB_MULT * stdev;

    const c = candles[i];
    const bodyLo = Math.min(c.o, c.c);
    const bodyHi = Math.max(c.o, c.c);

    const buySig = bodyLo <= lower && bodyHi <= basis && macd > sig && prevMacd < prevSig;
    const sellSig = bodyHi >= upper && bodyLo >= basis && macd < sig && prevMacd > prevSig;

    if (!buySig && !sellSig) continue;

    const nextBar = i + 1 < candles.length ? candles[i + 1] : null;
    const sigT = c.t + barDurationSec;
    const entryT = nextBar ? nextBar.t : sigT;
    const entryPx = nextBar ? nextBar.o : c.c;
    const atr = atrSeries[i];
    if (atr == null || !Number.isFinite(atr) || atr <= 0) continue;

    const dirSign = buySig ? 1 : -1;
    const risk = atr * LEO_SL_ATR;
    const sl = entryPx - dirSign * risk;
    const tp1 = entryPx + dirSign * risk * LEO_TP1_R;
    const tp2 = entryPx + dirSign * risk * LEO_TP2_R;
    const tp3 = entryPx + dirSign * risk * LEO_TP3_R;

    signals.push({
      tf,
      dir: buySig ? 'BUY' : 'SELL',
      sigT,
      entryT,
      entryPx,
      atr,
      risk,
      sl,
      tp1,
      tp2,
      tp3,
    });
  }

  return signals;
}

/**
 * Informational H4 + D1 close vs SMA(50) alignment strictly from prior completed bars.
 * Sweeps historically performed strongest when FADING HTF trend ('fade').
 */
export function getHtfSma50Context(
  dir: TradeDirection,
  refT: number,
  h4Candles: Candle[],
  d1Candles: Candle[]
): LeoHtfContext {
  if (!h4Candles?.length || !d1Candles?.length) return 'neutral';

  const h4Idx = findLastClosedIndex(h4Candles, H4_SEC, refT);
  const d1Idx = findLastClosedIndex(d1Candles, D1_SEC, refT);
  if (h4Idx < HTF_SMA_LEN - 1 || d1Idx < HTF_SMA_LEN - 1) return 'neutral';

  const h4Sma = computeSmaAt(h4Candles, h4Idx, HTF_SMA_LEN);
  const d1Sma = computeSmaAt(d1Candles, d1Idx, HTF_SMA_LEN);
  if (h4Sma == null || d1Sma == null) return 'neutral';

  const h4Close = h4Candles[h4Idx].c;
  const d1Close = d1Candles[d1Idx].c;

  const htfUp = h4Close > h4Sma && d1Close > d1Sma;
  const htfDown = h4Close < h4Sma && d1Close < d1Sma;

  if (!htfUp && !htfDown) return 'neutral';
  if (dir === 'BUY') return htfDown ? 'fade' : 'with';
  return htfUp ? 'fade' : 'with';
}

function midOf(range?: [number, number]): number | null {
  if (!range || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) return null;
  return (range[0] + range[1]) / 2;
}

function pickBestMatch(
  signals: LeoRawSignal[],
  dir: TradeDirection,
  refT: number,
  windowSec: number,
  refEntry: number | null,
  refRisk: number | null,
  maxDiffR: number | null
): LeoMatchedSignal | undefined {
  let best: LeoMatchedSignal | undefined;
  const tfRank: Record<'M5' | 'M15' | 'H1', number> = { M5: 0, M15: 1, H1: 2 };

  for (const s of signals) {
    if (s.dir !== dir) continue;
    const offsetSec = s.entryT - refT;
    if (offsetSec > 0 || offsetSec < -windowSec) continue;

    let priceDiffR: number | null = null;
    if (refEntry != null && Number.isFinite(refEntry) && refRisk != null && refRisk > 0) {
      priceDiffR = Math.abs(s.entryPx - refEntry) / refRisk;
    }

    if (maxDiffR != null) {
      if (priceDiffR == null || priceDiffR > maxDiffR) continue;
    }

    const candidate: LeoMatchedSignal = {
      tf: s.tf,
      dir: s.dir,
      sigT: s.sigT,
      entryT: s.entryT,
      entryPx: s.entryPx,
      offsetSec,
      priceDiffR,
      atr: s.atr,
      risk: s.risk,
      sl: s.sl,
      tp1: s.tp1,
      tp2: s.tp2,
      tp3: s.tp3,
    };

    if (!best) {
      best = candidate;
      continue;
    }

    // Prefer the most recent causal signal; tie-break by finer timeframe
    if (
      candidate.entryT > best.entryT ||
      (candidate.entryT === best.entryT && tfRank[candidate.tf] < tfRank[best.tf])
    ) {
      best = candidate;
    }
  }

  return best;
}

/** Attach non-blocking Leo M5 (-1h..0) confluence tags & HTF context to CRT H1 setups. */
export function attachLeoToCrtSetups(
  setups: CrtSetup[],
  m5Candles: Candle[],
  h4Candles: Candle[],
  d1Candles: Candle[],
  nowSec: number
): CrtSetup[] {
  if (!setups || setups.length === 0) return setups;
  const m5Signals = computeLeoSignals(m5Candles, 'M5', 300, nowSec);

  for (const setup of setups) {
    const isPending = setup.status === 'WAIT' || setup.status === 'NEAR';
    const refT =
      setup.et ?? (isPending ? nowSec : (setup.dispT ?? setup.fvgT ?? setup.t2 + 3600));
    const refEntry = setup.lv.entry ?? midOf(setup.lv.ez) ?? midOf(setup.lv.fvg);
    const refRisk =
      refEntry != null && setup.lv.sl != null && Number.isFinite(setup.lv.sl)
        ? Math.abs(refEntry - setup.lv.sl)
        : setup.lv.atr != null && setup.lv.atr > 0
          ? setup.lv.atr * 2
          : null;

    const match = pickBestMatch(
      m5Signals,
      setup.dir,
      refT,
      CRT_WINDOW_SEC,
      refEntry,
      refRisk,
      null
    );
    const htfContext = getHtfSma50Context(setup.dir, refT, h4Candles, d1Candles);

    setup.leo = {
      matched: Boolean(match),
      htfContext,
      match,
      windowLabel: 'M5 · -1h..0',
    };
  }

  return setups;
}

/** Attach non-blocking Leo M5/M15/H1 (-4h..0, <=1.0R) confluence tags to H4 PWH/PWL setups. */
export function attachLeoToWeeklySetups(
  setups: WeeklySweepSetup[],
  m5Candles: Candle[],
  m15Candles: Candle[],
  h1Candles: Candle[],
  h4Candles: Candle[],
  d1Candles: Candle[],
  nowSec: number
): WeeklySweepSetup[] {
  if (!setups || setups.length === 0) return setups;
  const allSignals = [
    ...computeLeoSignals(m5Candles, 'M5', 300, nowSec),
    ...computeLeoSignals(m15Candles, 'M15', 900, nowSec),
    ...computeLeoSignals(h1Candles, 'H1', 3600, nowSec),
  ];

  for (const setup of setups) {
    const isPending = setup.status === 'WAIT' || setup.status === 'NEAR';
    const refT =
      setup.et ?? (isPending ? nowSec : (setup.fvgT ?? setup.cisdBreakT ?? setup.sweepT));
    const refEntry =
      setup.entry ??
      (setup.fvg
        ? setup.dir === 'BUY'
          ? setup.fvg[1]
          : setup.fvg[0]
        : null);
    const refRisk =
      refEntry != null && setup.sl != null && Number.isFinite(setup.sl)
        ? Math.abs(refEntry - setup.sl)
        : null;

    const match = pickBestMatch(
      allSignals,
      setup.dir,
      refT,
      WEEKLY_WINDOW_SEC,
      refEntry,
      refRisk,
      WEEKLY_MAX_DIFF_R
    );
    const htfContext = getHtfSma50Context(setup.dir, refT, h4Candles, d1Candles);

    setup.leo = {
      matched: Boolean(match),
      htfContext,
      match,
      windowLabel: 'M5/M15/H1 · -4h..0 · ≤1R',
    };
  }

  return setups;
}

/** Attach non-blocking Leo M5 (-2h..0) confluence tags to H1 PDH/PDL setups. */
export function attachLeoToDailySetups(
  setups: DailySweepSetup[],
  m5Candles: Candle[],
  h4Candles: Candle[],
  d1Candles: Candle[],
  nowSec: number
): DailySweepSetup[] {
  if (!setups || setups.length === 0) return setups;
  const m5Signals = computeLeoSignals(m5Candles, 'M5', 300, nowSec);

  for (const setup of setups) {
    const isPending = setup.status === 'WAIT' || setup.status === 'NEAR';
    const refT =
      setup.et ?? (isPending ? nowSec : (setup.fvgT ?? setup.cisdBreakT ?? setup.sweepT));
    const refEntry =
      setup.entry ??
      (setup.fvg
        ? setup.dir === 'BUY'
          ? setup.fvg[1]
          : setup.fvg[0]
        : null);
    const refRisk =
      refEntry != null && setup.sl != null && Number.isFinite(setup.sl)
        ? Math.abs(refEntry - setup.sl)
        : null;

    const match = pickBestMatch(
      m5Signals,
      setup.dir,
      refT,
      DAILY_WINDOW_SEC,
      refEntry,
      refRisk,
      null
    );
    const htfContext = getHtfSma50Context(setup.dir, refT, h4Candles, d1Candles);

    setup.leo = {
      matched: Boolean(match),
      htfContext,
      match,
      windowLabel: 'M5 · -2h..0',
    };
  }

  return setups;
}

/** Attach non-blocking Leo M15 (-4h..0) confluence tags & H4/D1 SMA50 context to M15 A+ iFVG setups. */
export function attachLeoToIfvgSetups(
  setups: IfvgSetup[],
  m15Candles: Candle[],
  h4Candles: Candle[],
  d1Candles: Candle[],
  nowSec: number
): IfvgSetup[] {
  if (!setups || setups.length === 0) return setups;
  const m15Signals = computeLeoSignals(m15Candles, 'M15', 900, nowSec);

  for (const setup of setups) {
    const isPending = setup.status === 'WAIT' || setup.status === 'NEAR';
    const refT = setup.et ?? (isPending ? nowSec : setup.invT + 900);
    const refEntry = setup.entry ?? (setup.invFvg[0] + setup.invFvg[1]) / 2;
    const refRisk =
      setup.sl != null && Number.isFinite(setup.sl) ? Math.abs(refEntry - setup.sl) : null;

    const match = pickBestMatch(
      m15Signals,
      setup.dir,
      refT,
      WEEKLY_WINDOW_SEC,
      refEntry,
      refRisk,
      null
    );
    const htfContext = getHtfSma50Context(setup.dir, refT, h4Candles, d1Candles);

    setup.leo = {
      matched: Boolean(match),
      htfContext,
      match,
      windowLabel: 'M15 · -4h..0',
    };
  }

  return setups;
}

/** Attach non-blocking Leo M15 (-4h..0) confluence tags & H4/D1 SMA50 context to Time Factor setups. */
export function attachLeoToTimeFactorSetups(
  setups: TimeFactorSetup[],
  m15Candles: Candle[],
  h4Candles: Candle[],
  d1Candles: Candle[],
  nowSec: number
): TimeFactorSetup[] {
  if (!setups || setups.length === 0) return setups;
  const m15Signals = computeLeoSignals(m15Candles, 'M15', 900, nowSec);

  for (const setup of setups) {
    const isPending = setup.status === 'WAIT' || setup.status === 'NEAR';
    const refT = setup.et ?? (isPending ? nowSec : (setup.breakT ?? setup.markedH1T + 3600));
    const refEntry = setup.entry;
    const refRisk = Math.abs(setup.entry - setup.sl);

    const match = pickBestMatch(
      m15Signals,
      setup.dir,
      refT,
      WEEKLY_WINDOW_SEC,
      refEntry,
      refRisk > 0 ? refRisk : null,
      null
    );
    const htfContext = getHtfSma50Context(setup.dir, refT, h4Candles, d1Candles);

    setup.leo = {
      matched: Boolean(match),
      htfContext,
      match,
      windowLabel: 'M15 · -4h..0',
    };
  }

  return setups;
}

export function formatLeoOffset(offsetSec: number): string {
  const absMin = Math.round(Math.abs(offsetSec) / 60);
  if (absMin === 0) return '0m';
  const sign = offsetSec <= 0 ? '-' : '+';
  if (absMin < 60) return `${sign}${absMin}m`;
  const h = Math.floor(absMin / 60);
  const m = absMin % 60;
  return m === 0 ? `${sign}${h}h` : `${sign}${h}h${m}m`;
}

export function formatLeoHtfLabel(ctx: LeoHtfContext): string {
  if (ctx === 'fade') return 'Fade HTF';
  if (ctx === 'with') return 'With HTF';
  return 'Neutral HTF';
}

export function formatLeoBadgeLabel(leo: LeoConfluenceInfo): string | null {
  if (!leo.match) return null;
  const parts = [`Leo ${leo.match.tf}`, formatLeoOffset(leo.match.offsetSec)];
  if (leo.match.priceDiffR != null && Number.isFinite(leo.match.priceDiffR)) {
    parts.push(`${leo.match.priceDiffR.toFixed(1)}R`);
  }
  return parts.join(' · ');
}

export function formatLeoTelegramLine(leo?: LeoConfluenceInfo): string {
  if (!leo) return '';
  if (leo.match) {
    const label = formatLeoBadgeLabel(leo) ?? `Leo ${leo.match.tf}`;
    const htf = leo.htfContext !== 'neutral' ? ` (${formatLeoHtfLabel(leo.htfContext)})` : '';
    return `Confluence: ${label}${htf}`;
  }
  if (leo.htfContext !== 'neutral') {
    return `HTF SMA50: ${formatLeoHtfLabel(leo.htfContext)} (no Leo overlap)`;
  }
  return '';
}

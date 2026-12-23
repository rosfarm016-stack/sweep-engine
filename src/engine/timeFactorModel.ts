import type {
  Candle,
  LegStatus,
  SetupStatus,
  SymbolState,
  TimeFactorModelSettings,
  TimeFactorSetup,
  TradeDirection,
  TradeLeg,
  WinRateStats,
} from '../types/scanner';
import { ATR_PERIOD, SYMS } from './crtModel.ts';
import { computeIwrzMtf } from './iwrzEngine.ts';
import { getHtfSma50Context } from './leoConfluence.ts';

export const TF_SETTINGS_STORAGE_KEY = 'time-factor-settings-v1';
export const TF_BAR_SEC = 900; // M15
export const TF_H1_SEC = 3600;
export const TF_DAY_SEC = 86400;
export const TF_MAX_HOLD_BARS = 96; // 24h max hold on M15 after fill
export const TF_RETEST_EXTRA_SEC = 6 * 3600; // allow pullback until 06:00 UTC next day

export const DEFAULT_TIME_FACTOR_SETTINGS: TimeFactorModelSettings = {
  enabled: true,
  realMarketsOnly: true, // 11 Forex, Commodities & Crypto markets
  hours3To6Only: true, // Marked H1 candle hour 3..6 UTC
  requireStrongBody: true, // M15 break candle body >= 50% of range
  requireFvgOnBreak: true, // M15 FVG on break impulse
  requireIfvgFlip: true, // M15 opposing FVG inverted by body close (64.3% WR · PF 3.07)
  requireIwrzD1: false, // Optional stricter D1 IWRZ alignment filter
};

const REAL_MARKET_CODES = new Set(
  SYMS.filter((m) => m.category !== 'Synthetics' && m.code !== 'OTC_NDX').map((m) => m.code)
);

export function isTimeFactorRealMarket(sym: string): boolean {
  return REAL_MARKET_CODES.has(sym);
}

export function sanitizeTimeFactorSettings(input: unknown): TimeFactorModelSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...DEFAULT_TIME_FACTOR_SETTINGS };
  }
  const obj = input as Partial<TimeFactorModelSettings>;
  return {
    enabled:
      typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_TIME_FACTOR_SETTINGS.enabled,
    realMarketsOnly:
      typeof obj.realMarketsOnly === 'boolean'
        ? obj.realMarketsOnly
        : DEFAULT_TIME_FACTOR_SETTINGS.realMarketsOnly,
    hours3To6Only:
      typeof obj.hours3To6Only === 'boolean'
        ? obj.hours3To6Only
        : DEFAULT_TIME_FACTOR_SETTINGS.hours3To6Only,
    requireStrongBody:
      typeof obj.requireStrongBody === 'boolean'
        ? obj.requireStrongBody
        : DEFAULT_TIME_FACTOR_SETTINGS.requireStrongBody,
    requireFvgOnBreak:
      typeof obj.requireFvgOnBreak === 'boolean'
        ? obj.requireFvgOnBreak
        : DEFAULT_TIME_FACTOR_SETTINGS.requireFvgOnBreak,
    requireIfvgFlip:
      typeof obj.requireIfvgFlip === 'boolean'
        ? obj.requireIfvgFlip
        : DEFAULT_TIME_FACTOR_SETTINGS.requireIfvgFlip,
    requireIwrzD1:
      typeof obj.requireIwrzD1 === 'boolean'
        ? obj.requireIwrzD1
        : DEFAULT_TIME_FACTOR_SETTINGS.requireIwrzD1,
  };
}

export function loadSavedTimeFactorSettings(): TimeFactorModelSettings {
  try {
    const raw = window.localStorage.getItem(TF_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TIME_FACTOR_SETTINGS };
    return sanitizeTimeFactorSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TIME_FACTOR_SETTINGS };
  }
}

export function saveTimeFactorSettings(settings: TimeFactorModelSettings): void {
  try {
    window.localStorage.setItem(TF_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function getTimeFactorBacktestCut(nowSec = Date.now() / 1000): number {
  return Math.floor(nowSec) - 200 * TF_DAY_SEC;
}

export function passesTimeFactorSettings(
  setup: TimeFactorSetup,
  settings: TimeFactorModelSettings,
  includePreBreak = false
): boolean {
  if (!settings.enabled) return false;
  if (settings.realMarketsOnly && !setup.isRealMarket) return false;
  if (settings.hours3To6Only && (setup.markedHour < 3 || setup.markedHour > 6)) return false;
  if (settings.requireIwrzD1 && !setup.iwrzD1Aligned) return false;
  // For forming pre-break WAIT setups (no break candle yet), allow viewing the marked candle
  if (includePreBreak && setup.status === 'WAIT' && setup.st[1] === 0) return true;
  if (settings.requireStrongBody && setup.bodyRatio < 0.5) return false;
  if (settings.requireFvgOnBreak && !setup.hasFvgOnBreak) return false;
  if (settings.requireIfvgFlip && !setup.hasIfvgFlip) return false;
  return true;
}

function calcAtr(candles: Candle[], period = ATR_PERIOD): number[] {
  const out = new Array<number>(candles.length).fill(0);
  if (candles.length < 2) return out;
  const trs: number[] = [candles[0].h - candles[0].l];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
  }
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    if (i < period) {
      sum += trs[i];
      out[i] = sum / (i + 1);
    } else {
      out[i] = (out[i - 1] * (period - 1) + trs[i]) / period;
    }
  }
  return out;
}

function lb(candles: Candle[], t: number): number {
  let l = 0;
  let h = candles.length;
  while (l < h) {
    const m = (l + h) >> 1;
    if (candles[m].t < t) l = m + 1;
    else h = m;
  }
  return l;
}

function findH1AtrAtClose(h1: Candle[], h1AtrArr: number[], closeTime: number): number {
  const idx = lb(h1, closeTime - TF_H1_SEC + 1) - 1;
  if (idx >= 0 && idx < h1AtrArr.length && h1AtrArr[idx] > 0) return h1AtrArr[idx];
  return 0;
}

function aggregateH1FromM15(m15: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of m15) {
    const bucket = Math.floor(c.t / TF_H1_SEC) * TF_H1_SEC;
    const prev = out[out.length - 1];
    if (!prev || prev.t !== bucket) {
      out.push({ t: bucket, o: c.o, h: c.h, l: c.l, c: c.c });
    } else {
      if (c.h > prev.h) prev.h = c.h;
      if (c.l < prev.l) prev.l = c.l;
      prev.c = c.c;
    }
  }
  return out;
}

interface M15Fvg {
  idx: number;
  t: number;
  dir: 'bull' | 'bear';
  bottom: number;
  top: number;
  invertedIdx: number | null;
  invertedT: number | null;
}

function computeM15FvgsAndFlips(m15: Candle[], lastClosedIdx: number): {
  fvgByBar: Map<number, M15Fvg>;
  flipsByDirAndBar: { bull: M15Fvg[]; bear: M15Fvg[] };
} {
  const active: M15Fvg[] = [];
  const fvgByBar = new Map<number, M15Fvg>();
  const flipsBull: M15Fvg[] = [];
  const flipsBear: M15Fvg[] = [];

  for (let i = 2; i <= lastClosedIdx; i++) {
    const c = m15[i];
    const c0 = m15[i - 2];

    if (c0.h < c.l) {
      const fvg: M15Fvg = {
        idx: i,
        t: c.t,
        dir: 'bull',
        bottom: c0.h,
        top: c.l,
        invertedIdx: null,
        invertedT: null,
      };
      active.push(fvg);
      fvgByBar.set(i, fvg);
    } else if (c0.l > c.h) {
      const fvg: M15Fvg = {
        idx: i,
        t: c.t,
        dir: 'bear',
        bottom: c.h,
        top: c0.l,
        invertedIdx: null,
        invertedT: null,
      };
      active.push(fvg);
      fvgByBar.set(i, fvg);
    }

    for (let j = active.length - 1; j >= 0; j--) {
      const f = active[j];
      if (i - f.idx > 100) {
        active.splice(j, 1);
        continue;
      }
      if (f.invertedIdx !== null || i <= f.idx) continue;
      if (f.dir === 'bull' && c.c < f.bottom) {
        f.invertedIdx = i;
        f.invertedT = c.t;
        flipsBear.push(f);
        active.splice(j, 1);
      } else if (f.dir === 'bear' && c.c > f.top) {
        f.invertedIdx = i;
        f.invertedT = c.t;
        flipsBull.push(f);
        active.splice(j, 1);
      }
    }
  }

  return { fvgByBar, flipsByDirAndBar: { bull: flipsBull, bear: flipsBear } };
}

/**
 * Simulates the Time Factor 3-leg exit management (1R / 2R / 3R) with SL moved to BE at TP1.
 * Conservative tie-break: checks SL before TP on the same candle.
 */
function simulateTimeFactorTrade(
  m15: Candle[],
  fillIdx: number,
  lastClosedIdx: number,
  dir: TradeDirection,
  entry: number,
  sl: number,
  risk: number
): {
  status: SetupStatus;
  legs: TradeLeg[];
  openLegs: number;
  beMoved: boolean;
  beHit: boolean;
  tp: number;
  activeSl: number;
  realizedR: number;
  exitR: number;
  peakR: number;
  exitT?: number;
  note: string;
} {
  const isBuy = dir === 'BUY';
  const tp1 = isBuy ? entry + risk * 1.0 : entry - risk * 1.0;
  const tp2 = isBuy ? entry + risk * 2.0 : entry - risk * 2.0;
  const tp3 = isBuy ? entry + risk * 3.0 : entry - risk * 3.0;

  const legs: TradeLeg[] = [
    { index: 1, targetPrice: tp1, targetR: 1.0, weight: 1, status: 'OPEN', slPrice: sl },
    { index: 2, targetPrice: tp2, targetR: 2.0, weight: 1, status: 'OPEN', slPrice: sl },
    { index: 3, targetPrice: tp3, targetR: 3.0, weight: 1, status: 'OPEN', slPrice: sl },
  ];

  let tp = 0;
  let beMoved = false;
  let beHit = false;
  let activeSl = sl;
  let peakR = 0;
  let exitT: number | undefined;
  let note = 'Live — awaiting TP1 (+1.0R)';

  const maxIdx = Math.min(lastClosedIdx, fillIdx + TF_MAX_HOLD_BARS);

  for (let k = fillIdx + 1; k <= maxIdx; k++) {
    const b = m15[k];
    if (legs.every((l) => l.status !== 'OPEN')) break;

    const favR = isBuy ? (b.h - entry) / risk : (entry - b.l) / risk;
    if (favR > peakR) peakR = favR;

    const slTouched = isBuy ? b.l <= activeSl : b.h >= activeSl;
    if (slTouched) {
      for (const leg of legs) {
        if (leg.status !== 'OPEN') continue;
        if (beMoved) {
          leg.status = 'BE';
          leg.exitPrice = entry;
          leg.exitT = b.t;
          leg.rResult = 0;
          beHit = true;
        } else {
          leg.status = 'LOSS';
          leg.exitPrice = sl;
          leg.exitT = b.t;
          leg.rResult = -1.0;
        }
      }
      exitT = b.t;
      break;
    }

    if (tp < 1 && (isBuy ? b.h >= tp1 : b.l <= tp1)) {
      tp = 1;
      legs[0].status = 'WIN';
      legs[0].exitPrice = tp1;
      legs[0].exitT = b.t;
      legs[0].rResult = 1.0;
      beMoved = true;
      activeSl = entry;
      legs[1].slPrice = entry;
      legs[2].slPrice = entry;
      note = 'TP1 hit (+1R) · SL moved to BE';
    }
    if (tp < 2 && (isBuy ? b.h >= tp2 : b.l <= tp2)) {
      tp = 2;
      legs[1].status = 'WIN';
      legs[1].exitPrice = tp2;
      legs[1].exitT = b.t;
      legs[1].rResult = 2.0;
      note = 'TP2 hit (+2R) · Holding Leg 3 at BE';
    }
    if (tp < 3 && (isBuy ? b.h >= tp3 : b.l <= tp3)) {
      tp = 3;
      legs[2].status = 'WIN';
      legs[2].exitPrice = tp3;
      legs[2].exitT = b.t;
      legs[2].rResult = 3.0;
      exitT = b.t;
      note = 'All 3 TPs hit (+6.0R legs · +2.0R norm)';
      break;
    }
  }

  const stillOpen = legs.filter((l) => l.status === 'OPEN').length;
  if (stillOpen > 0 && fillIdx + TF_MAX_HOLD_BARS <= lastClosedIdx) {
    const endBar = m15[fillIdx + TF_MAX_HOLD_BARS];
    const eodR = isBuy ? (endBar.c - entry) / risk : (entry - endBar.c) / risk;
    for (const leg of legs) {
      if (leg.status !== 'OPEN') continue;
      leg.status = eodR > 0 ? 'WIN' : eodR < 0 ? 'LOSS' : ('BE' as LegStatus);
      leg.exitPrice = endBar.c;
      leg.exitT = endBar.t;
      leg.rResult = eodR;
    }
    exitT = endBar.t;
    note = tp >= 1 ? `Closed at 24h after TP${tp}` : 'Closed at 24h timeout';
  }

  const openLegs = legs.filter((l) => l.status === 'OPEN').length;
  const realizedR = legs.reduce((acc, l) => acc + (l.status === 'OPEN' ? 0 : l.rResult ?? 0), 0);
  const exitR = realizedR / 3;

  let status: SetupStatus;
  if (openLegs > 0) {
    status = 'ENTERED';
  } else if (tp >= 1 || realizedR > 0) {
    status = 'WIN';
    if (tp === 1 && beHit) note = 'TP1 hit · Remaining legs stopped at BE';
    else if (tp === 2 && beHit) note = 'TP1 & TP2 hit · Leg 3 stopped at BE';
    else if (tp === 3) note = 'Full TP3 hit (1R / 2R / 3R)';
  } else {
    status = 'LOSS';
    note = 'Stopped out before TP1';
  }

  return {
    status,
    legs,
    openLegs,
    beMoved,
    beHit,
    tp,
    activeSl,
    realizedR,
    exitR,
    peakR,
    exitT,
    note,
  };
}

/**
 * Strictly causal Time Factor scanner matching the backtested model:
 *  - Distribution Time = |t_high - t_low| in hours from previous UTC day
 *  - Time Factor = (Distribution Time / 360) * 90 hours added to 00:00 UTC -> mark that H1 candle
 *  - Bias = HTF SMA50 Trend (both H4 & D1 aligned with trade direction)
 *  - Break = M15 body close beyond marked H1 high/low (no opposite wick violation beforehand)
 *  - Quality tags: marked hour 3..6, break body >= 50%, M15 FVG on break, M15 iFVG flip, IWRZ D1
 *  - Entry = 50% pullback of marked H1 candle; SL = 0.1x H1 ATR past opposite extreme; 1R/2R/3R BE@TP1
 */
export function scanTimeFactorSymbol(
  sym: string,
  m15: Candle[],
  h1Input: Candle[] = [],
  h4Input: Candle[] = [],
  d1Input: Candle[] = [],
  nowSec = Date.now() / 1000
): TimeFactorSetup[] {
  if (!m15 || m15.length < 120) return [];

  let lastClosedIdx = m15.length - 1;
  while (lastClosedIdx >= 0 && m15[lastClosedIdx].t + TF_BAR_SEC > nowSec) {
    lastClosedIdx--;
  }
  if (lastClosedIdx < 96) return [];

  const isRealMarket = isTimeFactorRealMarket(sym);
  // Build a continuous H1 series spanning all M15 history (prefer real H1 where available, backfill older bars from M15)
  const aggH1 = aggregateH1FromM15(m15.slice(0, lastClosedIdx + 1));
  const h1Map = new Map<number, Candle>();
  for (const c of aggH1) h1Map.set(c.t, c);
  for (const c of h1Input) {
    if (c.t + TF_H1_SEC <= nowSec) h1Map.set(c.t, c);
  }
  const h1Full = Array.from(h1Map.values()).sort((a, b) => a.t - b.t);
  if (h1Full.length < 48) return [];

  const h1AtrArr = calcAtr(h1Full, ATR_PERIOD);
  const { fvgByBar, flipsByDirAndBar } = computeM15FvgsAndFlips(m15, lastClosedIdx);

  // Group completed H1 bars by UTC day
  const h1ByDay = new Map<number, Candle[]>();
  for (const c of h1Full) {
    const dayT = Math.floor(c.t / TF_DAY_SEC) * TF_DAY_SEC;
    let bucket = h1ByDay.get(dayT);
    if (!bucket) {
      bucket = [];
      h1ByDay.set(dayT, bucket);
    }
    bucket.push(c);
  }

  const days = Array.from(h1ByDay.keys()).sort((a, b) => a - b);
  const setups: TimeFactorSetup[] = [];
  const todayStart = Math.floor(nowSec / TF_DAY_SEC) * TF_DAY_SEC;

  for (let dIdx = 1; dIdx < days.length; dIdx++) {
    const dayT = days[dIdx];
    const prevDayT = dayT - TF_DAY_SEC;
    const prevBars = h1ByDay.get(prevDayT);
    const curBars = h1ByDay.get(dayT);
    if (!prevBars || prevBars.length < 8 || !curBars || curBars.length === 0) continue;

    // Step 1: Previous day distribution time (hours between highest high and lowest low)
    let hiPx = -Infinity;
    let loPx = Infinity;
    let hiT = prevBars[0].t;
    let loT = prevBars[0].t;
    for (const b of prevBars) {
      if (b.h > hiPx) {
        hiPx = b.h;
        hiT = b.t;
      }
      if (b.l < loPx) {
        loPx = b.l;
        loT = b.t;
      }
    }
    const distHours = Math.abs(hiT - loT) / TF_H1_SEC;
    const timeFactorHours = (distHours / 360) * 90;
    const markedHour = Math.floor(timeFactorHours);
    const markedH1T = dayT + markedHour * TF_H1_SEC;

    // Find the marked H1 candle (must be strictly closed)
    const markedBar = curBars.find((b) => b.t === markedH1T);
    if (!markedBar || markedH1T + TF_H1_SEC > nowSec) continue;

    const markCloseT = markedH1T + TF_H1_SEC;
    const h1Atr =
      findH1AtrAtClose(h1Full, h1AtrArr, markCloseT) || Math.max(markedBar.h - markedBar.l, 1e-9);
    const markHigh = markedBar.h;
    const markLow = markedBar.l;
    const markMid = (markHigh + markLow) / 2;

    // Step 2: Bias from HTF SMA50 Trend (both H4 & D1 aligned WITH direction)
    const buyWith = getHtfSma50Context('BUY', markCloseT, h4Input, d1Input) === 'with';
    const sellWith = getHtfSma50Context('SELL', markCloseT, h4Input, d1Input) === 'with';
    if (!buyWith && !sellWith) continue;
    const dir: TradeDirection = buyWith ? 'BUY' : 'SELL';
    const isBuy = dir === 'BUY';
    const fSign: 1 | -1 = isBuy ? 1 : -1;

    const entry = markMid;
    const sl = isBuy ? markLow - h1Atr * 0.1 : markHigh + h1Atr * 0.1;
    const risk = Math.abs(entry - sl);
    if (!Number.isFinite(risk) || risk <= 0) continue;

    const tp1 = isBuy ? entry + risk * 1.0 : entry - risk * 1.0;
    const tp2 = isBuy ? entry + risk * 2.0 : entry - risk * 2.0;
    const tp3 = isBuy ? entry + risk * 3.0 : entry - risk * 3.0;

    // Optional IWRZ D1 bias check (evaluated causally at marked H1 close)
    let iwrzD1Aligned = false;
    if (d1Input.length >= 20 || h1Full.length >= 48) {
      const hud = computeIwrzMtf(h1Full, markCloseT, d1Input.length > 0 ? d1Input : undefined);
      iwrzD1Aligned = hud.htfBias === fSign;
    }

    // Step 3: Scan closed M15 bars after marked H1 close for body-close break
    const scanStart = lb(m15, markCloseT);
    const dayEnd = dayT + TF_DAY_SEC;
    const retestEnd = dayEnd + TF_RETEST_EXTRA_SEC;

    let brokenIdx = -1;
    let oppositeViolated = false;
    for (let i = scanStart; i <= lastClosedIdx && m15[i].t < dayEnd; i++) {
      const b = m15[i];
      if (isBuy && b.l < markLow) {
        oppositeViolated = true;
        break;
      }
      if (!isBuy && b.h > markHigh) {
        oppositeViolated = true;
        break;
      }
      if (isBuy ? b.c > markHigh : b.c < markLow) {
        brokenIdx = i;
        break;
      }
    }

    // If today's marked candle is closed and not yet broken/invalidated, emit informational WAIT card
    if (brokenIdx === -1) {
      if (!oppositeViolated && dayT === todayStart && nowSec < dayEnd) {
        setups.push({
          sym,
          dir,
          f: fSign,
          dayT,
          distHours,
          timeFactorHours,
          markedHour,
          markedH1T,
          markHigh,
          markLow,
          markMid,
          h1Atr,
          bodyRatio: 0,
          breakDistAtr: 0,
          hasFvgOnBreak: false,
          hasIfvgFlip: false,
          iwrzD1Aligned,
          isRealMarket,
          entry,
          sl,
          activeSl: sl,
          tp1,
          tp2,
          tp3,
          tp: 0,
          st: [1, 0, 0, 0],
          status: 'WAIT',
          note: `Marked ${String(markedHour).padStart(2, '0')}h UTC — awaiting M15 body close ${isBuy ? 'above' : 'below'} ${isBuy ? 'high' : 'low'}`,
        });
      }
      continue;
    }

    const breakBar = m15[brokenIdx];
    const breakRange = Math.max(breakBar.h - breakBar.l, 1e-12);
    const bodyRatio = Math.abs(breakBar.c - breakBar.o) / breakRange;
    const breakDistAtr = Math.max(0, isBuy ? breakBar.c - markHigh : markLow - breakBar.c) / h1Atr;

    // Check M15 FVG on the break impulse (within [brokenIdx - 3, brokenIdx])
    let breakFvg: M15Fvg | undefined;
    const wantDir = isBuy ? 'bull' : 'bear';
    for (let k = brokenIdx; k >= Math.max(2, brokenIdx - 3); k--) {
      const fvg = fvgByBar.get(k);
      if (fvg && fvg.dir === wantDir) {
        breakFvg = fvg;
        break;
      }
    }

    // Check M15 iFVG Flip in trade direction between marked H1 start and break bar
    const flipList = isBuy ? flipsByDirAndBar.bull : flipsByDirAndBar.bear;
    let matchedFlip: M15Fvg | undefined;
    for (let k = flipList.length - 1; k >= 0; k--) {
      const fl = flipList[k];
      if (fl.invertedIdx == null) continue;
      if (fl.invertedIdx > brokenIdx) continue;
      if (fl.invertedT != null && fl.invertedT >= markedH1T - 2 * TF_BAR_SEC) {
        matchedFlip = fl;
        break;
      }
      if (fl.invertedT != null && fl.invertedT < markedH1T - 2 * TF_BAR_SEC) break;
    }

    const hasFvgOnBreak = Boolean(breakFvg);
    const hasIfvgFlip = Boolean(matchedFlip);
    const confluencesOk = hasFvgOnBreak && hasIfvgFlip;

    // Step 4: Wait for 50% pullback fill into marked H1 midpoint
    let fillIdx = -1;
    let invalidatedBeforeFill = false;
    for (let k = brokenIdx + 1; k <= lastClosedIdx && m15[k].t < retestEnd; k++) {
      const b = m15[k];
      // Check touch of entry (50% pullback) before checking SL blowout
      if (isBuy ? b.l <= entry : b.h >= entry) {
        fillIdx = k;
        break;
      }
      if (isBuy ? b.l <= sl : b.h >= sl) {
        invalidatedBeforeFill = true;
        break;
      }
    }

    if (fillIdx === -1) {
      if (invalidatedBeforeFill || nowSec >= retestEnd) continue;
      // Still awaiting 50% pullback (active pending NEAR setup!)
      setups.push({
        sym,
        dir,
        f: fSign,
        dayT,
        distHours,
        timeFactorHours,
        markedHour,
        markedH1T,
        markHigh,
        markLow,
        markMid,
        h1Atr,
        breakT: breakBar.t,
        breakClose: breakBar.c,
        bodyRatio,
        breakDistAtr,
        hasFvgOnBreak,
        fvgZone: breakFvg ? [breakFvg.bottom, breakFvg.top] : undefined,
        fvgT: breakFvg?.t,
        hasIfvgFlip,
        ifvgZone: matchedFlip ? [matchedFlip.bottom, matchedFlip.top] : undefined,
        ifvgT: matchedFlip?.invertedT ?? undefined,
        iwrzD1Aligned,
        isRealMarket,
        entry,
        sl,
        activeSl: sl,
        tp1,
        tp2,
        tp3,
        tp: 0,
        st: [1, 1, confluencesOk ? 1 : 0, 0],
        status: 'NEAR',
        note: `Broken ${isBuy ? 'above H1 high' : 'below H1 low'} — awaiting 50% pullback limit fill`,
      });
      continue;
    }

    const fillBar = m15[fillIdx];
    const sim = simulateTimeFactorTrade(m15, fillIdx, lastClosedIdx, dir, entry, sl, risk);

    setups.push({
      sym,
      dir,
      f: fSign,
      dayT,
      distHours,
      timeFactorHours,
      markedHour,
      markedH1T,
      markHigh,
      markLow,
      markMid,
      h1Atr,
      breakT: breakBar.t,
      breakClose: breakBar.c,
      bodyRatio,
      breakDistAtr,
      hasFvgOnBreak,
      fvgZone: breakFvg ? [breakFvg.bottom, breakFvg.top] : undefined,
      fvgT: breakFvg?.t,
      hasIfvgFlip,
      ifvgZone: matchedFlip ? [matchedFlip.bottom, matchedFlip.top] : undefined,
      ifvgT: matchedFlip?.invertedT ?? undefined,
      iwrzD1Aligned,
      isRealMarket,
      et: fillBar.t,
      exitT: sim.exitT,
      entry,
      sl,
      activeSl: sim.activeSl,
      tp1,
      tp2,
      tp3,
      tp: sim.tp,
      st: [1, 1, confluencesOk ? 1 : 0, 1],
      status: sim.status,
      note: sim.note,
      legs: sim.legs,
      openLegs: sim.openLegs,
      beMoved: sim.beMoved,
      beHit: sim.beHit,
      realizedR: sim.realizedR,
      exitR: sim.exitR,
      peakR: sim.peakR,
    });
  }

  setups.sort((a, b) => (b.et ?? b.breakT ?? b.markedH1T) - (a.et ?? a.breakT ?? a.markedH1T));
  return setups;
}

export function getTimeFactorActiveSetups(
  state: SymbolState,
  _nowSec: number,
  settings: TimeFactorModelSettings,
  includePreBreak = true
): TimeFactorSetup[] {
  if (!settings.enabled || !state.timeFactorSet) return [];
  return state.timeFactorSet.filter(
    (s) =>
      (s.status === 'ENTERED' || s.status === 'NEAR' || s.status === 'WAIT') &&
      passesTimeFactorSettings(s, settings, includePreBreak)
  );
}

export function getTimeFactorTrades(
  state: SymbolState,
  cutoffSec: number,
  settings: TimeFactorModelSettings
): TimeFactorSetup[] {
  if (!settings.enabled || !state.timeFactorSet) return [];
  return state.timeFactorSet.filter(
    (s) =>
      (s.status === 'ENTERED' || s.status === 'WIN' || s.status === 'LOSS') &&
      (s.et ?? s.markedH1T) >= cutoffSec &&
      passesTimeFactorSettings(s, settings, false)
  );
}

export function getTimeFactorLegStats(trades: TimeFactorSetup[]): WinRateStats {
  let w = 0;
  let l = 0;
  let be = 0;
  let o = 0;
  let totalR = 0;
  for (const t of trades) {
    for (const leg of t.legs ?? []) {
      if (leg.status === 'WIN') w++;
      else if (leg.status === 'LOSS') l++;
      else if (leg.status === 'BE') be++;
      else o++;
    }
    totalR += t.realizedR ?? 0;
  }
  const dec = w + l;
  return {
    w,
    l,
    be,
    o,
    totalR,
    setups: trades.length,
    wr: dec > 0 ? Math.round((100 * w) / dec) : null,
  };
}

export interface TimeFactorPerformanceStats {
  closedTrades: number;
  openTrades: number;
  wins: number;
  losses: number;
  tradeWr: number | null;
  totalR: number; // normalized 1R max risk/trade
  totalLegR: number; // 3-leg sum
  profitFactor: number | null;
  maxDd: number;
  iwrzTrades: number;
  iwrzWr: number | null;
}

export function getTimeFactorStats(trades: TimeFactorSetup[]): TimeFactorPerformanceStats {
  const closed = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS')
    .sort((a, b) => (a.et ?? a.markedH1T) - (b.et ?? b.markedH1T));
  const openTrades = trades.filter((t) => t.status === 'ENTERED').length;

  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let totalR = 0;
  let totalLegR = 0;
  let peak = 0;
  let maxDd = 0;
  let iwrzClosed = 0;
  let iwrzWins = 0;

  for (const t of closed) {
    const legR = t.realizedR ?? 0;
    const normR = legR / 3;
    totalLegR += legR;
    totalR += normR;
    if (totalR > peak) peak = totalR;
    const dd = peak - totalR;
    if (dd > maxDd) maxDd = dd;

    if (t.status === 'WIN') {
      wins++;
      if (t.iwrzD1Aligned) iwrzWins++;
    } else {
      losses++;
    }
    if (t.iwrzD1Aligned) iwrzClosed++;

    if (normR > 0) grossWin += normR;
    else if (normR < 0) grossLoss += Math.abs(normR);
  }

  return {
    closedTrades: closed.length,
    openTrades,
    wins,
    losses,
    tradeWr: closed.length > 0 ? Math.round((100 * wins) / closed.length) : null,
    totalR,
    totalLegR,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null,
    maxDd,
    iwrzTrades: iwrzClosed,
    iwrzWr: iwrzClosed > 0 ? Math.round((100 * iwrzWins) / iwrzClosed) : null,
  };
}

export function getTimeFactorLiveRrr(
  setup: TimeFactorSetup,
  livePx: number | null
): { liveR: number; floatingLegR: number } | null {
  if (setup.status !== 'ENTERED' || livePx == null || !Number.isFinite(livePx)) return null;
  const risk = Math.abs(setup.entry - setup.sl);
  if (!Number.isFinite(risk) || risk <= 0) return null;
  const raw = setup.dir === 'BUY' ? (livePx - setup.entry) / risk : (setup.entry - livePx) / risk;
  const openLegs = setup.openLegs ?? 3;
  return { liveR: raw, floatingLegR: raw * openLegs };
}

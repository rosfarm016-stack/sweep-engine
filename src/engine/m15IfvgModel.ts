import type {
  Candle,
  IfvgModelSettings,
  IfvgSetup,
  LegStatus,
  SetupStatus,
  SymbolState,
  TradeDirection,
  TradeLeg,
  WinRateStats,
} from '../types/scanner';
import { ATR_PERIOD } from './crtModel.ts';
import { computeIwrzMtf } from './iwrzEngine.ts';

export const IFVG_SETTINGS_STORAGE_KEY = 'm15-aplus-ifvg-settings-v2';
export const IFVG_BAR_SEC = 900; // M15
export const IFVG_MAX_HOLD_BARS = 96; // 24h max hold on M15

export const DEFAULT_IFVG_SETTINGS: IfvgModelSettings = {
  enabled: true,
  sniperOnly: false, // All A+ (51t · 62.7% WR · +13.7R · PF 1.72 with IWRZ D1 + R≤2.5× + Deliv≥0.35×)
  skipWithHtf: false, // Uncoupled from reversal models: With HTF outperformed Fade for M15 A+ iFVG
  minPrevD1RangeAtr: 0,
  maxRiskAtr: 2.5,
  requireIwrzD1: true,
  minDelivSizeAtr: 0.35,
};

export function sanitizeIfvgSettings(input: unknown): IfvgModelSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...DEFAULT_IFVG_SETTINGS };
  }
  const obj = input as Partial<IfvgModelSettings>;
  const minPrevD1RangeAtr =
    typeof obj.minPrevD1RangeAtr === 'number' && Number.isFinite(obj.minPrevD1RangeAtr)
      ? obj.minPrevD1RangeAtr >= 0.7
        ? 0.7
        : 0
      : DEFAULT_IFVG_SETTINGS.minPrevD1RangeAtr;
  const maxRiskAtr =
    typeof obj.maxRiskAtr === 'number' && Number.isFinite(obj.maxRiskAtr)
      ? obj.maxRiskAtr > 0
        ? obj.maxRiskAtr
        : 0
      : DEFAULT_IFVG_SETTINGS.maxRiskAtr;
  const minDelivSizeAtr =
    typeof obj.minDelivSizeAtr === 'number' && Number.isFinite(obj.minDelivSizeAtr)
      ? obj.minDelivSizeAtr >= 0.35
        ? 0.35
        : obj.minDelivSizeAtr > 0
          ? obj.minDelivSizeAtr
          : 0
      : DEFAULT_IFVG_SETTINGS.minDelivSizeAtr;

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_IFVG_SETTINGS.enabled,
    sniperOnly:
      typeof obj.sniperOnly === 'boolean' ? obj.sniperOnly : DEFAULT_IFVG_SETTINGS.sniperOnly,
    skipWithHtf:
      typeof obj.skipWithHtf === 'boolean' ? obj.skipWithHtf : DEFAULT_IFVG_SETTINGS.skipWithHtf,
    minPrevD1RangeAtr,
    maxRiskAtr,
    requireIwrzD1:
      typeof obj.requireIwrzD1 === 'boolean'
        ? obj.requireIwrzD1
        : DEFAULT_IFVG_SETTINGS.requireIwrzD1,
    minDelivSizeAtr,
  };
}

export function loadSavedIfvgSettings(): IfvgModelSettings {
  try {
    const raw = window.localStorage.getItem(IFVG_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_IFVG_SETTINGS };
    return sanitizeIfvgSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_IFVG_SETTINGS };
  }
}

export function saveIfvgSettings(settings: IfvgModelSettings): void {
  try {
    window.localStorage.setItem(IFVG_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

/** Default M15 backtest cutoff (all loaded M15 history up to ~10 months). */
export function getIfvgBacktestCut(nowSec = Date.now() / 1000): number {
  return Math.floor(nowSec) - 280 * 86400;
}

export function passesIfvgSettings(setup: IfvgSetup, settings: IfvgModelSettings): boolean {
  if (!settings.enabled) return false;
  if (settings.sniperOnly && !setup.sniper) return false;
  if (settings.skipWithHtf && setup.leo?.htfContext === 'with') return false;
  if (settings.minPrevD1RangeAtr > 0 && setup.prevD1RangeAtr < settings.minPrevD1RangeAtr) {
    return false;
  }
  if (settings.maxRiskAtr > 0 && setup.riskAtr > settings.maxRiskAtr) {
    return false;
  }
  if (settings.requireIwrzD1 && !setup.iwrzD1Aligned) {
    return false;
  }
  if (settings.minDelivSizeAtr > 0 && setup.delivSizeAtr < settings.minDelivSizeAtr) {
    return false;
  }
  return true;
}

interface Swing {
  idx: number;
  t: number;
  price: number;
  type: 'H' | 'L';
  takenBar: number | null;
}

interface FvgRecord {
  idx: number;
  t: number;
  dir: 'bull' | 'bear';
  top: number;
  bottom: number;
  size: number;
  bodyViolatedBar: number | null;
  invertedBar: number | null;
  chopCount: number;
  singular: boolean;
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

function findLiquidityTarget(
  dir: TradeDirection,
  entry: number,
  risk: number,
  atr: number,
  swings: Swing[],
  curIdx: number
): { price: number; r: number; type: string } | null {
  const cands = swings.filter((s) => {
    if (s.takenBar !== null || curIdx - s.idx > 250) return false;
    if (dir === 'BUY') return s.type === 'H' && s.price > entry + risk * 0.5;
    return s.type === 'L' && s.price < entry - risk * 0.5;
  });
  if (!cands.length) return null;

  const eqTol = atr * 0.25;
  const enriched: Array<{ price: number; r: number; type: string; major: number }> = [];

  for (let i = 0; i < cands.length; i++) {
    const s = cands[i];
    const r = dir === 'BUY' ? (s.price - entry) / risk : (entry - s.price) / risk;
    if (r < 1.5) continue;

    let eq = false;
    for (let j = 0; j < cands.length; j++) {
      if (i !== j && Math.abs(cands[j].price - s.price) <= eqTol) {
        eq = true;
        break;
      }
    }

    let isIt = false;
    if (!eq) {
      const same = swings.filter(
        (x) => x.type === s.type && x.idx !== s.idx && Math.abs(x.idx - s.idx) <= 25
      );
      const left = same.filter((x) => x.idx < s.idx).sort((a, b) => b.idx - a.idx)[0];
      const right = same.filter((x) => x.idx > s.idx).sort((a, b) => a.idx - b.idx)[0];
      isIt = Boolean(
        left &&
          right &&
          (s.type === 'H'
            ? s.price > left.price && s.price > right.price
            : s.price < left.price && s.price < right.price)
      );
    }

    const type = eq
      ? dir === 'BUY'
        ? 'EQH'
        : 'EQL'
      : isIt
        ? dir === 'BUY'
          ? 'ITH'
          : 'ITL'
        : dir === 'BUY'
          ? 'SH'
          : 'SL';

    enriched.push({ price: s.price, r: Math.min(r, 5.0), type, major: eq || isIt ? 0 : 1 });
  }

  if (!enriched.length) return null;
  enriched.sort((a, b) => (a.major !== b.major ? a.major - b.major : a.r - b.r));
  return { price: enriched[0].price, r: enriched[0].r, type: enriched[0].type };
}

function aggregateH1FromM15(m15: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of m15) {
    const bucket = Math.floor(c.t / 3600) * 3600;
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

function aggregateD1FromM15(m15: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const c of m15) {
    const bucket = Math.floor(c.t / 86400) * 86400;
    if (!out.length || out[out.length - 1].t !== bucket) {
      out.push({ t: bucket, o: c.o, h: c.h, l: c.l, c: c.c });
    } else {
      const last = out[out.length - 1];
      if (c.h > last.h) last.h = c.h;
      if (c.l < last.l) last.l = c.l;
      last.c = c.c;
    }
  }
  return out;
}

/**
 * Simulates the app's classic_1r 3-leg exit management on M15:
 * - Equal 1w legs: TP1 (+1.0R), TP2 (+2.0R), TP3 (+3.0R)
 * - After TP1 hits, move SL of Legs 2 & 3 to Entry (BE)
 * - After TP2 hits, trail SL of Leg 3 to TP1 (+1.0R)
 */
function simulateIfvgTrade(
  m15: Candle[],
  entryIdx: number,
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

  const lastBarIdx = Math.min(m15.length - 1, entryIdx + IFVG_MAX_HOLD_BARS);

  for (let k = entryIdx + 1; k <= lastBarIdx; k++) {
    const b = m15[k];
    const openCount = legs.filter((l) => l.status === 'OPEN').length;
    if (openCount === 0) break;

    const favR = isBuy ? (b.h - entry) / risk : (entry - b.l) / risk;
    if (favR > peakR) peakR = favR;

    const slTouched = isBuy ? b.l <= activeSl : b.h >= activeSl;
    if (slTouched) {
      // Conservative tie-break: if SL hits on same candle before closing all legs, close open legs at activeSl
      for (const leg of legs) {
        if (leg.status !== 'OPEN') continue;
        if (tp >= 2 && leg.index === 3) {
          leg.status = 'WIN';
          leg.exitPrice = tp1;
          leg.exitT = b.t;
          leg.rResult = 1.0;
        } else if (beMoved) {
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
      activeSl = tp1;
      legs[2].slPrice = tp1;
      note = 'TP2 hit (+2R) · Leg 3 SL trailed to TP1';
    }
    if (tp < 3 && (isBuy ? b.h >= tp3 : b.l <= tp3)) {
      tp = 3;
      legs[2].status = 'WIN';
      legs[2].exitPrice = tp3;
      legs[2].exitT = b.t;
      legs[2].rResult = 3.0;
      exitT = b.t;
      note = 'All 3 TPs hit (+6.0R total · +2.0R avg)';
      break;
    }
  }

  // Close out after 24h max hold if still open
  const stillOpen = legs.filter((l) => l.status === 'OPEN').length;
  if (stillOpen > 0 && entryIdx + IFVG_MAX_HOLD_BARS < m15.length) {
    const endBar = m15[entryIdx + IFVG_MAX_HOLD_BARS];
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
    else if (tp === 2) note = 'TP1 & TP2 hit · Leg 3 trailed out at TP1';
    else if (tp === 3) note = 'Full TP3 hit (+1R / +2R / +3R)';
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
 * Strictly causal M15 A+ iFVG scanner matching Dodgy's A+ PDF criteria + app Sniper overlap flag.
 * Confirmed entries only evaluate closed M15 candles. The live/forming candle can emit a single
 * informational NEAR setup awaiting the M15 close (never included in Trade Logs / stats).
 */
export function scanIfvgSymbol(
  sym: string,
  m15: Candle[],
  d1: Candle[] = [],
  nowSec = Date.now() / 1000,
  h1: Candle[] = []
): IfvgSetup[] {
  if (!m15 || m15.length < 65) return [];

  // Determine last closed candle strictly from wall clock
  let lastClosedIdx = m15.length - 1;
  while (lastClosedIdx >= 0 && m15[lastClosedIdx].t + IFVG_BAR_SEC > nowSec) {
    lastClosedIdx--;
  }
  if (lastClosedIdx < 55) return [];

  const atrArr = calcAtr(m15, ATR_PERIOD);
  const d1Series = d1 && d1.length >= 20 ? d1 : aggregateD1FromM15(m15);
  const d1AtrArr = calcAtr(d1Series, ATR_PERIOD);

  // Build continuous H1 series spanning M15 history (prefer real H1, backfill older bars from M15)
  const aggH1 = aggregateH1FromM15(m15.slice(0, lastClosedIdx + 1));
  const h1Map = new Map<number, Candle>();
  for (const bar of aggH1) h1Map.set(bar.t, bar);
  for (const bar of h1) {
    if (bar.t + 3600 <= nowSec) h1Map.set(bar.t, bar);
  }
  const h1Full = Array.from(h1Map.values()).sort((a, b) => a.t - b.t);
  const d1ForIwrz = d1 && d1.length > 0 ? d1 : undefined;
  const iwrzBiasByDay = new Map<number, number>();
  const getIwrzD1Aligned = (asOfSec: number, fSign: 1 | -1): boolean => {
    if (!d1ForIwrz && h1Full.length < 48) return false;
    const dayBucket = Math.floor(asOfSec / 86400);
    let bias = iwrzBiasByDay.get(dayBucket);
    if (bias === undefined) {
      const hud = computeIwrzMtf(h1Full, asOfSec, d1ForIwrz);
      bias = hud.htfBias;
      iwrzBiasByDay.set(dayBucket, bias);
    }
    return bias === fSign;
  };

  let d1Ptr = 0;
  const swings: Swing[] = [];
  const fvgs: FvgRecord[] = [];
  const setups: IfvgSetup[] = [];
  let lastTradeIdx = -10;

  for (let i = 55; i <= lastClosedIdx; i++) {
    const c = m15[i];
    const atr = atrArr[i] || 1e-9;

    while (d1Ptr + 1 < d1Series.length && d1Series[d1Ptr + 1].t + 86400 <= c.t + IFVG_BAR_SEC) {
      d1Ptr++;
    }

    // Confirm fractal swing at i - 2 (strictly causal: 2 left, 2 right)
    const pIdx = i - 2;
    if (pIdx >= 2) {
      const m = m15[pIdx];
      if (
        m.h > m15[pIdx - 1].h &&
        m.h > m15[pIdx - 2].h &&
        m.h >= m15[pIdx + 1].h &&
        m.h >= m15[pIdx + 2].h
      ) {
        swings.push({ idx: pIdx, t: m.t, price: m.h, type: 'H', takenBar: null });
      }
      if (
        m.l < m15[pIdx - 1].l &&
        m.l < m15[pIdx - 2].l &&
        m.l <= m15[pIdx + 1].l &&
        m.l <= m15[pIdx + 2].l
      ) {
        swings.push({ idx: pIdx, t: m.t, price: m.l, type: 'L', takenBar: null });
      }
    }

    for (const s of swings) {
      if (s.takenBar !== null || i - s.idx > 260) continue;
      if (s.type === 'H' && c.h > s.price) s.takenBar = i;
      if (s.type === 'L' && c.l < s.price) s.takenBar = i;
    }
    if (swings.length > 600) swings.splice(0, swings.length - 400);

    // Detect newly formed FVG at bar i
    const c0 = m15[i - 2];
    const c2 = m15[i];
    if (c0.h < c2.l) {
      const size = c2.l - c0.h;
      const crowded = fvgs.some((f) => f.dir === 'bull' && f.invertedBar === null && i - f.idx <= 5);
      fvgs.push({
        idx: i,
        t: c.t,
        dir: 'bull',
        top: c2.l,
        bottom: c0.h,
        size,
        bodyViolatedBar: null,
        invertedBar: null,
        chopCount: 0,
        singular: size >= atr * 0.25 && !crowded,
      });
    } else if (c0.l > c2.h) {
      const size = c0.l - c2.h;
      const crowded = fvgs.some((f) => f.dir === 'bear' && f.invertedBar === null && i - f.idx <= 5);
      fvgs.push({
        idx: i,
        t: c.t,
        dir: 'bear',
        top: c0.l,
        bottom: c2.h,
        size,
        bodyViolatedBar: null,
        invertedBar: null,
        chopCount: 0,
        singular: size >= atr * 0.25 && !crowded,
      });
    }

    const newInversions: FvgRecord[] = [];
    for (const f of fvgs) {
      if (i <= f.idx || i - f.idx > 140) continue;
      if (f.dir === 'bull') {
        if (f.bodyViolatedBar === null && Math.min(c.o, c.c) < f.bottom) {
          f.bodyViolatedBar = i;
        }
        if (f.invertedBar === null) {
          if (c.c < f.bottom) {
            f.invertedBar = i;
            newInversions.push(f);
          } else if (c.c >= f.bottom && c.c <= f.top) {
            f.chopCount++;
          }
        }
      } else {
        if (f.bodyViolatedBar === null && Math.max(c.o, c.c) > f.top) {
          f.bodyViolatedBar = i;
        }
        if (f.invertedBar === null) {
          if (c.c > f.top) {
            f.invertedBar = i;
            newInversions.push(f);
          } else if (c.c >= f.bottom && c.c <= f.top) {
            f.chopCount++;
          }
        }
      }
    }
    if (fvgs.length > 400) fvgs.splice(0, fvgs.length - 250);

    if (!newInversions.length || i - lastTradeIdx < 3) continue;

    const range = Math.max(c.h - c.l, 1e-12);
    const bodyRatio = Math.abs(c.c - c.o) / range;

    let hi50 = -Infinity;
    let lo50 = Infinity;
    for (let k = i - 49; k <= i; k++) {
      if (m15[k].h > hi50) hi50 = m15[k].h;
      if (m15[k].l < lo50) lo50 = m15[k].l;
    }
    const pdPct = hi50 > lo50 ? ((c.c - lo50) / (hi50 - lo50)) * 100 : 50;

    const prevD1 = d1Series[d1Ptr];
    const prevD1Atr = d1AtrArr[d1Ptr] || 1;
    const prevD1RangeAtr = prevD1 && prevD1Atr > 0 ? (prevD1.h - prevD1.l) / prevD1Atr : 1;

    for (const inv of newInversions) {
      const dir: TradeDirection = inv.dir === 'bear' ? 'BUY' : 'SELL';
      const fSign: 1 | -1 = dir === 'BUY' ? 1 : -1;

      if (bodyRatio < 0.55 || inv.chopCount > 1 || !inv.singular) continue;
      if (dir === 'BUY' && pdPct >= 50) continue;
      if (dir === 'SELL' && pdPct < 50) continue;

      const recentSwings = swings.filter(
        (s) =>
          s.takenBar !== null &&
          i - s.takenBar >= 0 &&
          i - s.takenBar <= 6 &&
          (dir === 'BUY' ? s.type === 'L' : s.type === 'H')
      );
      if (!recentSwings.length) continue;

      const reactionStart = Math.max(0, i - 6);
      let extremePrice = dir === 'BUY' ? Infinity : -Infinity;
      let extremeIdx = i;
      for (let k = reactionStart; k <= i; k++) {
        if (dir === 'BUY' && m15[k].l < extremePrice) {
          extremePrice = m15[k].l;
          extremeIdx = k;
        }
        if (dir === 'SELL' && m15[k].h > extremePrice) {
          extremePrice = m15[k].h;
          extremeIdx = k;
        }
      }
      const reactionBars = i - extremeIdx;
      if (reactionBars > 6) continue;

      const opposingDir = dir === 'BUY' ? 'bull' : 'bear';
      const deliv = fvgs.find((d) => {
        if (d.dir !== opposingDir || d.idx >= i || i - d.idx > 140) return false;
        if (d.size > atr * 8 || d.size < atr * 0.15 || d.bodyViolatedBar !== null) return false;
        for (let k = reactionStart; k <= i; k++) {
          if (m15[k].l <= d.top && m15[k].h >= d.bottom) return true;
        }
        return false;
      });
      if (!deliv) continue;

      const entry = c.c;
      const sl = dir === 'BUY' ? extremePrice - atr * 0.1 : extremePrice + atr * 0.1;
      const risk = dir === 'BUY' ? entry - sl : sl - entry;
      if (risk <= atr * 0.15 || risk > atr * 8) continue;

      const liq = findLiquidityTarget(dir, entry, risk, atr, swings, i);
      if (!liq || liq.r < 1.5) continue;

      const bestSw = recentSwings[recentSwings.length - 1];
      const sweepDepthAtr =
        dir === 'BUY'
          ? Math.max(0, bestSw.price - extremePrice) / atr
          : Math.max(0, extremePrice - bestSw.price) / atr;

      // High-conviction Sniper tag: iFVG overlaps the delivering FVG (requireMultiPoi)
      const sniper = inv.bottom <= deliv.top && inv.top >= deliv.bottom;

      const sim = simulateIfvgTrade(m15, i, dir, entry, sl, risk);

      setups.push({
        sym,
        dir,
        f: fSign,
        invT: c.t,
        invFvgT: inv.t,
        invFvg: [inv.bottom, inv.top],
        delivFvgT: deliv.t,
        delivFvg: [deliv.bottom, deliv.top],
        delivSizeAtr: deliv.size / atr,
        sniper,
        sweepLevel: bestSw.price,
        sweepT: bestSw.takenBar !== null ? m15[bestSw.takenBar].t : c.t,
        sweepPrice: extremePrice,
        sweepDepthAtr,
        liqTarget: liq.price,
        liqR: liq.r,
        liqType: liq.type,
        pdPct,
        bodyRatio,
        chopCount: inv.chopCount,
        reactionBars,
        riskAtr: risk / atr,
        prevD1RangeAtr,
        iwrzD1Aligned: getIwrzD1Aligned(c.t + IFVG_BAR_SEC, fSign),
        atr,
        et: c.t + IFVG_BAR_SEC,
        exitT: sim.exitT,
        entry,
        sl,
        activeSl: sim.activeSl,
        tp1: dir === 'BUY' ? entry + risk * 1.0 : entry - risk * 1.0,
        tp2: dir === 'BUY' ? entry + risk * 2.0 : entry - risk * 2.0,
        tp3: dir === 'BUY' ? entry + risk * 3.0 : entry - risk * 3.0,
        tp: sim.tp,
        st: [1, 1, 1, 1],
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

      lastTradeIdx = i;
      break;
    }
  }

  // Informational forming (NEAR) check on the currently open M15 bar awaiting close
  const liveIdx = lastClosedIdx + 1;
  if (liveIdx < m15.length && liveIdx >= 55) {
    const liveBar = m15[liveIdx];
    const atr = atrArr[lastClosedIdx] || 1e-9;
    let hi50 = -Infinity;
    let lo50 = Infinity;
    for (let k = Math.max(0, liveIdx - 49); k <= liveIdx; k++) {
      if (m15[k].h > hi50) hi50 = m15[k].h;
      if (m15[k].l < lo50) lo50 = m15[k].l;
    }
    const pdPct = hi50 > lo50 ? ((liveBar.c - lo50) / (hi50 - lo50)) * 100 : 50;
    let liveD1Ptr = d1Ptr;
    while (
      liveD1Ptr + 1 < d1Series.length &&
      d1Series[liveD1Ptr + 1].t + 86400 <= liveBar.t + IFVG_BAR_SEC
    ) {
      liveD1Ptr++;
    }
    const prevD1 = d1Series[liveD1Ptr];
    const prevD1Atr = d1AtrArr[liveD1Ptr] || 1;
    const prevD1RangeAtr = prevD1 && prevD1Atr > 0 ? (prevD1.h - prevD1.l) / prevD1Atr : 1;

    const reactionStart = Math.max(0, liveIdx - 6);
    for (const inv of fvgs) {
      if (inv.invertedBar !== null || !inv.singular || inv.chopCount > 1) continue;
      if (liveIdx - inv.idx > 140) continue;
      const dir: TradeDirection = inv.dir === 'bear' ? 'BUY' : 'SELL';
      if (dir === 'BUY' && pdPct >= 50) continue;
      if (dir === 'SELL' && pdPct < 50) continue;

      const testingOrBreaking =
        dir === 'BUY'
          ? liveBar.h >= inv.bottom && liveBar.c >= inv.bottom
          : liveBar.l <= inv.top && liveBar.c <= inv.top;
      if (!testingOrBreaking) continue;

      const recentSwings = swings.filter(
        (s) =>
          s.takenBar !== null &&
          liveIdx - s.takenBar >= 0 &&
          liveIdx - s.takenBar <= 6 &&
          (dir === 'BUY' ? s.type === 'L' : s.type === 'H')
      );
      if (!recentSwings.length) continue;

      const opposingDir = dir === 'BUY' ? 'bull' : 'bear';
      const deliv = fvgs.find((d) => {
        if (d.dir !== opposingDir || d.idx >= liveIdx || liveIdx - d.idx > 140) return false;
        if (d.size > atr * 8 || d.size < atr * 0.15 || d.bodyViolatedBar !== null) return false;
        for (let k = reactionStart; k <= liveIdx; k++) {
          if (m15[k].l <= d.top && m15[k].h >= d.bottom) return true;
        }
        return false;
      });
      if (!deliv) continue;

      let extremePrice = dir === 'BUY' ? Infinity : -Infinity;
      for (let k = reactionStart; k <= liveIdx; k++) {
        if (dir === 'BUY' && m15[k].l < extremePrice) extremePrice = m15[k].l;
        if (dir === 'SELL' && m15[k].h > extremePrice) extremePrice = m15[k].h;
      }

      const estEntry = dir === 'BUY' ? Math.max(liveBar.c, inv.top) : Math.min(liveBar.c, inv.bottom);
      const sl = dir === 'BUY' ? extremePrice - atr * 0.1 : extremePrice + atr * 0.1;
      const risk = dir === 'BUY' ? estEntry - sl : sl - estEntry;
      if (risk <= atr * 0.15 || risk > atr * 8) continue;

      const liq = findLiquidityTarget(dir, estEntry, risk, atr, swings, liveIdx);
      if (!liq || liq.r < 1.5) continue;

      const bestSw = recentSwings[recentSwings.length - 1];
      const sniper = inv.bottom <= deliv.top && inv.top >= deliv.bottom;
      const liveRange = Math.max(liveBar.h - liveBar.l, 1e-12);
      const liveBody = Math.abs(liveBar.c - liveBar.o) / liveRange;
      const isBreakingNow = dir === 'BUY' ? liveBar.c > inv.top : liveBar.c < inv.bottom;

      setups.push({
        sym,
        dir,
        f: dir === 'BUY' ? 1 : -1,
        invT: liveBar.t,
        invFvgT: inv.t,
        invFvg: [inv.bottom, inv.top],
        delivFvgT: deliv.t,
        delivFvg: [deliv.bottom, deliv.top],
        delivSizeAtr: deliv.size / atr,
        sniper,
        sweepLevel: bestSw.price,
        sweepT: bestSw.takenBar !== null ? m15[bestSw.takenBar].t : liveBar.t,
        sweepPrice: extremePrice,
        sweepDepthAtr:
          dir === 'BUY'
            ? Math.max(0, bestSw.price - extremePrice) / atr
            : Math.max(0, extremePrice - bestSw.price) / atr,
        liqTarget: liq.price,
        liqR: liq.r,
        liqType: liq.type,
        pdPct,
        bodyRatio: liveBody,
        chopCount: inv.chopCount,
        reactionBars: 0,
        riskAtr: risk / atr,
        prevD1RangeAtr,
        iwrzD1Aligned: getIwrzD1Aligned(liveBar.t + IFVG_BAR_SEC, dir === 'BUY' ? 1 : -1),
        atr,
        entry: estEntry,
        sl,
        activeSl: sl,
        tp1: dir === 'BUY' ? estEntry + risk * 1.0 : estEntry - risk * 1.0,
        tp2: dir === 'BUY' ? estEntry + risk * 2.0 : estEntry - risk * 2.0,
        tp3: dir === 'BUY' ? estEntry + risk * 3.0 : estEntry - risk * 3.0,
        tp: 0,
        st: [1, 1, isBreakingNow ? 1 : 0, 1],
        status: isBreakingNow ? 'NEAR' : 'WAIT',
        note: isBreakingNow
          ? 'Breaking iFVG — wait for M15 close to confirm'
          : 'Swept + tapped delivery FVG — watching M15 inversion',
      });
      break;
    }
  }

  setups.sort((a, b) => b.invT - a.invT);
  return setups;
}

export function getIfvgActiveSetups(
  state: SymbolState,
  _nowSec: number,
  settings: IfvgModelSettings
): IfvgSetup[] {
  if (!settings.enabled || !state.ifvgSet) return [];
  return state.ifvgSet.filter(
    (s) =>
      (s.status === 'ENTERED' || s.status === 'NEAR' || s.status === 'WAIT') &&
      passesIfvgSettings(s, settings)
  );
}

export function getIfvgTrades(
  state: SymbolState,
  cutoffSec: number,
  settings: IfvgModelSettings
): IfvgSetup[] {
  if (!settings.enabled || !state.ifvgSet) return [];
  return state.ifvgSet.filter(
    (s) =>
      (s.status === 'ENTERED' || s.status === 'WIN' || s.status === 'LOSS') &&
      (s.et ?? s.invT) >= cutoffSec &&
      passesIfvgSettings(s, settings)
  );
}

export function getIfvgLegStats(trades: IfvgSetup[]): WinRateStats {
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

export interface IfvgPerformanceStats {
  closedTrades: number;
  openTrades: number;
  wins: number;
  losses: number;
  tradeWr: number | null;
  totalR: number; // normalized 1R risk/trade
  totalLegR: number; // 3-leg sum (matching Trade Logs)
  profitFactor: number | null;
  maxDd: number;
  sniperTrades: number;
  sniperWr: number | null;
}

export function getIfvgStats(trades: IfvgSetup[]): IfvgPerformanceStats {
  const closed = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS')
    .sort((a, b) => (a.et ?? a.invT) - (b.et ?? b.invT));
  const openTrades = trades.filter((t) => t.status === 'ENTERED').length;

  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let totalR = 0;
  let totalLegR = 0;
  let peak = 0;
  let maxDd = 0;
  let sniperClosed = 0;
  let sniperWins = 0;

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
      if (t.sniper) sniperWins++;
    } else {
      losses++;
    }
    if (t.sniper) sniperClosed++;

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
    sniperTrades: sniperClosed,
    sniperWr: sniperClosed > 0 ? Math.round((100 * sniperWins) / sniperClosed) : null,
  };
}

export function getIfvgLiveRrr(
  setup: IfvgSetup,
  livePx: number | null
): { liveR: number; floatingLegR: number } | null {
  if (
    setup.status !== 'ENTERED' ||
    livePx == null ||
    !Number.isFinite(livePx) ||
    setup.entry == null ||
    setup.sl == null
  ) {
    return null;
  }
  const risk = Math.abs(setup.entry - setup.sl);
  if (!Number.isFinite(risk) || risk <= 0) return null;
  const raw = setup.dir === 'BUY' ? (livePx - setup.entry) / risk : (setup.entry - livePx) / risk;
  const openLegs = setup.openLegs ?? 3;
  return { liveR: raw, floatingLegR: raw * openLegs };
}

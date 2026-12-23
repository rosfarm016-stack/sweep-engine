import type { Candle } from '../types/scanner';

export type ObtTimeframe = 'm5' | 'm15' | 'h1' | 'h4' | 'd1';
export type FvgTimeframe = 'h1' | 'h4' | 'd1';
export type PdZone = 'PREMIUM' | 'DISCOUNT';
export type FvgTestStatus = 'LIVE_INSIDE' | 'WICK_TEST' | 'RETEST' | 'BREACHING';

export const FVG_TIMEFRAMES: FvgTimeframe[] = ['h1', 'h4', 'd1'];
export const DEALING_RANGE_LOOKBACK = 50;

export interface DealingRange {
  high: number;
  low: number;
  eq: number;
  span: number;
  startT: number;
  endT: number;
  barsUsed: number;
}

export interface ObtOptions {
  pivLen: number;
  bodyOnly: boolean;
  tgtR: number;
  maxAge: number;
  maxZones: number;
}

export const DEFAULT_OBT_OPTIONS: ObtOptions = {
  pivLen: 5,
  bodyOnly: false,
  tgtR: 1.5,
  maxAge: 300,
  maxZones: 12,
};

/** Default recency window (in confirmed bars per timeframe) for "Recently Broken FVGs". */
export const RECENT_BROKEN_FVG_BARS = 30;

export interface ObtBreakEvent {
  dir: 1 | -1;
  price: number;
  fromBar: number;
  fromT: number;
  breakBar: number;
  breakT: number;
  choch: boolean;
}

export interface ObtZone {
  id: string;
  dir: 1 | -1;
  top: number;
  bot: number;
  nearP: number;
  farP: number;
  targetP: number;
  height: number;
  obBar: number;
  obT: number;
  bornBar: number;
  bornT: number;
  /** 0 = waiting, 1 = touched, 2 = held, 3 = failed */
  state: 0 | 1 | 2 | 3;
  /** Realistic wick-SL outcome on same zone */
  wickState: 0 | 1 | 2 | 3;
  touchBar: number;
  touchT: number | null;
  ageBars: number;
  choch: boolean;
}

export interface ObtBrokenFvg {
  id: string;
  dir: 1 | -1;
  top: number;
  bot: number;
  nearP: number;
  farP: number;
  height: number;
  midBar: number;
  midT: number;
  bornBar: number;
  bornT: number;
  brokenBar: number;
  brokenT: number;
  brokenPrice: number;
  barsSinceBreak: number;
  ageBars: number;
  /** true = price tapped inside the FVG before closing through its far edge */
  wasTouched: boolean;
  /** Premium/Discount position of FVG midpoint inside the dealing range at break time */
  pdZone: PdZone | null;
  rangePct: number | null;
  eq: number | null;
  rangeHigh: number | null;
  rangeLow: number | null;
  /** Classic SMC alignment: Bull FVG in Discount or Bear FVG in Premium */
  aligned: boolean;
}

export interface ObtTestingFvg {
  id: string;
  dir: 1 | -1;
  top: number;
  bot: number;
  nearP: number;
  farP: number;
  height: number;
  midBar: number;
  midT: number;
  bornBar: number;
  bornT: number;
  ageBars: number;
  touchCount: number;
  lastTouchT: number;
  testStatus: FvgTestStatus;
  /** Live price used when evaluating intrabar testing (falls back to last close) */
  testPrice: number;
  pdZone: PdZone;
  rangePct: number;
  eq: number;
  rangeHigh: number;
  rangeLow: number;
  /** Classic SMC alignment: Bull FVG in Discount or Bear FVG in Premium */
  aligned: boolean;
}

export interface ObtStats {
  held: number;
  failed: number;
  decided: number;
  hitRate: number | null;
  expR: number | null;
}

export interface ObtSymbolResult {
  timeframe: ObtTimeframe;
  lastBreak: -1 | 0 | 1;
  lastBreakType: 'BOS' | 'CHoCH' | null;
  lastBreakT: number | null;
  zones: ObtZone[];
  activeZones: ObtZone[];
  breaks: ObtBreakEvent[];
  statsCloseSl: ObtStats;
  statsWickSl: ObtStats;
  lastBarT: number | null;
}

function finalizeStats(held: number, failed: number, tgtR: number): ObtStats {
  const decided = held + failed;
  if (decided === 0) {
    return { held: 0, failed: 0, decided: 0, hitRate: null, expR: null };
  }
  const rate = held / decided;
  return {
    held,
    failed,
    decided,
    hitRate: rate * 100,
    expR: rate * tgtR - (1 - rate),
  };
}

/**
 * Confirmed-bar-only TypeScript port of the Order Block Tracker (OBT) indicator.
 * Tracks both the script's close-based stop stats and realistic wick-based stop stats
 * side by side so traders can compare theoretical vs executable expectancy.
 */
export function computeObt(
  candles: Candle[],
  timeframe: ObtTimeframe,
  opts: Partial<ObtOptions> = {}
): ObtSymbolResult {
  const pivLen = opts.pivLen ?? DEFAULT_OBT_OPTIONS.pivLen;
  const bodyOnly = opts.bodyOnly ?? DEFAULT_OBT_OPTIONS.bodyOnly;
  const tgtR = opts.tgtR ?? DEFAULT_OBT_OPTIONS.tgtR;
  const maxAge = opts.maxAge ?? DEFAULT_OBT_OPTIONS.maxAge;
  const maxZones = opts.maxZones ?? DEFAULT_OBT_OPTIONS.maxZones;

  // Exclude the currently forming last bar so structure breaks & stats never repaint intrabar.
  const confirmedLen = Math.max(0, candles.length - 1);
  if (confirmedLen < pivLen * 2 + 2) {
    return {
      timeframe,
      lastBreak: 0,
      lastBreakType: null,
      lastBreakT: null,
      zones: [],
      activeZones: [],
      breaks: [],
      statsCloseSl: finalizeStats(0, 0, tgtR),
      statsWickSl: finalizeStats(0, 0, tgtR),
      lastBarT: candles.length > 0 ? candles[candles.length - 1].t : null,
    };
  }

  const highs: Array<{ price: number; bar: number }> = [];
  const lows: Array<{ price: number; bar: number }> = [];
  const zones: ObtZone[] = [];
  const breaks: ObtBreakEvent[] = [];

  let lastBreak: -1 | 0 | 1 = 0;
  let lastBreakType: 'BOS' | 'CHoCH' | null = null;
  let lastBreakT: number | null = null;

  let closeHeld = 0;
  let closeFail = 0;
  let wickHeld = 0;
  let wickFail = 0;

  const isPivotHigh = (center: number): boolean => {
    if (center - pivLen < 0 || center + pivLen >= confirmedLen) return false;
    const p = candles[center].h;
    for (let k = center - pivLen; k <= center + pivLen; k++) {
      if (k === center) continue;
      if (candles[k].h >= p) return false;
    }
    return true;
  };

  const isPivotLow = (center: number): boolean => {
    if (center - pivLen < 0 || center + pivLen >= confirmedLen) return false;
    const p = candles[center].l;
    for (let k = center - pivLen; k <= center + pivLen; k++) {
      if (k === center) continue;
      if (candles[k].l <= p) return false;
    }
    return true;
  };

  const makeOB = (dir: 1 | -1, swingBar: number, i: number, choch: boolean): ObtZone | null => {
    const len = Math.min(i - swingBar, 400);
    let ext = dir > 0 ? candles[i].l : candles[i].h;
    let extOff = 0;
    for (let o = 0; o <= len; o++) {
      const idx = i - o;
      const v = dir > 0 ? candles[idx].l : candles[idx].h;
      if ((dir > 0 && v <= ext) || (dir < 0 && v >= ext)) {
        ext = v;
        extOff = o;
      }
    }
    let obOff = extOff;
    for (let o = extOff; o <= len; o++) {
      const c = candles[i - o];
      if ((dir > 0 && c.c < c.o) || (dir < 0 && c.c > c.o)) {
        obOff = o;
        break;
      }
    }
    const obIdx = i - obOff;
    const obBar = candles[obIdx];
    const top = bodyOnly ? Math.max(obBar.o, obBar.c) : obBar.h;
    const bot = bodyOnly ? Math.min(obBar.o, obBar.c) : obBar.l;
    if (top <= bot) return null;

    const height = top - bot;
    const nearP = dir > 0 ? top : bot;
    const farP = dir > 0 ? bot : top;
    const targetP = dir > 0 ? nearP + tgtR * height : nearP - tgtR * height;

    return {
      id: `${timeframe}:${dir}:${obBar.t}:${candles[i].t}`,
      dir,
      top,
      bot,
      nearP,
      farP,
      targetP,
      height,
      obBar: obIdx,
      obT: obBar.t,
      bornBar: i,
      bornT: candles[i].t,
      state: 0,
      wickState: 0,
      touchBar: -1,
      touchT: null,
      ageBars: 0,
      choch,
    };
  };

  for (let i = 0; i < confirmedLen; i++) {
    const bar = candles[i];

    // 1) Update existing zones before checking new structure breaks
    for (let idx = zones.length - 1; idx >= 0; idx--) {
      const z = zones[idx];
      z.ageBars = i - z.bornBar;

      const d = z.dir;
      const closedThrough = d * (bar.c - z.farP) < 0;
      const wickThrough = d > 0 ? bar.l <= z.farP : bar.h >= z.farP;
      const touchedNow = d > 0 ? bar.l <= z.nearP : bar.h >= z.nearP;
      const hitTarget = d > 0 ? bar.h >= z.targetP : bar.l <= z.targetP;

      let removeForPine = false;

      if (z.state === 0) {
        if (closedThrough) {
          removeForPine = true;
        } else if (touchedNow) {
          z.state = 1;
          z.wickState = 1;
          z.touchBar = i;
          z.touchT = bar.t;
        } else if (z.ageBars >= maxAge) {
          removeForPine = true;
        }
      } else {
        if (z.state === 1 && i > z.touchBar) {
          if (closedThrough) {
            z.state = 3;
            closeFail += 1;
          } else if (hitTarget) {
            z.state = 2;
            closeHeld += 1;
          }
        }
        if (z.wickState === 1 && i > z.touchBar) {
          if (wickThrough) {
            z.wickState = 3;
            wickFail += 1;
          } else if (hitTarget) {
            z.wickState = 2;
            wickHeld += 1;
          }
        }
      }

      if (removeForPine) {
        zones.splice(idx, 1);
      }
    }

    // 2) Confirmed pivot swings from i - pivLen
    const pIdx = i - pivLen;
    if (pIdx >= pivLen) {
      if (isPivotHigh(pIdx)) {
        highs.push({ price: candles[pIdx].h, bar: pIdx });
        if (highs.length > 10) highs.shift();
      }
      if (isPivotLow(pIdx)) {
        lows.push({ price: candles[pIdx].l, bar: pIdx });
        if (lows.length > 10) lows.shift();
      }
    }

    // 3) Structure breaks by close
    let bu = -1;
    for (let j = 0; j < highs.length; j++) {
      if (bar.c > highs[j].price) bu = j;
    }
    if (bu >= 0) {
      const s = highs[bu];
      const choch = lastBreak === -1;
      breaks.push({
        dir: 1,
        price: s.price,
        fromBar: s.bar,
        fromT: candles[s.bar].t,
        breakBar: i,
        breakT: bar.t,
        choch,
      });
      if (breaks.length > 24) breaks.shift();
      const nz = makeOB(1, s.bar, i, choch);
      if (nz) zones.push(nz);
      lastBreak = 1;
      lastBreakType = choch ? 'CHoCH' : 'BOS';
      lastBreakT = bar.t;
      for (let k = highs.length - 1; k >= 0; k--) {
        if (bar.c > highs[k].price) highs.splice(k, 1);
      }
    }

    let bd = -1;
    for (let j = 0; j < lows.length; j++) {
      if (bar.c < lows[j].price) bd = j;
    }
    if (bd >= 0) {
      const s = lows[bd];
      const choch = lastBreak === 1;
      breaks.push({
        dir: -1,
        price: s.price,
        fromBar: s.bar,
        fromT: candles[s.bar].t,
        breakBar: i,
        breakT: bar.t,
        choch,
      });
      if (breaks.length > 24) breaks.shift();
      const nz = makeOB(-1, s.bar, i, choch);
      if (nz) zones.push(nz);
      lastBreak = -1;
      lastBreakType = choch ? 'CHoCH' : 'BOS';
      lastBreakT = bar.t;
      for (let k = lows.length - 1; k >= 0; k--) {
        if (bar.c < lows[k].price) lows.splice(k, 1);
      }
    }

    // 4) Keep chart tidy
    while (zones.length > maxZones) {
      zones.shift();
    }
  }

  return {
    timeframe,
    lastBreak,
    lastBreakType,
    lastBreakT,
    zones,
    activeZones: zones.filter((z) => z.state <= 1),
    breaks,
    statsCloseSl: finalizeStats(closeHeld, closeFail, tgtR),
    statsWickSl: finalizeStats(wickHeld, wickFail, tgtR),
    lastBarT: candles[confirmedLen - 1]?.t ?? null,
  };
}

/**
 * Computes the trailing confirmed dealing range [low, high] and equilibrium (50%)
 * ending before `endIdxExclusive` (defaults to excluding the currently forming bar).
 */
export function computeDealingRange(
  candles: Candle[],
  lookback = DEALING_RANGE_LOOKBACK,
  endIdxExclusive?: number
): DealingRange | null {
  const end =
    endIdxExclusive != null
      ? Math.min(candles.length, Math.max(0, endIdxExclusive))
      : Math.max(0, candles.length - 1);
  if (end < 10) return null;
  const start = Math.max(0, end - lookback);
  let high = -Infinity;
  let low = Infinity;
  for (let i = start; i < end; i++) {
    const c = candles[i];
    if (c.h > high) high = c.h;
    if (c.l < low) low = c.l;
  }
  if (!Number.isFinite(high) || !Number.isFinite(low) || high <= low) return null;
  return {
    high,
    low,
    eq: (high + low) / 2,
    span: high - low,
    startT: candles[start].t,
    endT: candles[end - 1].t,
    barsUsed: end - start,
  };
}

/** Classifies a price level inside a dealing range as PREMIUM (>=50%) or DISCOUNT (<50%). */
export function classifyPdZone(
  price: number,
  range: DealingRange
): { pdZone: PdZone; rangePct: number } {
  const rawPct = ((price - range.low) / range.span) * 100;
  const rangePct = Math.max(0, Math.min(100, rawPct));
  return {
    pdZone: price >= range.eq ? 'PREMIUM' : 'DISCOUNT',
    rangePct,
  };
}

/**
 * Confirmed-bar-only 3-candle Fair Value Gap (FVG) invalidation detector.
 * Matches the app's FVG convention: bullish FVG (c[j+1].l > c[j-1].h) breaks on a
 * confirmed close below c[j-1].h; bearish FVG (c[j+1].h < c[j-1].l) breaks on a
 * confirmed close above c[j-1].l. Enriches each broken FVG with its zero-lookahead
 * Premium/Discount position inside the trailing dealing range at break time.
 */
export function computeBrokenFvgs(
  candles: Candle[],
  timeframe: ObtTimeframe,
  maxCount = 24,
  lookback = DEALING_RANGE_LOOKBACK
): ObtBrokenFvg[] {
  const confirmedLen = Math.max(0, candles.length - 1);
  if (confirmedLen < 4) return [];

  const lastConfirmedIdx = confirmedLen - 1;
  const broken: ObtBrokenFvg[] = [];

  for (let j = 1; j < confirmedLen - 2; j++) {
    const prev = candles[j - 1];
    const mid = candles[j];
    const next = candles[j + 1];

    let dir: 1 | -1 | 0 = 0;
    let bot = 0;
    let top = 0;
    if (next.l > prev.h) {
      dir = 1;
      bot = prev.h;
      top = next.l;
    } else if (next.h < prev.l) {
      dir = -1;
      bot = next.h;
      top = prev.l;
    }
    if (dir === 0 || top <= bot) continue;

    let wasTouched = false;
    for (let k = j + 2; k < confirmedLen; k++) {
      const bar = candles[k];
      const closedThrough = dir === 1 ? bar.c < bot : bar.c > top;
      if (closedThrough) {
        const range = computeDealingRange(candles, lookback, k + 1);
        const fvgMid = (bot + top) / 2;
        const pd = range ? classifyPdZone(fvgMid, range) : null;
        const aligned =
          pd != null
            ? (dir === 1 && pd.pdZone === 'DISCOUNT') ||
              (dir === -1 && pd.pdZone === 'PREMIUM')
            : false;

        broken.push({
          id: `${timeframe}:fvg:${dir}:${next.t}`,
          dir,
          top,
          bot,
          nearP: dir === 1 ? top : bot,
          farP: dir === 1 ? bot : top,
          height: top - bot,
          midBar: j,
          midT: mid.t,
          bornBar: j + 1,
          bornT: next.t,
          brokenBar: k,
          brokenT: bar.t,
          brokenPrice: bar.c,
          barsSinceBreak: Math.max(0, lastConfirmedIdx - k),
          ageBars: k - (j + 1),
          wasTouched,
          pdZone: pd?.pdZone ?? null,
          rangePct: pd?.rangePct ?? null,
          eq: range?.eq ?? null,
          rangeHigh: range?.high ?? null,
          rangeLow: range?.low ?? null,
          aligned,
        });
        break;
      }
      if (dir === 1 ? bar.l <= top : bar.h >= bot) {
        wasTouched = true;
      }
    }
  }

  broken.sort((a, b) => {
    if (b.brokenT !== a.brokenT) return b.brokenT - a.brokenT;
    return b.bornT - a.bornT;
  });

  return broken.slice(0, maxCount);
}

/**
 * Finds unbroken confirmed 3-candle FVGs currently being tested in Premium or Discount zones.
 * A gap qualifies as "currently being tested" if:
 *  - live price is currently inside [bot, top] (LIVE_INSIDE),
 *  - live price pushed past the far edge intrabar without a confirmed close (BREACHING),
 *  - the forming candle wicked into [bot, top] (WICK_TEST), or
 *  - the most recent confirmed bar tapped into [bot, top] and held (RETEST).
 */
export function computeTestingFvgs(
  candles: Candle[],
  timeframe: FvgTimeframe,
  livePx?: number | null,
  lookback = DEALING_RANGE_LOOKBACK,
  maxAgeBars = 150
): ObtTestingFvg[] {
  const confirmedLen = Math.max(0, candles.length - 1);
  if (confirmedLen < 12) return [];

  const range = computeDealingRange(candles, lookback, confirmedLen);
  if (!range) return [];

  const currentBar = candles[candles.length - 1];
  const lastConfirmedIdx = confirmedLen - 1;
  const px =
    livePx != null && Number.isFinite(livePx) ? livePx : currentBar.c;

  const testing: ObtTestingFvg[] = [];
  const startJ = Math.max(1, confirmedLen - maxAgeBars - 2);

  for (let j = startJ; j < confirmedLen - 2; j++) {
    const prev = candles[j - 1];
    const mid = candles[j];
    const next = candles[j + 1];

    let dir: 1 | -1 | 0 = 0;
    let bot = 0;
    let top = 0;
    if (next.l > prev.h) {
      dir = 1;
      bot = prev.h;
      top = next.l;
    } else if (next.h < prev.l) {
      dir = -1;
      bot = next.h;
      top = prev.l;
    }
    if (dir === 0 || top <= bot) continue;

    let broken = false;
    let touchCount = 0;
    let lastTouchIdx = -1;
    let lastTouchT = next.t;

    for (let k = j + 2; k < confirmedLen; k++) {
      const bar = candles[k];
      const closedThrough = dir === 1 ? bar.c < bot : bar.c > top;
      if (closedThrough) {
        broken = true;
        break;
      }
      const touched = dir === 1 ? bar.l <= top : bar.h >= bot;
      if (touched) {
        touchCount += 1;
        lastTouchIdx = k;
        lastTouchT = bar.t;
      }
    }
    if (broken) continue;

    const liveInside = px >= bot && px <= top;
    const breaching = dir === 1 ? px < bot : px > top;
    // Allow forming bar OR current live price to count as active wick test
    const formingWickTouch =
      (dir === 1 ? currentBar.l <= top : currentBar.h >= bot) &&
      (currentBar.h >= bot && currentBar.l <= top);
    const liveWickSinceLastClose =
      dir === 1 ? Math.min(currentBar.l, px) <= top : Math.max(currentBar.h, px) >= bot;
    const recentConfirmedTouch = lastTouchIdx === lastConfirmedIdx;

    let testStatus: FvgTestStatus | null = null;
    if (breaching) {
      // Only include intrabar breaches if the FVG was actually reached on this forming bar
      // (or price is within 1× FVG height beyond far edge) so ancient gaps far away aren't noisy.
      const overshoot = dir === 1 ? bot - px : px - top;
      const height = top - bot;
      if (formingWickTouch || recentConfirmedTouch || overshoot <= Math.max(height * 1.5, range.span * 0.08)) {
        testStatus = 'BREACHING';
      }
    } else if (liveInside) {
      testStatus = 'LIVE_INSIDE';
    } else if (formingWickTouch || (liveWickSinceLastClose && !recentConfirmedTouch && (dir === 1 ? px >= bot : px <= top))) {
      testStatus = 'WICK_TEST';
    } else if (recentConfirmedTouch) {
      testStatus = 'RETEST';
    }

    if (!testStatus) continue;

    const fvgMid = (bot + top) / 2;
    const { pdZone, rangePct } = classifyPdZone(fvgMid, range);
    const aligned =
      (dir === 1 && pdZone === 'DISCOUNT') ||
      (dir === -1 && pdZone === 'PREMIUM');

    const finalTouchT =
      testStatus === 'LIVE_INSIDE' || testStatus === 'WICK_TEST' || testStatus === 'BREACHING'
        ? currentBar.t
        : lastTouchT;

    testing.push({
      id: `${timeframe}:fvg:${dir}:${next.t}`,
      dir,
      top,
      bot,
      nearP: dir === 1 ? top : bot,
      farP: dir === 1 ? bot : top,
      height: top - bot,
      midBar: j,
      midT: mid.t,
      bornBar: j + 1,
      bornT: next.t,
      ageBars: lastConfirmedIdx - (j + 1),
      touchCount:
        touchCount + (testStatus === 'RETEST' ? 0 : 1),
      lastTouchT: finalTouchT,
      testStatus,
      testPrice: px,
      pdZone,
      rangePct,
      eq: range.eq,
      rangeHigh: range.high,
      rangeLow: range.low,
      aligned,
    });
  }

  const statusRank: Record<FvgTestStatus, number> = {
    LIVE_INSIDE: 4,
    BREACHING: 3,
    WICK_TEST: 2,
    RETEST: 1,
  };

  testing.sort((a, b) => {
    if (statusRank[b.testStatus] !== statusRank[a.testStatus]) {
      return statusRank[b.testStatus] - statusRank[a.testStatus];
    }
    if (a.aligned !== b.aligned) return a.aligned ? -1 : 1;
    return b.bornT - a.bornT;
  });

  return testing;
}

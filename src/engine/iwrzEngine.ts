import type {
  Candle,
  CrtIwrzContext,
  CrtSetup,
  IwrzMtfHud,
  IwrzTfSummary,
  IwrzTrend,
  IwrzZone,
  M5PostSweepLeg,
  M5PostSweepStructure,
} from '../types/scanner';

/**
 * TypeScript port of "Impulse Waves & Reversal Zones [MQLSoftware]" (Pine Script v6).
 * Preserves the exact Adaptive Impulse Engine:
 *  - Protected-swing CHoCH state machine (non-repainting prior-bar HTF bias)
 *  - Impulse Quality Score = 0.5 * Efficiency Ratio + 0.5 * Displacement Percentile
 *  - Golden / Reversal Zone = 0.382–0.618 retracement of qualified impulse leg
 *  - ADX(14) trend conviction normalized from [10..50] -> [0..100]
 */
export const IWRZ_MAX_PIVOTS = 30;
export const IWRZ_FIB_382 = 0.382;
export const IWRZ_FIB_500 = 0.5;
export const IWRZ_FIB_618 = 0.618;
export const IWRZ_FIB_EXT_1 = 0.272; // 1.272 extension
export const IWRZ_FIB_EXT_2 = 0.618; // 1.618 extension
export const IWRZ_EPS = 1e-9;

export const IWRZ_ATR_LEN = 14;
export const IWRZ_ATR_MULT = 0.7;
export const IWRZ_PIV_LEFT = 8;
export const IWRZ_PIV_RIGHT = 3;
export const IWRZ_IMP_THRESH = 55;
export const IWRZ_ADX_LEN = 14;
export const IWRZ_ADX_FLOOR = 10.0;
export const IWRZ_ADX_CEIL = 50.0;
export const IWRZ_PLAN_STR_FLOOR = 20.0;

/** Aggregates H1 candles into higher-timeframe buckets (e.g. 14400 = H4, 86400 = D1). */
export function aggregateCandles(h1: Candle[], periodSec: number): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of h1) {
    const k = Math.floor(c.t / periodSec) * periodSec;
    const prev = map.get(k);
    if (!prev) {
      map.set(k, { t: k, o: c.o, h: c.h, l: c.l, c: c.c });
    } else {
      if (c.h > prev.h) prev.h = c.h;
      if (c.l < prev.l) prev.l = c.l;
      prev.c = c.c;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.t - b.t);
}

/** Wilder's RMA smoothing (matches Pine Script's ta.rma). */
function calcRma(values: number[], len: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (len <= 0 || values.length === 0) return out;
  let sum = 0;
  let count = 0;
  let prev = NaN;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (Number.isNaN(prev)) {
      sum += v;
      count++;
      if (count === len) {
        prev = sum / len;
        out[i] = prev;
      }
    } else {
      prev = (prev * (len - 1) + v) / len;
      out[i] = prev;
    }
  }
  return out;
}

function calcTrueRange(candles: Candle[]): number[] {
  const tr = new Array<number>(candles.length).fill(NaN);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i === 0) {
      tr[i] = c.h - c.l;
    } else {
      const pc = candles[i - 1].c;
      tr[i] = Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
    }
  }
  return tr;
}

/** Exact Pine adxVal(14) + adxStr normalization [0..100]. */
export function calcAdxSeries(
  candles: Candle[],
  len = IWRZ_ADX_LEN
): { adx: number[]; strength: number[]; atr: number[] } {
  const n = candles.length;
  const tr = calcTrueRange(candles);
  const plusDM = new Array<number>(n).fill(0);
  const minusDM = new Array<number>(n).fill(0);

  for (let i = 1; i < n; i++) {
    const up = candles[i].h - candles[i - 1].h;
    const down = -(candles[i].l - candles[i - 1].l);
    plusDM[i] = up > down && up > 0 ? up : 0;
    minusDM[i] = down > up && down > 0 ? down : 0;
  }

  const trur = calcRma(tr, len);
  const plusRma = calcRma(plusDM, len);
  const minusRma = calcRma(minusDM, len);
  const dx = new Array<number>(n).fill(NaN);

  for (let i = 0; i < n; i++) {
    const tVal = trur[i];
    if (!Number.isFinite(tVal)) continue;
    const plus = tVal === 0 ? 0 : (100 * (plusRma[i] || 0)) / tVal;
    const minus = tVal === 0 ? 0 : (100 * (minusRma[i] || 0)) / tVal;
    const sum = plus + minus;
    dx[i] = (100 * Math.abs(plus - minus)) / (sum === 0 ? 1 : sum);
  }

  const adx = calcRma(dx, len);
  const strength = adx.map((a) => adxToStrength(a));
  return { adx, strength, atr: trur };
}

export function adxToStrength(a: number): number {
  if (!Number.isFinite(a)) return 0;
  return Math.min(
    100,
    Math.max(0, ((a - IWRZ_ADX_FLOOR) / (IWRZ_ADX_CEIL - IWRZ_ADX_FLOOR)) * 100)
  );
}

/** Matches Pine ta.pivothigh / ta.pivotlow evaluated at bar i (pivot confirmed at i - pivRight). */
function getPivotHighAt(
  candles: Candle[],
  i: number,
  left = IWRZ_PIV_LEFT,
  right = IWRZ_PIV_RIGHT
): number | null {
  const cIdx = i - right;
  if (cIdx < left || i >= candles.length) return null;
  const val = candles[cIdx].h;
  for (let k = cIdx - left; k < cIdx; k++) {
    if (candles[k].h > val) return null;
  }
  for (let k = cIdx + 1; k <= i; k++) {
    if (candles[k].h >= val) return null;
  }
  return val;
}

function getPivotLowAt(
  candles: Candle[],
  i: number,
  left = IWRZ_PIV_LEFT,
  right = IWRZ_PIV_RIGHT
): number | null {
  const cIdx = i - right;
  if (cIdx < left || i >= candles.length) return null;
  const val = candles[cIdx].l;
  for (let k = cIdx - left; k < cIdx; k++) {
    if (candles[k].l < val) return null;
  }
  for (let k = cIdx + 1; k <= i; k++) {
    if (candles[k].l <= val) return null;
  }
  return val;
}

interface PivotPoint {
  price: number;
  bar: number;
  isHigh: boolean;
  cum: number;
  atr: number;
}

export interface IwrzTfConfig {
  pivLeft?: number;
  pivRight?: number;
  atrMult?: number;
  impThresh?: number;
  usePriorBarBias?: boolean;
}

/**
 * Computes full IWRZ structure, protected-swing CHoCH bias, ADX conviction, and active
 * 0.382–0.618 Golden / Reversal Zone on a candle array.
 */
export function computeIwrzTf(
  candles: Candle[],
  tf: 'H1' | 'H4' | 'D1',
  biasHint: IwrzTrend = 0,
  cfg: IwrzTfConfig = {}
): IwrzTfSummary {
  const pivLeft = cfg.pivLeft ?? IWRZ_PIV_LEFT;
  const pivRight = cfg.pivRight ?? IWRZ_PIV_RIGHT;
  const atrMult = cfg.atrMult ?? IWRZ_ATR_MULT;
  const impThresh = cfg.impThresh ?? IWRZ_IMP_THRESH;
  const usePriorBarBias = cfg.usePriorBarBias ?? true;

  if (candles.length === 0) {
    return {
      tf,
      bias: 0,
      strength: 0,
      adxRaw: 0,
      pivotCount: 0,
      activeZone: null,
      correctionPct: null,
    };
  }

  const { adx, strength, atr } = calcAdxSeries(candles, IWRZ_ADX_LEN);
  const pathCum = new Array<number>(candles.length).fill(0);
  for (let i = 1; i < candles.length; i++) {
    pathCum[i] = pathCum[i - 1] + Math.abs(candles[i].c - candles[i - 1].c);
  }

  // Raw CHoCH state machine (used for non-repainting htfState() bias)
  let rawT: IwrzTrend = 0;
  let rawLh: number | null = null;
  let rawLl: number | null = null;
  let rawPH: number | null = null;
  let rawPL: number | null = null;
  const rawTrendSeries = new Array<IwrzTrend>(candles.length).fill(0);

  // Filtered pivots for Impulse Quality Engine & Golden Zone
  const pivots: PivotPoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    const ph = getPivotHighAt(candles, i, pivLeft, pivRight);
    const pl = getPivotLowAt(candles, i, pivLeft, pivRight);
    const cBar = i - pivRight;
    const curAtr = Number.isFinite(atr[i]) && atr[i] > 0 ? atr[i] : candles[i].h - candles[i].l;

    if (ph != null) {
      if (rawT === 1) {
        if (rawLh == null || ph > rawLh) rawPL = rawLl;
      } else {
        const ref = rawT < 0 ? rawPH : rawLh;
        if (ref != null && ph > ref) {
          rawT = 1;
          rawPL = rawLl;
        }
      }
      rawLh = ph;

      const last = pivots[pivots.length - 1];
      if (!last || !last.isHigh) {
        if (!last || Math.abs(ph - last.price) >= curAtr * atrMult) {
          pivots.push({ price: ph, bar: cBar, isHigh: true, cum: pathCum[i], atr: curAtr });
        }
      } else if (ph > last.price) {
        last.price = ph;
        last.bar = cBar;
        last.cum = pathCum[i];
      }
    }

    if (pl != null) {
      if (rawT === -1) {
        if (rawLl == null || pl < rawLl) rawPH = rawLh;
      } else {
        const ref2 = rawT > 0 ? rawPL : rawLl;
        if (ref2 != null && pl < ref2) {
          rawT = -1;
          rawPH = rawLh;
        }
      }
      rawLl = pl;

      const last = pivots[pivots.length - 1];
      if (!last || last.isHigh) {
        if (!last || Math.abs(pl - last.price) >= curAtr * atrMult) {
          pivots.push({ price: pl, bar: cBar, isHigh: false, cum: pathCum[i], atr: curAtr });
        }
      } else if (pl < last.price) {
        last.price = pl;
        last.bar = cBar;
        last.cum = pathCum[i];
      }
    }

    while (pivots.length > IWRZ_MAX_PIVOTS) pivots.shift();
    rawTrendSeries[i] = rawT;
  }

  const biasIdx =
    usePriorBarBias && candles.length >= 2 ? candles.length - 2 : candles.length - 1;
  const reportedBias = rawTrendSeries[biasIdx] ?? 0;
  const reportedAdx = Number.isFinite(adx[biasIdx]) ? adx[biasIdx] : 0;
  const reportedStr = Number.isFinite(strength[biasIdx]) ? strength[biasIdx] : 0;

  let activeZone: IwrzZone | null = null;
  let correctionPct: number | null = null;

  if (pivots.length >= 3) {
    // 1) CHoCH trend on filtered pivots
    const trendAt = new Array<IwrzTrend>(pivots.length).fill(0);
    let trend: IwrzTrend = 0;
    let lh: number | null = null;
    let ll: number | null = null;
    let pH: number | null = null;
    let pL: number | null = null;

    for (let i = 0; i < pivots.length; i++) {
      const pv = pivots[i];
      if (pv.isHigh) {
        if (trend === 1) {
          if (lh == null || pv.price > lh) pL = ll;
        } else {
          const ref = trend < 0 ? pH : lh;
          if (ref != null && pv.price > ref) {
            trend = 1;
            pL = ll;
          }
        }
        lh = pv.price;
      } else {
        if (trend === -1) {
          if (ll == null || pv.price < ll) pH = lh;
        } else {
          const ref2 = trend > 0 ? pL : ll;
          if (ref2 != null && pv.price < ref2) {
            trend = -1;
            pH = lh;
          }
        }
        ll = pv.price;
      }
      trendAt[i] = trend;
    }

    // 2) Impulse Quality Score = 0.5 * Efficiency + 0.5 * Displacement Percentile
    const legN = pivots.length - 1;
    const disp = new Array<number>(legN).fill(0);
    const effs = new Array<number>(legN).fill(0);
    for (let i = 0; i < legN; i++) {
      const sz = Math.abs(pivots[i + 1].price - pivots[i].price);
      const aref = Math.max((pivots[i].atr + pivots[i + 1].atr) / 2, IWRZ_EPS);
      disp[i] = sz / aref;
      const pathLen = pivots[i + 1].cum - pivots[i].cum;
      effs[i] = pathLen > IWRZ_EPS ? Math.min(sz / pathLen, 1) : 1;
    }

    const score = new Array<number>(legN).fill(0);
    for (let i = 0; i < legN; i++) {
      let below = 0;
      for (let j = 0; j < legN; j++) {
        if (disp[j] < disp[i]) below++;
      }
      const pct = legN > 1 ? below / (legN - 1) : 0.5;
      score[i] = Math.min(100, Math.max(0, 100 * (0.5 * effs[i] + 0.5 * pct)));
    }

    // 3) Classify legs: 1 = impulse, 2 = correction, 0 = weak
    const cls = new Array<number>(legN).fill(0);
    for (let i = 0; i < legN; i++) {
      const up = pivots[i + 1].price > pivots[i].price;
      const trv = trendAt[i + 1];
      const counter = (trv === 1 && !up) || (trv === -1 && up);
      if (counter) cls[i] = 2;
      else if (score[i] >= impThresh) cls[i] = 1;
    }

    let lastImpIdx = -1;
    let lastRetIdx = -1;
    for (let i = 0; i < legN; i++) {
      if (cls[i] === 1) lastImpIdx = i;
      else if (cls[i] === 2) lastRetIdx = i;
    }

    const tradeDir: IwrzTrend = biasHint !== 0 ? biasHint : trend !== 0 ? trend : reportedBias;
    let tradeImpIdx = -1;
    for (let i = 0; i < legN; i++) {
      if (cls[i] === 1) {
        const up2 = pivots[i + 1].price > pivots[i].price;
        if (tradeDir === 0 || (tradeDir > 0 && up2) || (tradeDir < 0 && !up2)) {
          tradeImpIdx = i;
        }
      }
    }
    if (tradeImpIdx === -1) tradeImpIdx = lastImpIdx;

    if (tradeImpIdx >= 0) {
      const p1 = pivots[tradeImpIdx];
      const p2 = pivots[tradeImpIdx + 1];
      const iUp = p2.price > p1.price;
      const rng = Math.abs(p2.price - p1.price);
      const lastAtr = Number.isFinite(atr[candles.length - 1])
        ? atr[candles.length - 1]
        : p2.atr;

      const z382 = iUp ? p2.price - rng * IWRZ_FIB_382 : p2.price + rng * IWRZ_FIB_382;
      const z500 = iUp ? p2.price - rng * IWRZ_FIB_500 : p2.price + rng * IWRZ_FIB_500;
      const z618 = iUp ? p2.price - rng * IWRZ_FIB_618 : p2.price + rng * IWRZ_FIB_618;
      const zLo = Math.min(z382, z618);
      const zHi = Math.max(z382, z618);
      const tp1 = iUp ? p2.price + rng * IWRZ_FIB_EXT_1 : p2.price - rng * IWRZ_FIB_EXT_1;
      const tp2 = iUp ? p2.price + rng * IWRZ_FIB_EXT_2 : p2.price - rng * IWRZ_FIB_EXT_2;
      const sl = iUp ? p1.price - lastAtr * 0.2 : p1.price + lastAtr * 0.2;
      const risk = Math.abs(z500 - sl);
      const rr = risk > IWRZ_EPS ? Math.abs(z500 - tp1) / risk : null;

      // Latch terminal state across bars strictly after anchor pivot
      let state: 0 | 1 | 2 | 3 = 0;
      for (let b = Math.max(0, p2.bar + 1); b < candles.length; b++) {
        const bar = candles[b];
        const hitSL = iUp ? bar.l <= sl : bar.h >= sl;
        const hitTP = iUp ? bar.h >= tp1 : bar.l <= tp1;
        if (hitSL) {
          state = 3;
          break;
        }
        if (hitTP) {
          state = 2;
          break;
        }
      }
      const lastClose = candles[candles.length - 1].c;
      const inZoneNow = lastClose >= zLo && lastClose <= zHi;
      if (state === 0 && inZoneNow) state = 1;

      activeZone = {
        side: iUp ? 1 : -1,
        ip1: p1.price,
        ip2: p2.price,
        z382,
        z500,
        z618,
        zLo,
        zHi,
        tp1,
        tp2,
        sl,
        rr,
        state,
        score: Math.round(score[tradeImpIdx]),
        inZoneNow,
      };
    }

    if (lastRetIdx >= 0 && (!activeZone || activeZone.state < 2)) {
      let impJ = -1;
      for (let k = 0; k < lastRetIdx; k++) {
        if (cls[k] === 1) impJ = k;
      }
      if (impJ >= 0) {
        const impSz = Math.abs(pivots[impJ + 1].price - pivots[impJ].price);
        const retSz = Math.abs(pivots[lastRetIdx + 1].price - pivots[lastRetIdx].price);
        if (impSz > IWRZ_EPS) {
          correctionPct = Math.round((retSz / impSz) * 100);
        }
      }
    }
  }

  return {
    tf,
    bias: reportedBias,
    strength: Math.round(reportedStr),
    adxRaw: reportedAdx,
    pivotCount: pivots.length,
    activeZone,
    correctionPct,
  };
}

/**
 * Computes the complete MTF HUD summary across H1, H4, and D1.
 * HTF bias is driven strictly by Daily (D1) structure (H4 is shown for reference only).
 * When 200 real D1 candles are passed via `d1External`, D1 runs on exact Pine 8/3 pivots
 * using only completed Daily bars prior to `asOfTime` (zero lookahead bias).
 */
export function computeIwrzMtf(
  h1: Candle[],
  asOfTime?: number,
  d1External?: Candle[]
): IwrzMtfHud {
  const slicedH1 =
    asOfTime != null ? h1.filter((c) => c.t + 3600 <= asOfTime) : h1;
  const h4 = aggregateCandles(slicedH1, 14400);

  const hasExternalD1 = Boolean(d1External && d1External.length > 0);
  const cutoff = asOfTime ?? Date.now() / 1000;
  const d1 = hasExternalD1
    ? d1External!.filter((c) => c.t + 86400 <= cutoff)
    : aggregateCandles(slicedH1, 86400);

  // Completed-bar external D1 already excludes the forming day, so the last bar IS Pine's t[1].
  // When falling back to H1-aggregated D1 (which may include the forming day), keep usePriorBarBias=true.
  const usePriorForD1 = !hasExternalD1;
  const d1Cfg: IwrzTfConfig =
    d1.length < 48
      ? { pivLeft: 4, pivRight: 2, usePriorBarBias: usePriorForD1 }
      : { pivLeft: IWRZ_PIV_LEFT, pivRight: IWRZ_PIV_RIGHT, usePriorBarBias: usePriorForD1 };

  const h4Pre = computeIwrzTf(h4, 'H4', 0);
  const d1Pre = computeIwrzTf(d1, 'D1', 0, d1Cfg);

  // Daily (D1) bias ONLY determines the overall HTF bias (H4 is ignored for alignment).
  const bullVotes = d1Pre.bias > 0 ? 1 : 0;
  const bearVotes = d1Pre.bias < 0 ? 1 : 0;
  const totalVotes = 1;
  const htfBias: IwrzTrend = d1Pre.bias;

  const htfStrength = htfBias !== 0 ? d1Pre.strength : 0;
  const lowConviction = htfBias !== 0 && IWRZ_PLAN_STR_FLOOR > 0 && htfStrength < IWRZ_PLAN_STR_FLOOR;

  // Re-evaluate zones anchored to the dominant Daily bias direction
  const h1Summary = computeIwrzTf(slicedH1, 'H1', htfBias);
  const h4Summary =
    htfBias !== 0 && h4Pre.activeZone?.side !== htfBias
      ? computeIwrzTf(h4, 'H4', htfBias)
      : h4Pre;
  const d1Summary =
    htfBias !== 0 && d1Pre.activeZone?.side !== htfBias
      ? computeIwrzTf(d1, 'D1', htfBias, d1Cfg)
      : d1Pre;

  const verdict =
    htfBias > 0
      ? 'D1 ▲ BULLISH'
      : htfBias < 0
        ? 'D1 ▼ BEARISH'
        : 'D1 — FLAT';

  const plan =
    htfBias === 0
      ? 'stand aside'
      : lowConviction
        ? 'low conviction — wait'
        : htfBias > 0
          ? 'BUY pullbacks'
          : 'SELL rallies';

  const priceInGoldenZoneTfs: Array<'H1' | 'H4' | 'D1'> = [];
  if (h1Summary.activeZone && h1Summary.activeZone.state === 1) priceInGoldenZoneTfs.push('H1');
  if (h4Summary.activeZone && h4Summary.activeZone.state === 1) priceInGoldenZoneTfs.push('H4');
  if (d1Summary.activeZone && d1Summary.activeZone.state === 1) priceInGoldenZoneTfs.push('D1');

  return {
    h1: h1Summary,
    h4: h4Summary,
    d1: d1Summary,
    htfBias,
    htfStrength,
    bullVotes,
    bearVotes,
    totalVotes,
    lowConviction,
    verdict,
    plan,
    priceInGoldenZoneTfs,
  };
}

function rangesOverlap(aLo: number, aHi: number, bLo: number, bHi: number): boolean {
  return Math.max(aLo, bLo) <= Math.min(aHi, bHi);
}

/**
 * Evaluates a CRT H1 setup against the non-repainting IWRZ MTF bias & Golden Zone
 * strictly as of C2 close (zero lookahead bias).
 */
export function evaluateSetupIwrz(
  setup: CrtSetup,
  h1Full: Candle[],
  d1External?: Candle[]
): CrtIwrzContext {
  const hud = computeIwrzMtf(h1Full, setup.t2 + 3600, d1External);
  const setupSide: -1 | 1 = setup.dir === 'BUY' ? 1 : -1;
  const aligned = hud.htfBias === setupSide;

  // CRT footprint on H1: C1 range, C2 sweep level, or Entry Zone
  const points: number[] = [];
  if (setup.lv.c1l != null && Number.isFinite(setup.lv.c1l)) points.push(setup.lv.c1l);
  if (setup.lv.c1h != null && Number.isFinite(setup.lv.c1h)) points.push(setup.lv.c1h);
  if (setup.lv.sweep != null && Number.isFinite(setup.lv.sweep)) points.push(setup.lv.sweep);
  if (setup.lv.ez) {
    if (Number.isFinite(setup.lv.ez[0])) points.push(setup.lv.ez[0]);
    if (Number.isFinite(setup.lv.ez[1])) points.push(setup.lv.ez[1]);
  }
  const crtLo = points.length > 0 ? Math.min(...points) : null;
  const crtHi = points.length > 0 ? Math.max(...points) : null;

  const goldenZoneTfs: Array<'H1' | 'H4' | 'D1'> = [];
  if (crtLo != null && crtHi != null) {
    const candidates: Array<{ tf: 'H1' | 'H4' | 'D1'; summary: IwrzTfSummary }> = [
      { tf: 'H1', summary: hud.h1 },
      { tf: 'H4', summary: hud.h4 },
      { tf: 'D1', summary: hud.d1 },
    ];
    for (const c of candidates) {
      const z = c.summary.activeZone;
      if (!z || z.side !== setupSide || z.state >= 2) continue;
      if (rangesOverlap(crtLo, crtHi, z.zLo, z.zHi)) {
        goldenZoneTfs.push(c.tf);
      }
    }
  }

  return {
    h1Bias: hud.h1.bias,
    h4Bias: hud.h4.bias,
    d1Bias: hud.d1.bias,
    htfBias: hud.htfBias,
    htfStrength: hud.htfStrength,
    lowConviction: hud.lowConviction,
    aligned,
    inGoldenZone: goldenZoneTfs.length > 0,
    goldenZoneTfs,
    verdict: hud.verdict,
    plan: hud.plan,
  };
}

/**
 * Runs the IWRZ Adaptive Impulse Engine on M5 candles after the C1 sweep.
 * Uses a responsive M5 swing config (pivLeft=3, pivRight=1, atrMult=0.5, impThresh=50)
 * and warms up ATR/ADX on up to 24 prior M5 bars before slicing legs to sweepT onwards.
 */
export function computeM5PostSweepStructure(
  m5Full: Candle[],
  setup: CrtSetup,
  endTime?: number
): M5PostSweepStructure {
  const sweepT = setup.sweepT ?? setup.t2;
  const setupSide: -1 | 1 = setup.dir === 'BUY' ? 1 : -1;
  const warmupStart = setup.t1 - 24 * 300;
  const capEnd =
    endTime ??
    (setup.exitT != null
      ? setup.exitT + 4 * 300
      : setup.et != null
        ? Math.max(setup.t2 + 3600 + 7200, setup.et + 12 * 300)
        : undefined);

  const windowBars = m5Full.filter(
    (c) => c.t >= warmupStart && (capEnd == null || c.t <= capEnd)
  );
  const barsAfterSweep = windowBars.filter((c) => c.t >= sweepT).length;

  if (windowBars.length < 6 || barsAfterSweep < 2) {
    return {
      bias: 0,
      aligned: false,
      strength: 0,
      barsAfterSweep,
      pivotCount: 0,
      legs: [],
      activeZone: null,
      correctionPct: null,
      impulseScore: null,
    };
  }

  const pivLeft = 3;
  const pivRight = 1;
  const atrMult = 0.5;
  const impThresh = 50;

  const { strength, atr } = calcAdxSeries(windowBars, IWRZ_ADX_LEN);
  const pathCum = new Array<number>(windowBars.length).fill(0);
  for (let i = 1; i < windowBars.length; i++) {
    pathCum[i] = pathCum[i - 1] + Math.abs(windowBars[i].c - windowBars[i - 1].c);
  }

  const pivots: Array<PivotPoint & { t: number }> = [];
  for (let i = 0; i < windowBars.length; i++) {
    const ph = getPivotHighAt(windowBars, i, pivLeft, pivRight);
    const pl = getPivotLowAt(windowBars, i, pivLeft, pivRight);
    const cBar = i - pivRight;
    if (cBar < 0) continue;
    const cTime = windowBars[cBar].t;
    const curAtr =
      Number.isFinite(atr[i]) && atr[i] > 0
        ? atr[i]
        : windowBars[i].h - windowBars[i].l;

    if (ph != null) {
      const last = pivots[pivots.length - 1];
      if (!last || !last.isHigh) {
        if (!last || Math.abs(ph - last.price) >= curAtr * atrMult) {
          pivots.push({
            price: ph,
            bar: cBar,
            t: cTime,
            isHigh: true,
            cum: pathCum[i],
            atr: curAtr,
          });
        }
      } else if (ph > last.price) {
        last.price = ph;
        last.bar = cBar;
        last.t = cTime;
        last.cum = pathCum[i];
      }
    }

    if (pl != null) {
      const last = pivots[pivots.length - 1];
      if (!last || last.isHigh) {
        if (!last || Math.abs(pl - last.price) >= curAtr * atrMult) {
          pivots.push({
            price: pl,
            bar: cBar,
            t: cTime,
            isHigh: false,
            cum: pathCum[i],
            atr: curAtr,
          });
        }
      } else if (pl < last.price) {
        last.price = pl;
        last.bar = cBar;
        last.t = cTime;
        last.cum = pathCum[i];
      }
    }
    while (pivots.length > IWRZ_MAX_PIVOTS) pivots.shift();
  }

  // Keep only pivots from the sweep candle onwards (plus the anchor pivot right before if available)
  const firstPostIdx = pivots.findIndex((p) => p.t >= sweepT);
  const postPivots =
    firstPostIdx >= 0
      ? pivots.slice(Math.max(0, firstPostIdx))
      : [];

  const lastStr = Number.isFinite(strength[windowBars.length - 1])
    ? Math.round(strength[windowBars.length - 1])
    : 0;

  if (postPivots.length < 2) {
    // Check immediate direction relative to sweep price
    const lastBar = windowBars[windowBars.length - 1];
    const sweepRef = setup.lv.sweep;
    let quickBias: IwrzTrend = 0;
    if (sweepRef != null && Number.isFinite(sweepRef)) {
      quickBias = lastBar.c > sweepRef ? 1 : lastBar.c < sweepRef ? -1 : 0;
    }
    return {
      bias: quickBias,
      aligned: quickBias === setupSide,
      strength: lastStr,
      barsAfterSweep,
      pivotCount: postPivots.length,
      legs: [],
      activeZone: null,
      correctionPct: null,
      impulseScore: null,
    };
  }

  // 1) Protected-swing CHoCH trend across post-sweep pivots
  const trendAt = new Array<IwrzTrend>(postPivots.length).fill(0);
  let trend: IwrzTrend = 0;
  let lh: number | null = null;
  let ll: number | null = null;
  let pH: number | null = null;
  let pL: number | null = null;

  for (let i = 0; i < postPivots.length; i++) {
    const pv = postPivots[i];
    if (pv.isHigh) {
      if (trend === 1) {
        if (lh == null || pv.price > lh) pL = ll;
      } else {
        const ref = trend < 0 ? pH : lh;
        if (ref != null && pv.price > ref) {
          trend = 1;
          pL = ll;
        }
      }
      lh = pv.price;
    } else {
      if (trend === -1) {
        if (ll == null || pv.price < ll) pH = lh;
      } else {
        const ref2 = trend > 0 ? pL : ll;
        if (ref2 != null && pv.price < ref2) {
          trend = -1;
          pH = lh;
        }
      }
      ll = pv.price;
    }
    trendAt[i] = trend;
  }

  // If no formal CHoCH break yet with only 2-3 pivots, fall back to net post-sweep swing direction
  const netBias: IwrzTrend =
    trend !== 0
      ? trend
      : postPivots[postPivots.length - 1].price > postPivots[0].price
        ? 1
        : postPivots[postPivots.length - 1].price < postPivots[0].price
          ? -1
          : 0;

  // 2) Impulse Quality Score on post-sweep legs
  const legN = postPivots.length - 1;
  const disp = new Array<number>(legN).fill(0);
  const effs = new Array<number>(legN).fill(0);
  for (let i = 0; i < legN; i++) {
    const sz = Math.abs(postPivots[i + 1].price - postPivots[i].price);
    const aref = Math.max((postPivots[i].atr + postPivots[i + 1].atr) / 2, IWRZ_EPS);
    disp[i] = sz / aref;
    const pathLen = postPivots[i + 1].cum - postPivots[i].cum;
    effs[i] = pathLen > IWRZ_EPS ? Math.min(sz / pathLen, 1) : 1;
  }

  const score = new Array<number>(legN).fill(0);
  for (let i = 0; i < legN; i++) {
    let below = 0;
    for (let j = 0; j < legN; j++) {
      if (disp[j] < disp[i]) below++;
    }
    const pct = legN > 1 ? below / (legN - 1) : 0.7;
    score[i] = Math.round(Math.min(100, Math.max(0, 100 * (0.5 * effs[i] + 0.5 * pct))));
  }

  // 3) Classify post-sweep legs
  const legs: M5PostSweepLeg[] = [];
  let lastImpIdx = -1;
  let lastRetIdx = -1;
  let tradeImpIdx = -1;
  for (let i = 0; i < legN; i++) {
    const p1 = postPivots[i];
    const p2 = postPivots[i + 1];
    const up = p2.price > p1.price;
    const trv = trendAt[i + 1] !== 0 ? trendAt[i + 1] : netBias;
    const counter = (trv === 1 && !up) || (trv === -1 && up);
    const cls: 0 | 1 | 2 = counter ? 2 : score[i] >= impThresh ? 1 : 0;
    legs.push({ t1: p1.t, p1: p1.price, t2: p2.t, p2: p2.price, cls, score: score[i] });
    if (cls === 1) {
      lastImpIdx = i;
      if ((setupSide > 0 && up) || (setupSide < 0 && !up)) tradeImpIdx = i;
    } else if (cls === 2) {
      lastRetIdx = i;
    }
  }
  if (tradeImpIdx === -1) tradeImpIdx = lastImpIdx;

  // 4) Build M5 Golden / Reversal Zone anchored to the post-sweep impulse
  let activeZone: (IwrzZone & { anchorT: number }) | null = null;
  let impulseScore: number | null = null;
  if (tradeImpIdx >= 0) {
    const p1 = postPivots[tradeImpIdx];
    const p2 = postPivots[tradeImpIdx + 1];
    const iUp = p2.price > p1.price;
    const rng = Math.abs(p2.price - p1.price);
    const lastAtr = Number.isFinite(atr[windowBars.length - 1])
      ? atr[windowBars.length - 1]
      : p2.atr;

    const z382 = iUp ? p2.price - rng * IWRZ_FIB_382 : p2.price + rng * IWRZ_FIB_382;
    const z500 = iUp ? p2.price - rng * IWRZ_FIB_500 : p2.price + rng * IWRZ_FIB_500;
    const z618 = iUp ? p2.price - rng * IWRZ_FIB_618 : p2.price + rng * IWRZ_FIB_618;
    const zLo = Math.min(z382, z618);
    const zHi = Math.max(z382, z618);
    const tp1 = iUp ? p2.price + rng * IWRZ_FIB_EXT_1 : p2.price - rng * IWRZ_FIB_EXT_1;
    const tp2 = iUp ? p2.price + rng * IWRZ_FIB_EXT_2 : p2.price - rng * IWRZ_FIB_EXT_2;
    const sl = iUp ? p1.price - lastAtr * 0.2 : p1.price + lastAtr * 0.2;
    const risk = Math.abs(z500 - sl);
    const rr = risk > IWRZ_EPS ? Math.abs(z500 - tp1) / risk : null;

    let state: 0 | 1 | 2 | 3 = 0;
    for (let b = Math.max(0, p2.bar + 1); b < windowBars.length; b++) {
      const bar = windowBars[b];
      const hitSL = iUp ? bar.l <= sl : bar.h >= sl;
      const hitTP = iUp ? bar.h >= tp1 : bar.l <= tp1;
      if (hitSL) {
        state = 3;
        break;
      }
      if (hitTP) {
        state = 2;
        break;
      }
    }
    const lastClose = windowBars[windowBars.length - 1].c;
    const inZoneNow = lastClose >= zLo && lastClose <= zHi;
    if (state === 0 && inZoneNow) state = 1;

    impulseScore = score[tradeImpIdx];
    activeZone = {
      side: iUp ? 1 : -1,
      ip1: p1.price,
      ip2: p2.price,
      z382,
      z500,
      z618,
      zLo,
      zHi,
      tp1,
      tp2,
      sl,
      rr,
      state,
      score: score[tradeImpIdx],
      inZoneNow,
      anchorT: p2.t,
    };
  }

  let correctionPct: number | null = null;
  if (lastRetIdx >= 0 && (!activeZone || activeZone.state < 2)) {
    let impJ = -1;
    for (let k = 0; k < lastRetIdx; k++) {
      if (legs[k].cls === 1) impJ = k;
    }
    if (impJ >= 0) {
      const impSz = Math.abs(legs[impJ].p2 - legs[impJ].p1);
      const retSz = Math.abs(legs[lastRetIdx].p2 - legs[lastRetIdx].p1);
      if (impSz > IWRZ_EPS) {
        correctionPct = Math.round((retSz / impSz) * 100);
      }
    }
  }

  return {
    bias: netBias,
    aligned: netBias === setupSide,
    strength: lastStr,
    barsAfterSweep,
    pivotCount: postPivots.length,
    legs,
    activeZone,
    correctionPct,
    impulseScore,
  };
}

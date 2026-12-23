import type {
  Candle,
  CrtSetup,
  LegStatus,
  ModelFilters,
  SetupStatus,
  SymbolMeta,
  SymbolState,
  TradeLeg,
  WinRateStats,
} from '../types/scanner';
import { computeM5PostSweepStructure, evaluateSetupIwrz } from './iwrzEngine.ts';

export const DEFAULT_DERIV_WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

export const BODY_MIN = 0.65;      // C1 body >= 65% of range
export const C2_BODY_MAX = 0.55;   // C2 rejection body <= 55% of range
export const C2_DEPTH_MAX = 0.6;   // C2 close must not exceed 60% of C1 range
export const C2_C1_MID_MAX = 0.5;  // C2 must not go beyond C1 50% midpoint
export const RETEST_WINDOW = 7200; // 2-hour C3/C4 retest window (seconds)
export const DISP_BODY = 0.5;      // displacement candle body ratio
export const OTE: [number, number] = [0.62, 0.705]; // ICT OTE
export const NEAR = 0.25;          // "near retest" = within 25% of fib range below zone

export const ATR_PERIOD = 14;
export const SL_ATR_MULT = 2;
export const TP1_ATR_MULT = 2; // +1R
export const TP2_ATR_MULT = 3; // +1.5R (moves Leg 3 SL to Entry / BE)
export const TP3_ATR_MULT = 4; // +2R
export const C1_EXPANSION_MIN = 1.0;
/** FVG width below 25% of M5 ATR(14) is flagged as thin (easy to blow through) */
export const THIN_FVG_ATR_RATIO = 0.25;

// Saved default model filters (keep active out of the box)
export const DEFAULT_MODEL_FILTERS: ModelFilters = {
  requireOverlap: true,
  requireMultiPoi: true,
  requireC1Expansion: true,
  skipWithHtf: true,
};

export const SYMS: SymbolMeta[] = [
  { name: 'XAU/USD', code: 'frxXAUUSD', category: 'Commodities' },
  { name: 'XAG/USD', code: 'frxXAGUSD', category: 'Commodities' },
  { name: 'GBP/JPY', code: 'frxGBPJPY', category: 'Forex' },
  { name: 'BTC/USD', code: 'cryBTCUSD', category: 'Crypto' },
  { name: 'US100', code: 'OTC_NDX', category: 'Indices' },
  { name: 'V75', code: 'R_75', category: 'Synthetics' },
  { name: 'STEP', code: 'stpRNG', category: 'Synthetics' },
  { name: 'V10 (1s)', code: '1HZ10V', category: 'Synthetics' },
  { name: 'V100 (1s)', code: '1HZ100V', category: 'Synthetics' },
  { name: 'Jump 50', code: 'JD50', category: 'Synthetics' },
  { name: 'Jump 75', code: 'JD75', category: 'Synthetics' },
  { name: 'EUR/USD', code: 'frxEURUSD', category: 'Forex' },
  { name: 'GBP/USD', code: 'frxGBPUSD', category: 'Forex' },
  { name: 'USD/JPY', code: 'frxUSDJPY', category: 'Forex' },
  { name: 'AUD/USD', code: 'frxAUDUSD', category: 'Forex' },
  { name: 'NZD/USD', code: 'frxNZDUSD', category: 'Forex' },
  { name: 'USD/CAD', code: 'frxUSDCAD', category: 'Forex' },
  { name: 'USD/CHF', code: 'frxUSDCHF', category: 'Forex' },
];

export function createInitialSymbolState(): SymbolState {
  return {
    h1: [],
    m5: [],
    d1: [],
    h4: [],
    m15: [],
    px: null,
    pv: null,
    set: [],
    weeklySet: [],
    dailySet: [],
    ifvgSet: [],
    timeFactorSet: [],
    loadedH1: false,
    loadedM5: false,
    loadedD1: false,
    loadedH4: false,
    loadedM15: false,
  };
}

/** Binary search lower bound for timestamp `t` */
function lb(a: Candle[], t: number): number {
  let l = 0;
  let h = a.length;
  while (l < h) {
    const m = (l + h) >> 1;
    if (a[m].t < t) l = m + 1;
    else h = m;
  }
  return l;
}

/** Mirror prices for BUY-side evaluation in the sell frame */
function mir(a: Candle[]): Candle[] {
  return a.map((x) => ({
    t: x.t,
    o: -x.o,
    h: -x.l,
    l: -x.h,
    c: -x.c,
  }));
}

/** Aggregate H1 candles into H4 (14400s) or D1 (86400s) */
function agg(h1: Candle[], p: number): Candle[] {
  const o: Candle[] = [];
  let k: number | null = null;
  let g: Candle | null = null;
  for (const x of h1) {
    const key = Math.floor(x.t / p);
    if (key !== k || !g) {
      g = { t: key * p, o: x.o, h: x.h, l: x.l, c: x.c };
      o.push(g);
      k = key;
    } else {
      g.h = Math.max(g.h, x.h);
      g.l = Math.min(g.l, x.l);
      g.c = x.c;
    }
  }
  return o;
}

function fin(r: CrtSetup, s: SetupStatus, n: string): CrtSetup {
  r.status = s;
  r.note = n;
  return r;
}

export function formatPrice(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return '—';
  const abs = Math.abs(p);
  if (abs >= 1000) return p.toFixed(2);
  if (abs >= 100) return p.toFixed(3);
  if (abs >= 10) return p.toFixed(4);
  return p.toFixed(5);
}

export function formatUtcTime(t: number): string {
  if (!Number.isFinite(t)) return '—';
  return new Date(t * 1000).toISOString().slice(5, 16).replace('T', ' ') + 'Z';
}

export function formatFullUtcDate(t: number): string {
  if (!Number.isFinite(t)) return '—';
  const d = new Date(t * 1000);
  const datePart = d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const timePart = d.toISOString().slice(11, 16);
  return `${datePart} · ${timePart} UTC`;
}

export function formatLocalDateTime(t: number): string {
  if (!Number.isFinite(t)) return '—';
  const d = new Date(t * 1000);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatCountdown(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '—';
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatR(r: number | null | undefined, digits = 2): string {
  if (r == null || !Number.isFinite(r)) return '—';
  const sign = r > 0 ? '+' : '';
  return `${sign}${r.toFixed(digits)}R`;
}

export interface LiveTradeRrr {
  risk: number;
  liveR: number | null;
  peakR: number;
  tpHit: number;
  liveTpReached: boolean;
}

export function getLiveTradeRrr(setup: CrtSetup, livePx: number | null | undefined): LiveTradeRrr | null {
  const entry = setup.lv.entry;
  const sl = setup.lv.sl;
  if (
    entry == null ||
    sl == null ||
    !Number.isFinite(entry) ||
    !Number.isFinite(sl)
  ) {
    return null;
  }
  const risk = Math.abs(entry - sl);
  if (!Number.isFinite(risk) || risk <= 0) return null;

  const isBuy = setup.dir === 'BUY';
  const hasPx = livePx != null && Number.isFinite(livePx);
  const liveR =
    hasPx && setup.status === 'ENTERED'
      ? (isBuy ? (livePx - entry) / risk : (entry - livePx) / risk)
      : null;

  const storedPeak = Number.isFinite(setup.peakR) ? Math.max(0, setup.peakR as number) : 0;
  const peakR = liveR != null ? Math.max(storedPeak, liveR) : storedPeak;

  const liveTpLevel =
    liveR != null
      ? liveR >= TP3_ATR_MULT / SL_ATR_MULT
        ? 3
        : liveR >= TP2_ATR_MULT / SL_ATR_MULT
          ? 2
          : liveR >= TP1_ATR_MULT / SL_ATR_MULT
            ? 1
            : 0
      : 0;
  const storedTp = setup.tp ?? 0;
  const tpHit = setup.status === 'ENTERED' ? Math.max(storedTp, liveTpLevel) : storedTp;
  const liveTpReached = setup.status === 'ENTERED' && liveTpLevel > storedTp;

  return { risk, liveR, peakR, tpHit, liveTpReached };
}

/** Wilder's smoothed ATR (price distance; identical in normal and mirrored frames) */
function calcATR(candles: Candle[], period = ATR_PERIOD): number[] {
  const atr = new Array<number>(candles.length).fill(0);
  if (candles.length <= period) {
    if (candles.length > 0) {
      let sum = 0;
      for (let i = 0; i < candles.length; i++) {
        sum += candles[i].h - candles[i].l;
        atr[i] = sum / (i + 1);
      }
    }
    return atr;
  }
  let sum = 0;
  for (let i = 1; i <= period; i++) {
    const tr = Math.max(
      candles[i].h - candles[i].l,
      Math.abs(candles[i].h - candles[i - 1].c),
      Math.abs(candles[i].l - candles[i - 1].c)
    );
    sum += tr;
  }
  atr[period] = sum / period;
  for (let i = period + 1; i < candles.length; i++) {
    const tr = Math.max(
      candles[i].h - candles[i].l,
      Math.abs(candles[i].h - candles[i - 1].c),
      Math.abs(candles[i].l - candles[i - 1].c)
    );
    atr[i] = (atr[i - 1] * (period - 1) + tr) / period;
  }
  // Backfill early bars with initial seed value so early lookups stay non-zero
  for (let i = 0; i < period; i++) {
    atr[i] = atr[period];
  }
  return atr;
}

interface FrameData {
  h1: Candle[];
  m: Candle[];
  h4: Candle[];
  d1: Candle[];
  m5Atr: number[];
  h1Atr: number[];
}

type ZoneTuple = [number, number, string];

/** HTF POI detection (sell-frame; buy side is mirrored) */
function zones(a: Candle[], tf: string, R1: number): ZoneTuple[] {
  const z: ZoneTuple[] = [];
  const n = a.length;

  for (let j = 1; j < n - 1; j++) {
    const p = a[j - 1];
    const x = a[j + 1];
    if (p.l > x.h) {
      const hi = p.l;
      let m = false;
      for (let k = j + 2; k < n; k++) {
        if (a[k].c > hi) {
          m = true;
          break;
        }
      }
      if (!m) z.push([x.h, hi, `${tf} FVG`]);
    } else if (p.h < x.l) {
      const lo = p.h;
      const hi = x.l;
      let inv = false;
      let bad = false;
      for (let k = j + 2; k < n; k++) {
        if (a[k].c < lo) inv = true;
        if (inv && a[k].c > hi) {
          bad = true;
          break;
        }
      }
      if (inv && !bad) z.push([lo, hi, `${tf} IFVG`]);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    const c = a[i];
    const d = a[i + 1];
    if (c.c > c.o && d.c < d.o && d.c < c.l) {
      let ok = true;
      for (let k = i + 2; k < n; k++) {
        if (a[k].c > c.h) {
          ok = false;
          break;
        }
      }
      if (ok) z.push([c.l, c.h, `${tf} OB`]);
    }
    if (c.c < c.o && d.c > d.o && d.c > c.h) {
      let br = false;
      let bad = false;
      for (let k = i + 2; k < n; k++) {
        if (a[k].c < c.l) br = true;
        if (br && a[k].c > c.h) {
          bad = true;
          break;
        }
      }
      if (br && !bad) z.push([c.l, c.h, `${tf} Breaker`]);
    }
  }

  for (let j = 2; j < n - 2; j++) {
    const h = a[j].h;
    if (h > a[j - 1].h && h > a[j - 2].h && h > a[j + 1].h && h > a[j + 2].h) {
      z.push([h - 0.1 * R1, h + 0.1 * R1, `${tf} SNR`]);
    }
  }

  return z;
}

function findPOI(F: FrameData, c1: Candle, c2: Candle, R1: number): string[] {
  const out = new Set<string>();
  const L = c1.h;
  const t2 = c2.t;
  const D = F.d1.filter((x) => x.t + 86400 <= t2);
  const pd = D[D.length - 1];
  if (pd && pd.h >= L - 0.25 * R1 && c2.h > pd.h) out.add('PDH/PDL sweep');

  const H4 = F.h4.filter((x) => x.t + 14400 <= t2).slice(-60);
  const D1 = D.slice(-30);
  for (const z of [...zones(H4, 'H4', R1), ...zones(D1, 'D1', R1)]) {
    if (z[1] >= L - 0.05 * R1 && z[0] <= c2.h) out.add(z[2]);
  }
  return [...out];
}

/** Core CRT H1 Model (runs in "sell frame"; BUY uses mirrored prices) */
function evaluateModel(F: FrameData, i: number, now: number, f: 1 | -1, sym: string): CrtSetup | null {
  const H = F.h1;
  const M = F.m;
  const c1 = H[i];
  const c2 = H[i + 1];
  if (!c2) return null;

  const R1 = c1.h - c1.l;
  const L = c1.h;
  const t2 = c2.t;
  const t3 = t2 + 3600;
  const tE = t3 + RETEST_WINDOW;

  if (c2.h <= L) return null; // C2 must sweep C1 extreme
  const poi = findPOI(F, c1, c2, R1);
  if (!poi.length) return null; // must align with HTF POI

  const h1Atr = F.h1Atr[i] || R1;
  const c1AtrRatio = h1Atr > 0 ? R1 / h1Atr : 1;

  const r: CrtSetup = {
    f,
    dir: f === 1 ? 'SELL' : 'BUY',
    sym,
    t1: c1.t,
    t2,
    poi,
    c1AtrRatio,
    st: [1, 1, 0, 0, 0],
    status: 'WAIT',
    note: 'C2 sweeping',
    lv: {},
  };

  // C2 H1 candle rule: once closed, C2 must close within C1's 50% midpoint, body <= 55%, back inside C1, within 60% depth
  const c1Mid = c1.l + C2_C1_MID_MAX * R1;
  const c2ok = () => {
    const rg = c2.h - c2.l || 1e-9;
    return (
      c2.c >= c1Mid &&
      Math.abs(c2.c - c2.o) / rg <= C2_BODY_MAX &&
      c2.c < L &&
      c2.c > c1.l &&
      c1.c - c2.c < C2_DEPTH_MAX * R1
    );
  };

  // M5 sweep inside C2: wick sweep | 1 close beyond then close back inside | multi-candle w/o closing above first breakout high
  const k0 = lb(M, t2);
  let B: Candle | null = null;
  let s0 = -1;
  let sw: { s: number; c: number } | null = null;
  for (let k = k0; k < M.length && M[k].t < t3; k++) {
    const m = M[k];
    if (!B) {
      if (m.c > L) {
        B = m;
        s0 = k;
      } else if (m.h > L) {
        sw = { s: k, c: k };
        break;
      }
    } else {
      if (m.c > B.h) return fin(r, 'INVALID', 'close above first breakout high');
      if (m.c <= L) {
        sw = { s: s0, c: k };
        break;
      }
    }
  }

  if (now >= t3 && c2.c < c1Mid) return fin(r, 'INVALID', 'C2 closed beyond C1 50%');
  if (now >= t3 && !c2ok()) return fin(r, 'INVALID', 'C2 candle rule failed');
  if (!sw) {
    if (now >= t3) return fin(r, 'INVALID', 'no valid M5 sweep');
    return r;
  }

  r.st[2] = 1;
  r.note = 'sweep confirmed - waiting CISD break';

  let e = sw.s;
  let sh = -1e18;
  for (let k = sw.s; k <= sw.c; k++) {
    if (M[k].h > sh) {
      sh = M[k].h;
      e = k;
    }
  }
  r.sweepT = M[e].t;

  // CISD = open of the candle series that delivered price into the sweep
  let s = e;
  if (M[s].c < M[s].o) s--;
  if (s < 0) s = e;
  let st = s;
  while (st > 0 && M[st - 1].c > M[st - 1].o && M[st - 1].t >= c1.t) st--;
  const cisd = M[st].o;

  // Displacement: strong candle closes below CISD and leaves an FVG
  let j = -1;
  let jj = -1;
  let fvg: [number, number] | null = null;
  for (let k = sw.c + 1; k < M.length && M[k].t < tE; k++) {
    const m = M[k];
    if (m.c > sh) {
      r.exitT = m.t;
      return fin(r, 'INVALID', 'closed above sweep high');
    }
    if (m.h > sh) sh = m.h;
    if (m.c < cisd && m.c < m.o && m.o - m.c >= DISP_BODY * (m.h - m.l)) {
      for (const q of [k - 1, k]) {
        if (q > 0 && M[q - 1] && M[q + 1] && M[q].c < M[q].o && M[q - 1].l > M[q + 1].h) {
          fvg = [M[q + 1].h, M[q - 1].l];
          jj = q;
          break;
        }
      }
      if (fvg) {
        j = k;
        break;
      }
      if (!M[k + 1]) break;
      r.exitT = m.t;
      return fin(r, 'INVALID', 'no FVG on CISD break');
    }
  }

  if (j < 0 || !fvg) {
    if (now >= tE) return fin(r, 'EXPIRED', 'no displacement');
    return r;
  }

  r.st[3] = 1;
  r.dispT = M[j].t;
  r.fvgT = M[jj].t;
  const [fl, fh] = fvg;
  const sliceStart = Math.min(j, jj);
  const sliceEnd = Math.max(j, jj) + 2;
  let low = Math.min(...M.slice(sliceStart, sliceEnd).map((x) => x.l));
  let frozen = false;
  let ent: { q: number; p: number } | null = null;
  let ez: [number, number] = [0, 0];
  let ov = false;

  const zone = () => {
    const rg = sh - low;
    const a = low + OTE[0] * rg;
    const b = low + OTE[1] * rg;
    const lo = Math.max(a, Math.min(fl, cisd));
    const hi = Math.min(b, Math.max(fh, cisd));
    ov = lo <= hi;
    ez = ov ? [lo, hi] : [a, b];
  };
  zone();

  let invalidatedAt: number | undefined;
  for (let q = Math.max(j, jj) + 2; q < M.length; q++) {
    const m = M[q];
    if (m.c > fh) {
      invalidatedAt = m.t;
      break;
    }
    if (m.t >= tE) break;
    if (m.t >= t3 && m.h >= ez[0]) {
      ent = { q, p: Math.min(Math.max(m.o, ez[0]), ez[1]) };
      break;
    }
    if (!frozen) {
      if (m.l < low) low = m.l;
      else if (m.c > m.o) frozen = true;
      zone();
    }
  }

  const rg = sh - low;
  const lastM5Atr = F.m5Atr[Math.max(0, M.length - 1)] || (rg > 0 ? rg / 2 : R1 / 4);
  const previewRef = (ez[0] + ez[1]) / 2;
  Object.assign(r.lv, {
    c1h: L,
    c1l: c1.l,
    sweep: sh,
    sl: previewRef + SL_ATR_MULT * lastM5Atr,
    cisd,
    fvg: [fl, fh] as [number, number],
    ote: [low + OTE[0] * rg, low + OTE[1] * rg] as [number, number],
    ez: [ez[0], ez[1]] as [number, number],
    ov,
    low,
    atr: lastM5Atr,
    tp1: previewRef - TP1_ATR_MULT * lastM5Atr,
    tp2: previewRef - TP2_ATR_MULT * lastM5Atr,
    tp3: previewRef - TP3_ATR_MULT * lastM5Atr,
  });

  if (invalidatedAt != null) {
    r.exitT = invalidatedAt;
    return fin(r, 'INVALID', 'closed beyond FVG');
  }

  if (!ent) {
    if (now >= tE) return fin(r, 'EXPIRED', 'no retest in window');
    const pc = M[M.length - 1].c;
    return fin(
      r,
      pc >= ez[0] - NEAR * rg ? 'NEAR' : 'WAIT',
      'retest of CISD + FVG (OTE) pending'
    );
  }

  const E = ent.p;
  const atr = F.m5Atr[Math.max(0, ent.q - 1)] || lastM5Atr;
  if (!Number.isFinite(atr) || atr <= 0) return fin(r, 'INVALID', 'invalid ATR');

  const SL = E + SL_ATR_MULT * atr;
  const tp1 = E - TP1_ATR_MULT * atr;
  const tp2 = E - TP2_ATR_MULT * atr;
  const tp3 = E - TP3_ATR_MULT * atr;
  Object.assign(r.lv, { entry: E, sl: SL, atr, tp1, tp2, tp3 });
  r.st[4] = 1;
  r.et = M[ent.q].t;

  const risk = SL_ATR_MULT * atr;
  const r1 = TP1_ATR_MULT / SL_ATR_MULT; // 1.0R
  const r2 = TP2_ATR_MULT / SL_ATR_MULT; // 1.5R
  const r3 = TP3_ATR_MULT / SL_ATR_MULT; // 2.0R

  let tp = 0;
  let peakR = 0;
  let tp1T: number | undefined;
  let tp2T: number | undefined;
  let tp3T: number | undefined;
  let exitT: number | undefined;
  let slHit = false;
  let beHit = false;

  for (let q = ent.q; q < M.length; q++) {
    const m = M[q];
    if (tp < 2) {
      // Phase 1: Initial SL (2× ATR) protects all remaining open legs until TP2 hits
      if (m.h >= SL) {
        slHit = true;
        exitT = m.t;
        break;
      }
      const barFavR = (E - m.l) / risk;
      if (Number.isFinite(barFavR) && barFavR > peakR) peakR = barFavR;
      if (tp < 1 && m.l <= tp1) {
        tp = 1;
        tp1T = m.t;
      }
      if (tp < 2 && m.l <= tp2) {
        tp = 2;
        tp2T = m.t;
      }
      if (tp >= 2 && tp < 3 && m.l <= tp3) {
        tp = 3;
        tp3T = m.t;
        exitT = m.t;
        break;
      }
    } else {
      // Phase 2: TP2 closed; SL for Leg 3 has moved to Entry (breakeven)
      if (m.h >= E) {
        beHit = true;
        exitT = m.t;
        break;
      }
      const barFavR = (E - m.l) / risk;
      if (Number.isFinite(barFavR) && barFavR > peakR) peakR = barFavR;
      if (m.l <= tp3) {
        tp = 3;
        tp3T = m.t;
        exitT = m.t;
        break;
      }
    }
  }

  const beMoved = tp >= 2;
  const activeSl = beMoved ? E : SL;
  r.lv.activeSl = activeSl;

  const legOutcome = (
    idx: 1 | 2 | 3
  ): { status: LegStatus; exitPrice?: number; exitT?: number; rResult?: number } => {
    if (idx === 1 && tp >= 1) return { status: 'WIN', exitPrice: tp1, exitT: tp1T, rResult: r1 };
    if (idx === 2 && tp >= 2) return { status: 'WIN', exitPrice: tp2, exitT: tp2T, rResult: r2 };
    if (idx === 3 && tp >= 3) return { status: 'WIN', exitPrice: tp3, exitT: tp3T, rResult: r3 };
    if (slHit) return { status: 'LOSS', exitPrice: SL, exitT, rResult: -1 };
    if (beHit) return { status: 'BE', exitPrice: E, exitT, rResult: 0 };
    return { status: 'OPEN' };
  };

  const legs: TradeLeg[] = [
    { index: 1, targetPrice: tp1, targetR: r1, slPrice: SL, ...legOutcome(1) },
    { index: 2, targetPrice: tp2, targetR: r2, slPrice: SL, ...legOutcome(2) },
    { index: 3, targetPrice: tp3, targetR: r3, slPrice: activeSl, ...legOutcome(3) },
  ];

  const openLegs = legs.filter((l) => l.status === 'OPEN').length;
  const realizedR = legs.reduce((sum, l) => sum + (l.rResult ?? 0), 0);

  r.tp = tp;
  r.tp1T = tp1T;
  r.tp2T = tp2T;
  r.peakR = peakR;
  r.exitT = exitT;
  r.legs = legs;
  r.openLegs = openLegs;
  r.beMoved = beMoved;
  r.beHit = beHit;
  r.realizedR = realizedR;
  r.exitR = openLegs === 0 ? realizedR : undefined;

  const finalStatus: SetupStatus =
    openLegs > 0
      ? 'ENTERED'
      : realizedR < 0
        ? 'LOSS'
        : 'WIN';

  const note = slHit
    ? tp === 0
      ? 'SL hit (3 legs × -1R)'
      : `TP1 hit · rem. 2 legs stopped SL (${formatR(realizedR, 1)})`
    : openLegs === 3
      ? '3 legs open (SL 2× ATR)'
      : openLegs === 2
        ? 'TP1 closed · 2 legs running (SL 2× ATR)'
        : openLegs === 1
          ? 'TP2 closed · Leg 3 running (SL @ Entry)'
          : beHit
            ? `TP2 closed · Leg 3 stopped BE (${formatR(realizedR, 1)})`
            : `All 3 TPs hit (${formatR(realizedR, 1)})`;

  return fin(r, finalStatus, note);
}

export function getWeekCut(now = Date.now() / 1000): number {
  const d = new Date(now * 1000);
  const dy = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dy) / 1000 - 14 * 86400;
}

export function scanSymbol(
  sym: string,
  h1: Candle[],
  m5Raw: Candle[],
  now = Date.now() / 1000,
  d1Raw: Candle[] = []
): CrtSetup[] {
  if (h1.length < 30 || m5Raw.length < 50) return [];
  const cut = getWeekCut(now);
  const m5 = m5Raw.filter((x) => x.t + 300 <= now);
  if (m5.length < 50) return [];

  const mirH1 = mir(h1);
  const mirM5 = mir(m5);

  const m5Atr = calcATR(m5, ATR_PERIOD);
  const h1Atr = calcATR(h1, ATR_PERIOD);

  const fr: Record<1 | -1, FrameData> = {
    1: {
      h1,
      m: m5,
      h4: agg(h1, 14400),
      d1: agg(h1, 86400),
      m5Atr,
      h1Atr,
    },
    [-1]: {
      h1: mirH1,
      m: mirM5,
      h4: agg(mirH1, 14400),
      d1: agg(mirH1, 86400),
      m5Atr,
      h1Atr,
    },
  };

  const out: CrtSetup[] = [];
  for (const f of [1, -1] as const) {
    const F = fr[f];
    const H = F.h1;
    for (let i = 0; i < H.length - 1; i++) {
      const c = H[i];
      if (c.t + 3600 > now) break;
      if (c.t + 3600 < cut) continue;
      const rg = c.h - c.l;
      if (rg <= 0 || !(c.c > c.o) || (c.c - c.o) / rg < BODY_MIN) continue;
      const r = evaluateModel(F, i, now, f, sym);
      if (!r) continue;

      const lv = r.lv as Record<string, unknown>;
      for (const k of Object.keys(lv)) {
        if (k === 'atr') continue; // ATR is an unsigned distance, never mirror its sign
        const val = lv[k];
        if (typeof val === 'boolean' || val == null) continue;
        if (Array.isArray(val)) {
          lv[k] = val.map((v) => f * (v as number)).sort((a, b) => a - b);
        } else if (typeof val === 'number') {
          lv[k] = f * val;
        }
      }
      // Mirroring flips high and low; restore c1h >= c1l for BUY setups
      if (f === -1 && r.lv.c1h != null && r.lv.c1l != null) {
        const tmp = r.lv.c1h;
        r.lv.c1h = r.lv.c1l;
        r.lv.c1l = tmp;
      }
      // Un-mirror leg prices when BUY setup was evaluated in sell frame
      if (f === -1 && r.legs) {
        r.legs = r.legs.map((leg) => ({
          ...leg,
          targetPrice: -leg.targetPrice,
          slPrice: -leg.slPrice,
          exitPrice: leg.exitPrice != null ? -leg.exitPrice : undefined,
        }));
      }
      // Evaluate non-repainting IWRZ HTF bias & Golden Zone as of C2 close, plus M5 post-sweep structure
      if (r.st[2] === 1) {
        const ctx = evaluateSetupIwrz(r, h1, d1Raw);
        const m5Struct = computeM5PostSweepStructure(m5, r);
        const { legs: _omitLegs, ...m5Summary } = m5Struct;
        void _omitLegs;
        ctx.m5PostSweep = m5Summary;
        r.iwrz = ctx;
      }
      out.push(r);
    }
  }

  out.sort((a, b) => a.t2 - b.t2);
  return out;
}

export function passesFilters(
  r: CrtSetup,
  filters: ModelFilters = DEFAULT_MODEL_FILTERS
): boolean {
  if (filters.requireOverlap && r.lv.ov === false) return false;
  if (filters.requireMultiPoi && r.poi.length < 2) return false;
  if (
    filters.requireC1Expansion &&
    r.c1AtrRatio != null &&
    r.c1AtrRatio < C1_EXPANSION_MIN
  ) {
    return false;
  }
  if (filters.skipWithHtf && r.leo?.htfContext === 'with') {
    return false;
  }
  return true;
}

export function getTrades(
  s: SymbolState,
  cut = getWeekCut(),
  filters: ModelFilters = DEFAULT_MODEL_FILTERS
): CrtSetup[] {
  return s.set.filter(
    (r) =>
      r.et &&
      r.et >= cut &&
      (r.status === 'ENTERED' || r.status === 'WIN' || r.status === 'LOSS') &&
      passesFilters(r, filters)
  );
}

export function getStats(arr: CrtSetup[]): WinRateStats {
  let w = 0;
  let l = 0;
  let be = 0;
  let o = 0;
  let totalR = 0;
  for (const r of arr) {
    if (r.legs && r.legs.length > 0) {
      for (const leg of r.legs) {
        if (leg.status === 'WIN') {
          w++;
          totalR += leg.rResult ?? leg.targetR;
        } else if (leg.status === 'LOSS') {
          l++;
          totalR += leg.rResult ?? -1;
        } else if (leg.status === 'BE') {
          be++;
        } else {
          o++;
        }
      }
    } else if (r.status === 'WIN') {
      w++;
      totalR += r.tp ?? 1;
    } else if (r.status === 'LOSS') {
      l++;
      totalR -= 1;
    } else {
      o++;
    }
  }
  return {
    w,
    l,
    be,
    o,
    totalR,
    setups: arr.length,
    wr: w + l ? Math.round((100 * w) / (w + l)) : null,
  };
}

export function getActiveSetups(
  s: SymbolState,
  now = Date.now() / 1000,
  filters: ModelFilters = DEFAULT_MODEL_FILTERS
): CrtSetup[] {
  return s.set.filter(
    (r) =>
      r.st[3] === 1 &&
      (r.status === 'WAIT' || r.status === 'NEAR' || r.status === 'ENTERED') &&
      (r.status === 'ENTERED' || now < r.t2 + 3600 + RETEST_WINDOW) &&
      passesFilters(r, filters)
  );
}

export type StageTone = 'in-trade' | 'near' | 'cisd' | 'swept' | 'scanning' | 'loading';

export function getSymbolStage(
  s: SymbolState,
  now = Date.now() / 1000,
  filters: ModelFilters = DEFAULT_MODEL_FILTERS
): { label: string; tone: StageTone } {
  const active = getActiveSetups(s, now, filters)[0];
  if (active) {
    if (active.status === 'ENTERED') return { label: 'In trade', tone: 'in-trade' };
    if (active.status === 'NEAR') return { label: 'Near retest', tone: 'near' };
    return { label: 'CISD + FVG', tone: 'cisd' };
  }
  const swept = s.set.find(
    (r) =>
      r.st[2] === 1 &&
      r.st[3] === 0 &&
      r.status === 'WAIT' &&
      now < r.t2 + 3600 + RETEST_WINDOW &&
      (!filters.requireMultiPoi || r.poi.length >= 2) &&
      (!filters.requireC1Expansion || r.c1AtrRatio == null || r.c1AtrRatio >= C1_EXPANSION_MIN) &&
      (!filters.skipWithHtf || r.leo?.htfContext !== 'with')
  );
  if (swept) return { label: 'C2 swept', tone: 'swept' };
  if (!s.loadedH1 || !s.loadedM5) return { label: 'Loading', tone: 'loading' };
  return { label: 'Scanning', tone: 'scanning' };
}

import type {
  Candle,
  DailyExitPreset,
  DailyModelSettings,
  DailySweepLevels,
  DailySweepSetup,
  LegStatus,
  SetupStatus,
  SymbolState,
  TradeLeg,
} from '../types/scanner';
import { ATR_PERIOD, SYMS, formatR } from './crtModel.ts';

const LEGACY_DAILY_SETTINGS_STORAGE_KEY = 'h1-pdhl-model-settings-v1';
export const DAILY_SETTINGS_STORAGE_KEY = 'h1-pdhl-model-settings-v2';

export const DAILY_CISD_WAIT_BARS = 16; // M5 bars after H1 sweep close (80m)
export const DAILY_RETEST_WAIT_BARS = 24; // M5 bars after FVG forms (2h)
export const DAILY_EARLY_BE_TRIGGER_R = 0.65;
export const DAILY_LEG_WEIGHTS: readonly [number, number, number] = [0.5, 1.0, 1.5];

export const DEFAULT_DAILY_SETTINGS: DailyModelSettings = {
  exhaustionOnly: true,
  minPrevD1RangeAtr: 0.7,
  exitPreset: 'classic_1r',
  bufferAtr: 0.2,
  forexOnly: false,
  skipWithHtf: true,
  maxFvgAtr: 0,
  maxRiskAtr: 0,
};

const FOREX_CODES = new Set(SYMS.filter((s) => s.category === 'Forex').map((s) => s.code));

export function isDailySymbolEnabled(sym: string, settings: DailyModelSettings): boolean {
  return !settings.forexOnly || FOREX_CODES.has(sym);
}

export function getDailyPresetTargets(preset: DailyExitPreset): {
  tp1R: number;
  tp2R: number;
  tp3R: number;
  earlyBeR: number | null;
  label: string;
  shortLabel: string;
} {
  if (preset === 'be_065') {
    return {
      tp1R: 1.0,
      tp2R: 2.0,
      tp3R: 3.0,
      earlyBeR: DAILY_EARLY_BE_TRIGGER_R,
      label: '1R / 2R / 3R · Early BE @ 0.65R · TP2→TP1',
      shortLabel: 'BE @ 0.65R',
    };
  }
  return {
    tp1R: 1.0,
    tp2R: 2.0,
    tp3R: 3.0,
    earlyBeR: null,
    label: '1R / 2R / 3R · BE @ TP1 · TP2→TP1',
    shortLabel: '1R / 2R / 3R',
  };
}

export function sanitizeDailySettings(input: unknown): DailyModelSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...DEFAULT_DAILY_SETTINGS };
  }
  const obj = input as Partial<DailyModelSettings>;
  const exitPreset: DailyExitPreset =
    obj.exitPreset === 'be_065' || obj.exitPreset === 'classic_1r'
      ? obj.exitPreset
      : DEFAULT_DAILY_SETTINGS.exitPreset;
  const bufferAtr: 0.1 | 0.2 =
    obj.bufferAtr === 0.1 || obj.bufferAtr === 0.2 ? obj.bufferAtr : DEFAULT_DAILY_SETTINGS.bufferAtr;
  const minPrevD1RangeAtr =
    typeof obj.minPrevD1RangeAtr === 'number' && Number.isFinite(obj.minPrevD1RangeAtr)
      ? obj.minPrevD1RangeAtr >= 0.7
        ? 0.7
        : 0
      : DEFAULT_DAILY_SETTINGS.minPrevD1RangeAtr;

  const maxFvgAtr =
    typeof obj.maxFvgAtr === 'number' && Number.isFinite(obj.maxFvgAtr)
      ? obj.maxFvgAtr > 0
        ? obj.maxFvgAtr
        : 0
      : DEFAULT_DAILY_SETTINGS.maxFvgAtr;
  const maxRiskAtr =
    typeof obj.maxRiskAtr === 'number' && Number.isFinite(obj.maxRiskAtr)
      ? obj.maxRiskAtr > 0
        ? obj.maxRiskAtr
        : 0
      : DEFAULT_DAILY_SETTINGS.maxRiskAtr;

  return {
    exhaustionOnly:
      typeof obj.exhaustionOnly === 'boolean'
        ? obj.exhaustionOnly
        : DEFAULT_DAILY_SETTINGS.exhaustionOnly,
    minPrevD1RangeAtr,
    exitPreset,
    bufferAtr,
    forexOnly:
      typeof obj.forexOnly === 'boolean' ? obj.forexOnly : DEFAULT_DAILY_SETTINGS.forexOnly,
    skipWithHtf:
      typeof obj.skipWithHtf === 'boolean' ? obj.skipWithHtf : DEFAULT_DAILY_SETTINGS.skipWithHtf,
    maxFvgAtr,
    maxRiskAtr,
  };
}

export function loadSavedDailySettings(): DailyModelSettings {
  try {
    const rawV2 = window.localStorage.getItem(DAILY_SETTINGS_STORAGE_KEY);
    if (rawV2) return sanitizeDailySettings(JSON.parse(rawV2));

    // One-time migration from v1: preserve user core preferences while clearing
    // the auto-saved maxFvgAtr=1.0 / maxRiskAtr=3.0 defaults that hurt 21d performance.
    const rawV1 = window.localStorage.getItem(LEGACY_DAILY_SETTINGS_STORAGE_KEY);
    if (rawV1) {
      const migrated = sanitizeDailySettings({
        ...(JSON.parse(rawV1) as Record<string, unknown>),
        maxFvgAtr: 0,
        maxRiskAtr: 0,
      });
      window.localStorage.setItem(DAILY_SETTINGS_STORAGE_KEY, JSON.stringify(migrated));
      window.localStorage.removeItem(LEGACY_DAILY_SETTINGS_STORAGE_KEY);
      return migrated;
    }

    return { ...DEFAULT_DAILY_SETTINGS };
  } catch {
    return { ...DEFAULT_DAILY_SETTINGS };
  }
}

export function saveDailySettings(settings: DailyModelSettings): void {
  try {
    window.localStorage.setItem(DAILY_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function getUtcDayStart(t: number): number {
  const d = new Date(t * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
}

export function getDailyBacktestCut(now = Date.now() / 1000): number {
  return getUtcDayStart(now) - 60 * 86400;
}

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

function mir(a: Candle[]): Candle[] {
  return a.map((x) => ({
    t: x.t,
    o: -x.o,
    h: -x.l,
    l: -x.h,
    c: -x.c,
  }));
}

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
    sum += Math.max(
      candles[i].h - candles[i].l,
      Math.abs(candles[i].h - candles[i - 1].c),
      Math.abs(candles[i].l - candles[i - 1].c)
    );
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
  for (let i = 0; i < period; i++) {
    atr[i] = atr[period];
  }
  return atr;
}

function buildDays(d1: Candle[], h1: Candle[]): Candle[] {
  const src = d1.length >= 10 ? d1 : h1;
  const map = new Map<number, Candle>();
  for (const c of src) {
    const ds = getUtcDayStart(c.t);
    const prev = map.get(ds);
    if (!prev) {
      map.set(ds, { t: ds, o: c.o, h: c.h, l: c.l, c: c.c });
    } else {
      prev.h = Math.max(prev.h, c.h);
      prev.l = Math.min(prev.l, c.l);
      prev.c = c.c;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.t - b.t);
}

/**
 * Scans H1 PDH/PDL Wick-Only Sweeps (no H1 reversal-body restriction) with M5 Furthest-FVG Touch Entry.
 * Default verified setup (52.1d / 80 trades):
 *   - Exhaustion-Day filter: SELL PDH after GREEN prev D1; BUY PDL after RED prev D1
 *   - Min prev D1 range >= 0.7× D1 ATR(14)
 *   - SL = sweep extreme + 0.2× M5 ATR(14)
 *   - 3 weighted legs (0.5 / 1.0 / 1.5 = 3R max loss): TP1 1.0R (BE @ TP1), TP2 2.0R (trail Leg 3 SL to TP1), TP3 3.0R
 */
export function scanDailySymbol(
  sym: string,
  h1Raw: Candle[],
  m5Raw: Candle[],
  d1Raw: Candle[],
  settings: DailyModelSettings = DEFAULT_DAILY_SETTINGS,
  now = Date.now() / 1000
): { setups: DailySweepSetup[]; levels?: DailySweepLevels } {
  const days = buildDays(d1Raw, h1Raw);
  const d1Atr = calcATR(days, ATR_PERIOD);
  const currentDayStart = getUtcDayStart(now);
  const preset = getDailyPresetTargets(settings.exitPreset);

  let levels: DailySweepLevels | undefined;
  let priorDayIdx = -1;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].t < currentDayStart) {
      priorDayIdx = i;
      break;
    }
  }

  if (priorDayIdx >= 0) {
    const prior = days[priorDayIdx];
    const priorRange = prior.h - prior.l;
    const prevD1RangeAtr =
      d1Atr[priorDayIdx] > 0 ? Number((priorRange / d1Atr[priorDayIdx]).toFixed(2)) : 0;
    const prevD1Dir: 'GREEN' | 'RED' | 'FLAT' =
      prior.c > prior.o ? 'GREEN' : prior.c < prior.o ? 'RED' : 'FLAT';
    let prevStreak = 1;
    for (let s = priorDayIdx - 1; s >= 0; s--) {
      const d = days[s].c > days[s].o ? 'GREEN' : days[s].c < days[s].o ? 'RED' : 'FLAT';
      if (d === prevD1Dir && prevD1Dir !== 'FLAT') prevStreak++;
      else break;
    }

    const closedCurH1 = h1Raw.filter(
      (x) => x.t >= currentDayStart && x.t < currentDayStart + 86400 && x.t + 3600 <= now
    );
    let pdhInvalidated = false;
    let pdlInvalidated = false;
    let pdhSwept = false;
    let pdlSwept = false;
    for (const c of closedCurH1) {
      if (!pdhInvalidated) {
        if (c.h > prior.h && c.c > prior.h) pdhInvalidated = true;
        else if (c.h > prior.h) pdhSwept = true;
      }
      if (!pdlInvalidated) {
        if (c.l < prior.l && c.c < prior.l) pdlInvalidated = true;
        else if (c.l < prior.l) pdlSwept = true;
      }
    }

    const passesRangeFilter =
      settings.minPrevD1RangeAtr <= 0 || prevD1RangeAtr >= settings.minPrevD1RangeAtr;

    levels = {
      dayT: currentDayStart,
      pdh: prior.h,
      pdl: prior.l,
      prevD1Dir,
      prevD1RangeAtr,
      prevStreak,
      passesRangeFilter,
      pdhInvalidated,
      pdlInvalidated,
      pdhSwept,
      pdlSwept,
      pdhArmed:
        passesRangeFilter &&
        !pdhInvalidated &&
        (!settings.exhaustionOnly || prevD1Dir === 'GREEN'),
      pdlArmed:
        passesRangeFilter &&
        !pdlInvalidated &&
        (!settings.exhaustionOnly || prevD1Dir === 'RED'),
    };
  }

  if (!isDailySymbolEnabled(sym, settings)) {
    return { setups: [], levels };
  }

  const h1Closed = h1Raw.filter((x) => x.t + 3600 <= now);
  const m5Closed = m5Raw.filter((x) => x.t + 300 <= now);
  if (h1Closed.length < 24 || m5Closed.length < 100 || days.length < 3) {
    return { setups: [], levels };
  }

  const m5Atr = calcATR(m5Closed, ATR_PERIOD);
  const m5Start = m5Closed[0].t;
  const out: DailySweepSetup[] = [];

  for (const f of [1, -1] as const) {
    const H = f === 1 ? h1Closed : mir(h1Closed);
    const M = f === 1 ? m5Closed : mir(m5Closed);
    const D = f === 1 ? days : mir(days);
    const HAll = f === 1 ? h1Raw : mir(h1Raw);

    const levelName: 'PDH' | 'PDL' = f === 1 ? 'PDH' : 'PDL';
    const dir = f === 1 ? 'SELL' : 'BUY';

    for (let di = 1; di < D.length; di++) {
      const curDay = D[di].t;
      if (curDay + 86400 < m5Start) continue;

      const prevD = D[di - 1];
      const prevActual = days[di - 1];
      const prevD1Dir: 'GREEN' | 'RED' | 'FLAT' =
        prevActual.c > prevActual.o ? 'GREEN' : prevActual.c < prevActual.o ? 'RED' : 'FLAT';
      const exhaustion = prevD.c > prevD.o; // green prev D1 for PDH SELL, red prev D1 for PDL BUY
      const prevRange = prevActual.h - prevActual.l;
      const prevD1RangeAtr =
        d1Atr[di - 1] > 0 ? Number((prevRange / d1Atr[di - 1]).toFixed(2)) : 0;

      if (settings.exhaustionOnly && !exhaustion) continue;
      if (settings.minPrevD1RangeAtr > 0 && prevD1RangeAtr < settings.minPrevD1RangeAtr) continue;

      let prevStreak = 1;
      for (let s = di - 2; s >= 0; s--) {
        const dirS =
          days[s].c > days[s].o ? 'GREEN' : days[s].c < days[s].o ? 'RED' : 'FLAT';
        if (dirS === prevD1Dir && prevD1Dir !== 'FLAT') prevStreak++;
        else break;
      }

      const pdhPrice = prevD.h;
      const actualPdh = prevActual.h;
      const actualPdl = prevActual.l;
      const actualLevelPrice = f === 1 ? actualPdh : actualPdl;

      const dayH1 = H.filter(
        (x) => x.t >= curDay && x.t < curDay + 86400 && x.t >= m5Start
      );

      let invalidatedForDay = false;
      let usedForDay = false;

      for (let hi = 0; hi < dayH1.length; hi++) {
        if (invalidatedForDay || usedForDay) break;
        const h1 = dayH1[hi];
        if (h1.h <= pdhPrice) continue;
        if (h1.c > pdhPrice) {
          invalidatedForDay = true;
          break;
        }
        // No RevBody filter on H1 PDH/PDL (confirmed stronger across 52d test)

        const k0 = lb(M, h1.t);
        const kEndH1 = h1.t + 3600;
        let extK = -1;
        let extH = -1e18;
        for (let k = k0; k < M.length && M[k].t < kEndH1; k++) {
          if (M[k].h > pdhPrice && M[k].h > extH) {
            extH = M[k].h;
            extK = k;
          }
        }
        if (extK < 0) continue;

        let sIdx = extK;
        if (M[sIdx].c < M[sIdx].o) sIdx--;
        if (sIdx < 0) sIdx = extK;
        let st = sIdx;
        while (st > 0 && M[st - 1].c > M[st - 1].o && M[st - 1].t >= h1.t - 4 * 300) {
          st--;
        }
        const cisd = M[st].o;
        const cisdT = M[st].t;

        const baseSetup: DailySweepSetup = {
          sym,
          level: levelName,
          dir,
          f,
          dayT: curDay,
          pdh: actualPdh,
          pdl: actualPdl,
          levelPrice: actualLevelPrice,
          prevD1Dir,
          prevD1RangeAtr,
          prevStreak,
          exhaustion,
          sweepH1T: h1.t,
          sweepT: M[extK].t,
          sweepPrice: f * extH,
          cisdT,
          cisd: f * cisd,
          tp: 0,
          st: [1, 0, 0, 0],
          status: 'WAIT',
          exitPreset: settings.exitPreset,
          bufferAtr: settings.bufferAtr,
          note: `H1 wick swept ${levelName} — awaiting M5 CISD`,
        };

        const cisdDeadlineT = kEndH1 + DAILY_CISD_WAIT_BARS * 300;
        let brkK = -1;
        let jj = -1;
        let fvg: [number, number] | null = null;
        let sweptCloseAt: number | undefined;
        let noFvgAt: number | undefined;

        for (let k = extK + 1; k < M.length && M[k].t < cisdDeadlineT; k++) {
          const m = M[k];
          if (m.c > pdhPrice || m.c > extH) {
            sweptCloseAt = m.t;
            break;
          }
          if (m.h > extH) {
            extH = m.h;
            baseSetup.sweepPrice = f * extH;
          }
          if (m.c < cisd) {
            const cands: Array<{ lo: number; hi: number; q: number }> = [];
            for (let q = Math.max(1, extK + 1); q <= k; q++) {
              if (M[q - 1] && M[q + 1] && M[q].c < M[q].o && M[q - 1].l > M[q + 1].h) {
                cands.push({ lo: M[q + 1].h, hi: M[q - 1].l, q });
              }
            }
            if (cands.length === 0) {
              if (!M[k + 1]) break;
              noFvgAt = m.t;
              break;
            }
            // Furthest FVG = closest to sweep extreme (highest hi in sell-frame)
            cands.sort((a, b) => b.hi - a.hi);
            fvg = [cands[0].lo, cands[0].hi];
            jj = cands[0].q;
            brkK = k;
            break;
          }
        }

        if (sweptCloseAt != null) {
          baseSetup.exitT = sweptCloseAt;
          baseSetup.status = 'INVALID';
          baseSetup.note = `M5 closed beyond ${levelName} / sweep extreme`;
          out.push(baseSetup);
          continue;
        }
        if (noFvgAt != null) {
          baseSetup.exitT = noFvgAt;
          baseSetup.status = 'INVALID';
          baseSetup.note = 'no FVG on first M5 CISD break';
          out.push(baseSetup);
          continue;
        }
        if (brkK < 0 || !fvg) {
          if (now >= cisdDeadlineT) {
            baseSetup.exitT = cisdDeadlineT;
            baseSetup.status = 'EXPIRED';
            baseSetup.note = 'no M5 CISD break in window';
          }
          out.push(baseSetup);
          continue;
        }

        const [fl, fh] = fvg;
        baseSetup.st[1] = 1;
        baseSetup.st[2] = 1;
        baseSetup.cisdBreakT = M[brkK].t;
        baseSetup.fvgT = M[jj].t;
        baseSetup.fvg = [f * fl, f * fh].sort((a, b) => a - b) as [number, number];

        const startQ = Math.max(brkK, jj) + 2;
        const retestDeadlineT = (M[startQ - 1]?.t ?? M[brkK].t) + DAILY_RETEST_WAIT_BARS * 300;
        const previewAtr =
          m5Atr[Math.max(0, Math.min(m5Atr.length - 1, brkK))] || Math.max(extH - fl, 1e-6);
        const previewE = (fl + fh) / 2;
        const previewSl = extH + settings.bufferAtr * previewAtr;
        const previewRisk = Math.max(previewSl - previewE, 1e-9);

        baseSetup.atr = previewAtr;
        baseSetup.sl = f * previewSl;
        baseSetup.tp1 = f * (previewE - preset.tp1R * previewRisk);
        baseSetup.tp2 = f * (previewE - preset.tp2R * previewRisk);
        baseSetup.tp3 = f * (previewE - preset.tp3R * previewRisk);
        baseSetup.tp1R = preset.tp1R;
        baseSetup.tp2R = preset.tp2R;
        baseSetup.tp3R = preset.tp3R;
        baseSetup.earlyBeR = preset.earlyBeR ?? undefined;

        let qEntry = -1;
        let E = 0;
        let invalidatedAt: number | undefined;
        const maxQ = Math.min(M.length, startQ + DAILY_RETEST_WAIT_BARS);

        for (let q = startQ; q < maxQ; q++) {
          const m = M[q];
          if (m.c > fh || m.c > pdhPrice) {
            invalidatedAt = m.t;
            break;
          }
          if (m.h >= fl) {
            qEntry = q;
            E = Math.min(Math.max(m.o, fl), fh);
            break;
          }
        }

        if (invalidatedAt != null) {
          baseSetup.exitT = invalidatedAt;
          baseSetup.status = 'INVALID';
          baseSetup.note = `M5 closed beyond ${levelName} / FVG`;
          out.push(baseSetup);
          continue;
        }

        if (qEntry < 0) {
          if (now >= retestDeadlineT || maxQ - startQ >= DAILY_RETEST_WAIT_BARS) {
            baseSetup.exitT = retestDeadlineT;
            baseSetup.status = 'EXPIRED';
            baseSetup.note = 'no M5 FVG retest in window';
            out.push(baseSetup);
            continue;
          }
          const lastC = M[M.length - 1].c;
          const dist = fl - lastC;
          const isNear = dist >= 0 && dist <= 0.5 * previewRisk;
          baseSetup.status = isNear ? 'NEAR' : 'WAIT';
          baseSetup.note = `waiting furthest M5 FVG touch (${levelName})`;
          out.push(baseSetup);
          continue;
        }

        // Entered trade
        const atr = m5Atr[Math.max(0, qEntry)] || previewAtr;
        if (!Number.isFinite(atr) || atr <= 0) continue;
        const SL = extH + settings.bufferAtr * atr;
        const risk = SL - E;
        if (risk <= 0) continue;

        const fvgWidth = Math.abs(fh - fl);
        if (settings.maxFvgAtr > 0 && fvgWidth >= settings.maxFvgAtr * atr) {
          baseSetup.atr = atr;
          baseSetup.exitT = M[qEntry].t;
          baseSetup.status = 'INVALID';
          baseSetup.note = `M5 FVG too wide (${(fvgWidth / atr).toFixed(2)}× ≥ ${settings.maxFvgAtr.toFixed(1)}× ATR)`;
          out.push(baseSetup);
          usedForDay = true;
          continue;
        }
        if (settings.maxRiskAtr > 0 && risk >= settings.maxRiskAtr * atr) {
          baseSetup.atr = atr;
          baseSetup.exitT = M[qEntry].t;
          baseSetup.status = 'INVALID';
          baseSetup.note = `SL risk too wide (${(risk / atr).toFixed(2)}× ≥ ${settings.maxRiskAtr.toFixed(1)}× ATR)`;
          out.push(baseSetup);
          usedForDay = true;
          continue;
        }

        const tp1 = E - preset.tp1R * risk;
        const tp2 = E - preset.tp2R * risk;
        const tp3 = E - preset.tp3R * risk;

        baseSetup.st[3] = 1;
        baseSetup.et = M[qEntry].t;
        baseSetup.entry = f * E;
        baseSetup.sl = f * SL;
        baseSetup.atr = atr;
        baseSetup.tp1 = f * tp1;
        baseSetup.tp2 = f * tp2;
        baseSetup.tp3 = f * tp3;
        baseSetup.tp1R = preset.tp1R;
        baseSetup.tp2R = preset.tp2R;
        baseSetup.tp3R = preset.tp3R;
        baseSetup.earlyBeR = preset.earlyBeR ?? undefined;

        const [w1, w2, w3] = DAILY_LEG_WEIGHTS;
        let tp = 0;
        let peakR = 0;
        let slHit = false;
        let beArmed = false;
        let beHit = false;
        let tp1StopHit = false;
        let stopKind: 'SL' | 'BE' | 'TP1' = 'SL';
        let slPrice = SL;
        let exitT: number | undefined;
        let tp1T: number | undefined;
        let tp2T: number | undefined;
        let tp3T: number | undefined;

        if (M[qEntry].h >= SL) {
          slHit = true;
          exitT = M[qEntry].t;
        } else {
          for (let q = qEntry + 1; q < M.length; q++) {
            const m = M[q];
            if (m.h >= slPrice) {
              if (stopKind === 'BE') beHit = true;
              else if (stopKind === 'TP1') tp1StopHit = true;
              else slHit = true;
              exitT = m.t;
              break;
            }
            const favR = (E - m.l) / risk;
            if (favR > peakR) peakR = favR;

            if (tp === 0 && preset.earlyBeR != null && !beArmed && favR >= preset.earlyBeR) {
              beArmed = true;
              slPrice = E;
              stopKind = 'BE';
            }
            if (tp < 1 && m.l <= tp1) {
              tp = 1;
              tp1T = m.t;
              beArmed = true;
              slPrice = E;
              stopKind = 'BE';
            }
            if (tp >= 1 && tp < 2 && m.l <= tp2) {
              tp = 2;
              tp2T = m.t;
              slPrice = tp1;
              stopKind = 'TP1';
            }
            if (tp >= 2 && tp < 3 && m.l <= tp3) {
              tp = 3;
              tp3T = m.t;
              exitT = m.t;
              break;
            }
          }
        }

        const activeSl = tp >= 2 ? tp1 : beArmed ? E : SL;
        const leg1Sl = tp === 0 && beArmed ? E : SL;
        const leg12Sl = beArmed ? E : SL;
        baseSetup.activeSl = f * activeSl;

        const legOutcome = (
          idx: 1 | 2 | 3,
          weight: number,
          targetR: number,
          targetPx: number,
          hitT?: number
        ): { status: LegStatus; exitPrice?: number; exitT?: number; rResult?: number } => {
          if (tp >= idx) {
            return {
              status: 'WIN',
              exitPrice: f * targetPx,
              exitT: hitT,
              rResult: Number((weight * targetR).toFixed(3)),
            };
          }
          if (slHit) {
            return {
              status: 'LOSS',
              exitPrice: f * SL,
              exitT,
              rResult: -weight,
            };
          }
          if (beHit) {
            return {
              status: 'BE',
              exitPrice: f * E,
              exitT,
              rResult: 0,
            };
          }
          if (tp1StopHit) {
            return {
              status: 'WIN',
              exitPrice: f * tp1,
              exitT,
              rResult: Number((weight * preset.tp1R).toFixed(3)),
            };
          }
          return { status: 'OPEN' };
        };

        const legs: TradeLeg[] = [
          {
            index: 1,
            weight: w1,
            targetPrice: f * tp1,
            targetR: preset.tp1R,
            slPrice: f * leg1Sl,
            ...legOutcome(1, w1, preset.tp1R, tp1, tp1T),
          },
          {
            index: 2,
            weight: w2,
            targetPrice: f * tp2,
            targetR: preset.tp2R,
            slPrice: f * leg12Sl,
            ...legOutcome(2, w2, preset.tp2R, tp2, tp2T),
          },
          {
            index: 3,
            weight: w3,
            targetPrice: f * tp3,
            targetR: preset.tp3R,
            slPrice: f * activeSl,
            ...legOutcome(3, w3, preset.tp3R, tp3, tp3T),
          },
        ];

        const openLegs = legs.filter((l) => l.status === 'OPEN').length;
        const realizedR = Number(
          legs.reduce((sum, l) => sum + (l.rResult ?? 0), 0).toFixed(2)
        );

        baseSetup.tp = tp;
        baseSetup.peakR = peakR;
        baseSetup.exitT = exitT;
        baseSetup.legs = legs;
        baseSetup.openLegs = openLegs;
        baseSetup.beMoved = beArmed;
        baseSetup.beHit = beHit;
        baseSetup.realizedR = realizedR;
        baseSetup.exitR = openLegs === 0 ? realizedR : undefined;

        const status: SetupStatus =
          openLegs > 0
            ? 'ENTERED'
            : realizedR < -1e-6
              ? 'LOSS'
              : 'WIN';
        baseSetup.status = status;

        baseSetup.note = slHit
          ? 'SL hit (-3.0R total)'
          : openLegs === 3
            ? beArmed
              ? `3 legs open · Early BE @ Entry`
              : '3 legs open (SL @ sweep)'
            : openLegs === 2
              ? 'TP1 hit · Legs 2 & 3 @ BE'
              : openLegs === 1
                ? 'TP2 hit · Leg 3 SL @ TP1'
                : tp1StopHit
                  ? `TP2 banked · Leg 3 stopped @ TP1 (${formatR(realizedR, 1)})`
                  : beHit && tp === 0
                    ? 'Stopped at Early BE (0.0R)'
                    : beHit
                      ? `TP${tp} banked · rem. BE (${formatR(realizedR, 1)})`
                      : `All 3 TPs hit (${formatR(realizedR, 1)})`;

        out.push(baseSetup);
        usedForDay = true;
      }

      // Live forming H1 candle currently sweeping PDH/PDL today
      if (curDay === currentDayStart && !invalidatedForDay && !usedForDay) {
        const forming = HAll[HAll.length - 1];
        if (
          forming &&
          forming.t >= currentDayStart &&
          forming.t + 3600 > now &&
          forming.h > pdhPrice &&
          forming.c <= pdhPrice
        ) {
          out.push({
            sym,
            level: levelName,
            dir,
            f,
            dayT: curDay,
            pdh: actualPdh,
            pdl: actualPdl,
            levelPrice: actualLevelPrice,
            prevD1Dir,
            prevD1RangeAtr,
            prevStreak,
            exhaustion,
            sweepH1T: forming.t,
            sweepT: forming.t,
            sweepPrice: f * forming.h,
            tp: 0,
            st: [0, 0, 0, 0],
            status: 'WAIT',
            exitPreset: settings.exitPreset,
            bufferAtr: settings.bufferAtr,
            note: `live H1 candle sweeping ${levelName} — needs wick-only close`,
          });
        }
      }
    }
  }

  out.sort((a, b) => (b.et ?? b.sweepT) - (a.et ?? a.sweepT));
  return { setups: out, levels };
}

export function getDailyActiveSetups(
  s: SymbolState,
  now = Date.now() / 1000,
  skipWithHtf = true
): DailySweepSetup[] {
  return s.dailySet.filter((r) => {
    if (skipWithHtf && r.leo?.htfContext === 'with') return false;
    if (r.status === 'ENTERED') return true;
    if (r.status !== 'WAIT' && r.status !== 'NEAR') return false;
    if (r.st[0] === 0) return r.sweepH1T + 3600 > now;
    if (r.st[2] === 1) {
      const anchor = Math.max(r.cisdBreakT ?? 0, r.fvgT ?? 0) || r.sweepH1T;
      return anchor + (DAILY_RETEST_WAIT_BARS + 3) * 300 > now;
    }
    return r.sweepH1T + 3600 + DAILY_CISD_WAIT_BARS * 300 > now;
  });
}

export function getDailyTrades(
  s: SymbolState,
  cut = getDailyBacktestCut(),
  skipWithHtf = true
): DailySweepSetup[] {
  return s.dailySet.filter(
    (r) =>
      r.et != null &&
      r.et >= cut &&
      (!skipWithHtf || r.leo?.htfContext !== 'with') &&
      (r.status === 'ENTERED' || r.status === 'WIN' || r.status === 'LOSS')
  );
}

export interface DailyPerformanceStats {
  closedTrades: number;
  wins: number; // strictly > 0R
  be: number; // exactly 0R (Early BE scratch)
  losses: number; // strictly < 0R
  open: number;
  totalR: number;
  profitFactor: number | null;
  maxDd: number;
  realWr: number | null; // wins / closed
  decisiveWr: number | null; // wins / (wins + losses)
  nonLossWr: number | null; // (wins + be) / closed
}

export function getDailyStats(trades: DailySweepSetup[]): DailyPerformanceStats {
  const closed = trades
    .filter((t) => t.status === 'WIN' || t.status === 'LOSS')
    .sort((a, b) => (a.et ?? 0) - (b.et ?? 0));
  const open = trades.filter((t) => t.status === 'ENTERED').length;

  let wins = 0;
  let be = 0;
  let losses = 0;
  let gw = 0;
  let gl = 0;
  let net = 0;
  let peak = 0;
  let maxDd = 0;

  for (const t of closed) {
    const r = t.realizedR ?? 0;
    if (r > 1e-6) {
      wins++;
      gw += r;
    } else if (r < -1e-6) {
      losses++;
      gl += Math.abs(r);
    } else {
      be++;
    }
    net += r;
    if (net > peak) peak = net;
    if (peak - net > maxDd) maxDd = peak - net;
  }

  const n = closed.length;
  const dec = wins + losses;
  return {
    closedTrades: n,
    wins,
    be,
    losses,
    open,
    totalR: Number(net.toFixed(1)),
    profitFactor: gl > 0 ? Number((gw / gl).toFixed(2)) : gw > 0 ? Infinity : null,
    maxDd: Number(maxDd.toFixed(1)),
    realWr: n > 0 ? Math.round((100 * wins) / n) : null,
    decisiveWr: dec > 0 ? Math.round((100 * wins) / dec) : null,
    nonLossWr: n > 0 ? Math.round((100 * (wins + be)) / n) : null,
  };
}

export function getDailyLiveRrr(
  setup: DailySweepSetup,
  livePx: number | null | undefined
): { risk: number; liveR: number | null; openWeight: number; floatingR: number | null } | null {
  if (setup.entry == null || setup.sl == null) return null;
  const risk = Math.abs(setup.entry - setup.sl);
  if (!Number.isFinite(risk) || risk <= 0) return null;
  const openWeight = (setup.legs ?? []).reduce(
    (sum, leg) => (leg.status === 'OPEN' ? sum + (leg.weight ?? 1) : sum),
    0
  );
  if (setup.status !== 'ENTERED' || livePx == null || !Number.isFinite(livePx)) {
    return { risk, liveR: null, openWeight, floatingR: null };
  }
  const liveR = setup.dir === 'BUY' ? (livePx - setup.entry) / risk : (setup.entry - livePx) / risk;
  return { risk, liveR, openWeight, floatingR: liveR * openWeight };
}

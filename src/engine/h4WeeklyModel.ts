import type {
  Candle,
  LegStatus,
  SetupStatus,
  SymbolState,
  TradeLeg,
  WeeklySweepSetup,
  WeeklySymbolLevels,
  WinRateStats,
} from '../types/scanner';
import { ATR_PERIOD, formatR, getWeekCut } from './crtModel.ts';

export const WEEKLY_SWEEP_BUFFER_ATR = 0.2;
export const WEEKLY_MAX_RISK_ATR = 4.0;
export const WEEKLY_CISD_WAIT_BARS = 16; // 4h on M15 after H4 sweep candle close
export const WEEKLY_RETEST_WAIT_BARS = 24; // 6h on M15 after FVG forms
export const WEEKLY_TP1_R = 1.0;
export const WEEKLY_TP2_R = 1.5;
export const WEEKLY_TP3_R = 2.0;
export const WEEKLY_TP2_CAP_R = 3.0;
export const WEEKLY_TP3_CAP_R = 4.5;

/** 9-week backtest cutoff matching our verified H4 PWH/PWL study window */
export function getWeeklyBacktestCut(now = Date.now() / 1000): number {
  return getWeekCut(now) - 35 * 86400;
}

/** UTC Monday 00:00 of the week containing epoch seconds `t` */
export function getUtcWeekStart(t: number): number {
  const d = new Date(t * 1000);
  const dy = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dy) / 1000;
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

function buildWeeks(d1: Candle[], h4: Candle[]): Candle[] {
  const src = d1.length >= 10 ? d1 : h4;
  const map = new Map<number, Candle>();
  for (const c of src) {
    const ws = getUtcWeekStart(c.t);
    const prev = map.get(ws);
    if (!prev) {
      map.set(ws, { t: ws, o: c.o, h: c.h, l: c.l, c: c.c });
    } else {
      prev.h = Math.max(prev.h, c.h);
      prev.l = Math.min(prev.l, c.l);
      prev.c = c.c;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.t - b.t);
}

/**
 * Scans H4 PWH/PWL Wick-Only Sweeps (reversal-body close) with M15 Furthest-FVG Retest Entry.
 * Risk model: SL = sweep extreme + 0.2× M15 ATR(14) (capped at 4.0× ATR max risk), 3 legs:
 *   TP1 = 1R, TP2 = 75% of sweep→current-week opposite extreme (capped at 3R),
 *   TP3 = 100% opposite extreme (capped at 4.5R).
 *   (Falls back monotonically to 1.5R / 2R whenever the current week range hasn't expanded past TP1.)
 * BE moves to Entry after TP1. Max 1 entered trade per symbol per level (PWH / PWL) per UTC week.
 */
export function scanWeeklySymbol(
  sym: string,
  h4Raw: Candle[],
  m15Raw: Candle[],
  d1Raw: Candle[],
  now = Date.now() / 1000
): { setups: WeeklySweepSetup[]; levels?: WeeklySymbolLevels } {
  const weeks = buildWeeks(d1Raw, h4Raw);
  const currentWeekStart = getUtcWeekStart(now);

  // Determine current week's PWH / PWL & live status even if M15 is still loading
  let levels: WeeklySymbolLevels | undefined;
  const priorWeek = [...weeks].reverse().find((w) => w.t < currentWeekStart);
  if (priorWeek) {
    const closedCurH4 = h4Raw.filter(
      (x) => x.t >= currentWeekStart && x.t < currentWeekStart + 7 * 86400 && x.t + 14400 <= now
    );
    let pwhInvalidated = false;
    let pwlInvalidated = false;
    let pwhSwept = false;
    let pwlSwept = false;
    for (const c of closedCurH4) {
      if (!pwhInvalidated) {
        if (c.h > priorWeek.h && c.c > priorWeek.h) pwhInvalidated = true;
        else if (c.h > priorWeek.h) pwhSwept = true;
      }
      if (!pwlInvalidated) {
        if (c.l < priorWeek.l && c.c < priorWeek.l) pwlInvalidated = true;
        else if (c.l < priorWeek.l) pwlSwept = true;
      }
    }
    levels = {
      weekT: currentWeekStart,
      pwh: priorWeek.h,
      pwl: priorWeek.l,
      pwhInvalidated,
      pwlInvalidated,
      pwhSwept,
      pwlSwept,
    };
  }

  const h4Closed = h4Raw.filter((x) => x.t + 14400 <= now);
  const m15Closed = m15Raw.filter((x) => x.t + 900 <= now);
  if (h4Closed.length < 10 || m15Closed.length < 50 || weeks.length < 2) {
    return { setups: [], levels };
  }

  const m15Atr = calcATR(m15Closed, ATR_PERIOD);
  const m15Start = m15Closed[0].t;
  const out: WeeklySweepSetup[] = [];

  for (const f of [1, -1] as const) {
    // Sell-frame: f=1 inspects PWH sweeps for SELL; f=-1 mirrors prices to inspect PWL sweeps for BUY
    const H = f === 1 ? h4Closed : mir(h4Closed);
    const M = f === 1 ? m15Closed : mir(m15Closed);
    const W = f === 1 ? weeks : mir(weeks);
    const HAll = f === 1 ? h4Raw : mir(h4Raw);

    const levelName: 'PWH' | 'PWL' = f === 1 ? 'PWH' : 'PWL';
    const dir = f === 1 ? 'SELL' : 'BUY';

    for (let wi = 1; wi < W.length; wi++) {
      const curWk = W[wi].t;
      if (curWk + 7 * 86400 < m15Start) continue;
      const pwhPrice = W[wi - 1].h; // sell-frame level (PWH for SELL, -PWL for BUY)
      const actualPwh = weeks[wi - 1].h;
      const actualPwl = weeks[wi - 1].l;
      const actualLevelPrice = f === 1 ? actualPwh : actualPwl;

      const wkH4 = H.filter(
        (x) => x.t >= curWk && x.t < curWk + 7 * 86400 && x.t >= m15Start
      );

      let invalidatedForWeek = false;
      let usedForWeek = false;

      for (let hi = 0; hi < wkH4.length; hi++) {
        if (invalidatedForWeek || usedForWeek) break;
        const h4 = wkH4[hi];
        if (h4.h <= pwhPrice) continue;
        if (h4.c > pwhPrice) {
          invalidatedForWeek = true;
          break;
        }
        // Require H4 sweep candle body to close in the reversal direction (bearish on PWH, bullish on PWL)
        if (h4.c >= h4.o) continue;

        // Confirmed H4 wick-only reversal-body sweep!
        const k0 = lb(M, h4.t);
        const kEndH4 = h4.t + 14400;
        let extK = -1;
        let extH = -1e18;
        for (let k = k0; k < M.length && M[k].t < kEndH4; k++) {
          if (M[k].h > pwhPrice && M[k].h > extH) {
            extH = M[k].h;
            extK = k;
          }
        }
        if (extK < 0) continue;

        // M15 CISD level = open of consecutive delivery candles into sweep extreme
        let sIdx = extK;
        if (M[sIdx].c < M[sIdx].o) sIdx--;
        if (sIdx < 0) sIdx = extK;
        let st = sIdx;
        while (st > 0 && M[st - 1].c > M[st - 1].o && M[st - 1].t >= h4.t - 4 * 900) {
          st--;
        }
        const cisd = M[st].o;
        const cisdT = M[st].t;

        const baseSetup: WeeklySweepSetup = {
          sym,
          level: levelName,
          dir,
          f,
          weekT: curWk,
          pwh: actualPwh,
          pwl: actualPwl,
          levelPrice: actualLevelPrice,
          sweepH4T: h4.t,
          sweepT: M[extK].t,
          sweepPrice: f * extH,
          cisdT,
          cisd: f * cisd,
          tp: 0,
          st: [1, 0, 0, 0],
          status: 'WAIT',
          note: `H4 wick swept ${levelName} — awaiting M15 CISD`,
        };

        // Wait up to WEEKLY_CISD_WAIT_BARS M15 bars after H4 sweep candle close for the FIRST CISD break
        const cisdDeadlineT = kEndH4 + WEEKLY_CISD_WAIT_BARS * 900;
        let brkK = -1;
        let jj = -1;
        let fvg: [number, number] | null = null;
        let sweptCloseAt: number | undefined;
        let noFvgAt: number | undefined;

        for (let k = extK + 1; k < M.length && M[k].t < cisdDeadlineT; k++) {
          const m = M[k];
          if (m.c > pwhPrice || m.c > extH) {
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
              if (
                M[q - 1] &&
                M[q + 1] &&
                M[q].c < M[q].o &&
                M[q - 1].l > M[q + 1].h
              ) {
                cands.push({ lo: M[q + 1].h, hi: M[q - 1].l, q });
              }
            }
            if (cands.length === 0) {
              if (!M[k + 1]) break;
              noFvgAt = m.t;
              break;
            }
            // Furthest FVG = closest to the sweep extreme (highest hi in sell-frame)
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
          baseSetup.note = `M15 closed beyond ${levelName} / sweep extreme`;
          out.push(baseSetup);
          continue;
        }
        if (noFvgAt != null) {
          baseSetup.exitT = noFvgAt;
          baseSetup.status = 'INVALID';
          baseSetup.note = 'no FVG on first M15 CISD break';
          out.push(baseSetup);
          continue;
        }
        if (brkK < 0 || !fvg) {
          if (now >= cisdDeadlineT) {
            baseSetup.exitT = cisdDeadlineT;
            baseSetup.status = 'EXPIRED';
            baseSetup.note = 'no M15 CISD break in window';
          }
          out.push(baseSetup);
          continue;
        }

        const [fl, fh] = fvg;
        baseSetup.st[1] = 1;
        baseSetup.st[2] = 1;
        baseSetup.cisdBreakT = M[brkK].t;
        baseSetup.fvgT = M[jj].t;
        const actualFvg: [number, number] = [f * fl, f * fh].sort((a, b) => a - b) as [
          number,
          number,
        ];
        baseSetup.fvg = actualFvg;

        // Helper to compute sweeping-week opposite extreme up to `refIdx` (zero lookahead)
        const wkStartIdx = lb(M, curWk);
        const computeTargets = (entryPx: number, riskAmt: number, refIdx: number) => {
          let curWkLow = Infinity;
          for (let i = wkStartIdx; i <= refIdx && i < M.length; i++) {
            if (M[i].l < curWkLow) curWkLow = M[i].l;
          }
          const rangeDist = Number.isFinite(curWkLow) ? extH - curWkLow : 0;
          const cap2Px = entryPx - WEEKLY_TP2_CAP_R * riskAmt;
          const cap3Px = entryPx - WEEKLY_TP3_CAP_R * riskAmt;
          const rawTp2 = rangeDist > 0 ? extH - 0.75 * rangeDist : NaN;
          const rawTp3 = rangeDist > 0 ? curWkLow : NaN;
          const cappedTp2 = Number.isFinite(rawTp2) ? Math.max(rawTp2, cap2Px) : NaN;
          const cappedTp3 = Number.isFinite(rawTp3) ? Math.max(rawTp3, cap3Px) : NaN;

          const tp1Val = entryPx - WEEKLY_TP1_R * riskAmt;
          const useRange2 = Number.isFinite(cappedTp2) && cappedTp2 < tp1Val;
          const tp2Val = useRange2 ? cappedTp2 : entryPx - WEEKLY_TP2_R * riskAmt;
          const isCapped2 = useRange2 && rawTp2 < cap2Px;

          const useRange3 = Number.isFinite(cappedTp3) && cappedTp3 < tp2Val;
          const tp3Val = useRange3 ? cappedTp3 : entryPx - WEEKLY_TP3_R * riskAmt;
          const isCapped3 = useRange3 && rawTp3 < cap3Px;

          const tp1RVal = WEEKLY_TP1_R;
          const tp2RVal = Number(((entryPx - tp2Val) / riskAmt).toFixed(2));
          const tp3RVal = Number(((entryPx - tp3Val) / riskAmt).toFixed(2));

          return {
            tp1: tp1Val,
            tp2: tp2Val,
            tp3: tp3Val,
            tp1R: tp1RVal,
            tp2R: tp2RVal,
            tp3R: tp3RVal,
            tp2Label: !useRange2 ? '1.5R' : isCapped2 ? 'Cap 3R' : '75% Wk',
            tp3Label: !useRange3 ? '2.0R' : isCapped3 ? 'Cap 4.5R' : `Wk ${f === 1 ? 'Low' : 'High'}`,
            weekRangeOpposite: Number.isFinite(curWkLow) ? f * curWkLow : undefined,
          };
        };

        // Preview risk/targets based on midpoint of furthest FVG while pending
        const startQ = Math.max(brkK, jj) + 2;
        const retestDeadlineT = (M[startQ - 1]?.t ?? M[brkK].t) + WEEKLY_RETEST_WAIT_BARS * 900;
        const previewAtr =
          m15Atr[Math.max(0, Math.min(m15Atr.length - 1, brkK))] || Math.max(extH - fl, 1e-6);
        const previewE = (fl + fh) / 2;
        const previewSl = extH + WEEKLY_SWEEP_BUFFER_ATR * previewAtr;
        const previewRisk = Math.max(previewSl - previewE, 1e-9);
        const previewTps = computeTargets(previewE, previewRisk, M.length - 1);
        baseSetup.atr = previewAtr;
        baseSetup.sl = f * previewSl;
        baseSetup.tp1 = f * previewTps.tp1;
        baseSetup.tp2 = f * previewTps.tp2;
        baseSetup.tp3 = f * previewTps.tp3;
        baseSetup.tp1R = previewTps.tp1R;
        baseSetup.tp2R = previewTps.tp2R;
        baseSetup.tp3R = previewTps.tp3R;
        baseSetup.tp2Label = previewTps.tp2Label;
        baseSetup.tp3Label = previewTps.tp3Label;
        baseSetup.weekRangeOpposite = previewTps.weekRangeOpposite;

        // Scan up to WEEKLY_RETEST_WAIT_BARS M15 bars for FVG retest entry
        let qEntry = -1;
        let E = 0;
        let invalidatedAt: number | undefined;
        const maxQ = Math.min(M.length, startQ + WEEKLY_RETEST_WAIT_BARS);

        for (let q = startQ; q < maxQ; q++) {
          const m = M[q];
          if (m.c > fh || m.c > pwhPrice) {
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
          baseSetup.note = `closed beyond ${levelName} / M15 FVG`;
          out.push(baseSetup);
          continue;
        }

        if (qEntry < 0) {
          if (now >= retestDeadlineT || maxQ - startQ >= WEEKLY_RETEST_WAIT_BARS) {
            baseSetup.exitT = retestDeadlineT;
            baseSetup.status = 'EXPIRED';
            baseSetup.note = 'no M15 FVG retest in window';
            out.push(baseSetup);
            continue;
          }
          const lastC = M[M.length - 1].c;
          const dist = fl - lastC;
          const isNear = dist >= 0 && dist <= 0.5 * previewRisk;
          baseSetup.status = isNear ? 'NEAR' : 'WAIT';
          baseSetup.note = `waiting furthest M15 FVG retest (${levelName} wick)`;
          out.push(baseSetup);
          continue;
        }

        // Entered trade!
        const atr = m15Atr[Math.max(0, qEntry)] || previewAtr;
        if (!Number.isFinite(atr) || atr <= 0) continue;
        const SL = extH + WEEKLY_SWEEP_BUFFER_ATR * atr;
        const risk = SL - E;
        if (risk <= 0) continue;
        if (risk > WEEKLY_MAX_RISK_ATR * atr) {
          baseSetup.exitT = M[qEntry].t;
          baseSetup.status = 'INVALID';
          baseSetup.note = `SL risk ${(risk / atr).toFixed(1)}× ATR exceeds ${WEEKLY_MAX_RISK_ATR.toFixed(1)}× cap`;
          out.push(baseSetup);
          continue;
        }

        const tps = computeTargets(E, risk, qEntry);
        const { tp1, tp2, tp3, tp1R, tp2R, tp3R } = tps;

        baseSetup.st[3] = 1;
        baseSetup.et = M[qEntry].t;
        baseSetup.entry = f * E;
        baseSetup.sl = f * SL;
        baseSetup.atr = atr;
        baseSetup.tp1 = f * tp1;
        baseSetup.tp2 = f * tp2;
        baseSetup.tp3 = f * tp3;
        baseSetup.tp1R = tp1R;
        baseSetup.tp2R = tp2R;
        baseSetup.tp3R = tp3R;
        baseSetup.tp2Label = tps.tp2Label;
        baseSetup.tp3Label = tps.tp3Label;
        baseSetup.weekRangeOpposite = tps.weekRangeOpposite;

        // Simulate 3 legs: move SL to Entry (BE) after TP1, then trail Leg 3 SL to TP1 after TP2
        let tp = 0;
        let peakR = 0;
        let slHit = false;
        let beHit = false;
        let tp1StopHit = false;
        let slPrice = SL;
        let stopKind: 'SL' | 'BE' | 'TP1' = 'SL';
        let exitT: number | undefined;
        let tp1T: number | undefined;
        let tp2T: number | undefined;
        let tp3T: number | undefined;

        // Defensive check on entry bar: if price spiked straight through SL on the fill bar, count SL hit immediately
        if (M[qEntry].h >= SL) {
          slHit = true;
          exitT = M[qEntry].t;
        } else {
          for (let q = qEntry + 1; q < M.length; q++) {
            const m = M[q];
            if (m.h >= slPrice) {
              if (stopKind === 'SL') slHit = true;
              else if (stopKind === 'BE') beHit = true;
              else tp1StopHit = true;
              exitT = m.t;
              break;
            }
            const favR = (E - m.l) / risk;
            if (favR > peakR) peakR = favR;

            if (tp < 1 && m.l <= tp1) {
              tp = 1;
              tp1T = m.t;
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

        const beMoved = tp >= 1;
        const activeSl = tp >= 2 ? tp1 : tp >= 1 ? E : SL;
        const leg2Sl = tp >= 1 ? E : SL;
        baseSetup.activeSl = f * activeSl;

        const legOutcome = (
          idx: 1 | 2 | 3
        ): { status: LegStatus; exitPrice?: number; exitT?: number; rResult?: number } => {
          if (idx === 1 && tp >= 1) return { status: 'WIN', exitPrice: f * tp1, exitT: tp1T, rResult: tp1R };
          if (idx === 2 && tp >= 2) return { status: 'WIN', exitPrice: f * tp2, exitT: tp2T, rResult: tp2R };
          if (idx === 3 && tp >= 3) return { status: 'WIN', exitPrice: f * tp3, exitT: tp3T, rResult: tp3R };
          if (slHit) return { status: 'LOSS', exitPrice: f * SL, exitT, rResult: -1 };
          if (beHit) return { status: 'BE', exitPrice: f * E, exitT, rResult: 0 };
          if (tp1StopHit) return { status: 'WIN', exitPrice: f * tp1, exitT, rResult: tp1R };
          return { status: 'OPEN' };
        };

        const legs: TradeLeg[] = [
          { index: 1, targetPrice: f * tp1, targetR: tp1R, slPrice: f * SL, ...legOutcome(1) },
          { index: 2, targetPrice: f * tp2, targetR: tp2R, slPrice: f * leg2Sl, ...legOutcome(2) },
          { index: 3, targetPrice: f * tp3, targetR: tp3R, slPrice: f * activeSl, ...legOutcome(3) },
        ];

        const openLegs = legs.filter((l) => l.status === 'OPEN').length;
        const realizedR = legs.reduce((sum, l) => sum + (l.rResult ?? 0), 0);

        baseSetup.tp = tp;
        baseSetup.peakR = peakR;
        baseSetup.exitT = exitT;
        baseSetup.legs = legs;
        baseSetup.openLegs = openLegs;
        baseSetup.beMoved = beMoved;
        baseSetup.beHit = beHit;
        baseSetup.realizedR = realizedR;
        baseSetup.exitR = openLegs === 0 ? realizedR : undefined;

        const status: SetupStatus =
          openLegs > 0 ? 'ENTERED' : realizedR < 0 ? 'LOSS' : 'WIN';
        baseSetup.status = status;
        baseSetup.note = slHit
          ? 'SL hit (3 legs × -1R)'
          : openLegs === 3
            ? '3 legs open (SL @ sweep)'
            : openLegs === 2
              ? 'TP1 hit · Legs 2 & 3 @ BE'
              : openLegs === 1
                ? 'TP2 hit · Leg 3 SL @ TP1'
                : tp1StopHit
                  ? `TP2 closed · Leg 3 stopped @ TP1 (${formatR(realizedR, 1)})`
                  : beHit
                    ? `TP${tp} closed · rem. stopped BE (${formatR(realizedR, 1)})`
                    : `All 3 TPs hit (${formatR(realizedR, 1)})`;

        out.push(baseSetup);
        usedForWeek = true;
      }

      // Check live forming H4 bar for current week if level hasn't been invalidated or traded yet
      if (curWk === currentWeekStart && !invalidatedForWeek && !usedForWeek) {
        const forming = HAll[HAll.length - 1];
        if (forming && forming.t >= currentWeekStart && forming.t + 14400 > now && forming.h > pwhPrice && forming.c <= pwhPrice) {
          out.push({
            sym,
            level: levelName,
            dir,
            f,
            weekT: curWk,
            pwh: actualPwh,
            pwl: actualPwl,
            levelPrice: actualLevelPrice,
            sweepH4T: forming.t,
            sweepT: forming.t,
            sweepPrice: f * forming.h,
            tp: 0,
            st: [0, 0, 0, 0],
            status: 'WAIT',
            note: `live H4 candle sweeping ${levelName} — needs ${dir === 'BUY' ? 'bullish' : 'bearish'} wick-only close`,
          });
        }
      }
    }
  }

  out.sort((a, b) => (b.et ?? b.sweepT) - (a.et ?? a.sweepT));
  return { setups: out, levels };
}

export function getWeeklyActiveSetups(
  s: SymbolState,
  now = Date.now() / 1000,
  skipWithHtf = true
): WeeklySweepSetup[] {
  return s.weeklySet.filter((r) => {
    if (skipWithHtf && r.leo?.htfContext === 'with') return false;
    if (r.status === 'ENTERED') return true;
    if (r.status !== 'WAIT' && r.status !== 'NEAR') return false;
    // Allow forming H4 sweep or setups inside their CISD/retest window
    if (r.st[0] === 0) return r.sweepH4T + 14400 > now;
    if (r.st[2] === 1) {
      const anchor = Math.max(r.cisdBreakT ?? 0, r.fvgT ?? 0) || r.sweepH4T;
      return anchor + (WEEKLY_RETEST_WAIT_BARS + 3) * 900 > now;
    }
    return r.sweepH4T + 14400 + WEEKLY_CISD_WAIT_BARS * 900 > now;
  });
}

export function getWeeklyTrades(
  s: SymbolState,
  cut = getWeeklyBacktestCut(),
  skipWithHtf = true
): WeeklySweepSetup[] {
  return s.weeklySet.filter(
    (r) =>
      r.et != null &&
      r.et >= cut &&
      (!skipWithHtf || r.leo?.htfContext !== 'with') &&
      (r.status === 'ENTERED' || r.status === 'WIN' || r.status === 'LOSS')
  );
}

export function getWeeklyStats(trades: WeeklySweepSetup[]): WinRateStats {
  let w = 0;
  let l = 0;
  let be = 0;
  let o = 0;
  let totalR = 0;
  for (const r of trades) {
    if (r.legs && r.legs.length > 0) {
      for (const leg of r.legs) {
        if (leg.status === 'WIN') w++;
        else if (leg.status === 'LOSS') l++;
        else if (leg.status === 'BE') be++;
        else o++;
      }
      totalR += r.realizedR ?? 0;
    }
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

export function getWeeklyTradeLevelStats(trades: WeeklySweepSetup[]): {
  closedTrades: number;
  tradeWins: number;
  anyTpTrades: number;
  tradeWr: number | null;
  anyTpPct: number | null;
} {
  const closed = trades.filter((t) => t.status === 'WIN' || t.status === 'LOSS');
  const tradeWins = closed.filter((t) => t.status === 'WIN').length;
  const anyTpTrades = closed.filter((t) => t.tp >= 1).length;
  return {
    closedTrades: closed.length,
    tradeWins,
    anyTpTrades,
    tradeWr: closed.length > 0 ? Math.round((100 * tradeWins) / closed.length) : null,
    anyTpPct: closed.length > 0 ? Math.round((100 * anyTpTrades) / closed.length) : null,
  };
}

export function getWeeklyLiveRrr(
  setup: WeeklySweepSetup,
  livePx: number | null | undefined
): { risk: number; liveR: number | null } | null {
  if (setup.entry == null || setup.sl == null) return null;
  const risk = Math.abs(setup.entry - setup.sl);
  if (!Number.isFinite(risk) || risk <= 0) return null;
  if (setup.status !== 'ENTERED' || livePx == null || !Number.isFinite(livePx)) {
    return { risk, liveR: null };
  }
  const liveR = setup.dir === 'BUY' ? (livePx - setup.entry) / risk : (setup.entry - livePx) / risk;
  return { risk, liveR };
}

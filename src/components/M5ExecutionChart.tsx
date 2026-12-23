import React, { useMemo } from 'react';
import {
  RETEST_WINDOW,
  formatPrice,
  formatR,
  formatUtcTime,
  getLiveTradeRrr,
} from '../engine/crtModel';
import { computeM5PostSweepStructure } from '../engine/iwrzEngine';
import {
  CHART_COLORS,
  ChartGrid,
  ChartLevelAxis,
  ChartMarkerPill,
  computeCenteredWindow,
  computeDeoverlappedTags,
  type LevelTagItem,
} from './chartHelpers';
import type { Candle, CrtSetup } from '../types/scanner';

interface M5ExecutionChartProps {
  symbolName: string;
  m5: Candle[];
  setup: CrtSetup | null;
  livePx: number | null;
}

const isFiniteNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const SVG_WIDTH = 960;
const SVG_HEIGHT = 390;
const PAD_LEFT = 20;
const PAD_RIGHT = 132;
const PAD_TOP = 30;
const PAD_BOTTOM = 32;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
const PILL_W = 118;

export const M5ExecutionChart: React.FC<M5ExecutionChartProps> = ({
  symbolName,
  m5,
  setup,
  livePx,
}) => {
  const { candles, coversSetup, isFallback } = useMemo(() => {
    if (m5.length === 0) {
      return { candles: [] as Candle[], coversSetup: false, isFallback: true };
    }
    if (!setup) {
      return { candles: m5.slice(-48), coversSetup: false, isFallback: true };
    }
    const focusStart = setup.t1;
    const winEndT = setup.t2 + 3600 + RETEST_WINDOW;
    const afterEntryEnd = setup.et ? Math.max(winEndT, setup.et + 10 * 300) : winEndT;
    const focusEnd = setup.exitT ? Math.max(afterEntryEnd, setup.exitT + 4 * 300) : afterEntryEnd;

    const { slice, coversRange } = computeCenteredWindow(m5, focusStart, focusEnd, 96, 6);
    if (!coversRange || slice.length === 0) {
      return { candles: m5.slice(-56), coversSetup: false, isFallback: true };
    }
    return { candles: slice, coversSetup: true, isFallback: false };
  }, [m5, setup]);

  const rrr = useMemo(
    () => (setup ? getLiveTradeRrr(setup, livePx) : null),
    [livePx, setup]
  );

  const m5Structure = useMemo(
    () => (setup && coversSetup ? computeM5PostSweepStructure(m5, setup) : null),
    [coversSetup, m5, setup]
  );

  const chartBounds = useMemo(() => {
    if (candles.length === 0) return null;
    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of candles) {
      if (isFiniteNum(c.l) && c.l < minP) minP = c.l;
      if (isFiniteNum(c.h) && c.h > maxP) maxP = c.h;
    }
    if (setup && coversSetup) {
      const lv = setup.lv;
      const points = [
        lv.c1h,
        lv.c1l,
        lv.sweep,
        lv.cisd,
        lv.entry,
        lv.sl,
        lv.tp1,
        lv.tp2,
        lv.tp3,
        lv.fvg?.[0],
        lv.fvg?.[1],
        lv.ez?.[0],
        lv.ez?.[1],
        m5Structure?.activeZone?.zLo,
        m5Structure?.activeZone?.zHi,
      ].filter(isFiniteNum);
      for (const p of points) {
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      }
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return null;
    const span = maxP - minP;
    const pad = span > 0 ? span * 0.09 : Math.abs(maxP) * 0.001 || 1e-5;
    return { min: minP - pad, max: maxP + pad };
  }, [candles, coversSetup, m5Structure, setup]);

  const yOf = (price: number) => {
    if (!chartBounds || chartBounds.max === chartBounds.min) return PAD_TOP;
    return PAD_TOP + ((chartBounds.max - price) / (chartBounds.max - chartBounds.min)) * PLOT_H;
  };

  // Helper to locate candle center X coordinate for a given timestamp
  const idxOfTime = (t?: number): number => {
    if (t == null || candles.length === 0) return -1;
    let best = -1;
    for (let i = 0; i < candles.length; i++) {
      if (candles[i].t === t) return i;
      if (candles[i].t <= t) best = i;
    }
    return best;
  };

  const step = candles.length > 0 ? PLOT_W / candles.length : 0;
  const cxOf = (idx: number) => PAD_LEFT + idx * step + step * 0.5;

  // Session bands: C1, C2, C3, C4
  const sessionBands = useMemo(() => {
    if (!setup || !coversSetup || candles.length === 0) return [];
    const defs = [
      { key: 'C1', start: setup.t1, end: setup.t2, color: '#3b82f6', labelColor: '#60a5fa' },
      { key: 'C2', start: setup.t2, end: setup.t2 + 3600, color: '#f5b942', labelColor: '#f5b942' },
      { key: 'C3', start: setup.t2 + 3600, end: setup.t2 + 7200, color: '#22c28a', labelColor: '#22c28a' },
      {
        key: 'C4',
        start: setup.t2 + 7200,
        end: setup.t2 + 3600 + RETEST_WINDOW,
        color: '#a78bfa',
        labelColor: '#c084fc',
      },
    ];
    return defs
      .filter((d) => d.end > d.start)
      .map((d) => {
        const iStart = candles.findIndex((c) => c.t >= d.start);
        if (iStart === -1) return null;
        let iEnd = -1;
        for (let i = iStart; i < candles.length; i++) {
          if (candles[i].t < d.end) iEnd = i;
          else break;
        }
        if (iEnd === -1) return null;
        const x1 = PAD_LEFT + iStart * step;
        const x2 = PAD_LEFT + (iEnd + 1) * step;
        return { ...d, x: x1, w: x2 - x1 };
      })
      .filter((b): b is NonNullable<typeof b> => b != null);
  }, [candles, coversSetup, setup, step]);

  const levelLines = useMemo(() => {
    if (!setup || !coversSetup || !chartBounds) return [];
    const lv = setup.lv;
    const span = chartBounds.max - chartBounds.min;
    const projectY = (price: number) =>
      span === 0 ? PAD_TOP : PAD_TOP + ((chartBounds.max - price) / span) * PLOT_H;

    const c1Key = setup.dir === 'BUY' ? lv.c1l : lv.c1h;
    const raw: LevelTagItem[] = [];

    if (isFiniteNum(c1Key)) {
      raw.push({
        key: 'c1ext',
        label: setup.dir === 'BUY' ? 'C1L' : 'C1H',
        price: c1Key,
        stroke: '#60a5fa',
        textFill: '#7ab3ff',
        dash: '2 3',
        opacity: 0.85,
      });
    }
    if (isFiniteNum(lv.cisd)) {
      raw.push({
        key: 'cisd',
        label: 'CISD',
        price: lv.cisd,
        stroke: '#f5b942',
        textFill: '#fcd36a',
        dash: '3 3',
      });
    }
    if (isFiniteNum(lv.entry)) {
      raw.push({
        key: 'entry',
        label: setup.beMoved ? 'BE' : 'IN',
        price: lv.entry,
        stroke: setup.beMoved ? '#c084fc' : '#3b82f6',
        textFill: setup.beMoved ? '#e9d5ff' : '#7ab3ff',
        strokeWidth: 1.4,
      });
    }
    if (isFiniteNum(lv.sl)) {
      raw.push({
        key: 'sl',
        label: 'SL',
        price: lv.sl,
        stroke: '#ff5a7a',
        textFill: '#ff7a95',
        dash: '5 3',
        strokeWidth: 1.25,
      });
    }
    if (isFiniteNum(lv.tp1)) {
      raw.push({
        key: 'tp1',
        label: 'TP1',
        price: lv.tp1,
        stroke: '#26d99a',
        textFill: '#3fe8ae',
        dash: '4 3',
      });
    }
    if (isFiniteNum(lv.tp2)) {
      raw.push({
        key: 'tp2',
        label: 'TP2',
        price: lv.tp2,
        stroke: '#26d99a',
        textFill: '#3fe8ae',
        dash: '3 3',
        opacity: 0.85,
      });
    }
    if (isFiniteNum(lv.tp3)) {
      raw.push({
        key: 'tp3',
        label: 'TP3',
        price: lv.tp3,
        stroke: '#26d99a',
        textFill: '#3fe8ae',
        dash: '2 3',
        opacity: 0.72,
      });
    }

    return computeDeoverlappedTags(
      raw,
      projectY,
      PAD_TOP,
      PAD_TOP + PLOT_H,
      PAD_TOP + 8,
      SVG_HEIGHT - PAD_BOTTOM - 8,
      18
    );
  }, [chartBounds, coversSetup, setup]);

  const sweepIdx = coversSetup && setup?.sweepT != null ? idxOfTime(setup.sweepT) : -1;
  const dispIdx = coversSetup && setup?.dispT != null ? idxOfTime(setup.dispT) : -1;
  const fvgIdx = coversSetup && setup?.fvgT != null ? idxOfTime(setup.fvgT) : dispIdx;
  const entryIdx = coversSetup && setup?.et != null ? idxOfTime(setup.et) : -1;
  const tp1Idx = coversSetup && setup?.tp1T != null ? idxOfTime(setup.tp1T) : -1;
  const exitIdx = coversSetup && setup?.exitT != null ? idxOfTime(setup.exitT) : -1;

  // Pick up to 5 bottom time axis labels
  const timeTicks = useMemo(() => {
    if (candles.length === 0) return [];
    const count = Math.min(5, candles.length);
    const out: Array<{ idx: number; label: string }> = [];
    for (let i = 0; i < count; i++) {
      const idx = count === 1 ? 0 : Math.round((i / (count - 1)) * (candles.length - 1));
      out.push({
        idx,
        label: new Date(candles[idx].t * 1000).toISOString().slice(11, 16) + 'Z',
      });
    }
    return out;
  }, [candles]);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5b6b82]">
        <span>
          {coversSetup && setup
            ? `M5 Execution (C1 → C2 → C3${RETEST_WINDOW > 3600 ? ' → C4' : ''} · ${candles.length} candles)`
            : `M5 Price Action (Last ${candles.length} candles${
                setup && isFallback ? ' · Setup outside cached M5 history' : ''
              })`}
        </span>
        {setup && rrr && (
          <span className="font-mono tabular-nums text-[#cbd5e1]">
            {setup.status === 'ENTERED' && rrr.liveR != null ? (
              <>
                {setup.beMoved && setup.openLegs != null ? (
                  <>
                    <strong className="text-[#22c28a]">TP2 closed ({formatR(setup.realizedR ?? 0, 1)})</strong>
                    {' · '}
                    <strong className="text-[#c084fc]">L3 open (SL→BE)</strong>
                    {' · '}
                  </>
                ) : (setup.openLegs ?? 3) < 3 ? (
                  <>
                    <strong className="text-[#22c28a]">TP1 closed ({formatR(setup.realizedR ?? 0, 1)})</strong>
                    {' · '}
                    <strong className="text-[#c084fc]">{setup.openLegs} open (SL 2×)</strong>
                    {' · '}
                  </>
                ) : null}
                Live{' '}
                <strong className={rrr.liveR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'}>
                  {formatR(rrr.liveR)}
                </strong>
                {' · '}Peak <strong className="text-[#22c28a]">{formatR(rrr.peakR)}</strong>
              </>
            ) : setup.status === 'WIN' ? (
              <>
                Hit <strong className="text-[#22c28a]">
                  TP{setup.tp} ({setup.realizedR != null ? formatR(setup.realizedR, 1) : `+${setup.tp}R`})
                </strong>
                {setup.beHit && ' · L3 BE'}
              </>
            ) : setup.status === 'LOSS' ? (
              <>
                Result <strong className="text-[#f0506e]">{formatR(setup.realizedR ?? -3, 1)}</strong>
                {rrr.peakR > 0 && ` · Peak before SL ${formatR(rrr.peakR)}`}
              </>
            ) : null}
          </span>
        )}
      </div>

      <div className="mx-auto rounded-xl border border-[#1f2d42] bg-[#080c14] p-2.5 sm:p-3">
        {candles.length > 0 && chartBounds ? (
          <svg
            viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
            preserveAspectRatio="xMidYMid meet"
            className="mx-auto block h-auto w-full select-none"
            role="img"
            aria-label={`${symbolName} M5 C1 to C2 to C3 execution chart`}
          >
            {/* Plot well & 5 crisp horizontal grid lines */}
            <ChartGrid
              padL={PAD_LEFT}
              padT={PAD_TOP}
              plotW={PLOT_W}
              plotH={PLOT_H}
              minP={chartBounds.min}
              maxP={chartBounds.max}
              occupiedYs={levelLines.map((l) => l.tagY)}
              ticks={5}
            />

            {/* C1 / C2 / C3 / C4 phase bands */}
            {sessionBands.map((b, i) => (
              <g key={b.key}>
                <rect
                  x={b.x}
                  y={PAD_TOP}
                  width={b.w}
                  height={PLOT_H}
                  fill={b.color}
                  fillOpacity="0.065"
                />
                {i > 0 && (
                  <line
                    x1={b.x}
                    y1={PAD_TOP}
                    x2={b.x}
                    y2={PAD_TOP + PLOT_H}
                    stroke="#2c3d57"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                )}
                {b.w >= 26 && (
                  <g>
                    <rect
                      x={b.x + b.w / 2 - 14}
                      y={PAD_TOP - 21}
                      width={28}
                      height={15}
                      rx="3"
                      fill={CHART_COLORS.pillBg}
                      stroke={b.labelColor}
                      strokeOpacity="0.7"
                      strokeWidth="0.9"
                    />
                    <text
                      x={b.x + b.w / 2}
                      y={PAD_TOP - 10}
                      textAnchor="middle"
                      fill={b.labelColor}
                      fontSize="10"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      {b.key}
                    </text>
                  </g>
                )}
              </g>
            ))}

            {/* FVG zone starting from displacement FVG candle */}
            {coversSetup &&
              setup?.lv.fvg &&
              isFiniteNum(setup.lv.fvg[0]) &&
              isFiniteNum(setup.lv.fvg[1]) && (() => {
                const startX = fvgIdx >= 0 ? cxOf(fvgIdx) : PAD_LEFT;
                const w = Math.max(8, SVG_WIDTH - PAD_RIGHT - startX);
                const yTop = Math.min(yOf(setup.lv.fvg[0]), yOf(setup.lv.fvg[1]));
                const h = Math.max(3, Math.abs(yOf(setup.lv.fvg[0]) - yOf(setup.lv.fvg[1])));
                return (
                  <g>
                    <rect
                      x={startX}
                      y={yTop}
                      width={w}
                      height={h}
                      fill="#3b82f6"
                      fillOpacity="0.16"
                      stroke="#60a5fa"
                      strokeOpacity="0.5"
                      strokeWidth="1"
                    />
                    {w >= 34 && (
                      <text
                        x={startX + 5}
                        y={Math.max(PAD_TOP + 12, yTop + 11)}
                        fill="#7ab3ff"
                        fontSize="8.5"
                        fontWeight="700"
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      >
                        FVG
                      </text>
                    )}
                  </g>
                );
              })()}

            {/* Entry Zone (OTE ∩ FVG/CISD) */}
            {coversSetup &&
              setup?.lv.ez &&
              isFiniteNum(setup.lv.ez[0]) &&
              isFiniteNum(setup.lv.ez[1]) && (() => {
                const startX = dispIdx >= 0 ? cxOf(dispIdx) : PAD_LEFT;
                const w = Math.max(8, SVG_WIDTH - PAD_RIGHT - startX);
                const yTop = Math.min(yOf(setup.lv.ez[0]), yOf(setup.lv.ez[1]));
                const h = Math.max(3, Math.abs(yOf(setup.lv.ez[0]) - yOf(setup.lv.ez[1])));
                return (
                  <rect
                    x={startX}
                    y={yTop}
                    width={w}
                    height={h}
                    fill="#26d99a"
                    fillOpacity="0.14"
                    stroke="#26d99a"
                    strokeOpacity="0.45"
                    strokeWidth="1"
                    strokeDasharray="3 2"
                  />
                );
              })()}

            {/* M5 IWRZ Post-Sweep Golden / Reversal Zone (0.382 – 0.618) */}
            {coversSetup &&
              m5Structure?.activeZone &&
              m5Structure.activeZone.state < 2 && (() => {
                const gz = m5Structure.activeZone;
                const startIdx = idxOfTime(gz.anchorT);
                const startX = startIdx >= 0 ? cxOf(startIdx) : PAD_LEFT;
                const w = Math.max(10, SVG_WIDTH - PAD_RIGHT - startX);
                const yTop = Math.min(yOf(gz.zHi), yOf(gz.zLo));
                const h = Math.max(3, Math.abs(yOf(gz.zLo) - yOf(gz.zHi)));
                const yMid = yOf(gz.z500);
                const labelY = Math.max(PAD_TOP + 10, yTop - 9);
                return (
                  <g>
                    <rect
                      x={startX}
                      y={yTop}
                      width={w}
                      height={h}
                      fill="#F5C542"
                      fillOpacity="0.15"
                      stroke="#F5C542"
                      strokeOpacity="0.55"
                      strokeWidth="1"
                    />
                    <line
                      x1={startX}
                      y1={yMid}
                      x2={startX + w}
                      y2={yMid}
                      stroke="#F5C542"
                      strokeOpacity="0.7"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    <rect
                      x={startX + 3}
                      y={labelY - 7}
                      width={96}
                      height={14}
                      rx="3"
                      fill={CHART_COLORS.pillBg}
                      fillOpacity="0.94"
                      stroke="#F5C542"
                      strokeOpacity="0.65"
                      strokeWidth="0.8"
                    />
                    <text
                      x={startX + 8}
                      y={labelY + 3}
                      fill="#F5C542"
                      fontSize="8.5"
                      fontWeight="700"
                      fontFamily="IBM Plex Mono, ui-monospace, monospace"
                    >
                      M5 GZ 0.382–0.618
                    </text>
                  </g>
                );
              })()}

            {/* Setup horizontal price levels with de-overlapped right-axis price pills */}
            {levelLines.length > 0 && (
              <ChartLevelAxis
                levels={levelLines}
                padL={PAD_LEFT}
                plotRightX={SVG_WIDTH - PAD_RIGHT}
                pillW={PILL_W}
                showPrices
              />
            )}

            {/* M5 Candlesticks */}
            {candles.map((c, idx) => {
              const cx = cxOf(idx);
              const cw = Math.max(3.2, Math.min(11, step * 0.68));
              const bull = c.c >= c.o;
              const color = bull ? CHART_COLORS.bull : CHART_COLORS.bear;
              const yHigh = yOf(c.h);
              const yLow = yOf(c.l);
              const yOpen = yOf(c.o);
              const yClose = yOf(c.c);
              const bodyTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));

              return (
                <g key={c.t}>
                  <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.3" />
                  <rect x={cx - cw / 2} y={bodyTop} width={cw} height={bodyH} fill={color} rx="0.9" />
                </g>
              );
            })}

            {/* M5 IWRZ Post-Sweep Wave Structure (impulse, correction, skeleton) */}
            {coversSetup && m5Structure && m5Structure.legs.length > 0 && (
              <g pointerEvents="none">
                {m5Structure.legs.map((leg, i) => {
                  const i1 = idxOfTime(leg.t1);
                  const i2 = idxOfTime(leg.t2);
                  if (i1 < 0 || i2 < 0) return null;
                  const x1 = cxOf(i1);
                  const y1 = yOf(leg.p1);
                  const x2 = cxOf(i2);
                  const y2 = yOf(leg.p2);
                  const isUp = leg.p2 > leg.p1;
                  if (leg.cls === 1) {
                    const col = isUp ? '#00E5CC' : '#FF3B5C';
                    return (
                      <g key={`iwrz-leg-${i}`}>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={col}
                          strokeWidth="2.4"
                          strokeOpacity="0.92"
                        />
                        <text
                          x={x2}
                          y={isUp ? Math.max(PAD_TOP + 10, y2 - 4) : Math.min(SVG_HEIGHT - PAD_BOTTOM - 3, y2 + 10)}
                          textAnchor="middle"
                          fill={col}
                          fontSize="9"
                        >
                          ◆
                        </text>
                      </g>
                    );
                  }
                  if (leg.cls === 2) {
                    return (
                      <g key={`iwrz-leg-${i}`}>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#F5A623"
                          strokeWidth="1.7"
                          strokeDasharray="3 2.5"
                          strokeOpacity="0.92"
                        />
                        <circle cx={x2} cy={y2} r="2.6" fill="#F5A623" />
                      </g>
                    );
                  }
                  return (
                    <line
                      key={`iwrz-leg-${i}`}
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="#9090A8"
                      strokeWidth="1.1"
                      strokeOpacity="0.45"
                    />
                  );
                })}
              </g>
            )}

            {/* Sweep candle marker */}
            {sweepIdx >= 0 && setup?.lv.sweep != null && isFiniteNum(setup.lv.sweep) && (
              <ChartMarkerPill
                x={cxOf(sweepIdx)}
                y={yOf(setup.lv.sweep)}
                label="SWEEP"
                color="#f5b942"
                placeAbove={setup.dir !== 'BUY'}
                dotR={4}
                minX={PAD_LEFT}
                maxX={SVG_WIDTH - PAD_RIGHT}
                minY={PAD_TOP}
                maxY={SVG_HEIGHT - PAD_BOTTOM}
              />
            )}

            {/* Displacement candle marker */}
            {dispIdx >= 0 && (() => {
              const c = candles[dispIdx];
              const y = setup?.dir === 'BUY' ? yOf(c.h) : yOf(c.l);
              return (
                <ChartMarkerPill
                  x={cxOf(dispIdx)}
                  y={y}
                  label="DISP"
                  color="#60a5fa"
                  placeAbove={setup?.dir === 'BUY'}
                  dotR={3.6}
                  minX={PAD_LEFT}
                  maxX={SVG_WIDTH - PAD_RIGHT}
                  minY={PAD_TOP}
                  maxY={SVG_HEIGHT - PAD_BOTTOM}
                />
              );
            })()}

            {/* Entry candle marker */}
            {entryIdx >= 0 && setup?.lv.entry != null && isFiniteNum(setup.lv.entry) && (
              <ChartMarkerPill
                x={cxOf(entryIdx)}
                y={yOf(setup.lv.entry)}
                label="IN"
                color="#e9d5ff"
                placeAbove
                dotR={5}
                dotStroke="#c084fc"
                minX={PAD_LEFT}
                maxX={SVG_WIDTH - PAD_RIGHT}
                minY={PAD_TOP}
                maxY={SVG_HEIGHT - PAD_BOTTOM}
              />
            )}

            {/* TP1 closed marker */}
            {tp1Idx >= 0 && setup?.lv.tp1 != null && isFiniteNum(setup.lv.tp1) && (
              <ChartMarkerPill
                x={cxOf(tp1Idx)}
                y={yOf(setup.lv.tp1)}
                label="TP1"
                color="#26d99a"
                placeAbove={setup.dir === 'BUY'}
                dotR={4}
                minX={PAD_LEFT}
                maxX={SVG_WIDTH - PAD_RIGHT}
                minY={PAD_TOP}
                maxY={SVG_HEIGHT - PAD_BOTTOM}
              />
            )}

            {/* Exit (SL / BE) marker */}
            {exitIdx >= 0 &&
              (setup?.status === 'WIN' || setup?.status === 'LOSS') && (() => {
                const exitPrice = setup.beHit ? setup.lv.entry : setup.tp === 3 ? setup.lv.tp3 : setup.lv.sl;
                if (!isFiniteNum(exitPrice)) return null;
                const label = setup.beHit ? 'BE' : setup.tp === 3 ? 'TP3' : 'SL';
                const color = setup.beHit ? '#f5b942' : setup.status === 'WIN' ? '#26d99a' : '#ff5a7a';
              return (
                <ChartMarkerPill
                  x={cxOf(exitIdx)}
                  y={yOf(exitPrice)}
                  label={label}
                  color={color}
                  placeAbove={false}
                  dotR={4}
                  minX={PAD_LEFT}
                  maxX={SVG_WIDTH - PAD_RIGHT}
                  minY={PAD_TOP}
                  maxY={SVG_HEIGHT - PAD_BOTTOM}
                />
              );
            })()}

            {/* Bottom UTC time ticks */}
            {timeTicks.map((tick) => (
              <text
                key={`${tick.idx}-${tick.label}`}
                x={cxOf(tick.idx)}
                y={SVG_HEIGHT - 10}
                textAnchor={tick.idx === 0 ? 'start' : tick.idx === candles.length - 1 ? 'end' : 'middle'}
                fill={CHART_COLORS.axisText}
                fontSize="10"
                fontFamily="IBM Plex Mono, ui-monospace, monospace"
              >
                {tick.label}
              </text>
            ))}
          </svg>
        ) : (
          <div className="flex h-72 items-center justify-center text-sm text-[#5b6b82]">
            Waiting for M5 candle history from Deriv...
          </div>
        )}
      </div>

      {/* Step-by-step milestone timeline */}
      {setup && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums text-[#8da0b8]">
          <span className="text-[#60a5fa]">C1: {formatUtcTime(setup.t1)}</span>
          <span className="text-[#f5b942]">C2: {formatUtcTime(setup.t2)}</span>
          {setup.sweepT != null && (
            <span className="text-[#f5b942]">Sweep: {formatUtcTime(setup.sweepT)}</span>
          )}
          {setup.dispT != null && (
            <span className="text-[#60a5fa]">CISD+FVG: {formatUtcTime(setup.dispT)}</span>
          )}
          <span className="text-[#22c28a]">C3 Open: {formatUtcTime(setup.t2 + 3600)}</span>
          <span className="text-[#c084fc]">
            Window Ends: {formatUtcTime(setup.t2 + 3600 + RETEST_WINDOW)}
          </span>
          {setup.et != null && (
            <span className="text-[#e9d5ff]">Entry: {formatUtcTime(setup.et)}</span>
          )}
          {m5Structure && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                m5Structure.bias === 0
                  ? 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8]'
                  : m5Structure.aligned
                    ? 'border-[#00E5CC]/40 bg-[#00E5CC]/10 text-[#00E5CC]'
                    : 'border-[#FF3B5C]/40 bg-[#FF3B5C]/10 text-[#FF3B5C]'
              }`}
            >
              M5 Post-Sweep:{' '}
              {m5Structure.bias > 0 ? '▲ Bull' : m5Structure.bias < 0 ? '▼ Bear' : '— Pending'}{' '}
              {m5Structure.bias !== 0 ? (m5Structure.aligned ? '(Aligned)' : '(Counter)') : ''}
              {m5Structure.impulseScore != null ? ` · Q:${m5Structure.impulseScore}` : ''}
              {m5Structure.correctionPct != null
                ? m5Structure.correctionPct > 100
                  ? ' · ⚠ >100% break'
                  : ` · Retr ${m5Structure.correctionPct}%`
                : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

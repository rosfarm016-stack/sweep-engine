import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import { IwrzHud } from './IwrzHud';
import { LeoDetailStrip } from './LeoBadge';
import { M5ExecutionChart } from './M5ExecutionChart';
import {
  CHART_COLORS,
  ChartGrid,
  ChartLevelAxis,
  computeCenteredWindow,
  computeDeoverlappedTags,
  type LevelTagItem,
} from './chartHelpers';
import {
  formatFullUtcDate,
  formatPrice,
  formatR,
  formatUtcTime,
  getActiveSetups,
  getStats,
  getSymbolStage,
  getTrades,
} from '../engine/crtModel';
import type { CrtSetup, ModelFilters, SymbolMeta, SymbolState } from '../types/scanner';

interface SymbolDetailModalProps {
  meta: SymbolMeta;
  state: SymbolState;
  filters: ModelFilters;
  initialSetup?: CrtSetup | null;
  onClose: () => void;
}

const isFiniteNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

const SVG_WIDTH = 960;
const SVG_HEIGHT = 360;
const PAD_LEFT = 20;
const PAD_RIGHT = 132;
const PAD_TOP = 24;
const PAD_BOTTOM = 32;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
const PILL_W = 118;

export const SymbolDetailModal: React.FC<SymbolDetailModalProps> = ({
  meta,
  state,
  filters,
  initialSetup,
  onClose,
}) => {
  const stage = getSymbolStage(state, undefined, filters);
  const symbolTrades = useMemo(
    () => getTrades(state, undefined, filters).slice().reverse(),
    [filters, state]
  );
  const symbolStats = useMemo(() => getStats(symbolTrades), [symbolTrades]);
  const activeSetups = useMemo(
    () => getActiveSetups(state, undefined, filters),
    [filters, state]
  );

  const featuredSetup = useMemo(() => {
    if (initialSetup) {
      const liveMatch = state.set.find(
        (s) => s.f === initialSetup.f && s.t2 === initialSetup.t2
      );
      return liveMatch ?? initialSetup;
    }
    if (activeSetups.length > 0) return activeSetups[0];
    if (state.set.length > 0) return state.set[state.set.length - 1];
    return null;
  }, [activeSetups, initialSetup, state.set]);

  const WINDOW_SIZE = 38;
  const { candles, isHistoricalWindow } = useMemo(() => {
    const h1 = state.h1;
    if (h1.length === 0) return { candles: h1, isHistoricalWindow: false };
    if (!featuredSetup || h1.length <= WINDOW_SIZE) {
      return { candles: h1.slice(-WINDOW_SIZE), isHistoricalWindow: false };
    }
    const focusStart = featuredSetup.t1;
    const focusEnd = featuredSetup.exitT ?? featuredSetup.et ?? featuredSetup.t2 + 3600;
    const { slice, startIdx, coversRange } = computeCenteredWindow(
      h1,
      focusStart,
      focusEnd,
      WINDOW_SIZE,
      8
    );
    const isHist = coversRange && startIdx + slice.length < h1.length;
    return { candles: slice, isHistoricalWindow: isHist };
  }, [featuredSetup, state.h1]);

  const chartBounds = useMemo(() => {
    if (candles.length === 0) return null;
    let minP = Infinity;
    let maxP = -Infinity;
    for (const c of candles) {
      if (isFiniteNum(c.l) && c.l < minP) minP = c.l;
      if (isFiniteNum(c.h) && c.h > maxP) maxP = c.h;
    }
    if (featuredSetup) {
      const lv = featuredSetup.lv;
      const points = [
        lv.sl,
        lv.tp1,
        lv.tp2,
        lv.tp3,
        lv.entry,
        lv.cisd,
        lv.c1h,
        lv.c1l,
        lv.fvg?.[0],
        lv.fvg?.[1],
        lv.ez?.[0],
        lv.ez?.[1],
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
  }, [candles, featuredSetup]);

  const recentSetups = useMemo(() => state.set.slice(-12).reverse(), [state.set]);

  const priceDirectionClass =
    state.px == null || state.pv == null || state.px === state.pv
      ? 'text-[#e8edf5]'
      : state.px > state.pv
        ? 'text-[#22c28a]'
        : 'text-[#f0506e]';

  const svgWidth = SVG_WIDTH;
  const svgHeight = SVG_HEIGHT;
  const padLeft = PAD_LEFT;
  const padRight = PAD_RIGHT;
  const padTop = PAD_TOP;
  const padBottom = PAD_BOTTOM;
  const plotW = PLOT_W;
  const plotH = PLOT_H;

  const yOf = (price: number) => {
    if (!chartBounds || chartBounds.max === chartBounds.min) return padTop;
    const ratio = (chartBounds.max - price) / (chartBounds.max - chartBounds.min);
    return padTop + ratio * plotH;
  };

  const levelLines = useMemo(() => {
    if (!featuredSetup || !chartBounds) return [];
    const lv = featuredSetup.lv;
    const span = chartBounds.max - chartBounds.min;
    const projectY = (price: number) => {
      if (span === 0) return PAD_TOP;
      return PAD_TOP + ((chartBounds.max - price) / span) * PLOT_H;
    };
    const raw: LevelTagItem[] = [];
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
        label: 'IN',
        price: lv.entry,
        stroke: '#3b82f6',
        textFill: '#7ab3ff',
        strokeWidth: 1.4,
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
  }, [chartBounds, featuredSetup]);

  const timeTicks = useMemo(() => {
    if (candles.length === 0) return [];
    const count = Math.min(6, candles.length);
    const out: Array<{ idx: number; label: string }> = [];
    for (let i = 0; i < count; i++) {
      const idx = count === 1 ? 0 : Math.round((i / (count - 1)) * (candles.length - 1));
      out.push({
        idx,
        label: formatUtcTime(candles[idx].t).replace(/^\w+\s+/, '') || formatUtcTime(candles[idx].t),
      });
    }
    return out;
  }, [candles]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-[#243248] bg-[#0f1520] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#1b2535] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h2 id="detail-modal-title" className="text-lg font-bold text-[#e8edf5]">
                {meta.name}
              </h2>
              <span className={`font-mono text-base font-semibold tabular-nums ${priceDirectionClass}`}>
                {formatPrice(state.px)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5b6b82]">
              <span>{meta.code}</span>
              <span aria-hidden="true">·</span>
              <span>{meta.category}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#8da0b8]">{stage.label}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {symbolStats.wr == null
                  ? '3W: —'
                  : `WR ${symbolStats.wr}% (${symbolStats.w}W/${symbolStats.l}L)`}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] transition-colors hover:border-[#2b3a52] hover:text-[#e8edf5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
            aria-label="Close asset detail"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto p-5 space-y-6">
          {/* IWRZ Multi-Timeframe Structure HUD */}
          {state.iwrz && <IwrzHud hud={state.iwrz} />}
          {featuredSetup?.leo && <LeoDetailStrip leo={featuredSetup.leo} />}

          {/* H1 Structure Chart */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5b6b82]">
              <span>
                {isHistoricalWindow && featuredSetup
                  ? `H1 Structure (${candles.length} candles around C2 ${formatUtcTime(featuredSetup.t2)})`
                  : `H1 Price Action (Last ${candles.length} candles)`}
              </span>
              {featuredSetup && (
                <span className="font-mono">
                  Overlay: {featuredSetup.dir} setup · C2 {formatUtcTime(featuredSetup.t2)} (
                  {featuredSetup.status === 'ENTERED' ? 'OPEN' : featuredSetup.status}
                  {featuredSetup.status === 'WIN' && featuredSetup.tp ? ` TP${featuredSetup.tp}` : ''})
                </span>
              )}
            </div>

            <div className="mx-auto rounded-xl border border-[#1f2d42] bg-[#080c14] p-2.5 sm:p-3">
              {candles.length > 0 && chartBounds ? (
                <svg
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="mx-auto block h-auto w-full select-none"
                  role="img"
                  aria-label={`${meta.name} H1 candlestick chart`}
                >
                  {/* Well & horizontal grid lines */}
                  <ChartGrid
                    padL={padLeft}
                    padT={padTop}
                    plotW={plotW}
                    plotH={plotH}
                    minP={chartBounds.min}
                    maxP={chartBounds.max}
                    occupiedYs={levelLines.map((l) => l.tagY)}
                    ticks={5}
                  />

                  {/* Featured setup zone overlays */}
                  {featuredSetup?.lv.fvg &&
                    isFiniteNum(featuredSetup.lv.fvg[0]) &&
                    isFiniteNum(featuredSetup.lv.fvg[1]) && (() => {
                      const startIdx = candles.findIndex((c) => c.t >= (featuredSetup.fvgT ?? featuredSetup.t2));
                      const step = plotW / candles.length;
                      const x1 = startIdx >= 0 ? padLeft + startIdx * step : padLeft;
                      const w = Math.max(8, svgWidth - padRight - x1);
                      const yTop = Math.min(yOf(featuredSetup.lv.fvg[0]), yOf(featuredSetup.lv.fvg[1]));
                      const h = Math.max(
                        3,
                        Math.abs(yOf(featuredSetup.lv.fvg[0]) - yOf(featuredSetup.lv.fvg[1]))
                      );
                      return (
                        <g>
                          <rect
                            x={x1}
                            y={yTop}
                            width={w}
                            height={h}
                            fill="#3b82f6"
                            fillOpacity="0.16"
                            stroke="#60a5fa"
                            strokeOpacity="0.45"
                            strokeWidth="1"
                          />
                          <text
                            x={x1 + 6}
                            y={Math.max(padTop + 12, yTop + 11)}
                            fill="#7ab3ff"
                            fontSize="9"
                            fontWeight="700"
                            fontFamily="IBM Plex Mono, ui-monospace, monospace"
                          >
                            FVG
                          </text>
                        </g>
                      );
                    })()}
                  {featuredSetup?.lv.ez &&
                    isFiniteNum(featuredSetup.lv.ez[0]) &&
                    isFiniteNum(featuredSetup.lv.ez[1]) && (() => {
                      const startIdx = candles.findIndex((c) => c.t >= (featuredSetup.dispT ?? featuredSetup.t2));
                      const step = plotW / candles.length;
                      const x1 = startIdx >= 0 ? padLeft + startIdx * step : padLeft;
                      const w = Math.max(8, svgWidth - padRight - x1);
                      const yTop = Math.min(yOf(featuredSetup.lv.ez[0]), yOf(featuredSetup.lv.ez[1]));
                      const h = Math.max(
                        3,
                        Math.abs(yOf(featuredSetup.lv.ez[0]) - yOf(featuredSetup.lv.ez[1]))
                      );
                      return (
                        <rect
                          x={x1}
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

                  {/* C1 / C2 vertical highlight bands */}
                  {candles.map((c, idx) => {
                    const isC1 = featuredSetup && c.t === featuredSetup.t1;
                    const isC2 = featuredSetup && c.t === featuredSetup.t2;
                    if (!isC1 && !isC2) return null;
                    const step = plotW / candles.length;
                    const cx = padLeft + idx * step + step * 0.5;
                    const col = isC1 ? '#60a5fa' : '#f5b942';
                    return (
                      <g key={`band-${c.t}`}>
                        <rect
                          x={cx - step * 0.48}
                          y={padTop}
                          width={step * 0.96}
                          height={plotH}
                          fill={col}
                          fillOpacity="0.09"
                        />
                        <rect
                          x={cx - 13}
                          y={padTop - 18}
                          width={26}
                          height={14}
                          rx="3"
                          fill={CHART_COLORS.pillBg}
                          stroke={col}
                          strokeWidth="0.9"
                        />
                        <text
                          x={cx}
                          y={padTop - 8}
                          textAnchor="middle"
                          fill={col}
                          fontSize="9.5"
                          fontWeight="700"
                          fontFamily="IBM Plex Mono, ui-monospace, monospace"
                        >
                          {isC1 ? 'C1' : 'C2'}
                        </text>
                      </g>
                    );
                  })}

                  {/* Setup horizontal levels with de-overlapped right-axis price pills */}
                  {levelLines.length > 0 && (
                    <ChartLevelAxis
                      levels={levelLines}
                      padL={padLeft}
                      plotRightX={svgWidth - padRight}
                      pillW={PILL_W}
                      showPrices
                    />
                  )}

                  {/* Candlesticks */}
                  {candles.map((c, idx) => {
                    const step = plotW / candles.length;
                    const cx = padLeft + idx * step + step * 0.5;
                    const cw = Math.max(4, Math.min(14, step * 0.68));
                    const bull = c.c >= c.o;
                    const color = bull ? CHART_COLORS.bull : CHART_COLORS.bear;
                    const yHigh = yOf(c.h);
                    const yLow = yOf(c.l);
                    const yOpen = yOf(c.o);
                    const yClose = yOf(c.c);
                    const bodyTop = Math.min(yOpen, yClose);
                    const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));

                    return (
                      <g key={c.t}>
                        <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.4" />
                        <rect
                          x={cx - cw / 2}
                          y={bodyTop}
                          width={cw}
                          height={bodyH}
                          fill={color}
                          rx="1"
                        />
                      </g>
                    );
                  })}

                  {/* Bottom UTC timestamps */}
                  {timeTicks.map((tick) => {
                    const step = plotW / candles.length;
                    const cx = padLeft + tick.idx * step + step * 0.5;
                    return (
                      <text
                        key={`${tick.idx}-${tick.label}`}
                        x={cx}
                        y={svgHeight - 10}
                        textAnchor={tick.idx === 0 ? 'start' : tick.idx === candles.length - 1 ? 'end' : 'middle'}
                        fill={CHART_COLORS.axisText}
                        fontSize="10"
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      >
                        {tick.label}
                      </text>
                    );
                  })}
                </svg>
              ) : (
                <div className="flex h-72 items-center justify-center text-sm text-[#5b6b82]">
                  {state.error ? state.error : 'Waiting for H1 candle history from Deriv...'}
                </div>
              )}
            </div>

            {/* Compact level key below chart so exact prices never clip or overlap */}
            {featuredSetup && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[11px] tabular-nums text-[#8da0b8]">
                {isFiniteNum(featuredSetup.lv.sl) && (
                  <span className="text-[#f0506e]">
                    SL (2× / -1R): {formatPrice(featuredSetup.lv.sl)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.lv.cisd) && (
                  <span className="text-[#f5b942]">
                    CISD: {formatPrice(featuredSetup.lv.cisd)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.lv.entry) && (
                  <span className="text-[#60a5fa]">
                    Entry: {formatPrice(featuredSetup.lv.entry)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.lv.tp1) && (
                  <span className="text-[#22c28a]">
                    TP1 (2× / +1R): {formatPrice(featuredSetup.lv.tp1)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.lv.tp2) && (
                  <span className="text-[#22c28a]/80">
                    TP2 (3× / +1.5R): {formatPrice(featuredSetup.lv.tp2)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.lv.tp3) && (
                  <span className="text-[#22c28a]/65">
                    TP3 (4× / +2R): {formatPrice(featuredSetup.lv.tp3)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.lv.atr) && (
                  <span className="text-[#8da0b8]">
                    M5 ATR(14): {formatPrice(featuredSetup.lv.atr)}
                  </span>
                )}
                {isFiniteNum(featuredSetup.c1AtrRatio) && (
                  <span className="text-[#8da0b8]">
                    C1/H1 ATR: {featuredSetup.c1AtrRatio.toFixed(2)}×
                  </span>
                )}
                {featuredSetup.et != null && (
                  <span className="text-[#cbd5e1]">
                    Entry Date: {formatFullUtcDate(featuredSetup.et)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* M5 C1 -> C2 -> C3 Execution Chart */}
          <M5ExecutionChart
            symbolName={meta.name}
            m5={state.m5}
            setup={featuredSetup}
            livePx={state.px}
          />

          {/* Recent Model Evaluations */}
          <div>
            <h3 className="mb-2.5 text-sm font-semibold text-[#e8edf5]">
              Recent CRT H1 Evaluations (3-Week Window)
            </h3>
            {recentSetups.length === 0 ? (
              <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-4 py-6 text-center text-xs text-[#5b6b82]">
                No C1 + HTF POI + C2 sweep patterns detected in the current 3-week history.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-[#1b2535] bg-[#0b0f17]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1b2535] text-[#5b6b82]">
                      <th className="px-3 py-2.5 font-medium">C2 Time (UTC)</th>
                      <th className="px-3 py-2.5 font-medium">Side</th>
                      <th className="px-3 py-2.5 font-medium">HTF POI</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Model Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentSetups.map((s) => (
                      <tr
                        key={`${s.f}-${s.t2}`}
                        className="border-b border-[#1b2535]/70 last:border-b-0 hover:bg-[#141c2b]/50"
                      >
                        <td className="px-3 py-2 font-mono tabular-nums text-[#cbd5e1]">
                          {formatUtcTime(s.t2)}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${
                              s.dir === 'BUY'
                                ? 'bg-[#12382c] text-[#22c28a]'
                                : 'bg-[#3d1520] text-[#f0506e]'
                            }`}
                          >
                            {s.dir}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[#94a3b8]">{s.poi.join(', ')}</td>
                        <td
                          className={`px-3 py-2 font-semibold ${
                            s.status === 'WIN'
                              ? 'text-[#22c28a]'
                              : s.status === 'LOSS'
                                ? 'text-[#f0506e]'
                                : s.status === 'ENTERED'
                                  ? 'text-[#c084fc]'
                                  : s.status === 'NEAR'
                                    ? 'text-[#22c28a]'
                                    : s.status === 'WAIT'
                                      ? 'text-[#3b82f6]'
                                      : 'text-[#5b6b82]'
                          }`}
                        >
                          {s.status === 'ENTERED'
                            ? s.openLegs != null && s.openLegs < 3
                              ? `${s.openLegs} OPEN`
                              : 'OPEN (3)'
                            : s.status === 'WIN' && s.tp
                              ? `WIN (${s.realizedR != null ? formatR(s.realizedR, 1) : `TP${s.tp}`})`
                              : s.status}
                        </td>
                        <td className="px-3 py-2 text-[#8da0b8]">{s.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

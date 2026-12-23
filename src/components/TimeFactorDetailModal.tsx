import React, { useMemo } from 'react';
import { Clock, X } from 'lucide-react';
import { formatPrice, formatR, formatUtcTime } from '../engine/crtModel';
import { LeoDetailStrip } from './LeoBadge';
import {
  CHART_COLORS,
  ChartGrid,
  ChartLevelAxis,
  ChartMarkerPill,
  computeCenteredWindow,
  computeDeoverlappedTags,
  type LevelTagItem,
} from './chartHelpers';
import type { SymbolMeta, SymbolState, TimeFactorSetup } from '../types/scanner';

interface TimeFactorDetailModalProps {
  meta: SymbolMeta;
  state: SymbolState;
  setup: TimeFactorSetup | null;
  onClose: () => void;
}

export const TimeFactorDetailModal: React.FC<TimeFactorDetailModalProps> = ({
  meta,
  state,
  setup,
  onClose,
}) => {
  const activeSetup = setup ?? state.timeFactorSet[0] ?? null;

  const chartCandles = useMemo(() => {
    const m15 = state.m15;
    if (m15.length === 0) return [];
    if (activeSetup) {
      const focusStart = activeSetup.markedH1T - 6 * 900;
      const focusEnd = activeSetup.exitT
        ? activeSetup.exitT + 8 * 900
        : activeSetup.et
          ? activeSetup.et + 20 * 900
          : (activeSetup.breakT ?? activeSetup.markedH1T + 3600) + 18 * 900;
      const { slice, coversRange } = computeCenteredWindow(m15, focusStart, focusEnd, 110, 10);
      if (coversRange && slice.length >= 10) return slice;
    }
    return m15.slice(-90);
  }, [activeSetup, state.m15]);

  const symbolHistory = useMemo(
    () =>
      state.timeFactorSet
        .filter((r) => r.status === 'WIN' || r.status === 'LOSS' || r.status === 'ENTERED')
        .slice(0, 12),
    [state.timeFactorSet]
  );

  const svgChart = useMemo(() => {
    if (chartCandles.length < 2) return null;
    const W = 960;
    const H = 380;
    const padL = 20;
    const padR = 132;
    const padT = 26;
    const padB = 32;
    const pillW = 118;

    const prices: number[] = [];
    for (const c of chartCandles) prices.push(c.h, c.l);
    if (activeSetup) {
      prices.push(
        activeSetup.markHigh,
        activeSetup.markLow,
        activeSetup.entry,
        activeSetup.sl,
        activeSetup.activeSl,
        activeSetup.tp1,
        activeSetup.tp2,
        activeSetup.tp3
      );
      if (activeSetup.fvgZone) prices.push(activeSetup.fvgZone[0], activeSetup.fvgZone[1]);
      if (activeSetup.ifvgZone) prices.push(activeSetup.ifvgZone[0], activeSetup.ifvgZone[1]);
    }
    if (state.px != null && Number.isFinite(state.px)) prices.push(state.px);

    let minP = Math.min(...prices);
    let maxP = Math.max(...prices);
    const span = Math.max(maxP - minP, 1e-6);
    minP -= span * 0.08;
    maxP += span * 0.08;

    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const xOf = (i: number) => padL + (i + 0.5) * (plotW / chartCandles.length);
    const yOf = (p: number) => padT + ((maxP - p) / (maxP - minP)) * plotH;
    const candleW = Math.max(3, Math.min(11, (plotW / chartCandles.length) * 0.68));

    const idxOfTime = (t?: number): number => {
      if (t == null) return -1;
      let best = -1;
      for (let i = 0; i < chartCandles.length; i++) {
        if (chartCandles[i].t === t) return i;
        if (chartCandles[i].t <= t) best = i;
      }
      return best;
    };

    const markStartIdx = activeSetup ? idxOfTime(activeSetup.markedH1T) : -1;
    const markEndIdx = activeSetup ? idxOfTime(activeSetup.markedH1T + 3 * 900) : -1;
    const breakIdx = activeSetup?.breakT != null ? idxOfTime(activeSetup.breakT) : -1;
    const fvgIdx = activeSetup?.fvgT != null ? idxOfTime(activeSetup.fvgT) : -1;
    const ifvgIdx = activeSetup?.ifvgT != null ? idxOfTime(activeSetup.ifvgT) : -1;
    const entryIdx = activeSetup?.et != null ? idxOfTime(activeSetup.et) : -1;
    const exitIdx = activeSetup?.exitT != null ? idxOfTime(activeSetup.exitT) : -1;

    const rawLines: LevelTagItem[] = [];
    if (activeSetup) {
      rawLines.push(
        {
          key: 'mh',
          label: 'H1 HI',
          price: activeSetup.markHigh,
          stroke: '#38bdf8',
          textFill: '#bae6fd',
          dash: '5 3',
          opacity: 0.78,
        },
        {
          key: 'ml',
          label: 'H1 LO',
          price: activeSetup.markLow,
          stroke: '#38bdf8',
          textFill: '#bae6fd',
          dash: '5 3',
          opacity: 0.78,
        },
        {
          key: 'entry',
          label: '50% IN',
          price: activeSetup.entry,
          stroke: '#e8edf5',
          textFill: '#f1f5f9',
          strokeWidth: 1.4,
        },
        {
          key: 'sl',
          label: activeSetup.beMoved ? 'BE' : 'SL',
          price: activeSetup.beMoved ? activeSetup.activeSl : activeSetup.sl,
          stroke: activeSetup.beMoved ? '#c084fc' : '#ff5a7a',
          textFill: activeSetup.beMoved ? '#e9d5ff' : '#ff7a95',
          strokeWidth: 1.25,
        },
        {
          key: 'tp1',
          label: 'TP1',
          price: activeSetup.tp1,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '4 3',
        },
        {
          key: 'tp2',
          label: 'TP2',
          price: activeSetup.tp2,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '3 3',
          opacity: 0.85,
        },
        {
          key: 'tp3',
          label: 'TP3',
          price: activeSetup.tp3,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '2 3',
          opacity: 0.72,
        }
      );
    }

    const levelLines = computeDeoverlappedTags(
      rawLines,
      yOf,
      padT,
      padT + plotH,
      padT + 8,
      H - padB - 8,
      18
    );

    return (
      <div className="mx-auto rounded-xl border border-[#1f2d42] bg-[#080c14] p-2.5 sm:p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8da0b8]">
          <span className="font-semibold text-[#e8edf5]">
            Time Factor M15 Execution Chart
          </span>
          {activeSetup && (
            <span className="font-mono tabular-nums">
              Marked {formatUtcTime(activeSetup.markedH1T)}
              {activeSetup.breakT ? ` · Break ${formatUtcTime(activeSetup.breakT)}` : ''}
              {activeSetup.et ? ` · Fill ${formatUtcTime(activeSetup.et)}` : ''}
              {activeSetup.exitT ? ` · Exit ${formatUtcTime(activeSetup.exitT)}` : ''}
            </span>
          )}
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className="mx-auto block h-auto w-full select-none"
          role="img"
          aria-label={`${meta.name} Time Factor chart`}
        >
          <ChartGrid
            padL={padL}
            padT={padT}
            plotW={plotW}
            plotH={plotH}
            minP={minP}
            maxP={maxP}
            occupiedYs={levelLines.map((l) => l.tagY)}
            ticks={5}
          />

          {/* Marked H1 Candle Box */}
          {activeSetup && markStartIdx >= 0 && (() => {
            const x1 = xOf(markStartIdx) - candleW / 2;
            const x2 = (markEndIdx >= markStartIdx ? xOf(markEndIdx) : xOf(markStartIdx)) + candleW / 2;
            const yTop = Math.min(yOf(activeSetup.markHigh), yOf(activeSetup.markLow));
            const h = Math.max(4, Math.abs(yOf(activeSetup.markHigh) - yOf(activeSetup.markLow)));
            return (
              <g>
                <rect
                  x={x1}
                  y={yTop}
                  width={Math.max(candleW + 4, x2 - x1)}
                  height={h}
                  fill="#38bdf8"
                  fillOpacity="0.14"
                  stroke="#38bdf8"
                  strokeOpacity="0.65"
                  strokeWidth="1.2"
                  strokeDasharray="4 2"
                />
                <text
                  x={x1 + 3}
                  y={Math.max(padT + 11, yTop - 4)}
                  fill="#bae6fd"
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                >
                  TF {String(activeSetup.markedHour).padStart(2, '0')}h
                </text>
              </g>
            );
          })()}

          {/* M15 Break FVG Box */}
          {activeSetup?.fvgZone && (() => {
            const startX = fvgIdx >= 0 ? xOf(fvgIdx) : padL;
            const w = Math.max(10, W - padR - startX);
            const yTop = Math.min(yOf(activeSetup.fvgZone[0]), yOf(activeSetup.fvgZone[1]));
            const h = Math.max(3, Math.abs(yOf(activeSetup.fvgZone[0]) - yOf(activeSetup.fvgZone[1])));
            return (
              <g>
                <rect
                  x={startX}
                  y={yTop}
                  width={w}
                  height={h}
                  fill="#26a69a"
                  fillOpacity="0.16"
                  stroke="#26a69a"
                  strokeOpacity="0.55"
                  strokeWidth="1"
                  strokeDasharray="4 2"
                />
                {w >= 48 && (
                  <text
                    x={startX + 5}
                    y={Math.max(padT + 11, yTop + 10)}
                    fill="#5eead4"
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

          {/* M15 iFVG Flip Box */}
          {activeSetup?.ifvgZone && (() => {
            const startX = ifvgIdx >= 0 ? xOf(ifvgIdx) : padL;
            const w = Math.max(10, W - padR - startX);
            const yTop = Math.min(yOf(activeSetup.ifvgZone[0]), yOf(activeSetup.ifvgZone[1]));
            const h = Math.max(3, Math.abs(yOf(activeSetup.ifvgZone[0]) - yOf(activeSetup.ifvgZone[1])));
            return (
              <g>
                <rect
                  x={startX}
                  y={yTop}
                  width={w}
                  height={h}
                  fill="#f5b942"
                  fillOpacity="0.16"
                  stroke="#f5b942"
                  strokeOpacity="0.65"
                  strokeWidth="1"
                />
                {w >= 62 && (
                  <text
                    x={startX + 5}
                    y={Math.min(H - padB - 4, yTop + h - 3)}
                    fill="#fde68a"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    iFVG FLIP
                  </text>
                )}
              </g>
            );
          })()}

          <ChartLevelAxis
            levels={levelLines}
            padL={padL}
            plotRightX={W - padR}
            pillW={pillW}
            showPrices
          />

          {/* M15 Candles */}
          {chartCandles.map((c, i) => {
            const x = xOf(i);
            const up = c.c >= c.o;
            const color = up ? CHART_COLORS.bull : CHART_COLORS.bear;
            const bodyTop = yOf(Math.max(c.o, c.c));
            const bodyBot = yOf(Math.min(c.o, c.c));
            return (
              <g key={c.t}>
                <line x1={x} y1={yOf(c.h)} x2={x} y2={yOf(c.l)} stroke={color} strokeWidth="1.3" />
                <rect
                  x={x - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={Math.max(1.5, bodyBot - bodyTop)}
                  fill={color}
                  rx="0.9"
                />
              </g>
            );
          })}

          {activeSetup && breakIdx >= 0 && activeSetup.breakClose != null && (
            <ChartMarkerPill
              x={xOf(breakIdx)}
              y={yOf(activeSetup.breakClose)}
              label="BRK"
              color="#38bdf8"
              placeAbove={activeSetup.dir === 'BUY'}
              minX={padL}
              maxX={W - padR}
              minY={padT}
              maxY={H - padB}
            />
          )}
          {activeSetup && entryIdx >= 0 && (
            <ChartMarkerPill
              x={xOf(entryIdx)}
              y={yOf(activeSetup.entry)}
              label="IN"
              color="#bae6fd"
              placeAbove
              dotR={4.8}
              dotStroke="#38bdf8"
              minX={padL}
              maxX={W - padR}
              minY={padT}
              maxY={H - padB}
            />
          )}
          {activeSetup &&
            exitIdx >= 0 &&
            (activeSetup.status === 'WIN' || activeSetup.status === 'LOSS') && (() => {
              const exitP =
                activeSetup.tp >= 3
                  ? activeSetup.tp3
                  : activeSetup.beHit
                    ? activeSetup.entry
                    : activeSetup.sl;
              const col =
                activeSetup.tp >= 3
                  ? '#26d99a'
                  : activeSetup.beHit
                    ? '#f5b942'
                    : '#ff5a7a';
              const label =
                activeSetup.tp >= 3
                  ? 'TP3'
                  : activeSetup.beHit
                    ? 'BE'
                    : 'SL';
              return (
                <ChartMarkerPill
                  x={xOf(exitIdx)}
                  y={yOf(exitP)}
                  label={label}
                  color={col}
                  placeAbove={false}
                  minX={padL}
                  maxX={W - padR}
                  minY={padT}
                  maxY={H - padB}
                />
              );
            })()}

          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const idx = Math.min(chartCandles.length - 1, Math.round(frac * (chartCandles.length - 1)));
            return (
              <text
                key={frac}
                x={xOf(idx)}
                y={H - 10}
                textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                fill={CHART_COLORS.axisText}
                fontSize="10"
                fontFamily="IBM Plex Mono, ui-monospace, monospace"
              >
                {formatUtcTime(chartCandles[idx].t)}
              </text>
            );
          })}
        </svg>
      </div>
    );
  }, [activeSetup, chartCandles, meta.name, state.px]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${meta.name} Time Factor details`}
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-xl border border-[#243248] bg-[#0b0f17] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#1b2535] pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-[#e8edf5]">
                {meta.name} · Time Factor
              </h2>
              {activeSetup && (
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                    activeSetup.dir === 'BUY'
                      ? 'bg-[#12382c] text-[#22c28a]'
                      : 'bg-[#3d1520] text-[#f0506e]'
                  }`}
                >
                  {activeSetup.dir} · {activeSetup.status}
                </span>
              )}
              {activeSetup?.hasFvgOnBreak && activeSetup?.hasIfvgFlip && (
                <span className="inline-flex items-center gap-1 rounded border border-[#f5b942]/55 bg-[#241d10] px-2 py-0.5 font-mono text-[10px] font-bold text-[#fde68a]">
                  <Clock className="h-3 w-3" />
                  <span>FVG + iFVG Flip</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#8da0b8]">
              {activeSetup ? (
                <>
                  Dist{' '}
                  <span className="font-mono text-[#e8edf5]">
                    {activeSetup.distHours.toFixed(1)}h
                  </span>{' '}
                  → TF{' '}
                  <span className="font-mono text-[#bae6fd]">
                    {activeSetup.timeFactorHours.toFixed(2)}h
                  </span>{' '}
                  (Hour {String(activeSetup.markedHour).padStart(2, '0')} UTC) · H1 Range{' '}
                  <span className="font-mono text-[#e8edf5]">
                    {formatPrice(activeSetup.markLow)}–{formatPrice(activeSetup.markHigh)}
                  </span>
                  {activeSetup.breakT ? (
                    <>
                      {' · '}Body{' '}
                      <span className="font-mono text-[#e8edf5]">
                        {Math.round(activeSetup.bodyRatio * 100)}%
                      </span>
                    </>
                  ) : null}
                </>
              ) : (
                'No Time Factor setups found inside the loaded history.'
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-1.5 text-[#8da0b8] hover:border-[#2c3c55] hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4">{svgChart}</div>

        {activeSetup?.leo && (
          <div className="mt-4">
            <LeoDetailStrip leo={activeSetup.leo} />
          </div>
        )}

        {activeSetup?.legs && activeSetup.legs.length > 0 && (
          <div className="mt-4 overflow-x-auto rounded-lg border border-[#1b2535] bg-[#0f1520]">
            <table className="w-full min-w-[480px] text-left font-mono text-xs tabular-nums">
              <thead className="border-b border-[#1b2535] text-[10px] uppercase text-[#5b6b82]">
                <tr>
                  <th className="px-3 py-2">Leg</th>
                  <th className="px-3 py-2">Weight</th>
                  <th className="px-3 py-2">Target</th>
                  <th className="px-3 py-2">SL</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">R Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1b2535]">
                {activeSetup.legs.map((leg) => (
                  <tr key={leg.index}>
                    <td className="px-3 py-2 text-[#e8edf5]">TP{leg.index}</td>
                    <td className="px-3 py-2 text-[#8da0b8]">1.0R</td>
                    <td className="px-3 py-2 text-[#22c28a]">
                      {formatPrice(leg.targetPrice)} (+{leg.targetR.toFixed(1)}R)
                    </td>
                    <td
                      className={`px-3 py-2 ${
                        activeSetup.beMoved &&
                        Math.abs(leg.slPrice - activeSetup.entry) < 1e-9
                          ? 'text-[#f5b942]'
                          : 'text-[#f0506e]'
                      }`}
                    >
                      {formatPrice(leg.slPrice)}
                    </td>
                    <td className="px-3 py-2 font-semibold text-[#cbd5e1]">{leg.status}</td>
                    <td
                      className={`px-3 py-2 text-right font-semibold ${
                        (leg.rResult ?? 0) > 0
                          ? 'text-[#22c28a]'
                          : (leg.rResult ?? 0) < 0
                            ? 'text-[#f0506e]'
                            : 'text-[#8da0b8]'
                      }`}
                    >
                      {leg.rResult != null ? formatR(leg.rResult, 2) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#8da0b8]">
            Recent {meta.name} Time Factor Entries
          </h3>
          {symbolHistory.length === 0 ? (
            <p className="rounded-lg border border-[#1b2535] bg-[#0f1520] px-3 py-4 text-center text-xs text-[#5b6b82]">
              No triggered Time Factor entries for {meta.name} inside the loaded M15 window.
            </p>
          ) : (
            <div className="divide-y divide-[#1b2535] rounded-lg border border-[#1b2535] bg-[#0f1520]">
              {symbolHistory.map((item) => (
                <div
                  key={`${item.sym}-${item.dayT}-${item.markedHour}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        item.dir === 'BUY'
                          ? 'bg-[#12382c] text-[#22c28a]'
                          : 'bg-[#3d1520] text-[#f0506e]'
                      }`}
                    >
                      {item.dir} · {String(item.markedHour).padStart(2, '0')}h
                    </span>
                    {item.hasFvgOnBreak && item.hasIfvgFlip && (
                      <span className="rounded border border-[#f5b942]/45 bg-[#241d10] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#fde68a]">
                        FVG+iFVG
                      </span>
                    )}
                    <span className="font-mono text-[11px] text-[#8da0b8]">
                      {formatUtcTime(item.et ?? item.markedH1T)}
                    </span>
                    <span className="text-[11px] text-[#cbd5e1]">{item.note}</span>
                  </div>
                  <span
                    className={`font-mono font-semibold ${
                      item.status === 'ENTERED'
                        ? 'text-[#c084fc]'
                        : (item.realizedR ?? 0) > 0
                          ? 'text-[#22c28a]'
                          : (item.realizedR ?? 0) < 0
                            ? 'text-[#f0506e]'
                            : 'text-[#f5b942]'
                    }`}
                  >
                    {item.status === 'ENTERED' ? 'OPEN' : formatR((item.realizedR ?? 0) / 3, 2)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo } from 'react';
import { X } from 'lucide-react';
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
import type { Candle, SymbolMeta, SymbolState, WeeklySweepSetup } from '../types/scanner';

interface WeeklyDetailModalProps {
  meta: SymbolMeta;
  state: SymbolState;
  setup: WeeklySweepSetup | null;
  onClose: () => void;
}

export const WeeklyDetailModal: React.FC<WeeklyDetailModalProps> = ({
  meta,
  state,
  setup,
  onClose,
}) => {
  const activeSetup = setup ?? state.weeklySet[0] ?? null;

  const chartCandles = useMemo<Candle[]>(() => {
    const m15 = state.m15;
    if (!m15 || m15.length === 0) return [];
    if (!activeSetup) return m15.slice(-84);
    const focusStart = activeSetup.sweepH4T - 4 * 900;
    const focusEnd = activeSetup.exitT
      ? activeSetup.exitT + 6 * 900
      : activeSetup.et
        ? Math.max(activeSetup.et + 12 * 900, m15[m15.length - 1].t)
        : Math.max(activeSetup.sweepT + 16 * 900, m15[m15.length - 1].t);
    const { slice, coversRange } = computeCenteredWindow(m15, focusStart, focusEnd, 100, 8);
    if (coversRange && slice.length >= 10) return slice;
    return m15.slice(-84);
  }, [activeSetup, state.m15]);

  const width = 960;
  const height = 380;
  const padL = 20;
  const padR = 132;
  const padT = 26;
  const padB = 32;
  const pillW = 118;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const bounds = useMemo(() => {
    const vals: number[] = [];
    for (const c of chartCandles) {
      vals.push(c.h, c.l);
    }
    if (activeSetup) {
      vals.push(activeSetup.levelPrice, activeSetup.sweepPrice);
      if (activeSetup.sl != null) vals.push(activeSetup.sl);
      if (activeSetup.tp1 != null) vals.push(activeSetup.tp1);
      if (activeSetup.tp2 != null) vals.push(activeSetup.tp2);
      if (activeSetup.tp3 != null) vals.push(activeSetup.tp3);
      if (activeSetup.entry != null) vals.push(activeSetup.entry);
      if (activeSetup.fvg) vals.push(activeSetup.fvg[0], activeSetup.fvg[1]);
    } else if (state.weeklyLevels) {
      vals.push(state.weeklyLevels.pwh, state.weeklyLevels.pwl);
    }
    if (vals.length === 0) return { min: 0, max: 1 };
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = (max - min) * 0.09 || Math.abs(max) * 0.002 || 1;
    return { min: min - pad, max: max + pad };
  }, [activeSetup, chartCandles, state.weeklyLevels]);

  const yOf = (p: number) =>
    padT + ((bounds.max - p) / Math.max(bounds.max - bounds.min, 1e-9)) * plotH;

  const xOfIdx = (i: number) =>
    padL + ((i + 0.5) / Math.max(chartCandles.length, 1)) * plotW;

  const idxOfTime = (t?: number): number => {
    if (t == null || chartCandles.length === 0) return -1;
    let best = -1;
    for (let i = 0; i < chartCandles.length; i++) {
      if (chartCandles[i].t === t) return i;
      if (chartCandles[i].t <= t) best = i;
    }
    return best;
  };

  const barW = Math.max(3, Math.min(11, (plotW / Math.max(chartCandles.length, 1)) * 0.68));

  const levelLines = useMemo(() => {
    const raw: LevelTagItem[] = [];
    if (activeSetup) {
      raw.push({
        key: 'lvl',
        label: activeSetup.level,
        price: activeSetup.levelPrice,
        stroke: '#f5b942',
        textFill: '#fcd36a',
        dash: '5 4',
      });
      if (activeSetup.cisd != null && Number.isFinite(activeSetup.cisd)) {
        raw.push({
          key: 'cisd',
          label: 'CISD',
          price: activeSetup.cisd,
          stroke: '#00E5CC',
          textFill: '#5ff5e4',
          dash: '3 3',
        });
      }
      if (activeSetup.entry != null && Number.isFinite(activeSetup.entry)) {
        raw.push({
          key: 'entry',
          label: 'IN',
          price: activeSetup.entry,
          stroke: '#60a5fa',
          textFill: '#93c5fd',
          strokeWidth: 1.4,
        });
      }
      const slVal = activeSetup.beMoved ? activeSetup.activeSl : activeSetup.sl;
      if (slVal != null && Number.isFinite(slVal)) {
        raw.push({
          key: 'sl',
          label: activeSetup.beMoved ? 'BE' : 'SL',
          price: slVal,
          stroke: activeSetup.beMoved ? '#c084fc' : '#ff5a7a',
          textFill: activeSetup.beMoved ? '#e9d5ff' : '#ff7a95',
          strokeWidth: 1.25,
        });
      }
      if (activeSetup.tp1 != null && Number.isFinite(activeSetup.tp1)) {
        raw.push({
          key: 'tp1',
          label: 'TP1',
          price: activeSetup.tp1,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '4 3',
        });
      }
      if (activeSetup.tp2 != null && Number.isFinite(activeSetup.tp2)) {
        raw.push({
          key: 'tp2',
          label: 'TP2',
          price: activeSetup.tp2,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '3 3',
          opacity: 0.85,
        });
      }
      if (activeSetup.tp3 != null && Number.isFinite(activeSetup.tp3)) {
        raw.push({
          key: 'tp3',
          label: 'TP3',
          price: activeSetup.tp3,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '2 3',
          opacity: 0.72,
        });
      }
    } else if (state.weeklyLevels) {
      raw.push({
        key: 'pwh',
        label: 'PWH',
        price: state.weeklyLevels.pwh,
        stroke: '#ff5a7a',
        textFill: '#ff7a95',
        dash: '5 4',
      });
      raw.push({
        key: 'pwl',
        label: 'PWL',
        price: state.weeklyLevels.pwl,
        stroke: '#26d99a',
        textFill: '#3fe8ae',
        dash: '5 4',
      });
    }

    return computeDeoverlappedTags(
      raw,
      (p) => padT + ((bounds.max - p) / Math.max(bounds.max - bounds.min, 1e-9)) * plotH,
      padT,
      padT + plotH,
      padT + 8,
      height - padB - 8,
      18
    );
  }, [activeSetup, bounds, plotH, state.weeklyLevels]);

  const sweepIdx = activeSetup ? idxOfTime(activeSetup.sweepT) : -1;
  const fvgIdx = activeSetup?.fvgT != null ? idxOfTime(activeSetup.fvgT) : -1;
  const entryIdx = activeSetup?.et != null ? idxOfTime(activeSetup.et) : -1;
  const exitIdx = activeSetup?.exitT != null ? idxOfTime(activeSetup.exitT) : -1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${meta.name} H4 PWH/PWL details`}
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-6xl overflow-x-hidden overflow-y-auto rounded-xl border border-[#243248] bg-[#0b0f17] p-4 shadow-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#1b2535] pb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-[#e8edf5]">{meta.name}</h2>
              <span className="rounded border border-[#1b2535] bg-[#0f1520] px-2 py-0.5 font-mono text-[11px] text-[#8da0b8]">
                H4 PWH/PWL · Furthest M15 FVG
              </span>
              {activeSetup && (
                <span
                  className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                    activeSetup.dir === 'BUY'
                      ? 'bg-[#12382c] text-[#22c28a]'
                      : 'bg-[#3d1520] text-[#f0506e]'
                  }`}
                >
                  {activeSetup.dir} · {activeSetup.level} · {activeSetup.status}
                </span>
              )}
            </div>
            <p className="mt-1 font-mono text-xs tabular-nums text-[#8da0b8]">
              Live {formatPrice(state.px)}
              {state.weeklyLevels && (
                <>
                  {' · '}PWH {formatPrice(state.weeklyLevels.pwh)}
                  {' · '}PWL {formatPrice(state.weeklyLevels.pwl)}
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-1.5 text-[#8da0b8] transition-colors hover:border-[#3b82f6] hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* M15 Execution Chart */}
        <div className="mt-4 rounded-xl border border-[#1f2d42] bg-[#080c14] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8da0b8]">
            <span className="font-semibold text-[#e8edf5]">M15 Execution Chart</span>
            {activeSetup && (
              <span className="font-mono tabular-nums">
                Sweep {formatUtcTime(activeSetup.sweepT)}
                {activeSetup.et ? ` · Entry ${formatUtcTime(activeSetup.et)}` : ''}
                {activeSetup.exitT ? ` · Exit ${formatUtcTime(activeSetup.exitT)}` : ''}
              </span>
            )}
          </div>

          {chartCandles.length === 0 ? (
            <div className="flex h-72 items-center justify-center text-xs text-[#5b6b82]">
              Loading M15 candles...
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="xMidYMid meet"
              className="mx-auto block h-auto w-full select-none"
              role="img"
              aria-label={`${meta.name} M15 execution chart`}
            >
              {/* Plot well & grid */}
              <ChartGrid
                padL={padL}
                padT={padT}
                plotW={plotW}
                plotH={plotH}
                minP={bounds.min}
                maxP={bounds.max}
                occupiedYs={levelLines.map((l) => l.tagY)}
                ticks={5}
              />

              {/* FVG Shaded Box starting from formation candle */}
              {activeSetup?.fvg && (() => {
                const startX = fvgIdx >= 0 ? xOfIdx(fvgIdx) : padL;
                const w = Math.max(8, width - padR - startX);
                const yTop = Math.min(yOf(activeSetup.fvg[0]), yOf(activeSetup.fvg[1]));
                const h = Math.max(3, Math.abs(yOf(activeSetup.fvg[0]) - yOf(activeSetup.fvg[1])));
                return (
                  <g>
                    <rect
                      x={startX}
                      y={yTop}
                      width={w}
                      height={h}
                      fill="#3b82f6"
                      fillOpacity={0.18}
                      stroke="#60a5fa"
                      strokeOpacity={0.55}
                      strokeWidth={1}
                    />
                    {w >= 48 && (
                      <text
                        x={startX + 6}
                        y={Math.max(padT + 12, yTop + 11)}
                        fill="#7ab3ff"
                        fontSize={9}
                        fontWeight={700}
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      >
                        M15 FVG
                      </text>
                    )}
                  </g>
                );
              })()}

              {/* Horizontal key levels with de-overlapped right-axis price pills */}
              <ChartLevelAxis
                levels={levelLines}
                padL={padL}
                plotRightX={width - padR}
                pillW={pillW}
                showPrices
              />

              {/* Candles */}
              {chartCandles.map((c, idx) => {
                const x = xOfIdx(idx);
                const up = c.c >= c.o;
                const col = up ? CHART_COLORS.bull : CHART_COLORS.bear;
                const top = yOf(Math.max(c.o, c.c));
                const bot = yOf(Math.min(c.o, c.c));
                return (
                  <g key={c.t}>
                    <line x1={x} y1={yOf(c.h)} x2={x} y2={yOf(c.l)} stroke={col} strokeWidth={1.3} />
                    <rect
                      x={x - barW / 2}
                      y={top}
                      width={barW}
                      height={Math.max(1.5, bot - top)}
                      fill={col}
                      rx={0.9}
                    />
                  </g>
                );
              })}

              {/* Sweep / Entry / Exit markers */}
              {activeSetup && sweepIdx >= 0 && (
                <ChartMarkerPill
                  x={xOfIdx(sweepIdx)}
                  y={yOf(activeSetup.sweepPrice)}
                  label="SWEEP"
                  color="#f5b942"
                  placeAbove={activeSetup.dir !== 'BUY'}
                  minX={padL}
                  maxX={width - padR}
                  minY={padT}
                  maxY={height - padB}
                />
              )}
              {activeSetup && entryIdx >= 0 && activeSetup.entry != null && (
                <ChartMarkerPill
                  x={xOfIdx(entryIdx)}
                  y={yOf(activeSetup.entry)}
                  label="IN"
                  color="#e9d5ff"
                  placeAbove
                  dotR={4.8}
                  dotStroke="#c084fc"
                  minX={padL}
                  maxX={width - padR}
                  minY={padT}
                  maxY={height - padB}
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
                        : activeSetup.tp >= 2
                          ? (activeSetup.activeSl ?? activeSetup.tp1)
                          : activeSetup.sl;
                  if (exitP == null || !Number.isFinite(exitP)) return null;
                  const col =
                    activeSetup.tp >= 3
                      ? '#26d99a'
                      : activeSetup.beHit || activeSetup.tp >= 2
                        ? '#f5b942'
                        : '#ff5a7a';
                  const label =
                    activeSetup.tp >= 3
                      ? 'TP3'
                      : activeSetup.beHit
                        ? 'BE'
                        : activeSetup.tp >= 2
                          ? 'TP1'
                          : 'SL';
                  return (
                    <ChartMarkerPill
                      x={xOfIdx(exitIdx)}
                      y={yOf(exitP)}
                      label={label}
                      color={col}
                      placeAbove={false}
                      minX={padL}
                      maxX={width - padR}
                      minY={padT}
                      maxY={height - padB}
                    />
                  );
                })()}

              {/* X-axis timestamps */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const idx = Math.min(chartCandles.length - 1, Math.round(frac * (chartCandles.length - 1)));
                return (
                  <text
                    key={frac}
                    x={xOfIdx(idx)}
                    y={height - 10}
                    textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                    fill={CHART_COLORS.axisText}
                    fontSize={10}
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    {formatUtcTime(chartCandles[idx].t)}
                  </text>
                );
              })}
            </svg>
          )}
        </div>

        {activeSetup?.leo && (
          <div className="mt-4">
            <LeoDetailStrip leo={activeSetup.leo} />
          </div>
        )}

        {/* Recent setups for this symbol */}
        <div className="mt-4">
          <h3 className="mb-2 text-xs font-semibold text-[#8da0b8]">
            Recent H4 PWH/PWL History ({state.weeklySet.length})
          </h3>
          {state.weeklySet.length === 0 ? (
            <p className="rounded-lg border border-[#1b2535] bg-[#0f1520] px-4 py-5 text-center text-xs text-[#5b6b82]">
              No H4 PWH/PWL wick-only sweeps recorded for {meta.name} in the 9-week window.
            </p>
          ) : (
            <div className="max-h-56 overflow-x-auto overflow-y-auto rounded-lg border border-[#1b2535] bg-[#0f1520]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1b2535] text-[#5b6b82]">
                    <th className="px-3 py-2 font-medium">Sweep (UTC)</th>
                    <th className="px-3 py-2 font-medium">Level / Side</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 text-right font-medium">Net R</th>
                    <th className="px-3 py-2 font-medium">Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1b2535]/70">
                  {state.weeklySet.slice(0, 15).map((r) => (
                    <tr key={`${r.level}-${r.sweepH4T}-${r.sweepT}`}>
                      <td className="whitespace-nowrap px-3 py-2 font-mono tabular-nums text-[#cbd5e1]">
                        {formatUtcTime(r.sweepT)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <span className={r.dir === 'BUY' ? 'font-semibold text-[#22c28a]' : 'font-semibold text-[#f0506e]'}>
                          {r.dir} · {r.level}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[#e8edf5]">{r.status}</td>
                      <td
                        className={`whitespace-nowrap px-3 py-2 text-right font-mono font-semibold tabular-nums ${
                          (r.realizedR ?? 0) > 0
                            ? 'text-[#22c28a]'
                            : (r.realizedR ?? 0) < 0
                              ? 'text-[#f0506e]'
                              : 'text-[#8da0b8]'
                        }`}
                      >
                        {r.realizedR != null ? formatR(r.realizedR, 1) : '—'}
                      </td>
                      <td className="px-3 py-2 text-[#8da0b8]">{r.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

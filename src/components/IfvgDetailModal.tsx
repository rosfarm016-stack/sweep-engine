import React, { useMemo } from 'react';
import { Crosshair, X } from 'lucide-react';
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
import type { IfvgSetup, SymbolMeta, SymbolState } from '../types/scanner';

interface IfvgDetailModalProps {
  meta: SymbolMeta;
  state: SymbolState;
  setup: IfvgSetup | null;
  onClose: () => void;
}

export const IfvgDetailModal: React.FC<IfvgDetailModalProps> = ({
  meta,
  state,
  setup,
  onClose,
}) => {
  const activeSetup = setup ?? state.ifvgSet[0] ?? null;

  const chartCandles = useMemo(() => {
    const m15 = state.m15;
    if (m15.length === 0) return [];
    if (activeSetup) {
      const startRef = Math.min(activeSetup.invFvgT, activeSetup.delivFvgT, activeSetup.sweepT);
      const focusStart = startRef - 6 * 900;
      const focusEnd = activeSetup.exitT
        ? activeSetup.exitT + 8 * 900
        : activeSetup.et
          ? activeSetup.et + 20 * 900
          : activeSetup.invT + 18 * 900;
      const { slice, coversRange } = computeCenteredWindow(m15, focusStart, focusEnd, 110, 10);
      if (coversRange && slice.length >= 10) return slice;
    }
    return m15.slice(-90);
  }, [activeSetup, state.m15]);

  const symbolHistory = useMemo(
    () =>
      state.ifvgSet
        .filter((r) => r.status === 'WIN' || r.status === 'LOSS' || r.status === 'ENTERED')
        .slice(0, 12),
    [state.ifvgSet]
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
    for (const c of chartCandles) {
      prices.push(c.h, c.l);
    }
    if (activeSetup) {
      prices.push(
        activeSetup.sweepLevel,
        activeSetup.sweepPrice,
        activeSetup.invFvg[0],
        activeSetup.invFvg[1],
        activeSetup.delivFvg[0],
        activeSetup.delivFvg[1]
      );
      for (const p of [
        activeSetup.entry,
        activeSetup.sl,
        activeSetup.activeSl,
        activeSetup.tp1,
        activeSetup.tp2,
        activeSetup.tp3,
      ]) {
        if (p != null && Number.isFinite(p)) prices.push(p);
      }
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

    const delivStartIdx = activeSetup ? idxOfTime(activeSetup.delivFvgT) : -1;
    const invStartIdx = activeSetup ? idxOfTime(activeSetup.invFvgT) : -1;
    const sweepIdx = activeSetup ? idxOfTime(activeSetup.sweepT) : -1;
    const entryIdx = activeSetup?.et != null ? idxOfTime(activeSetup.et) : -1;
    const exitIdx = activeSetup?.exitT != null ? idxOfTime(activeSetup.exitT) : -1;

    const rawLines: LevelTagItem[] = [];
    if (activeSetup) {
      rawLines.push({
        key: 'sw',
        label: 'SWEEP',
        price: activeSetup.sweepLevel,
        stroke: '#f5b942',
        textFill: '#fcd36a',
        dash: '5 3',
        opacity: 0.78,
      });
      if (activeSetup.entry != null) {
        rawLines.push({
          key: 'entry',
          label: 'IN',
          price: activeSetup.entry,
          stroke: '#e8edf5',
          textFill: '#f1f5f9',
          strokeWidth: 1.4,
        });
      }
      const slPrice = activeSetup.beMoved ? activeSetup.activeSl : activeSetup.sl;
      if (slPrice != null) {
        rawLines.push({
          key: 'sl',
          label: activeSetup.beMoved ? 'BE' : 'SL',
          price: slPrice,
          stroke: activeSetup.beMoved ? '#c084fc' : '#ff5a7a',
          textFill: activeSetup.beMoved ? '#e9d5ff' : '#ff7a95',
          strokeWidth: 1.25,
        });
      }
      if (activeSetup.tp1 != null) {
        rawLines.push({
          key: 'tp1',
          label: 'TP1',
          price: activeSetup.tp1,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '4 3',
        });
      }
      if (activeSetup.tp2 != null) {
        rawLines.push({
          key: 'tp2',
          label: 'TP2',
          price: activeSetup.tp2,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '3 3',
          opacity: 0.85,
        });
      }
      if (activeSetup.tp3 != null) {
        rawLines.push({
          key: 'tp3',
          label: 'TP3',
          price: activeSetup.tp3,
          stroke: '#26d99a',
          textFill: '#3fe8ae',
          dash: '2 3',
          opacity: 0.72,
        });
      }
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

    const overlapBottom =
      activeSetup && activeSetup.sniper
        ? Math.max(activeSetup.invFvg[0], activeSetup.delivFvg[0])
        : null;
    const overlapTop =
      activeSetup && activeSetup.sniper
        ? Math.min(activeSetup.invFvg[1], activeSetup.delivFvg[1])
        : null;

    return (
      <div className="mx-auto rounded-xl border border-[#1f2d42] bg-[#080c14] p-2.5 sm:p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8da0b8]">
          <span className="font-semibold text-[#e8edf5]">
            M15 A+ iFVG Execution Chart
          </span>
          {activeSetup && (
            <span className="font-mono tabular-nums">
              Sweep {formatUtcTime(activeSetup.sweepT)}
              {activeSetup.et ? ` · Entry ${formatUtcTime(activeSetup.et)}` : ''}
              {activeSetup.exitT ? ` · Exit ${formatUtcTime(activeSetup.exitT)}` : ''}
            </span>
          )}
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className="mx-auto block h-auto w-full select-none"
          role="img"
          aria-label={`${meta.name} M15 A+ iFVG chart`}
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

          {/* Delivery FVG Box */}
          {activeSetup && (() => {
            const startX = delivStartIdx >= 0 ? xOf(delivStartIdx) : padL;
            const w = Math.max(10, W - padR - startX);
            const yTop = Math.min(yOf(activeSetup.delivFvg[0]), yOf(activeSetup.delivFvg[1]));
            const h = Math.max(3, Math.abs(yOf(activeSetup.delivFvg[0]) - yOf(activeSetup.delivFvg[1])));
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
                {w >= 60 && (
                  <text
                    x={startX + 6}
                    y={Math.max(padT + 11, yTop + 11)}
                    fill="#5eead4"
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    DELIV FVG
                  </text>
                )}
              </g>
            );
          })()}

          {/* Inverted FVG (iFVG) Box */}
          {activeSetup && (() => {
            const startX = invStartIdx >= 0 ? xOf(invStartIdx) : padL;
            const w = Math.max(10, W - padR - startX);
            const yTop = Math.min(yOf(activeSetup.invFvg[0]), yOf(activeSetup.invFvg[1]));
            const h = Math.max(3, Math.abs(yOf(activeSetup.invFvg[0]) - yOf(activeSetup.invFvg[1])));
            return (
              <g>
                <rect
                  x={startX}
                  y={yTop}
                  width={w}
                  height={h}
                  fill="#f472b6"
                  fillOpacity="0.2"
                  stroke="#f472b6"
                  strokeOpacity="0.7"
                  strokeWidth="1.2"
                />
                {w >= 48 && (
                  <text
                    x={startX + 6}
                    y={Math.min(H - padB - 4, yTop + h - 4)}
                    fill="#fbcfe8"
                    fontSize="9"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    iFVG
                  </text>
                )}
              </g>
            );
          })()}

          {/* Sniper Overlap Highlight */}
          {activeSetup?.sniper && overlapBottom != null && overlapTop != null && overlapTop > overlapBottom && (() => {
            const startX = Math.max(
              delivStartIdx >= 0 ? xOf(delivStartIdx) : padL,
              invStartIdx >= 0 ? xOf(invStartIdx) : padL
            );
            const w = Math.max(10, W - padR - startX);
            const yTop = Math.min(yOf(overlapBottom), yOf(overlapTop));
            const h = Math.max(2, Math.abs(yOf(overlapBottom) - yOf(overlapTop)));
            return (
              <g>
                <rect
                  x={startX}
                  y={yTop}
                  width={w}
                  height={h}
                  fill="#f5b942"
                  fillOpacity="0.22"
                  stroke="#f5b942"
                  strokeOpacity="0.75"
                  strokeWidth="1"
                />
                {w >= 80 && (
                  <text
                    x={W - padR - 6}
                    y={Math.max(padT + 11, yTop + 10)}
                    textAnchor="end"
                    fill="#fde68a"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    SNIPER OVERLAP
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

          {activeSetup && sweepIdx >= 0 && (
            <ChartMarkerPill
              x={xOf(sweepIdx)}
              y={yOf(activeSetup.sweepPrice)}
              label="SWEEP"
              color="#f5b942"
              placeAbove={activeSetup.dir !== 'BUY'}
              minX={padL}
              maxX={W - padR}
              minY={padT}
              maxY={H - padB}
            />
          )}
          {activeSetup && entryIdx >= 0 && activeSetup.entry != null && (
            <ChartMarkerPill
              x={xOf(entryIdx)}
              y={yOf(activeSetup.entry)}
              label="IN"
              color="#fbcfe8"
              placeAbove
              dotR={4.8}
              dotStroke="#f472b6"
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
                    : activeSetup.tp >= 2
                      ? activeSetup.tp1
                      : activeSetup.sl;
              if (exitP == null) return null;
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
      aria-label={`${meta.name} M15 A+ iFVG details`}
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
                {meta.name} · M15 A+ iFVG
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
              {activeSetup?.sniper && (
                <span className="inline-flex items-center gap-1 rounded border border-[#f5b942]/55 bg-[#241d10] px-2 py-0.5 font-mono text-[10px] font-bold text-[#fde68a]">
                  <Crosshair className="h-3 w-3" />
                  <span>SNIPER (iFVG ∩ Delivery)</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#8da0b8]">
              {activeSetup ? (
                <>
                  iFVG{' '}
                  <span className="font-mono text-[#fbcfe8]">
                    {formatPrice(activeSetup.invFvg[0])}–{formatPrice(activeSetup.invFvg[1])}
                  </span>{' '}
                  · Delivery FVG{' '}
                  <span className="font-mono text-[#5eead4]">
                    {formatPrice(activeSetup.delivFvg[0])}–{formatPrice(activeSetup.delivFvg[1])}
                  </span>{' '}
                  · P/D <span className="font-mono text-[#e8edf5]">{Math.round(activeSetup.pdPct)}%</span>
                  {' · '}Risk{' '}
                  <span className="font-mono text-[#e8edf5]">{activeSetup.riskAtr.toFixed(2)}× ATR</span>
                  {' · '}Target{' '}
                  <span className="font-mono text-[#e8edf5]">
                    {activeSetup.liqType} ({activeSetup.liqR.toFixed(1)}R)
                  </span>
                </>
              ) : (
                'No M15 A+ iFVG setups found inside the loaded history.'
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
                        activeSetup.entry != null &&
                        Math.abs(leg.slPrice - activeSetup.entry) < 1e-9
                          ? 'text-[#f5b942]'
                          : activeSetup.tp >= 2 &&
                              activeSetup.tp1 != null &&
                              Math.abs(leg.slPrice - activeSetup.tp1) < 1e-9
                            ? 'text-[#22c28a]'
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
            Recent {meta.name} M15 A+ iFVG Entries
          </h3>
          {symbolHistory.length === 0 ? (
            <p className="rounded-lg border border-[#1b2535] bg-[#0f1520] px-3 py-4 text-center text-xs text-[#5b6b82]">
              No triggered M15 A+ iFVG entries for {meta.name} inside the loaded M15 window.
            </p>
          ) : (
            <div className="divide-y divide-[#1b2535] rounded-lg border border-[#1b2535] bg-[#0f1520]">
              {symbolHistory.map((item) => (
                <div
                  key={`${item.sym}-${item.invT}-${item.invFvgT}`}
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
                      {item.dir}
                    </span>
                    {item.sniper && (
                      <span className="rounded border border-[#f5b942]/45 bg-[#241d10] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#fde68a]">
                        SNIPER
                      </span>
                    )}
                    <span className="font-mono text-[11px] text-[#8da0b8]">
                      {formatUtcTime(item.et ?? item.invT)}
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

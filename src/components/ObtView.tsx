import React, { useEffect, useMemo, useState } from 'react';
import { Layers, X } from 'lucide-react';
import { SYMS, formatPrice, formatUtcTime } from '../engine/crtModel';
import {
  DEALING_RANGE_LOOKBACK,
  FVG_TIMEFRAMES,
  RECENT_BROKEN_FVG_BARS,
  computeBrokenFvgs,
  computeDealingRange,
  computeTestingFvgs,
  type FvgTestStatus,
  type FvgTimeframe,
  type ObtBrokenFvg,
  type ObtTestingFvg,
  type PdZone,
} from '../engine/obtEngine';
import { CHART_COLORS, ChartGrid } from './chartHelpers';
import type { Candle, SymbolMeta, SymbolState } from '../types/scanner';

interface ObtViewProps {
  symbols: Record<string, SymbolState>;
}

type ActiveTab = 'testing' | 'broken';
type TfFilter = 'all' | FvgTimeframe;
type ZoneFilter = 'all' | 'premium' | 'discount' | 'aligned';
type DirFilter = 'all' | 'bull' | 'bear';

interface TestingCardItem {
  meta: SymbolMeta;
  tf: FvgTimeframe;
  fvg: ObtTestingFvg;
  livePx: number | null;
}

interface BrokenCardItem {
  meta: SymbolMeta;
  tf: FvgTimeframe;
  fvg: ObtBrokenFvg;
  livePx: number | null;
}

const TF_META: Record<FvgTimeframe, { label: string; badgeClass: string }> = {
  h1: {
    label: 'H1',
    badgeClass: 'border-sky-400/35 bg-sky-500/10 text-sky-300',
  },
  h4: {
    label: 'H4',
    badgeClass: 'border-amber-400/35 bg-amber-500/10 text-amber-300',
  },
  d1: {
    label: 'D1',
    badgeClass: 'border-purple-400/35 bg-purple-500/10 text-purple-300',
  },
};

const TEST_STATUS_META: Record<
  FvgTestStatus,
  { label: string; pillClass: string }
> = {
  LIVE_INSIDE: {
    label: 'INSIDE',
    pillClass: 'border-[#00E5CC]/45 bg-[#00E5CC]/12 text-[#5ef7e4]',
  },
  BREACHING: {
    label: 'BREACHING',
    pillClass: 'border-[#f0506e]/45 bg-[#f0506e]/12 text-[#ff879c]',
  },
  WICK_TEST: {
    label: 'WICK TEST',
    pillClass: 'border-[#f5b942]/45 bg-[#f5b942]/12 text-[#fbd174]',
  },
  RETEST: {
    label: 'RETEST',
    pillClass: 'border-[#60a5fa]/40 bg-[#60a5fa]/10 text-[#93c5fd]',
  },
};

function getCandlesForTf(s: SymbolState | undefined, tf: FvgTimeframe): Candle[] {
  if (!s) return [];
  if (tf === 'h1') return s.h1;
  if (tf === 'h4') return s.h4;
  return s.d1;
}

function isTfLoaded(s: SymbolState | undefined, tf: FvgTimeframe): boolean {
  if (!s) return false;
  if (tf === 'h1') return s.loadedH1;
  if (tf === 'h4') return s.loadedH4;
  return s.loadedD1;
}

function formatBarsAgo(bars: number): string {
  if (bars <= 0) return 'last bar';
  return bars === 1 ? '1 bar ago' : `${bars} bars ago`;
}

function formatShortUtc(ts: number): string {
  const full = formatUtcTime(ts);
  // Trim trailing " UTC" to keep cards tight if present
  return full.replace(/\s*UTC$/i, '');
}

function zoneBadgeClass(zone: PdZone): string {
  return zone === 'PREMIUM'
    ? 'border-[#f5b942]/40 bg-[#f5b942]/10 text-[#f5b942]'
    : 'border-[#22c28a]/40 bg-[#22c28a]/10 text-[#22c28a]';
}

interface FvgChartModalProps {
  meta: SymbolMeta;
  tf: FvgTimeframe;
  candles: Candle[];
  livePx: number | null;
  testingFvgs: ObtTestingFvg[];
  brokenFvgs: ObtBrokenFvg[];
  initialFocusId?: string;
  onClose: () => void;
}

const FvgChartModal: React.FC<FvgChartModalProps> = ({
  meta,
  tf,
  candles,
  livePx,
  testingFvgs,
  brokenFvgs,
  initialFocusId,
  onClose,
}) => {
  const [focusId, setFocusId] = useState<string | undefined>(initialFocusId);

  useEffect(() => {
    setFocusId(initialFocusId);
  }, [initialFocusId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const viewCount = Math.min(candles.length, 90);
  const startIdx = Math.max(0, candles.length - viewCount);
  const slice = candles.slice(startIdx);

  const dealingRange = useMemo(
    () => computeDealingRange(candles, DEALING_RANGE_LOOKBACK),
    [candles]
  );

  const width = 960;
  const height = 400;
  const padL = 20;
  const padR = 116;
  const padT = 26;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const visibleTesting = useMemo(
    () =>
      testingFvgs.filter(
        (fvg) => fvg.bornBar >= startIdx - 40 || fvg.id === focusId
      ),
    [testingFvgs, focusId, startIdx]
  );

  const visibleBroken = useMemo(
    () =>
      brokenFvgs.filter(
        (fvg) =>
          fvg.barsSinceBreak <= RECENT_BROKEN_FVG_BARS || fvg.id === focusId
      ),
    [brokenFvgs, focusId]
  );

  const focusedTesting = visibleTesting.find((f) => f.id === focusId);
  const focusedBroken = visibleBroken.find((f) => f.id === focusId);
  const focusedRange = useMemo(() => {
    if (
      focusedBroken &&
      focusedBroken.rangeHigh != null &&
      focusedBroken.rangeLow != null &&
      focusedBroken.eq != null
    ) {
      return {
        high: focusedBroken.rangeHigh,
        low: focusedBroken.rangeLow,
        eq: focusedBroken.eq,
      };
    }
    if (dealingRange) {
      return {
        high: dealingRange.high,
        low: dealingRange.low,
        eq: dealingRange.eq,
      };
    }
    return null;
  }, [dealingRange, focusedBroken]);

  const { minP, maxP } = useMemo(() => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of slice) {
      if (c.l < lo) lo = c.l;
      if (c.h > hi) hi = c.h;
    }
    if (livePx != null && Number.isFinite(livePx)) {
      if (livePx < lo) lo = livePx;
      if (livePx > hi) hi = livePx;
    }
    if (focusedRange) {
      if (focusedRange.eq < lo) lo = focusedRange.eq;
      if (focusedRange.eq > hi) hi = focusedRange.eq;
    }
    for (const f of [focusedTesting, focusedBroken]) {
      if (!f) continue;
      if (f.bot < lo) lo = f.bot;
      if (f.top > hi) hi = f.top;
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
      return { minP: 0, maxP: 1 };
    }
    const pad = (hi - lo) * 0.08;
    return { minP: lo - pad, maxP: hi + pad };
  }, [slice, livePx, focusedRange, focusedTesting, focusedBroken]);

  const span = Math.max(maxP - minP, 1e-9);
  const projectY = (p: number) => padT + ((maxP - p) / span) * plotH;
  const clampY = (y: number) => Math.max(padT, Math.min(padT + plotH, y));
  const stepX = slice.length > 0 ? plotW / slice.length : plotW;
  const barX = (localIdx: number) => padL + (localIdx + 0.5) * stepX;

  const eqY = focusedRange ? projectY(focusedRange.eq) : null;
  const eqVisible = eqY != null && eqY >= padT && eqY <= padT + plotH;
  const liveY =
    livePx != null && Number.isFinite(livePx) ? projectY(livePx) : null;
  const liveVisible = liveY != null && liveY >= padT && liveY <= padT + plotH;

  const occupiedYs: number[] = [];
  if (eqVisible && eqY != null) occupiedYs.push(eqY);
  if (liveVisible && liveY != null) occupiedYs.push(liveY);

  const bodyW = Math.max(2, Math.min(8, stepX * 0.62));
  const timeTicks = useMemo(() => {
    if (slice.length < 2) return [];
    const idxs = [0, Math.floor(slice.length / 3), Math.floor((slice.length * 2) / 3), slice.length - 1];
    return Array.from(new Set(idxs)).map((idx) => ({
      x: barX(idx),
      label: formatShortUtc(slice[idx].t),
    }));
  }, [slice]);

  const tfMeta = TF_META[tf];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${meta.name} ${tfMeta.label} FVG Chart`}
    >
      <div
        className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-xl border border-[#1b2535] bg-[#0b0f17] p-4 shadow-2xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal header */}
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-white">
                {meta.name}
              </h3>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${tfMeta.badgeClass}`}
              >
                {tfMeta.label}
              </span>
              <span className="text-xs text-slate-400">
                {viewCount} bars · {DEALING_RANGE_LOOKBACK}-bar dealing range
              </span>
            </div>
            {focusedRange && (
              <p className="mt-1 font-mono text-[11px] text-slate-400">
                Range: {formatPrice(focusedRange.low)} –{' '}
                {formatPrice(focusedRange.high)} ·{' '}
                <span className="text-[#f5b942]">
                  EQ (50%): {formatPrice(focusedRange.eq)}
                </span>
                {livePx != null && Number.isFinite(livePx) && (
                  <>
                    {' '}
                    · Live:{' '}
                    <span className="text-[#00E5CC]">
                      {formatPrice(livePx)}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-1.5 text-slate-300 transition hover:border-slate-500 hover:text-white"
            aria-label="Close chart modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Chart legend */}
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] border border-[#f5b942]/40 bg-[#f5b942]/12" />
            Premium (&ge;50%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] border border-[#22c28a]/40 bg-[#22c28a]/12" />
            Discount (&lt;50%)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] border border-[#00E5CC]/60 bg-[#00E5CC]/18" />
            Testing FVG
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-3 rounded-[2px] border border-dashed border-[#f0506e]/70 bg-[#f0506e]/10" />
            Broken FVG
          </span>
        </div>

        {/* SVG chart */}
        <div className="overflow-x-auto rounded-lg border border-[#1b2535] bg-[#090e17]">
          {slice.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-slate-400">
              No candle history loaded yet for {meta.name} {tfMeta.label}.
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-auto w-full min-w-[640px] select-none"
            >
              <ChartGrid
                padL={padL}
                padT={padT}
                plotW={plotW}
                plotH={plotH}
                minP={minP}
                maxP={maxP}
                occupiedYs={occupiedYs}
                ticks={5}
              />

              {/* Premium & Discount background shading */}
              {focusedRange && eqY != null && (
                <g pointerEvents="none">
                  {clampY(eqY) > padT && (
                    <rect
                      x={padL}
                      y={padT}
                      width={plotW}
                      height={Math.max(0, clampY(eqY) - padT)}
                      fill="#f5b942"
                      fillOpacity="0.055"
                    />
                  )}
                  {padT + plotH > clampY(eqY) && (
                    <rect
                      x={padL}
                      y={clampY(eqY)}
                      width={plotW}
                      height={Math.max(0, padT + plotH - clampY(eqY))}
                      fill="#22c28a"
                      fillOpacity="0.055"
                    />
                  )}
                  <text
                    x={padL + 8}
                    y={padT + 14}
                    fill="#f5b942"
                    fillOpacity="0.65"
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    PREMIUM
                  </text>
                  <text
                    x={padL + 8}
                    y={padT + plotH - 7}
                    fill="#22c28a"
                    fillOpacity="0.65"
                    fontSize="9.5"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    DISCOUNT
                  </text>
                </g>
              )}

              {/* Broken FVG boxes (drawn behind candles) */}
              {visibleBroken.map((fvg) => {
                const isFocused = fvg.id === focusId;
                const localStart = Math.max(0, fvg.midBar - startIdx);
                const localEnd = Math.min(
                  slice.length - 1,
                  Math.max(localStart, fvg.brokenBar - startIdx)
                );
                if (fvg.brokenBar < startIdx && !isFocused) return null;
                const x1 = padL + localStart * stepX;
                const x2 = padL + (localEnd + 1) * stepX;
                const yTop = clampY(projectY(fvg.top));
                const yBot = clampY(projectY(fvg.bot));
                const boxH = Math.max(2, yBot - yTop);
                const stroke = fvg.dir === 1 ? '#26a69a' : '#ef5350';
                const breakLocal = fvg.brokenBar - startIdx;
                const showBreakMark =
                  breakLocal >= 0 && breakLocal < slice.length;
                const bx = barX(Math.max(0, Math.min(slice.length - 1, breakLocal)));
                const by = clampY(projectY(fvg.brokenPrice));

                return (
                  <g
                    key={`brk-${fvg.id}`}
                    opacity={isFocused ? 1 : focusId ? 0.35 : 0.72}
                  >
                    <rect
                      x={x1}
                      y={yTop}
                      width={Math.max(6, x2 - x1)}
                      height={boxH}
                      fill={stroke}
                      fillOpacity={isFocused ? 0.2 : 0.08}
                      stroke={stroke}
                      strokeOpacity={isFocused ? 0.95 : 0.55}
                      strokeWidth={isFocused ? 1.6 : 1}
                      strokeDasharray="4 3"
                    />
                    {showBreakMark && (
                      <g>
                        <circle
                          cx={bx}
                          cy={by}
                          r={isFocused ? 7 : 5.5}
                          fill="#0b0f17"
                          stroke="#f0506e"
                          strokeWidth="1.4"
                        />
                        <text
                          x={bx}
                          y={by + 3.2}
                          textAnchor="middle"
                          fill="#f0506e"
                          fontSize={isFocused ? '9.5' : '8'}
                          fontWeight="800"
                          fontFamily="IBM Plex Mono, ui-monospace, monospace"
                        >
                          ✕
                        </text>
                      </g>
                    )}
                    {isFocused && (
                      <text
                        x={Math.min(padL + plotW - 92, x1 + 4)}
                        y={Math.max(padT + 12, yTop - 4)}
                        fill={stroke}
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      >
                        {fvg.dir === 1 ? 'BULL' : 'BEAR'} BROKEN
                        {fvg.pdZone ? ` · ${fvg.pdZone.slice(0, 4)}` : ''}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Testing FVG boxes (active unbroken) */}
              {visibleTesting.map((fvg) => {
                const isFocused = fvg.id === focusId;
                const localStart = Math.max(0, fvg.midBar - startIdx);
                const x1 = padL + localStart * stepX;
                const x2 = padL + plotW;
                const yTop = clampY(projectY(fvg.top));
                const yBot = clampY(projectY(fvg.bot));
                const boxH = Math.max(2.5, yBot - yTop);
                const color =
                  fvg.dir === 1 ? CHART_COLORS.bull : CHART_COLORS.bear;

                return (
                  <g
                    key={`tst-${fvg.id}`}
                    opacity={isFocused ? 1 : focusId ? 0.35 : 0.78}
                  >
                    <rect
                      x={x1}
                      y={yTop}
                      width={Math.max(8, x2 - x1)}
                      height={boxH}
                      fill={color}
                      fillOpacity={isFocused ? 0.24 : 0.11}
                      stroke={isFocused ? '#00E5CC' : color}
                      strokeOpacity={isFocused ? 1 : 0.65}
                      strokeWidth={isFocused ? 1.8 : 1}
                    />
                    {isFocused && (
                      <text
                        x={Math.min(padL + plotW - 140, x1 + 5)}
                        y={Math.max(padT + 12, yTop - 4)}
                        fill="#5ef7e4"
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="IBM Plex Mono, ui-monospace, monospace"
                      >
                        {fvg.dir === 1 ? 'BULL' : 'BEAR'} FVG ·{' '}
                        {TEST_STATUS_META[fvg.testStatus].label} ·{' '}
                        {fvg.pdZone.slice(0, 4)} {fvg.rangePct.toFixed(0)}%
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Candlesticks */}
              {slice.map((c, idx) => {
                const cx = barX(idx);
                const isBull = c.c >= c.o;
                const color = isBull ? CHART_COLORS.bull : CHART_COLORS.bear;
                const yH = clampY(projectY(c.h));
                const yL = clampY(projectY(c.l));
                const yO = clampY(projectY(c.o));
                const yC = clampY(projectY(c.c));
                const bTop = Math.min(yO, yC);
                const bH = Math.max(1.2, Math.abs(yC - yO));

                return (
                  <g key={c.t}>
                    <line
                      x1={cx}
                      y1={yH}
                      x2={cx}
                      y2={yL}
                      stroke={color}
                      strokeWidth="1"
                    />
                    <rect
                      x={cx - bodyW / 2}
                      y={bTop}
                      width={bodyW}
                      height={bH}
                      fill={color}
                      fillOpacity={isBull ? 0.92 : 0.92}
                      rx="0.6"
                    />
                  </g>
                );
              })}

              {/* 50% Equilibrium line */}
              {focusedRange && eqVisible && eqY != null && (
                <g>
                  <line
                    x1={padL}
                    y1={eqY}
                    x2={padL + plotW}
                    y2={eqY}
                    stroke="#f5b942"
                    strokeWidth="1.25"
                    strokeDasharray="6 4"
                    strokeOpacity="0.85"
                  />
                  <rect
                    x={padL + plotW + 6}
                    y={eqY - 8}
                    width={104}
                    height={16}
                    rx="3"
                    fill="#0b111c"
                    stroke="#f5b942"
                    strokeOpacity="0.8"
                    strokeWidth="0.9"
                  />
                  <text
                    x={padL + plotW + 11}
                    y={eqY + 3.5}
                    fill="#f5b942"
                    fontSize="9.2"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    EQ {formatPrice(focusedRange.eq)}
                  </text>
                </g>
              )}

              {/* Live price line */}
              {liveVisible && liveY != null && livePx != null && (
                <g>
                  <line
                    x1={padL}
                    y1={liveY}
                    x2={padL + plotW}
                    y2={liveY}
                    stroke="#00E5CC"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                    strokeOpacity="0.85"
                  />
                  <rect
                    x={padL + plotW + 6}
                    y={liveY - 8}
                    width={104}
                    height={16}
                    rx="3"
                    fill="#0b111c"
                    stroke="#00E5CC"
                    strokeOpacity="0.9"
                    strokeWidth="0.9"
                  />
                  <text
                    x={padL + plotW + 11}
                    y={liveY + 3.5}
                    fill="#5ef7e4"
                    fontSize="9.2"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, ui-monospace, monospace"
                  >
                    {formatPrice(livePx)}
                  </text>
                </g>
              )}

              {/* Time axis */}
              {timeTicks.map((tick) => (
                <text
                  key={tick.x}
                  x={tick.x}
                  y={height - 12}
                  textAnchor="middle"
                  fill={CHART_COLORS.axisText}
                  fontSize="9.5"
                  fontFamily="IBM Plex Mono, ui-monospace, monospace"
                >
                  {tick.label}
                </text>
              ))}
            </svg>
          )}
        </div>

        {/* Lists under the chart */}
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Testing FVGs list */}
          <div className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-3">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Testing Now on {tfMeta.label} ({testingFvgs.length})
              </h4>
              <span className="text-[11px] text-slate-500">Click to highlight</span>
            </div>
            {testingFvgs.length === 0 ? (
              <p className="text-xs text-slate-500">
                No active {tfMeta.label} FVGs being tested right now.
              </p>
            ) : (
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {testingFvgs.map((fvg) => {
                  const selected = fvg.id === focusId;
                  const st = TEST_STATUS_META[fvg.testStatus];
                  return (
                    <button
                      key={fvg.id}
                      type="button"
                      onClick={() => setFocusId(selected ? undefined : fvg.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition ${
                        selected
                          ? 'border-[#00E5CC]/60 bg-[#00E5CC]/10'
                          : 'border-[#1b2535] bg-[#0b0f17] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-semibold ${
                            fvg.dir === 1 ? 'text-[#22c28a]' : 'text-[#f0506e]'
                          }`}
                        >
                          {fvg.dir === 1 ? 'BULL' : 'BEAR'}
                        </span>
                        <span
                          className={`rounded border px-1 py-0.5 font-mono text-[9.5px] font-semibold ${zoneBadgeClass(
                            fvg.pdZone
                          )}`}
                        >
                          {fvg.pdZone === 'PREMIUM' ? 'PREM' : 'DISC'}{' '}
                          {fvg.rangePct.toFixed(0)}%
                        </span>
                        <span
                          className={`rounded border px-1 py-0.5 font-mono text-[9.5px] font-semibold ${st.pillClass}`}
                        >
                          {st.label}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-300">
                        {formatPrice(fvg.bot)} – {formatPrice(fvg.top)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recently broken FVGs list */}
          <div className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-3">
            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Recently Broken on {tfMeta.label} ({visibleBroken.length})
              </h4>
              <span className="text-[11px] text-slate-500">
                Last {RECENT_BROKEN_FVG_BARS} bars
              </span>
            </div>
            {visibleBroken.length === 0 ? (
              <p className="text-xs text-slate-500">
                No {tfMeta.label} FVGs broken in the last{' '}
                {RECENT_BROKEN_FVG_BARS} bars.
              </p>
            ) : (
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {visibleBroken.map((fvg) => {
                  const selected = fvg.id === focusId;
                  return (
                    <button
                      key={fvg.id}
                      type="button"
                      onClick={() => setFocusId(selected ? undefined : fvg.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition ${
                        selected
                          ? 'border-[#f0506e]/60 bg-[#f0506e]/10'
                          : 'border-[#1b2535] bg-[#0b0f17] hover:border-slate-600'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-semibold ${
                            fvg.dir === 1 ? 'text-[#22c28a]' : 'text-[#f0506e]'
                          }`}
                        >
                          {fvg.dir === 1 ? 'BULL' : 'BEAR'}
                        </span>
                        {fvg.pdZone && fvg.rangePct != null && (
                          <span
                            className={`rounded border px-1 py-0.5 font-mono text-[9.5px] font-semibold ${zoneBadgeClass(
                              fvg.pdZone
                            )}`}
                          >
                            {fvg.pdZone === 'PREMIUM' ? 'PREM' : 'DISC'}{' '}
                            {fvg.rangePct.toFixed(0)}%
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-slate-400">
                          {formatBarsAgo(fvg.barsSinceBreak)}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-300">
                        {formatPrice(fvg.brokenPrice)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const INITIAL_CARD_LIMIT = 18;

export const ObtView: React.FC<ObtViewProps> = ({ symbols }) => {
  const [activeTab, setActiveTab] = useState<ActiveTab>('testing');
  const [tfFilter, setTfFilter] = useState<TfFilter>('all');
  const [zoneFilter, setZoneFilter] = useState<ZoneFilter>('all');
  const [dirFilter, setDirFilter] = useState<DirFilter>('all');
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<{
    meta: SymbolMeta;
    tf: FvgTimeframe;
    focusId?: string;
  } | null>(null);

  const readiness = useMemo(() => {
    let h1 = 0;
    let h4 = 0;
    let d1 = 0;
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (isTfLoaded(s, 'h1')) h1 += 1;
      if (isTfLoaded(s, 'h4')) h4 += 1;
      if (isTfLoaded(s, 'd1')) d1 += 1;
    }
    return { h1, h4, d1, total: SYMS.length };
  }, [symbols]);

  const { allTesting, allBroken, bySymbolTf } = useMemo(() => {
    const testing: TestingCardItem[] = [];
    const broken: BrokenCardItem[] = [];
    const lookup: Record<
      string,
      { testing: ObtTestingFvg[]; broken: ObtBrokenFvg[] }
    > = {};

    for (const meta of SYMS) {
      const state = symbols[meta.code];
      const livePx =
        state?.px != null && Number.isFinite(state.px) ? state.px : null;

      for (const tf of FVG_TIMEFRAMES) {
        const candles = getCandlesForTf(state, tf);
        const key = `${meta.code}:${tf}`;
        if (candles.length < 4) {
          lookup[key] = { testing: [], broken: [] };
          continue;
        }
        const tList = computeTestingFvgs(
          candles,
          tf,
          livePx,
          DEALING_RANGE_LOOKBACK
        );
        const bList = computeBrokenFvgs(
          candles,
          tf,
          24,
          DEALING_RANGE_LOOKBACK
        ).filter((f) => f.barsSinceBreak <= RECENT_BROKEN_FVG_BARS);

        lookup[key] = { testing: tList, broken: bList };

        for (const fvg of tList) {
          testing.push({ meta, tf, fvg, livePx });
        }
        for (const fvg of bList) {
          broken.push({ meta, tf, fvg, livePx });
        }
      }
    }

    const statusRank: Record<FvgTestStatus, number> = {
      LIVE_INSIDE: 4,
      BREACHING: 3,
      WICK_TEST: 2,
      RETEST: 1,
    };
    const tfRank: Record<FvgTimeframe, number> = { d1: 3, h4: 2, h1: 1 };

    testing.sort((a, b) => {
      if (statusRank[b.fvg.testStatus] !== statusRank[a.fvg.testStatus]) {
        return statusRank[b.fvg.testStatus] - statusRank[a.fvg.testStatus];
      }
      if (a.fvg.aligned !== b.fvg.aligned) return a.fvg.aligned ? -1 : 1;
      if (tfRank[b.tf] !== tfRank[a.tf]) return tfRank[b.tf] - tfRank[a.tf];
      return b.fvg.bornT - a.fvg.bornT;
    });

    broken.sort((a, b) => {
      if (b.fvg.brokenT !== a.fvg.brokenT) return b.fvg.brokenT - a.fvg.brokenT;
      if (tfRank[b.tf] !== tfRank[a.tf]) return tfRank[b.tf] - tfRank[a.tf];
      return b.fvg.bornT - a.fvg.bornT;
    });

    return { allTesting: testing, allBroken: broken, bySymbolTf: lookup };
  }, [symbols]);

  const activeTfCounts = useMemo(() => {
    const src = activeTab === 'testing' ? allTesting : allBroken;
    let h1 = 0;
    let h4 = 0;
    let d1 = 0;
    for (const item of src) {
      if (item.tf === 'h1') h1 += 1;
      else if (item.tf === 'h4') h4 += 1;
      else d1 += 1;
    }
    return { all: src.length, h1, h4, d1 };
  }, [activeTab, allTesting, allBroken]);

  const filteredTesting = useMemo(() => {
    return allTesting.filter(({ tf, fvg }) => {
      if (tfFilter !== 'all' && tf !== tfFilter) return false;
      if (zoneFilter === 'premium' && fvg.pdZone !== 'PREMIUM') return false;
      if (zoneFilter === 'discount' && fvg.pdZone !== 'DISCOUNT') return false;
      if (zoneFilter === 'aligned' && !fvg.aligned) return false;
      if (dirFilter === 'bull' && fvg.dir !== 1) return false;
      if (dirFilter === 'bear' && fvg.dir !== -1) return false;
      return true;
    });
  }, [allTesting, tfFilter, zoneFilter, dirFilter]);

  const filteredBroken = useMemo(() => {
    return allBroken.filter(({ tf, fvg }) => {
      if (tfFilter !== 'all' && tf !== tfFilter) return false;
      if (zoneFilter === 'premium' && fvg.pdZone !== 'PREMIUM') return false;
      if (zoneFilter === 'discount' && fvg.pdZone !== 'DISCOUNT') return false;
      if (zoneFilter === 'aligned' && !fvg.aligned) return false;
      if (dirFilter === 'bull' && fvg.dir !== 1) return false;
      if (dirFilter === 'bear' && fvg.dir !== -1) return false;
      return true;
    });
  }, [allBroken, tfFilter, zoneFilter, dirFilter]);

  const kpis = useMemo(() => {
    if (activeTab === 'testing') {
      const prem = filteredTesting.filter((x) => x.fvg.pdZone === 'PREMIUM').length;
      const disc = filteredTesting.filter((x) => x.fvg.pdZone === 'DISCOUNT').length;
      const liveInside = filteredTesting.filter(
        (x) => x.fvg.testStatus === 'LIVE_INSIDE'
      ).length;
      return [
        {
          label: 'Testing Now',
          value: filteredTesting.length,
          color: 'text-white',
          sub: `${filteredTesting.filter((x) => x.fvg.aligned).length} SMC aligned`,
        },
        {
          label: 'Premium',
          value: prem,
          color: 'text-[#f5b942]',
          sub: 'At or above 50% EQ',
        },
        {
          label: 'Discount',
          value: disc,
          color: 'text-[#22c28a]',
          sub: 'Below 50% EQ',
        },
        {
          label: 'Live Inside',
          value: liveInside,
          color: 'text-[#5ef7e4]',
          sub: 'Price inside FVG now',
        },
      ];
    }

    const prem = filteredBroken.filter((x) => x.fvg.pdZone === 'PREMIUM').length;
    const disc = filteredBroken.filter((x) => x.fvg.pdZone === 'DISCOUNT').length;
    const htfCount = filteredBroken.filter(
      (x) => x.tf === 'h4' || x.tf === 'd1'
    ).length;
    return [
      {
        label: `Broken (${RECENT_BROKEN_FVG_BARS}b)`,
        value: filteredBroken.length,
        color: 'text-white',
        sub: `${filteredBroken.filter((x) => x.fvg.aligned).length} SMC aligned`,
      },
      {
        label: 'Premium',
        value: prem,
        color: 'text-[#f5b942]',
        sub: 'Broken in premium',
      },
      {
        label: 'Discount',
        value: disc,
        color: 'text-[#22c28a]',
        sub: 'Broken in discount',
      },
      {
        label: 'H4 / D1',
        value: htfCount,
        color: 'text-sky-300',
        sub: 'Higher-timeframe breaks',
      },
    ];
  }, [activeTab, filteredTesting, filteredBroken]);

  const activeListLen =
    activeTab === 'testing' ? filteredTesting.length : filteredBroken.length;
  const displayedTesting = showAll
    ? filteredTesting
    : filteredTesting.slice(0, INITIAL_CARD_LIMIT);
  const displayedBroken = showAll
    ? filteredBroken
    : filteredBroken.slice(0, INITIAL_CARD_LIMIT);

  const selectedData = useMemo(() => {
    if (!selected) return null;
    const state = symbols[selected.meta.code];
    const candles = getCandlesForTf(state, selected.tf);
    const livePx =
      state?.px != null && Number.isFinite(state.px) ? state.px : null;
    const entry = bySymbolTf[`${selected.meta.code}:${selected.tf}`] ?? {
      testing: [],
      broken: [],
    };
    return { candles, livePx, entry };
  }, [selected, symbols, bySymbolTf]);

  return (
    <div className="space-y-4">
      {/* Header banner */}
      <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-lg border border-[#22c28a]/30 bg-[#22c28a]/10 p-2 text-[#22c28a]">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">
                FVG Scanner (H1 · H4 · D1)
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Premium &amp; Discount zones ({DEALING_RANGE_LOOKBACK}-bar dealing
                range) · Real-time tests &amp; confirmed-bar invalidations
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-300">
            <span className="rounded-md border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1">
              {readiness.h1}/{readiness.total}{' '}
              <span className="text-sky-300">H1</span>
            </span>
            <span className="rounded-md border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1">
              {readiness.h4}/{readiness.total}{' '}
              <span className="text-amber-300">H4</span>
            </span>
            <span className="rounded-md border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1">
              {readiness.d1}/{readiness.total}{' '}
              <span className="text-purple-300">D1</span>
            </span>
          </div>
        </div>

        {/* Two prominent Tab toggle buttons */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('testing');
              setShowAll(false);
            }}
            className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === 'testing'
                ? 'border-[#00E5CC]/60 bg-[#00E5CC]/12 text-[#5ef7e4] shadow-[0_0_0_1px_rgba(0,229,204,0.18)]'
                : 'border-[#1b2535] bg-[#0b0f17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
            }`}
          >
            <span>Testing Now</span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-xs ${
                activeTab === 'testing'
                  ? 'bg-[#00E5CC]/20 text-[#5ef7e4]'
                  : 'bg-[#151d2b] text-slate-400'
              }`}
            >
              {allTesting.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('broken');
              setShowAll(false);
            }}
            className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-sm font-semibold transition ${
              activeTab === 'broken'
                ? 'border-[#f0506e]/60 bg-[#f0506e]/12 text-[#ff879c] shadow-[0_0_0_1px_rgba(240,80,110,0.18)]'
                : 'border-[#1b2535] bg-[#0b0f17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
            }`}
          >
            <span>Recently Broken</span>
            <span
              className={`rounded-md px-2 py-0.5 font-mono text-xs ${
                activeTab === 'broken'
                  ? 'bg-[#f0506e]/20 text-[#ff879c]'
                  : 'bg-[#151d2b] text-slate-400'
              }`}
            >
              {allBroken.length}
            </span>
          </button>
        </div>

        {/* Filter toggle button rows */}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-[#1b2535] pt-3">
          {/* Timeframe toggle */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-slate-500">
              TF
            </span>
            {(
              [
                { key: 'all', label: `All TFs (${activeTfCounts.all})` },
                { key: 'h1', label: `H1 (${activeTfCounts.h1})` },
                { key: 'h4', label: `H4 (${activeTfCounts.h4})` },
                { key: 'd1', label: `D1 (${activeTfCounts.d1})` },
              ] as Array<{ key: TfFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setTfFilter(opt.key);
                  setShowAll(false);
                }}
                className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition ${
                  tfFilter === opt.key
                    ? 'border-sky-400/55 bg-sky-500/15 text-sky-200'
                    : 'border-[#1b2535] bg-[#0b0f17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Zone toggle */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-slate-500">
              Zone
            </span>
            {(
              [
                { key: 'all', label: 'All Zones' },
                { key: 'premium', label: 'Premium' },
                { key: 'discount', label: 'Discount' },
                { key: 'aligned', label: 'Aligned' },
              ] as Array<{ key: ZoneFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setZoneFilter(opt.key);
                  setShowAll(false);
                }}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  zoneFilter === opt.key
                    ? opt.key === 'premium'
                      ? 'border-[#f5b942]/55 bg-[#f5b942]/15 text-[#fbd174]'
                      : opt.key === 'discount'
                        ? 'border-[#22c28a]/55 bg-[#22c28a]/15 text-[#66e5b8]'
                        : 'border-sky-400/55 bg-sky-500/15 text-sky-200'
                    : 'border-[#1b2535] bg-[#0b0f17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Direction toggle */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-medium text-slate-500">
              Dir
            </span>
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'bull', label: 'Bull' },
                { key: 'bear', label: 'Bear' },
              ] as Array<{ key: DirFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setDirFilter(opt.key);
                  setShowAll(false);
                }}
                className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                  dirFilter === opt.key
                    ? opt.key === 'bull'
                      ? 'border-[#22c28a]/55 bg-[#22c28a]/15 text-[#66e5b8]'
                      : opt.key === 'bear'
                        ? 'border-[#f0506e]/55 bg-[#f0506e]/15 text-[#ff879c]'
                        : 'border-sky-400/55 bg-sky-500/15 text-sky-200'
                    : 'border-[#1b2535] bg-[#0b0f17] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4-card KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3"
          >
            <div className="text-[11px] font-medium text-slate-400">
              {card.label}
            </div>
            <div className={`mt-1 font-mono text-2xl font-bold ${card.color}`}>
              {card.value}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* Card grid */}
      {activeTab === 'testing' ? (
        displayedTesting.length === 0 ? (
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] p-8 text-center">
            <p className="text-sm font-medium text-slate-300">
              No FVGs currently being tested match these filters.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Unbroken H1, H4, and D1 gaps appear here when price is inside,
              wicking into, breaching, or just retested the zone.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {displayedTesting.map(({ meta, tf, fvg, livePx }) => {
              const tfMeta = TF_META[tf];
              const stMeta = TEST_STATUS_META[fvg.testStatus];
              const isBull = fvg.dir === 1;
              return (
                <button
                  key={`${meta.code}:${fvg.id}`}
                  type="button"
                  onClick={() =>
                    setSelected({ meta, tf, focusId: fvg.id })
                  }
                  className="group rounded-xl border border-[#1b2535] bg-[#0f1520] p-3.5 text-left transition hover:border-slate-500/70 hover:bg-[#131b29]"
                >
                  {/* Top row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-white group-hover:text-[#5ef7e4]">
                        {meta.name}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${tfMeta.badgeClass}`}
                      >
                        {tfMeta.label}
                      </span>
                    </div>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${stMeta.pillClass}`}
                    >
                      {stMeta.label}
                    </span>
                  </div>

                  {/* Badges row */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        isBull
                          ? 'border-[#22c28a]/40 bg-[#22c28a]/12 text-[#22c28a]'
                          : 'border-[#f0506e]/40 bg-[#f0506e]/12 text-[#f0506e]'
                      }`}
                    >
                      {isBull ? 'BULL FVG' : 'BEAR FVG'}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${zoneBadgeClass(
                        fvg.pdZone
                      )}`}
                    >
                      {fvg.pdZone} {fvg.rangePct.toFixed(0)}%
                    </span>
                    {fvg.aligned && (
                      <span className="rounded border border-sky-400/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                        Aligned
                      </span>
                    )}
                  </div>

                  {/* 3-col metrics */}
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-[#1b2535] bg-[#0b0f17] p-2.5 font-mono">
                    <div>
                      <div className="text-[9.5px] uppercase text-slate-500">
                        FVG Zone
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold text-slate-100">
                        {formatPrice(fvg.bot)}
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        {formatPrice(fvg.top)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9.5px] uppercase text-slate-500">
                        EQ (50%)
                      </div>
                      <div className="mt-0.5 text-[11px] font-semibold text-[#f5b942]">
                        {formatPrice(fvg.eq)}
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        Live {formatPrice(livePx ?? fvg.testPrice)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9.5px] uppercase text-slate-500">
                        Far Edge
                      </div>
                      <div
                        className={`mt-0.5 text-[11px] font-semibold ${
                          isBull ? 'text-[#f0506e]' : 'text-[#22c28a]'
                        }`}
                      >
                        {formatPrice(fvg.farP)}
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        {fvg.ageBars}b old
                      </div>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="font-mono">
                      {fvg.touchCount} {fvg.touchCount === 1 ? 'touch' : 'touches'}
                    </span>
                    <span className="font-mono text-slate-500">
                      {formatShortUtc(fvg.lastTouchT)} UTC
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )
      ) : displayedBroken.length === 0 ? (
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] p-8 text-center">
          <p className="text-sm font-medium text-slate-300">
            No recently broken FVGs match these filters.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Confirmed H1, H4, and D1 gaps closed through their far edge within
            the last {RECENT_BROKEN_FVG_BARS} bars appear here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {displayedBroken.map(({ meta, tf, fvg }) => {
            const tfMeta = TF_META[tf];
            const isBull = fvg.dir === 1;
            return (
              <button
                key={`${meta.code}:${fvg.id}`}
                type="button"
                onClick={() => setSelected({ meta, tf, focusId: fvg.id })}
                className="group rounded-xl border border-[#1b2535] bg-[#0f1520] p-3.5 text-left transition hover:border-slate-500/70 hover:bg-[#131b29]"
              >
                {/* Top row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-white group-hover:text-[#ff879c]">
                      {meta.name}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${tfMeta.badgeClass}`}
                    >
                      {tfMeta.label}
                    </span>
                  </div>
                  <span className="rounded border border-[#f0506e]/40 bg-[#f0506e]/12 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#ff879c]">
                    BROKEN
                  </span>
                </div>

                {/* Badges row */}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      isBull
                        ? 'border-[#22c28a]/40 bg-[#22c28a]/12 text-[#22c28a]'
                        : 'border-[#f0506e]/40 bg-[#f0506e]/12 text-[#f0506e]'
                    }`}
                  >
                    {isBull ? 'BULL FVG' : 'BEAR FVG'}
                  </span>
                  {fvg.pdZone && fvg.rangePct != null && (
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${zoneBadgeClass(
                        fvg.pdZone
                      )}`}
                    >
                      {fvg.pdZone} {fvg.rangePct.toFixed(0)}%
                    </span>
                  )}
                  {fvg.aligned && (
                    <span className="rounded border border-sky-400/35 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                      Aligned
                    </span>
                  )}
                </div>

                {/* 3-col metrics */}
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-[#1b2535] bg-[#0b0f17] p-2.5 font-mono">
                  <div>
                    <div className="text-[9.5px] uppercase text-slate-500">
                      FVG Zone
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold text-slate-100">
                      {formatPrice(fvg.bot)}
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {formatPrice(fvg.top)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] uppercase text-slate-500">
                      Broken At
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold text-[#ff879c]">
                      {formatPrice(fvg.brokenPrice)}
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      {fvg.wasTouched ? 'Tapped 1st' : 'Clean break'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] uppercase text-slate-500">
                      EQ (50%)
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold text-[#f5b942]">
                      {fvg.eq != null ? formatPrice(fvg.eq) : '—'}
                    </div>
                    <div className="text-[10.5px] text-slate-400">
                      Age {fvg.ageBars}b
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-mono">
                    {formatBarsAgo(fvg.barsSinceBreak)}
                  </span>
                  <span className="font-mono text-slate-500">
                    {formatShortUtc(fvg.brokenT)} UTC
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Show all toggle */}
      {activeListLen > INITIAL_CARD_LIMIT && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll((prev) => !prev)}
            className="rounded-lg border border-[#1b2535] bg-[#0f1520] px-4 py-2 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
          >
            {showAll
              ? `Show top ${INITIAL_CARD_LIMIT}`
              : `Show all ${activeListLen} ${
                  activeTab === 'testing' ? 'testing' : 'broken'
                } FVGs`}
          </button>
        </div>
      )}

      {/* Chart modal */}
      {selected && selectedData && (
        <FvgChartModal
          meta={selected.meta}
          tf={selected.tf}
          candles={selectedData.candles}
          livePx={selectedData.livePx}
          testingFvgs={selectedData.entry.testing}
          brokenFvgs={selectedData.entry.broken}
          initialFocusId={selected.focusId}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
};

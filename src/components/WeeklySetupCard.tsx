import React from 'react';
import { LineChart, ShieldCheck } from 'lucide-react';
import {
  formatCountdown,
  formatFullUtcDate,
  formatPrice,
  formatR,
  formatUtcTime,
} from '../engine/crtModel';
import { WEEKLY_MAX_RISK_ATR, getWeeklyLiveRrr } from '../engine/h4WeeklyModel';
import { LeoBadge, LeoLevelsStrip } from './LeoBadge';
import type { SymbolMeta, SymbolState, WeeklySweepSetup } from '../types/scanner';

interface WeeklySetupCardProps {
  meta: SymbolMeta;
  setup: WeeklySweepSetup;
  state: SymbolState;
  now: number;
  onInspect: (meta: SymbolMeta, setup: WeeklySweepSetup) => void;
}

const STEP_LABELS = ['H4 Wick', 'M15 CISD', 'M15 FVG', 'Retest'];

export const WeeklySetupCard: React.FC<WeeklySetupCardProps> = ({
  meta,
  setup,
  state,
  now,
  onInspect,
}) => {
  const isEntered = setup.status === 'ENTERED';
  const isBuy = setup.dir === 'BUY';
  const liveRrr = isEntered ? getWeeklyLiveRrr(setup, state.px) : null;
  const secondsToM15Close = Math.max(0, 900 - (Math.floor(now) % 900));
  const secondsToH4Close = Math.max(0, 14400 - (Math.floor(now) % 14400));

  const statusBadgeCls =
    setup.status === 'ENTERED'
      ? 'border-[#c084fc]/50 bg-[#1a1426] text-[#e9d5ff]'
      : setup.status === 'NEAR'
        ? 'border-[#f5b942]/50 bg-[#241d10] text-[#fde68a]'
        : setup.status === 'WIN'
          ? 'border-[#22c28a]/50 bg-[#12382c]/60 text-[#22c28a]'
          : setup.status === 'LOSS'
            ? 'border-[#f0506e]/50 bg-[#3d1520]/60 text-[#fda4af]'
            : 'border-[#3b82f6]/45 bg-[#10203a] text-[#93c5fd]';

  const floatingR =
    isEntered && liveRrr?.liveR != null && setup.openLegs != null
      ? (setup.realizedR ?? 0) + liveRrr.liveR * setup.openLegs
      : null;

  return (
    <article className="min-w-0 overflow-hidden rounded-xl border border-[#1b2535] bg-[#0f1520] p-4 transition-colors hover:border-[#2c3c55]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#e8edf5]">{meta.name}</span>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-bold ${
              isBuy
                ? 'bg-[#12382c] text-[#22c28a]'
                : 'bg-[#3d1520] text-[#f0506e]'
            }`}
          >
            {setup.dir} · {setup.level}
          </span>
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${statusBadgeCls}`}
          >
            {setup.status}
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-[#00E5CC]/35 bg-[#00E5CC]/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#00E5CC]">
            <ShieldCheck className="h-3 w-3" />
            <span>BE @ TP1 · TP2→TP1</span>
          </span>
          <LeoBadge leo={setup.leo} />
        </div>

        <button
          type="button"
          onClick={() => onInspect(meta, setup)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white"
        >
          <LineChart className="h-3.5 w-3.5" />
          <span>View M15 Chart</span>
        </button>
      </div>

      {/* Stepper */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2535] pb-3 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {STEP_LABELS.map((label, idx) => {
            const done = setup.st[idx] === 1;
            return (
              <span
                key={label}
                className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  done
                    ? 'border-[#22c28a]/40 bg-[#12382c]/50 text-[#22c28a]'
                    : 'border-[#1b2535] bg-[#0b0f17] text-[#5b6b82]'
                }`}
              >
                {done ? '✓ ' : ''}
                {label}
              </span>
            );
          })}
        </div>
        <span className="font-mono font-semibold tabular-nums text-[#e8edf5]">
          Live {formatPrice(state.px)}
        </span>
      </div>

      {/* Timestamps & Status Note */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8da0b8]">
        <span>
          <strong className="text-[#cbd5e1]">{setup.level}</strong>{' '}
          <span className="font-mono tabular-nums">{formatPrice(setup.levelPrice)}</span>
          {' · '}H4 Sweep {formatUtcTime(setup.sweepH4T)}
          {setup.et ? ` · Entered ${formatUtcTime(setup.et)}` : ''}
        </span>
        <span className="font-mono text-[11px] text-[#cbd5e1]">{setup.note}</span>
      </div>

      {/* Entry Advice / Live Telemetry */}
      {!isEntered && (setup.status === 'WAIT' || setup.status === 'NEAR') && (() => {
        const livePx = state.px;
        const rawFvg = setup.fvg;
        const fvg =
          rawFvg &&
          Number.isFinite(rawFvg[0]) &&
          Number.isFinite(rawFvg[1]) &&
          rawFvg[0] <= rawFvg[1]
            ? rawFvg
            : null;
        const hasPx = livePx != null && Number.isFinite(livePx);
        const invalEdge = fvg ? (isBuy ? fvg[0] : fvg[1]) : null;
        const entryEdge = fvg ? (isBuy ? fvg[1] : fvg[0]) : null;
        const inFvg = Boolean(fvg && hasPx && livePx! >= fvg[0] && livePx! <= fvg[1]);
        const breachedFvg = Boolean(
          invalEdge != null &&
            hasPx &&
            (isBuy ? livePx! < invalEdge : livePx! > invalEdge)
        );
        const previewRiskAtr =
          fvg && setup.sl != null && setup.atr != null && setup.atr > 0
            ? Math.abs(setup.sl - (fvg[0] + fvg[1]) / 2) / setup.atr
            : null;
        const exceedsRiskCap =
          previewRiskAtr != null && previewRiskAtr > WEEKLY_MAX_RISK_ATR;

        const boxCls = breachedFvg || exceedsRiskCap
          ? 'border-[#f0506e]/50 bg-[#2a1219] text-[#fda4af]'
          : inFvg
            ? 'border-[#22c28a]/50 bg-[#0f241c] text-[#e8edf5]'
            : 'border-[#1b2535] bg-[#0b0f17] text-[#cbd5e1]';

        return (
          <div className={`mt-3 break-words rounded-lg border px-3 py-2 text-xs ${boxCls}`}>
            {setup.st[0] === 0 ? (
              <span>
                <strong className="text-[#f5b942]">Watch H4 close</strong> ({formatCountdown(secondsToH4Close)} left).
                Setup confirms only if H4 closes back inside {setup.level} ({formatPrice(setup.levelPrice)}) as a{' '}
                <strong>{isBuy ? 'bullish' : 'bearish'}</strong> wick-only candle.
              </span>
            ) : setup.st[2] === 1 && fvg ? (
              exceedsRiskCap ? (
                <span>
                  <strong className="text-[#f0506e]">
                    WIDE SL WARNING ({previewRiskAtr!.toFixed(1)}× ATR &gt; {WEEKLY_MAX_RISK_ATR.toFixed(1)}× cap):
                  </strong>{' '}
                  Estimated risk at midpoint of {formatPrice(fvg[0])}–{formatPrice(fvg[1])} exceeds the{' '}
                  {WEEKLY_MAX_RISK_ATR.toFixed(1)}× ATR limit — model will auto-skip if fill risk exceeds the cap.
                </span>
              ) : breachedFvg ? (
                <span>
                  <strong className="text-[#f0506e]">
                    CAUTION — PAST M15 FVG EDGE ({formatCountdown(secondsToM15Close)}):
                  </strong>{' '}
                  Live price ({formatPrice(livePx)}) is {isBuy ? 'below' : 'above'} {formatPrice(invalEdge)}.
                  Do NOT enter — if M15 closes beyond {formatPrice(invalEdge)} or {setup.level}, setup cancels.
                </span>
              ) : inFvg ? (
                <span>
                  <strong className="text-[#22c28a]">
                    PRICE IN FURTHEST M15 FVG ({formatCountdown(secondsToM15Close)} to M15 close):
                  </strong>{' '}
                  Live price ({formatPrice(livePx)}) is inside {formatPrice(fvg[0])}–{formatPrice(fvg[1])}.
                  Model enters on FVG touch with SL at {formatPrice(setup.sl)} (skips if M15 closes beyond {formatPrice(invalEdge)} or {setup.level}).
                </span>
              ) : (
                <span>
                  <strong className="text-[#22c28a]">Wait for furthest M15 FVG touch</strong> at{' '}
                  <strong className="font-mono tabular-nums">{formatPrice(entryEdge)}</strong>{' '}
                  (zone {formatPrice(fvg[0])}–{formatPrice(fvg[1])}).
                  Next M15 close in <strong className="font-mono tabular-nums">{formatCountdown(secondsToM15Close)}</strong>.
                  Cancels if M15 closes beyond {formatPrice(invalEdge)} or {setup.level}.
                </span>
              )
            ) : (
              <span>
                <strong className="text-[#60a5fa]">Awaiting M15 CISD break &amp; furthest FVG.</strong>
                {setup.cisd != null && (
                  <>
                    {' '}CISD level: <span className="font-mono text-[#e8edf5]">{formatPrice(setup.cisd)}</span>.
                  </>
                )}{' '}
                Next M15 close in <strong className="font-mono tabular-nums">{formatCountdown(secondsToM15Close)}</strong>.
              </span>
            )}
          </div>
        );
      })()}

      {isEntered && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#c084fc]/35 bg-[#1a1426]/60 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span className="text-[#e9d5ff]">
              Open legs: <strong>{setup.openLegs ?? 3}/3</strong>
            </span>
            <span className="text-[#8da0b8]">
              Banked: <strong className={(setup.realizedR ?? 0) >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'}>{formatR(setup.realizedR ?? 0, 1)}</strong>
            </span>
            {floatingR != null && (
              <span className="text-[#8da0b8]">
                Est. Total:{' '}
                <strong className={floatingR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'}>
                  {formatR(floatingR, 2)}
                </strong>
              </span>
            )}
          </div>
          {setup.beMoved && (
            <span className="font-mono text-[11px] font-semibold text-[#f5b942]">
              {setup.tp >= 2 ? 'Leg 3 SL trailed to TP1' : 'SL moved to Entry (BE)'}
            </span>
          )}
        </div>
      )}

      {/* Key Price Levels */}
      <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-3 lg:grid-cols-6">
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">{setup.level}</span>
          <span className="font-semibold text-[#e8edf5]">{formatPrice(setup.levelPrice)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">M15 FVG / Entry</span>
          <span className="font-semibold text-[#60a5fa]">
            {setup.entry != null
              ? formatPrice(setup.entry)
              : setup.fvg
                ? `${formatPrice(setup.fvg[0])}–${formatPrice(setup.fvg[1])}`
                : '—'}
          </span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            {setup.beMoved ? 'Active SL (BE)' : 'Sweep SL'}
          </span>
          <span className={`font-semibold ${setup.beMoved ? 'text-[#f5b942]' : 'text-[#f0506e]'}`}>
            {formatPrice(setup.beMoved ? setup.activeSl : setup.sl)}
          </span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            TP1 (+{(setup.tp1R ?? 1).toFixed(1)}R)
          </span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp1)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            TP2 (+{(setup.tp2R ?? 1.5).toFixed(1)}R{setup.tp2Label ? ` · ${setup.tp2Label}` : ''})
          </span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp2)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            TP3 (+{(setup.tp3R ?? 2).toFixed(1)}R{setup.tp3Label ? ` · ${setup.tp3Label}` : ''})
          </span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp3)}</span>
        </div>
      </div>

      <LeoLevelsStrip leo={setup.leo} />

      <div className="mt-2 text-[10px] text-[#5b6b82]">
        Week of {formatFullUtcDate(setup.weekT).split('·')[0].trim()} · Sweep extreme:{' '}
        <span className="font-mono text-[#8da0b8]">{formatPrice(setup.sweepPrice)}</span>
      </div>
    </article>
  );
};

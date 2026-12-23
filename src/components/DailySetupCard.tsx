import React from 'react';
import { LineChart, ShieldCheck } from 'lucide-react';
import {
  formatCountdown,
  formatFullUtcDate,
  formatPrice,
  formatR,
  formatUtcTime,
} from '../engine/crtModel';
import { getDailyLiveRrr, getDailyPresetTargets } from '../engine/h1DailyModel';
import { LeoBadge, LeoLevelsStrip } from './LeoBadge';
import type { DailySweepSetup, SymbolMeta, SymbolState } from '../types/scanner';

interface DailySetupCardProps {
  meta: SymbolMeta;
  setup: DailySweepSetup;
  state: SymbolState;
  now: number;
  onInspect: (meta: SymbolMeta, setup: DailySweepSetup) => void;
}

const STEP_LABELS = ['H1 Wick', 'M5 CISD', 'M5 FVG', 'Retest'];

export const DailySetupCard: React.FC<DailySetupCardProps> = ({
  meta,
  setup,
  state,
  now,
  onInspect,
}) => {
  const isEntered = setup.status === 'ENTERED';
  const isBuy = setup.dir === 'BUY';
  const liveRrr = isEntered ? getDailyLiveRrr(setup, state.px) : null;
  const preset = getDailyPresetTargets(setup.exitPreset);
  const secondsToM5Close = Math.max(0, 300 - (Math.floor(now) % 300));
  const secondsToH1Close = Math.max(0, 3600 - (Math.floor(now) % 3600));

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

  const totalFloatingR =
    isEntered && liveRrr?.floatingR != null
      ? (setup.realizedR ?? 0) + liveRrr.floatingR
      : null;

  return (
    <article className="min-w-0 overflow-hidden rounded-xl border border-[#1b2535] bg-[#0f1520] p-4 transition-colors hover:border-[#2c3c55]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#e8edf5]">{meta.name}</span>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-bold ${
              isBuy ? 'bg-[#12382c] text-[#22c28a]' : 'bg-[#3d1520] text-[#f0506e]'
            }`}
          >
            {setup.dir} · {setup.level}
          </span>
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${statusBadgeCls}`}
          >
            {setup.status}
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-[#f5b942]/35 bg-[#241d10] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#fde68a]">
            <ShieldCheck className="h-3 w-3" />
            <span>{preset.shortLabel}</span>
          </span>
          {setup.exhaustion && (
            <span className="rounded border border-[#22c28a]/35 bg-[#12382c]/40 px-2 py-0.5 font-mono text-[10px] font-medium text-[#7ef0c4]">
              {setup.prevD1Dir} D1 ({setup.prevD1RangeAtr.toFixed(1)}× ATR
              {setup.prevStreak >= 2 ? ` · ${setup.prevStreak}d` : ''})
            </span>
          )}
          <LeoBadge leo={setup.leo} />
        </div>

        <button
          type="button"
          onClick={() => onInspect(meta, setup)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-[#f5b942] hover:text-white"
        >
          <LineChart className="h-3.5 w-3.5" />
          <span>View M5 Chart</span>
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

      {/* Timestamps & Note */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8da0b8]">
        <span>
          <strong className="text-[#cbd5e1]">{setup.level}</strong>{' '}
          <span className="font-mono tabular-nums">{formatPrice(setup.levelPrice)}</span>
          {' · '}H1 Sweep {formatUtcTime(setup.sweepH1T)}
          {setup.et ? ` · Entered ${formatUtcTime(setup.et)}` : ''}
        </span>
        <span className="font-mono text-[11px] text-[#cbd5e1]">{setup.note}</span>
      </div>

      {/* Live Entry Guidance */}
      {!isEntered && (setup.status === 'WAIT' || setup.status === 'NEAR') && (() => {
        const livePx = state.px;
        const fvg =
          setup.fvg &&
          Number.isFinite(setup.fvg[0]) &&
          Number.isFinite(setup.fvg[1]) &&
          setup.fvg[0] <= setup.fvg[1]
            ? setup.fvg
            : null;
        const hasPx = livePx != null && Number.isFinite(livePx);
        const invalEdge = fvg ? (isBuy ? fvg[0] : fvg[1]) : null;
        const entryEdge = fvg ? (isBuy ? fvg[1] : fvg[0]) : null;
        const inFvg = Boolean(fvg && hasPx && livePx! >= fvg[0] && livePx! <= fvg[1]);
        const breachedFvg = Boolean(
          invalEdge != null && hasPx && (isBuy ? livePx! < invalEdge : livePx! > invalEdge)
        );

        const boxCls = breachedFvg
          ? 'border-[#f0506e]/50 bg-[#2a1219] text-[#fda4af]'
          : inFvg
            ? 'border-[#22c28a]/50 bg-[#0f241c] text-[#e8edf5]'
            : 'border-[#1b2535] bg-[#0b0f17] text-[#cbd5e1]';

        return (
          <div className={`mt-3 break-words rounded-lg border px-3 py-2 text-xs ${boxCls}`}>
            {setup.st[0] === 0 ? (
              <span>
                <strong className="text-[#f5b942]">Watch H1 close</strong> (
                {formatCountdown(secondsToH1Close)} left). Confirms only if H1 wick-sweeps and
                closes back inside {setup.level} ({formatPrice(setup.levelPrice)}).
              </span>
            ) : setup.st[2] === 1 && fvg ? (
              breachedFvg ? (
                <span>
                  <strong className="text-[#f0506e]">
                    CAUTION — PAST M5 FVG EDGE ({formatCountdown(secondsToM5Close)}):
                  </strong>{' '}
                  Live price ({formatPrice(livePx)}) is {isBuy ? 'below' : 'above'}{' '}
                  {formatPrice(invalEdge)}. Wait — cancels if M5 closes beyond{' '}
                  {formatPrice(invalEdge)} or {setup.level}.
                </span>
              ) : inFvg ? (
                <span>
                  <strong className="text-[#22c28a]">
                    PRICE IN FURTHEST M5 FVG ({formatCountdown(secondsToM5Close)} to M5 close):
                  </strong>{' '}
                  Zone {formatPrice(fvg[0])}–{formatPrice(fvg[1])}. Model enters on FVG touch with
                  SL at {formatPrice(setup.sl)} ({setup.bufferAtr.toFixed(1)}× ATR buffer).
                </span>
              ) : (
                <span>
                  <strong className="text-[#22c28a]">Wait for furthest M5 FVG touch</strong> at{' '}
                  <strong className="font-mono tabular-nums">{formatPrice(entryEdge)}</strong>{' '}
                  (zone {formatPrice(fvg[0])}–{formatPrice(fvg[1])}). Next M5 close in{' '}
                  <strong className="font-mono tabular-nums">
                    {formatCountdown(secondsToM5Close)}
                  </strong>
                  .
                </span>
              )
            ) : (
              <span>
                <strong className="text-[#60a5fa]">Awaiting M5 CISD break &amp; furthest FVG.</strong>
                {setup.cisd != null && (
                  <>
                    {' '}CISD level:{' '}
                    <span className="font-mono text-[#e8edf5]">{formatPrice(setup.cisd)}</span>.
                  </>
                )}{' '}
                Next M5 close in{' '}
                <strong className="font-mono tabular-nums">
                  {formatCountdown(secondsToM5Close)}
                </strong>
                .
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
              Banked:{' '}
              <strong className={(setup.realizedR ?? 0) >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'}>
                {formatR(setup.realizedR ?? 0, 1)}
              </strong>
            </span>
            {totalFloatingR != null && (
              <span className="text-[#8da0b8]">
                Est. Total:{' '}
                <strong className={totalFloatingR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'}>
                  {formatR(totalFloatingR, 2)}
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
          <span className="block text-[10px] text-[#5b6b82]">M5 FVG / Entry</span>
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
            {setup.beMoved ? 'Active SL (BE)' : `SL (${setup.bufferAtr.toFixed(1)}× ATR)`}
          </span>
          <span className={`font-semibold ${setup.beMoved ? 'text-[#f5b942]' : 'text-[#f0506e]'}`}>
            {formatPrice(setup.beMoved ? setup.activeSl : setup.sl)}
          </span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            TP1 (+{(setup.tp1R ?? preset.tp1R).toFixed(1)}R · 0.5w)
          </span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp1)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            TP2 (+{(setup.tp2R ?? preset.tp2R).toFixed(1)}R · 1.0w)
          </span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp2)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            TP3 (+{(setup.tp3R ?? preset.tp3R).toFixed(1)}R · 1.5w)
          </span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp3)}</span>
        </div>
      </div>

      <LeoLevelsStrip leo={setup.leo} />

      <div className="mt-2 text-[10px] text-[#5b6b82]">
        Day {formatFullUtcDate(setup.dayT).split('·')[0].trim()} · Sweep extreme:{' '}
        <span className="font-mono text-[#8da0b8]">{formatPrice(setup.sweepPrice)}</span>
        {setup.realizedR != null && !isEntered && (
          <>
            {' · '}Result:{' '}
            <span
              className={`font-mono font-semibold ${
                setup.realizedR > 0
                  ? 'text-[#22c28a]'
                  : setup.realizedR < 0
                    ? 'text-[#f0506e]'
                    : 'text-[#f5b942]'
              }`}
            >
              {formatR(setup.realizedR, 1)}
            </span>
          </>
        )}
      </div>
    </article>
  );
};

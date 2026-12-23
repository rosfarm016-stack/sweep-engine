import React from 'react';
import { Crosshair, LineChart } from 'lucide-react';
import {
  formatCountdown,
  formatPrice,
  formatR,
  formatUtcTime,
} from '../engine/crtModel';
import { getIfvgLiveRrr } from '../engine/m15IfvgModel';
import { LeoBadge, LeoLevelsStrip } from './LeoBadge';
import type { IfvgSetup, SymbolMeta, SymbolState } from '../types/scanner';

interface IfvgSetupCardProps {
  meta: SymbolMeta;
  setup: IfvgSetup;
  state: SymbolState;
  now: number;
  onInspect: (meta: SymbolMeta, setup: IfvgSetup) => void;
}

const STEP_LABELS = ['Sweep', 'Delivery FVG', 'iFVG Close', 'Target ≥1.5R'];

export const IfvgSetupCard: React.FC<IfvgSetupCardProps> = ({
  meta,
  setup,
  state,
  now,
  onInspect,
}) => {
  const isEntered = setup.status === 'ENTERED';
  const isBuy = setup.dir === 'BUY';
  const liveRrr = isEntered ? getIfvgLiveRrr(setup, state.px) : null;
  const secondsToM15Close = Math.max(0, 900 - (Math.floor(now) % 900));

  const statusBadgeCls =
    setup.status === 'ENTERED'
      ? 'border-[#c084fc]/50 bg-[#1a1426] text-[#e9d5ff]'
      : setup.status === 'NEAR'
        ? 'border-[#f472b6]/55 bg-[#2a1322] text-[#fbcfe8]'
        : setup.status === 'WIN'
          ? 'border-[#22c28a]/50 bg-[#12382c]/60 text-[#22c28a]'
          : setup.status === 'LOSS'
            ? 'border-[#f0506e]/50 bg-[#3d1520]/60 text-[#fda4af]'
            : 'border-[#3b82f6]/45 bg-[#10203a] text-[#93c5fd]';

  const totalFloatingR =
    isEntered && liveRrr != null
      ? (setup.realizedR ?? 0) + liveRrr.floatingLegR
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
            {setup.dir} · M15 A+
          </span>
          {setup.sniper && (
            <span className="inline-flex items-center gap-1 rounded border border-[#f5b942]/55 bg-[#241d10] px-2 py-0.5 font-mono text-[10px] font-bold text-[#fde68a]">
              <Crosshair className="h-3 w-3" />
              <span>SNIPER</span>
            </span>
          )}
          {setup.iwrzD1Aligned && (
            <span className="rounded border border-[#22c28a]/45 bg-[#12382c]/55 px-2 py-0.5 font-mono text-[10px] font-bold text-[#7ef0c4]">
              IWRZ D1
            </span>
          )}
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${statusBadgeCls}`}
          >
            {setup.status}
          </span>
          <span className="rounded border border-[#f472b6]/35 bg-[#2a1322]/60 px-2 py-0.5 font-mono text-[10px] font-medium text-[#fbcfe8]">
            {setup.liqType} {setup.liqR.toFixed(1)}R
          </span>
          <LeoBadge leo={setup.leo} />
        </div>

        <button
          type="button"
          onClick={() => onInspect(meta, setup)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-[#f472b6] hover:text-white"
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

      {/* Context Meta */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8da0b8]">
        <span>
          P/D <strong className="font-mono text-[#cbd5e1]">{Math.round(setup.pdPct)}%</strong>
          {' · '}Risk <strong className="font-mono text-[#cbd5e1]">{setup.riskAtr.toFixed(2)}× ATR</strong>
          {' · '}Deliv <strong className="font-mono text-[#cbd5e1]">{setup.delivSizeAtr.toFixed(2)}× ATR</strong>
          {' · '}D1 <strong className="font-mono text-[#cbd5e1]">{setup.prevD1RangeAtr.toFixed(2)}×</strong>
          {setup.et ? ` · Entered ${formatUtcTime(setup.et)}` : ` · Bar ${formatUtcTime(setup.invT)}`}
        </span>
        <span className="font-mono text-[11px] text-[#cbd5e1]">{setup.note}</span>
      </div>

      {/* Live Guidance Banner */}
      {!isEntered && (setup.status === 'WAIT' || setup.status === 'NEAR') && (
        <div
          className={`mt-3 break-words rounded-lg border px-3 py-2 text-xs ${
            setup.status === 'NEAR'
              ? 'border-[#f472b6]/50 bg-[#2a1322]/70 text-[#fce7f3]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#cbd5e1]'
          }`}
        >
          {setup.status === 'NEAR' ? (
            <span>
              <strong className="text-[#f472b6]">
                BREAKING iFVG ({formatCountdown(secondsToM15Close)} to M15 close):
              </strong>{' '}
              Current candle is closing {isBuy ? 'above' : 'below'} iFVG{' '}
              <span className="font-mono tabular-nums">
                {formatPrice(setup.invFvg[0])}–{formatPrice(setup.invFvg[1])}
              </span>
              {setup.sniper ? ' with Delivery FVG overlap (Sniper).' : '.'} Confirmation locks only
              when this M15 candle closes with body ratio ≥ 55%.
            </span>
          ) : (
            <span>
              <strong className="text-[#60a5fa]">Watching M15 inversion</strong> (
              {formatCountdown(secondsToM15Close)} left). Sweep + Delivery FVG tapped; wait for a
              decisive close {isBuy ? 'above' : 'below'}{' '}
              <span className="font-mono tabular-nums text-[#e8edf5]">
                {formatPrice(isBuy ? setup.invFvg[1] : setup.invFvg[0])}
              </span>
              .
            </span>
          )}
        </div>
      )}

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

      {/* Price Levels Grid */}
      <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-3 lg:grid-cols-6">
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">Liq ({setup.liqType})</span>
          <span className="font-semibold text-[#e8edf5]">{formatPrice(setup.liqTarget)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">iFVG / Entry</span>
          <span className="font-semibold text-[#f472b6]">{formatPrice(setup.entry)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">
            {setup.beMoved ? 'Active SL (BE)' : 'SL (0.1× ATR)'}
          </span>
          <span className={`font-semibold ${setup.beMoved ? 'text-[#f5b942]' : 'text-[#f0506e]'}`}>
            {formatPrice(setup.beMoved ? setup.activeSl : setup.sl)}
          </span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">TP1 (+1.0R)</span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp1)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">TP2 (+2.0R)</span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp2)}</span>
        </div>
        <div className="min-w-0 break-words rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-2">
          <span className="block text-[10px] text-[#5b6b82]">TP3 (+3.0R)</span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(setup.tp3)}</span>
        </div>
      </div>

      <LeoLevelsStrip leo={setup.leo} />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#5b6b82]">
        <span>
          iFVG <span className="font-mono text-[#8da0b8]">{formatPrice(setup.invFvg[0])}–{formatPrice(setup.invFvg[1])}</span>
          {' · '}Delivery FVG <span className="font-mono text-[#8da0b8]">{formatPrice(setup.delivFvg[0])}–{formatPrice(setup.delivFvg[1])}</span>
          {' · '}Sweep <span className="font-mono text-[#8da0b8]">{formatPrice(setup.sweepPrice)}</span>
        </span>
        {setup.realizedR != null && !isEntered && (
          <span>
            Result:{' '}
            <span
              className={`font-mono font-semibold ${
                setup.realizedR > 0
                  ? 'text-[#22c28a]'
                  : setup.realizedR < 0
                    ? 'text-[#f0506e]'
                    : 'text-[#f5b942]'
              }`}
            >
              {formatR(setup.realizedR / 3, 2)} ({formatR(setup.realizedR, 1)} legs)
            </span>
          </span>
        )}
      </div>
    </article>
  );
};

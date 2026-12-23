import React from 'react';
import { AlertTriangle, Check, Clock, Compass, LineChart } from 'lucide-react';
import {
  RETEST_WINDOW,
  THIN_FVG_ATR_RATIO,
  formatCountdown,
  formatDuration,
  formatFullUtcDate,
  formatLocalDateTime,
  formatPrice,
  formatR,
  formatUtcTime,
  getLiveTradeRrr,
} from '../engine/crtModel';
import { LeoBadge, LeoLevelsStrip } from './LeoBadge';
import type { CrtSetup, SymbolMeta, SymbolState } from '../types/scanner';

const STAGE_NAMES = [
  'C1 65% body',
  'HTF POI',
  'C2 sweep',
  'CISD+FVG',
  'Retest entry',
];

interface FvgMetrics {
  width: number;
  ratio: number;
  pctLabel: string;
  isThin: boolean;
}

function getFvgMetrics(setup: CrtSetup): FvgMetrics | null {
  const { fvg, atr } = setup.lv;
  if (
    !fvg ||
    atr == null ||
    !Number.isFinite(fvg[0]) ||
    !Number.isFinite(fvg[1]) ||
    !Number.isFinite(atr) ||
    atr <= 0
  ) {
    return null;
  }
  const width = Math.abs(fvg[1] - fvg[0]);
  const ratio = width / atr;
  return {
    width,
    ratio,
    pctLabel: `${Math.round(ratio * 100)}%`,
    isThin: ratio < THIN_FVG_ATR_RATIO,
  };
}

interface EntryAdvice {
  badge: string;
  badgeClass: string;
  boxClass: string;
  message: string;
  detailNote?: string;
}

function getEntryAdvice(
  setup: CrtSetup,
  livePx: number | null,
  now: number,
  fvgMetrics: FvgMetrics | null
): EntryAdvice {
  const v = setup.lv;
  const c3OpenT = setup.t2 + 3600;
  const deadlineT = c3OpenT + RETEST_WINDOW;
  const secsToOpen = c3OpenT - now;
  const secsLeft = deadlineT - now;
  const isBuy = setup.dir === 'BUY';
  const ez = v.ez;
  const ezValid =
    ez != null && Number.isFinite(ez[0]) && Number.isFinite(ez[1]) && ez[0] <= ez[1];
  const ezText = ezValid ? `${formatPrice(ez[0])} – ${formatPrice(ez[1])}` : 'entry zone';

  // FVG invalidation boundary: BUY cancels on M5 close below FVG low; SELL cancels above FVG high
  const fvgValid =
    v.fvg != null && Number.isFinite(v.fvg[0]) && Number.isFinite(v.fvg[1]);
  const invalPrice = fvgValid ? (isBuy ? v.fvg![0] : v.fvg![1]) : null;
  const invalDir = isBuy ? 'below' : 'above';
  const rejectDir = isBuy ? 'above' : 'below';

  // Next M5 candle close countdown (candles close every 300s aligned to UTC epoch)
  const nextM5CloseSecs = 300 - (Math.floor(now) % 300);

  if (setup.status === 'ENTERED') {
    const open = setup.openLegs ?? 3;
    if (open === 1 && setup.beMoved) {
      return {
        badge: 'HOLD LEG 3 (RISK-FREE)',
        badgeClass: 'text-[#22c28a]',
        boxClass: 'border-[#22c28a]/30 bg-[#0d1f19]',
        message: `TP1 & TP2 closed (${formatR(setup.realizedR ?? 0, 1)} banked). Leg 3 SL is at Entry (${formatPrice(v.entry)}) — let it run to TP3 (${formatPrice(v.tp3)}).`,
      };
    }
    if (open === 2) {
      return {
        badge: 'HOLD LEGS 2 & 3',
        badgeClass: 'text-[#c084fc]',
        boxClass: 'border-[#c084fc]/30 bg-[#181224]',
        message: `TP1 closed (+1.0R banked). Keep Legs 2 & 3 open with initial SL (${formatPrice(v.sl)}) until TP2 (${formatPrice(v.tp2)}) hits, then move Leg 3 SL to Entry (${formatPrice(v.entry)}).`,
      };
    }
    return {
      badge: 'MANAGE OPEN TRADE',
      badgeClass: 'text-[#c084fc]',
      boxClass: 'border-[#c084fc]/30 bg-[#181224]',
      message: `All 3 legs are active with SL at ${formatPrice(v.sl)} (2× ATR). Do not add size — let price hit TP1 (${formatPrice(v.tp1)}), TP2 (${formatPrice(v.tp2)}), and TP3 (${formatPrice(v.tp3)}).`,
    };
  }

  const thinSuffix = fvgMetrics?.isThin
    ? ` Thin FVG warning (${fvgMetrics.pctLabel} of M5 ATR) — extra strict on waiting for the M5 close.`
    : '';

  if (secsToOpen > 0) {
    return {
      badge: 'WAIT FOR C3 OPEN',
      badgeClass: 'text-[#3b82f6]',
      boxClass: 'border-[#3b82f6]/30 bg-[#0e1729]',
      message: `Do not enter inside C2. Wait ${formatCountdown(secsToOpen)} for C3 to open, then wait for an M5 candle to wick into ${ezText} and close back ${rejectDir} the FVG edge.${thinSuffix}`,
      detailNote:
        invalPrice != null
          ? `Avoid blind limit orders · Cancel setup if an M5 candle closes ${invalDir} ${formatPrice(invalPrice)}`
          : undefined,
    };
  }

  const inZone =
    ezValid && livePx != null && Number.isFinite(livePx) && livePx >= ez[0] && livePx <= ez[1];

  const breachedEdge =
    invalPrice != null &&
    livePx != null &&
    Number.isFinite(livePx) &&
    (isBuy ? livePx < invalPrice : livePx > invalPrice);

  if (breachedEdge && secsLeft > 0) {
    return {
      badge: `CAUTION — PAST FVG EDGE (${formatCountdown(nextM5CloseSecs)})`,
      badgeClass: 'text-[#f0506e]',
      boxClass: 'border-[#f0506e]/50 bg-[#2a1219]',
      message: `Price (${formatPrice(livePx)}) is currently ${invalDir} the FVG invalidation edge (${formatPrice(invalPrice)}). Do NOT enter — wait for the M5 close in ${formatCountdown(nextM5CloseSecs)}. If it closes ${invalDir} ${formatPrice(invalPrice)}, the setup cancels.${thinSuffix}`,
      detailNote: `Only consider entry if the M5 candle snaps back and closes ${rejectDir} ${formatPrice(invalPrice)}.`,
    };
  }

  if (inZone && secsLeft > 0) {
    return {
      badge: `WAIT FOR M5 CLOSE (${formatCountdown(nextM5CloseSecs)})`,
      badgeClass: fvgMetrics?.isThin ? 'text-[#f5b942]' : 'text-[#22c28a]',
      boxClass: fvgMetrics?.isThin
        ? 'border-[#f5b942]/50 bg-[#241b0e]'
        : 'border-[#22c28a]/50 bg-[#0f241c]',
      message: `Price (${formatPrice(livePx)}) is inside the ${setup.dir} zone (${ezText}). Do NOT rush in mid-candle — wait for the M5 close in ${formatCountdown(nextM5CloseSecs)} to confirm rejection${
        invalPrice != null ? ` (close ${rejectDir} ${formatPrice(invalPrice)})` : ''
      }.${thinSuffix}`,
      detailNote:
        invalPrice != null
          ? `If M5 closes ${invalDir} ${formatPrice(invalPrice)}, SKIP (invalidated) · On valid close: 3 equal ${setup.dir} orders · SL ${formatPrice(v.sl)} · TP1 ${formatPrice(v.tp1)} / TP2 ${formatPrice(v.tp2)} / TP3 ${formatPrice(v.tp3)}`
          : `On valid M5 close: 3 equal ${setup.dir} orders · SL ${formatPrice(v.sl)} · TP1 ${formatPrice(v.tp1)} / TP2 ${formatPrice(v.tp2)} / TP3 ${formatPrice(v.tp3)}`,
    };
  }

  if (setup.status === 'NEAR' && secsLeft > 0) {
    const dist =
      ezValid && livePx != null && Number.isFinite(livePx)
        ? isBuy
          ? Math.max(0, livePx - ez[1])
          : Math.max(0, ez[0] - livePx)
        : null;
    return {
      badge: 'WATCH ZONE — WAIT FOR M5 CLOSE',
      badgeClass: 'text-[#f5b942]',
      boxClass: 'border-[#f5b942]/45 bg-[#221b0f]',
      message: `Price is approaching ${ezText}${
        dist != null && dist > 0 ? ` (${formatPrice(dist)} away)` : ''
      }. Avoid blind limit orders — wait for an M5 candle to tap the zone and close back ${rejectDir} the FVG edge.${thinSuffix}`,
      detailNote:
        invalPrice != null
          ? `Next M5 close in ${formatCountdown(nextM5CloseSecs)} · Cancel if M5 closes ${invalDir} ${formatPrice(invalPrice)}`
          : `Next M5 close in ${formatCountdown(nextM5CloseSecs)}`,
    };
  }

  return {
    badge: 'WAIT FOR PULLBACK + M5 CLOSE',
    badgeClass: 'text-[#60a5fa]',
    boxClass: 'border-[#1b2535] bg-[#0b0f17]',
    message: `Do not chase price away from the zone. Wait for a retrace into ${ezText} and an M5 rejection close before ${formatLocalDateTime(deadlineT)} (local).${thinSuffix}`,
    detailNote:
      invalPrice != null
        ? `Skip if an M5 candle closes ${invalDir} ${formatPrice(invalPrice)} (FVG invalidation)`
        : undefined,
  };
}

export interface SetupCardProps {
  meta: SymbolMeta;
  setup: CrtSetup;
  state: SymbolState;
  now: number;
  unfilteredBadge?: boolean;
  onInspect: (meta: SymbolMeta, setup: CrtSetup) => void;
}

export const SetupCard: React.FC<SetupCardProps> = ({
  meta,
  setup,
  state,
  now,
  unfilteredBadge = false,
  onInspect,
}) => {
  const v = setup.lv;
  const c3OpenT = setup.t2 + 3600;
  const deadlineT = c3OpenT + RETEST_WINDOW;
  const secsToOpen = c3OpenT - now;
  const secsLeft = deadlineT - now;
  const isEntered = setup.status === 'ENTERED';
  const rrr = isEntered ? getLiveTradeRrr(setup, state.px) : null;
  const fvgMetrics = getFvgMetrics(setup);
  const advice = getEntryAdvice(setup, state.px, now, fvgMetrics);

  const statusLabel =
    setup.status === 'NEAR'
      ? 'Near CISD/FVG retest'
      : isEntered
        ? 'Live trade'
        : 'Waiting retest';
  const statusClass =
    setup.status === 'NEAR'
      ? 'text-[#22c28a] font-semibold'
      : isEntered
        ? 'text-[#c084fc] font-semibold'
        : 'text-[#3b82f6] font-medium';

  const urgencyClass = isEntered
    ? 'border-[#c084fc]/30 bg-[#1a1426] text-[#e9d5ff]'
    : secsLeft <= 600
      ? 'border-[#f0506e]/40 bg-[#2a1219] text-[#fda4af]'
      : secsLeft <= 1800 || setup.status === 'NEAR'
        ? 'border-[#f5b942]/40 bg-[#241d10] text-[#fde68a]'
        : 'border-[#1b2535] bg-[#0b0f17] text-[#cbd5e1]';

  const formatRange = (z?: [number, number]) =>
    z ? `${formatPrice(z[0])} – ${formatPrice(z[1])}` : '—';

  return (
    <article className="min-w-0 overflow-hidden rounded-xl border border-[#1b2535] bg-[#0f1520] p-4 sm:p-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg font-bold text-[#e8edf5]">{meta.name}</h2>
          <span
            className={`rounded px-2 py-0.5 text-[11px] font-bold tracking-wide ${
              setup.dir === 'BUY'
                ? 'bg-[#12382c] text-[#22c28a]'
                : 'bg-[#3d1520] text-[#f0506e]'
            }`}
          >
            {setup.dir}
          </span>
          {!isEntered && fvgMetrics && (
            fvgMetrics.isThin ? (
              <span
                className="inline-flex items-center gap-1 rounded border border-[#f5b942]/50 bg-[#241d10] px-2 py-0.5 text-[10px] font-bold text-[#f5b942]"
                title={`FVG width ${formatPrice(fvgMetrics.width)} is only ${fvgMetrics.pctLabel} of M5 ATR(14) (${formatPrice(v.atr)})`}
              >
                <AlertTriangle className="h-3 w-3" />
                <span>THIN FVG ({fvgMetrics.pctLabel} ATR)</span>
              </span>
            ) : (
              <span
                className="inline-flex items-center rounded border border-[#3b82f6]/35 bg-[#10203a]/70 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#93c5fd]"
                title={`FVG width ${formatPrice(fvgMetrics.width)} is ${fvgMetrics.pctLabel} of M5 ATR(14) (${formatPrice(v.atr)})`}
              >
                FVG {fvgMetrics.pctLabel} ATR ({formatPrice(fvgMetrics.width)})
              </span>
            )
          )}
          {unfilteredBadge && (
            <span className="rounded border border-[#f5b942]/40 bg-[#241d10] px-2 py-0.5 text-[10px] font-semibold text-[#f5b942]">
              Filtered out
            </span>
          )}
          <LeoBadge leo={setup.leo} />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className={`text-xs ${statusClass}`}>{statusLabel}</span>
          <button
            type="button"
            onClick={() => onInspect(meta, setup)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3 py-1.5 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
          >
            <LineChart className="h-3.5 w-3.5" />
            <span>Inspect H1 + M5</span>
          </button>
        </div>
      </div>

      {/* Entry timing & urgency banner */}
      <div
        className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${urgencyClass}`}
      >
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          {isEntered && setup.et != null ? (
            <span>
              Entered <strong>{formatFullUtcDate(setup.et)}</strong> (Local{' '}
              {formatLocalDateTime(setup.et)}) · Open {formatDuration(now - setup.et)}
            </span>
          ) : secsToOpen > 0 ? (
            <span>
              C3 Entry Opens <strong>{formatFullUtcDate(c3OpenT)}</strong> (Local{' '}
              {formatLocalDateTime(c3OpenT)}) · In{' '}
              <strong>{formatCountdown(secsToOpen)}</strong>
            </span>
          ) : (
            <span>
              {setup.status === 'NEAR' ? 'WATCH CLOSE — ' : 'Window Ends '}
              <strong>{formatFullUtcDate(deadlineT)}</strong> (Local{' '}
              {formatLocalDateTime(deadlineT)})
            </span>
          )}
        </div>

        {!isEntered && (
          <span className="font-mono text-xs font-bold tabular-nums">
            {secsToOpen > 0
              ? `Window closes in ${formatCountdown(secsLeft)}`
              : secsLeft > 0
                ? `${formatCountdown(secsLeft)} left`
                : 'Window ending'}
          </span>
        )}
      </div>

      {/* Live Entry / Management Advice Callout */}
      <div className={`mt-2.5 break-words rounded-lg border px-3 py-2.5 text-xs ${advice.boxClass}`}>
        <div className="flex flex-wrap items-center gap-2">
          <Compass className={`h-3.5 w-3.5 shrink-0 ${advice.badgeClass}`} />
          <span className={`font-mono text-[11px] font-bold tracking-wide ${advice.badgeClass}`}>
            {advice.badge}
          </span>
          <span className="min-w-0 break-words text-[#e8edf5]">{advice.message}</span>
        </div>
        {advice.detailNote && (
          <div className="mt-1 break-words pl-5 font-mono text-[11px] tabular-nums text-[#8da0b8]">
            {advice.detailNote}
          </div>
        )}
      </div>

      {/* Dedicated Thin FVG Warning Banner for Pending Setups */}
      {!isEntered && fvgMetrics?.isThin && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[#f5b942]/35 bg-[#1e180c] px-3 py-2 text-[11px] text-[#fde68a]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#f5b942]" />
          <span>
            <strong>Thin FVG risk:</strong> Gap width is only{' '}
            <span className="font-mono font-bold tabular-nums">{formatPrice(fvgMetrics.width)}</span>{' '}
            ({fvgMetrics.pctLabel} of M5 ATR{' '}
            <span className="font-mono tabular-nums">{formatPrice(v.atr)}</span>). Narrow FVGs are
            easily invalidated by normal candle noise — skip unless an M5 candle clearly rejects
            and closes back inside/beyond the zone.
          </span>
        </div>
      )}

      {/* Live RRR Strip & 3-Leg Position Breakdown for active trades */}
      {isEntered && rrr && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-[#1b2535] bg-[#0b0f17] p-3 text-xs">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <span className="block text-[#5b6b82]">Open Legs</span>
              <span className="mt-0.5 block font-mono text-sm font-bold tabular-nums text-[#e9d5ff]">
                {setup.openLegs ?? 3} / 3 running
              </span>
            </div>
            <div>
              <span className="block text-[#5b6b82]">Banked R (Closed)</span>
              <span className="mt-0.5 block font-mono text-sm font-bold tabular-nums text-[#22c28a]">
                {formatR(setup.realizedR ?? 0)}
              </span>
            </div>
            <div>
              <span className="block text-[#5b6b82]">Live RRR (per leg)</span>
              <span
                className={`mt-0.5 block font-mono text-sm font-bold tabular-nums ${
                  rrr.liveR == null
                    ? 'text-[#e8edf5]'
                    : rrr.liveR >= 0
                      ? 'text-[#22c28a]'
                      : 'text-[#f0506e]'
                }`}
              >
                {rrr.liveR != null ? formatR(rrr.liveR) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[#5b6b82]">Active SL</span>
              <span
                className={`mt-0.5 block font-mono text-sm font-bold tabular-nums ${
                  setup.beMoved ? 'text-[#f5b942]' : 'text-[#f0506e]'
                }`}
              >
                {setup.beMoved ? `BE ${formatPrice(v.entry)} (L3)` : formatPrice(v.sl)}
              </span>
            </div>
          </div>

          {setup.legs && setup.legs.length > 0 && (
            <div className="grid grid-cols-1 gap-2 border-t border-[#1b2535] pt-2.5 sm:grid-cols-3">
              {setup.legs.map((leg) => {
                const isOpen = leg.status === 'OPEN';
                const isBeSl = setup.beMoved && leg.index === 3 && leg.slPrice === v.entry;
                const badgeCls =
                  leg.status === 'WIN'
                    ? 'text-[#22c28a]'
                    : leg.status === 'LOSS'
                      ? 'text-[#f0506e]'
                      : leg.status === 'BE'
                        ? 'text-[#f5b942]'
                        : 'text-[#c084fc]';
                return (
                  <div
                    key={leg.index}
                    className="flex flex-col gap-1 rounded border border-[#1b2535] bg-[#0f1520] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#e8edf5]">
                        Trade {leg.index} · TP{leg.index} (+{leg.targetR}R)
                      </span>
                      <span className={`font-mono text-[11px] font-bold ${badgeCls}`}>
                        {leg.status === 'WIN'
                          ? `CLOSED +${leg.rResult ?? leg.targetR}R`
                          : leg.status === 'OPEN'
                            ? 'OPEN'
                            : leg.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[#8da0b8]">
                      <span>Target {formatPrice(leg.targetPrice)}</span>
                      <span>
                        {isOpen && rrr.liveR != null ? (
                          <strong className={rrr.liveR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'}>
                            {formatR(rrr.liveR)} live
                          </strong>
                        ) : leg.exitT ? (
                          formatUtcTime(leg.exitT)
                        ) : (
                          '—'
                        )}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-[#5b6b82]">
                      SL: {isBeSl ? `Entry / BE (${formatPrice(leg.slPrice)})` : formatPrice(leg.slPrice)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Metadata row with full setup date */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2535] pb-3 text-xs text-[#5b6b82]">
        <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
          <span>{meta.code}</span>
          <span aria-hidden="true">·</span>
          <span>C1 {formatUtcTime(setup.t1)}</span>
          <span aria-hidden="true">·</span>
          <span>C2 {formatUtcTime(setup.t2)}</span>
          {setup.dispT != null && (
            <>
              <span aria-hidden="true">·</span>
              <span>CISD+FVG {formatUtcTime(setup.dispT)}</span>
            </>
          )}
        </div>
        <span className="font-mono font-semibold tabular-nums text-[#e8edf5]">
          Live {formatPrice(state.px)}
        </span>
      </div>

      {/* IWRZ HTF Bias & Golden Zone Confluence Strip */}
      {setup.iwrz && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-b border-[#1b2535] pb-3 text-[11px]">
          <span
            className={`rounded border px-2 py-0.5 font-mono font-bold ${
              setup.iwrz.aligned
                ? 'border-[#00E5CC]/40 bg-[#00E5CC]/10 text-[#00E5CC]'
                : 'border-[#f0506e]/40 bg-[#3d1520]/40 text-[#fda4af]'
            }`}
          >
            {setup.iwrz.aligned ? 'D1 BIAS ALIGNED' : 'COUNTER-D1'} · {setup.iwrz.verdict}
          </span>
          <span className="font-mono text-[#8da0b8]">
            H1 {setup.iwrz.h1Bias > 0 ? '▲' : setup.iwrz.h1Bias < 0 ? '▼' : '—'} · D1{' '}
            {setup.iwrz.d1Bias > 0 ? '▲' : setup.iwrz.d1Bias < 0 ? '▼' : '—'} · D1 ADX{' '}
            {setup.iwrz.htfStrength}%
          </span>
          <span
            className={`rounded border px-2 py-0.5 font-mono font-semibold ${
              setup.iwrz.inGoldenZone
                ? 'border-[#F5C542]/45 bg-[#201b0c] text-[#F5C542]'
                : 'border-[#1b2535] bg-[#0b0f17] text-[#5b6b82]'
            }`}
          >
            {setup.iwrz.inGoldenZone
              ? `Golden Zone: ${setup.iwrz.goldenZoneTfs.join(' · ')}`
              : 'Outside Golden Zone'}
          </span>
          {setup.iwrz.lowConviction && (
            <span className="rounded border border-[#f5b942]/40 bg-[#241d10] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#f5b942]">
              Low D1 conviction (&lt;20% ADX)
            </span>
          )}
          {setup.iwrz.m5PostSweep && (
            <span
              className={`rounded border px-2 py-0.5 font-mono font-semibold ${
                setup.iwrz.m5PostSweep.bias === 0
                  ? 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8]'
                  : setup.iwrz.m5PostSweep.aligned
                    ? 'border-[#00E5CC]/35 bg-[#00E5CC]/10 text-[#00E5CC]'
                    : 'border-[#FF3B5C]/35 bg-[#FF3B5C]/10 text-[#FF3B5C]'
              }`}
            >
              M5 Sweep:{' '}
              {setup.iwrz.m5PostSweep.bias > 0
                ? '▲ Bull'
                : setup.iwrz.m5PostSweep.bias < 0
                  ? '▼ Bear'
                  : '— Forming'}
              {setup.iwrz.m5PostSweep.impulseScore != null
                ? ` · Q:${setup.iwrz.m5PostSweep.impulseScore}`
                : ''}
              {setup.iwrz.m5PostSweep.activeZone &&
              setup.iwrz.m5PostSweep.activeZone.state === 1
                ? ' · In M5 GZ'
                : ''}
              {setup.iwrz.m5PostSweep.correctionPct != null &&
              setup.iwrz.m5PostSweep.correctionPct > 100
                ? ' · ⚠ Break'
                : ''}
            </span>
          )}
        </div>
      )}

      {/* Model Stage Progress + HTF POI */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#1b2535] pb-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {STAGE_NAMES.map((label, idx) => {
            const passed = setup.st[idx] === 1;
            return (
              <span
                key={label}
                className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 ${
                  passed
                    ? 'border-[#22c28a]/40 bg-[#12382c]/40 text-[#22c28a]'
                    : 'border-[#1b2535] bg-[#0b0f17] text-[#5b6b82]'
                }`}
              >
                {passed && <Check className="h-3 w-3" />}
                <span>{label}</span>
              </span>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[#8da0b8]">
          <span className="text-[#5b6b82]">HTF POI:</span>
          <span>{setup.poi.join(' · ')}</span>
        </div>
      </div>

      {/* Key Levels Grid */}
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">C1 High / Low</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#e8edf5]">
            {formatPrice(v.c1h)} / {formatPrice(v.c1l)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">C2 Sweep</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#e8edf5]">
            {formatPrice(v.sweep)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">CISD Level</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#f5b942]">
            {formatPrice(v.cisd)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">FVG</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#e8edf5]">
            {formatRange(v.fvg)}
          </span>
          {fvgMetrics ? (
            <span
              className={`mt-0.5 block font-mono text-[11px] font-semibold tabular-nums ${
                fvgMetrics.isThin ? 'text-[#f5b942]' : 'text-[#93c5fd]'
              }`}
            >
              Size {formatPrice(fvgMetrics.width)} ({fvgMetrics.pctLabel} ATR)
            </span>
          ) : (
            v.fvg &&
            Number.isFinite(v.fvg[0]) &&
            Number.isFinite(v.fvg[1]) && (
              <span className="mt-0.5 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
                Size {formatPrice(Math.abs(v.fvg[1] - v.fvg[0]))}
              </span>
            )
          )}
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">M5 ATR(14)</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#e8edf5]">
            {formatPrice(v.atr)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">C1 / H1 ATR</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#e8edf5]">
            {setup.c1AtrRatio != null ? `${setup.c1AtrRatio.toFixed(2)}×` : '—'}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">
            Entry Zone {v.ez && v.ov ? '(OTE ∩ FVG/CISD)' : '(OTE only)'}
          </span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#3b82f6]">
            {formatRange(v.ez)}
          </span>
        </div>
        {v.entry != null && (
          <div className="min-w-0 break-words">
            <span className="block text-[#5b6b82]">Entry Fill</span>
            <span className="mt-0.5 block font-mono font-semibold tabular-nums text-[#e8edf5]">
              {formatPrice(v.entry)}
            </span>
          </div>
        )}
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">SL (2× / -1R)</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#f0506e]">
            {formatPrice(v.sl)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">TP1 (2× / +1R)</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#22c28a]">
            {formatPrice(v.tp1)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">TP2 (3× / +1.5R)</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#22c28a]">
            {formatPrice(v.tp2)}
          </span>
        </div>
        <div className="min-w-0 break-words">
          <span className="block text-[#5b6b82]">TP3 (4× / +2R)</span>
          <span className="mt-0.5 block font-mono tabular-nums text-[#22c28a]">
            {formatPrice(v.tp3)}
          </span>
        </div>
      </div>

      <LeoLevelsStrip leo={setup.leo} />
    </article>
  );
};

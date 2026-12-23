import React from 'react';
import { formatPrice, formatUtcTime } from '../engine/crtModel';
import { formatLeoBadgeLabel, formatLeoHtfLabel } from '../engine/leoConfluence';
import type { LeoConfluenceInfo } from '../types/scanner';

interface LeoBadgeProps {
  leo?: LeoConfluenceInfo;
}

export const LeoBadge: React.FC<LeoBadgeProps> = ({ leo }) => {
  if (!leo) return null;
  const badgeLabel = formatLeoBadgeLabel(leo);
  const showHtf = leo.htfContext !== 'neutral';

  if (!badgeLabel && !showHtf) return null;

  return (
    <>
      {badgeLabel && (
        <span
          className="inline-flex items-center rounded border border-[#22c28a]/45 bg-[#12382c]/55 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#7ef0c4]"
          title={`Non-blocking MACD+BB Leo confluence (${leo.windowLabel})`}
        >
          {badgeLabel}
        </span>
      )}
      {showHtf && (
        <span
          className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${
            leo.htfContext === 'fade'
              ? 'border-[#00E5CC]/35 bg-[#00E5CC]/10 text-[#00E5CC]'
              : 'border-[#334155] bg-[#0b0f17] text-[#8da0b8]'
          }`}
          title="Informational H4 + D1 close vs SMA50 context (non-blocking)"
        >
          {formatLeoHtfLabel(leo.htfContext)}
        </span>
      )}
    </>
  );
};

interface LeoLevelsStripProps {
  leo?: LeoConfluenceInfo;
}

/** Compact inline Leo Entry / SL / TP1-3 RRR readout shown inside setup cards when matched. */
export const LeoLevelsStrip: React.FC<LeoLevelsStripProps> = ({ leo }) => {
  const m = leo?.match;
  if (!leo || !m) return null;
  const badgeLabel = formatLeoBadgeLabel(leo);

  return (
    <div className="mt-3 rounded-lg border border-[#22c28a]/25 bg-[#0b1514]/70 px-3 py-2.5 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#7ef0c4]">Leo RRR Reference</span>
          {badgeLabel && (
            <span className="rounded border border-[#22c28a]/35 bg-[#12382c]/55 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#7ef0c4]">
              {badgeLabel}
            </span>
          )}
          {leo.htfContext !== 'neutral' && (
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                leo.htfContext === 'fade'
                  ? 'border-[#00E5CC]/35 bg-[#00E5CC]/10 text-[#00E5CC]'
                  : 'border-[#334155] bg-[#0b0f17] text-[#8da0b8]'
              }`}
            >
              {formatLeoHtfLabel(leo.htfContext)}
            </span>
          )}
        </div>
        <span className="font-mono text-[10px] tabular-nums text-[#8da0b8]">
          {m.tf} confirmed {formatUtcTime(m.sigT)}
          {m.risk != null ? ` · 1R = ${formatPrice(m.risk)} (1.5× ATR)` : ''}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 font-mono text-[11px] tabular-nums sm:grid-cols-3 lg:grid-cols-6">
        <div className="min-w-0">
          <span className="block text-[10px] text-[#5b6b82]">Leo Entry</span>
          <span className="font-semibold text-[#e8edf5]">{formatPrice(m.entryPx)}</span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] text-[#5b6b82]">Leo SL (1.5× ATR)</span>
          <span className="font-semibold text-[#f0506e]">{formatPrice(m.sl)}</span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] text-[#5b6b82]">Leo TP1 (+1.5R)</span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(m.tp1)}</span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] text-[#5b6b82]">Leo TP2 (+2.0R)</span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(m.tp2)}</span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] text-[#5b6b82]">Leo TP3 (+3.0R)</span>
          <span className="font-semibold text-[#22c28a]">{formatPrice(m.tp3)}</span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] text-[#5b6b82]">Entry Gap / ATR</span>
          <span className="font-semibold text-[#cbd5e1]">
            {m.priceDiffR != null ? `${m.priceDiffR.toFixed(2)}R` : '—'}
            {m.atr != null ? ` · ${formatPrice(m.atr)}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
};

interface LeoDetailStripProps {
  leo?: LeoConfluenceInfo;
}

export const LeoDetailStrip: React.FC<LeoDetailStripProps> = ({ leo }) => {
  if (!leo) return null;
  const badgeLabel = formatLeoBadgeLabel(leo);
  const m = leo.match;

  return (
    <div className="rounded-lg border border-[#1b2535] bg-[#0f1520] px-3 py-2.5 text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#cbd5e1]">MACD+BB Leo</span>
          {badgeLabel ? (
            <span className="rounded border border-[#22c28a]/45 bg-[#12382c]/55 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#7ef0c4]">
              {badgeLabel}
            </span>
          ) : (
            <span className="font-mono text-[10px] text-[#5b6b82]">
              No overlap ({leo.windowLabel})
            </span>
          )}
          <span
            className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${
              leo.htfContext === 'fade'
                ? 'border-[#00E5CC]/35 bg-[#00E5CC]/10 text-[#00E5CC]'
                : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8]'
            }`}
          >
            HTF SMA50: {formatLeoHtfLabel(leo.htfContext)}
          </span>
        </div>

        {m && (
          <div className="font-mono text-[10px] tabular-nums text-[#8da0b8]">
            {m.tf} signal {formatUtcTime(m.sigT)}
            {m.risk != null && ` · 1R = ${formatPrice(m.risk)}`}
            {m.priceDiffR != null && ` · Δ ${m.priceDiffR.toFixed(2)}R`}
          </div>
        )}
      </div>

      {m && (m.sl != null || m.tp1 != null) && (
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[#1b2535] pt-2.5 font-mono text-[11px] tabular-nums sm:grid-cols-3 lg:grid-cols-6">
          <div className="min-w-0">
            <span className="block text-[10px] text-[#5b6b82]">Leo Entry</span>
            <span className="font-semibold text-[#e8edf5]">{formatPrice(m.entryPx)}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] text-[#5b6b82]">Leo SL (1.5× ATR)</span>
            <span className="font-semibold text-[#f0506e]">{formatPrice(m.sl)}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] text-[#5b6b82]">Leo TP1 (+1.5R)</span>
            <span className="font-semibold text-[#22c28a]">{formatPrice(m.tp1)}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] text-[#5b6b82]">Leo TP2 (+2.0R)</span>
            <span className="font-semibold text-[#22c28a]">{formatPrice(m.tp2)}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] text-[#5b6b82]">Leo TP3 (+3.0R)</span>
            <span className="font-semibold text-[#22c28a]">{formatPrice(m.tp3)}</span>
          </div>
          <div className="min-w-0">
            <span className="block text-[10px] text-[#5b6b82]">Leo ATR(14)</span>
            <span className="font-semibold text-[#cbd5e1]">{formatPrice(m.atr)}</span>
          </div>
        </div>
      )}
    </div>
  );
};

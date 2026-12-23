import React from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { DEFAULT_MODEL_FILTERS } from '../engine/crtModel';
import type { ModelFilters } from '../types/scanner';

interface QualityFiltersBarProps {
  filters: ModelFilters;
  onChange: (next: ModelFilters) => void;
}

const FILTER_OPTIONS: Array<{
  key: keyof ModelFilters;
  label: string;
  title: string;
}> = [
  {
    key: 'requireOverlap',
    label: 'OTE ∩ FVG/CISD',
    title: 'Require ICT OTE (62–70.5%) to overlap displacement FVG or CISD level',
  },
  {
    key: 'requireMultiPoi',
    label: '2+ HTF POIs',
    title: 'Require at least 2 confluent H4/D1 POI zones (e.g. H4 FVG + D1 OB)',
  },
  {
    key: 'requireC1Expansion',
    label: 'C1 ≥ 1.0× ATR',
    title: 'Require C1 range to be at least 1.0× H1 ATR(14)',
  },
  {
    key: 'skipWithHtf',
    label: 'Skip With HTF',
    title: 'Skip sweeps trading WITH both H4 & D1 SMA50 (keep Fade & Neutral HTF)',
  },
];

export const QualityFiltersBar: React.FC<QualityFiltersBarProps> = ({
  filters,
  onChange,
}) => {
  const toggle = (key: keyof ModelFilters) => {
    onChange({ ...filters, [key]: !filters[key] });
  };

  const isDefault =
    filters.requireOverlap === DEFAULT_MODEL_FILTERS.requireOverlap &&
    filters.requireMultiPoi === DEFAULT_MODEL_FILTERS.requireMultiPoi &&
    filters.requireC1Expansion === DEFAULT_MODEL_FILTERS.requireC1Expansion &&
    filters.skipWithHtf === DEFAULT_MODEL_FILTERS.skipWithHtf;

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-[#8da0b8] whitespace-nowrap">
          Win-rate filters
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filters[opt.key];
            return (
              <button
                key={opt.key}
                type="button"
                title={opt.title}
                onClick={() => toggle(opt.key)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                  active
                    ? 'border-[#22c28a]/50 bg-[#12382c]/60 text-[#22c28a]'
                    : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
                }`}
              >
                {active && <Check className="h-3 w-3 shrink-0" />}
                <span>{opt.label}</span>
              </button>
            );
          })}
          {!isDefault && (
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_MODEL_FILTERS })}
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1 text-xs font-medium text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
              title="Restore saved default settings"
            >
              <RotateCcw className="h-3 w-3 shrink-0" />
              <span>Reset defaults</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-[#8da0b8]">
        <span className="break-words">Risk: SL 2× · TP 2× / 3× / 4× M5 ATR(14) (1R/1.5R/2R · BE @ TP2)</span>
        {isDefault && (
          <span className="text-[11px] text-[#5b6b82]">· Default saved</span>
        )}
      </div>
    </div>
  );
};

import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { DAILY_SETTINGS_STORAGE_KEY } from '../engine/h1DailyModel';
import type { DailyExitPreset, DailyModelSettings } from '../types/scanner';

interface DailySettingsBarProps {
  settings: DailyModelSettings;
  onChange: (next: DailyModelSettings) => void;
  syncState?: 'idle' | 'syncing' | 'synced' | 'error';
}

const EXIT_OPTIONS: Array<{ key: DailyExitPreset; label: string; title: string }> = [
  {
    key: 'classic_1r',
    label: '1R / 2R / 3R',
    title: 'Standard 1R / 2R / 3R · Move SL to Entry (BE) at TP1, trail Leg 3 SL to TP1 at TP2',
  },
  {
    key: 'be_065',
    label: 'BE @ 0.65R',
    title: '1R / 2R / 3R · Move SL to Entry early at +0.65R, trail Leg 3 SL to TP1 at TP2',
  },
];

export const DailySettingsBar: React.FC<DailySettingsBarProps> = ({
  settings,
  onChange,
  syncState = 'idle',
}) => {
  const update = (patch: Partial<DailyModelSettings>) => {
    onChange({ ...settings, ...patch });
  };

  return (
    <section
      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-2.5"
      aria-label="H1 PDH/PDL model settings"
      data-storage-key={DAILY_SETTINGS_STORAGE_KEY}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold uppercase tracking-wide text-[#f5b942]">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>H1 PDH/PDL</span>
        </span>

        {/* Exit Mode Selector */}
        <div
          className="inline-flex items-center rounded-lg border border-[#1b2535] bg-[#0b0f17] p-0.5"
          role="group"
          aria-label="H1 PDH/PDL exit preset"
        >
          {EXIT_OPTIONS.map((opt) => {
            const active = settings.exitPreset === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                title={opt.title}
                aria-pressed={active}
                onClick={() => update({ exitPreset: opt.key })}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#f5b942]/20 text-[#fde68a]'
                    : 'text-[#8da0b8] hover:text-[#e8edf5]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Exhaustion-Day Toggle */}
        <button
          type="button"
          aria-pressed={settings.exhaustionOnly}
          onClick={() => update({ exhaustionOnly: !settings.exhaustionOnly })}
          title="SELL PDH only after GREEN prev D1; BUY PDL only after RED prev D1"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.exhaustionOnly
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Exhaustion: {settings.exhaustionOnly ? 'ON' : 'OFF'}
        </button>

        {/* Min Prev D1 Range Filter */}
        <button
          type="button"
          aria-pressed={settings.minPrevD1RangeAtr >= 0.7}
          onClick={() =>
            update({ minPrevD1RangeAtr: settings.minPrevD1RangeAtr >= 0.7 ? 0 : 0.7 })
          }
          title="Skip compressed prior days whose range is below 0.7× D1 ATR(14)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.minPrevD1RangeAtr >= 0.7
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          D1 ≥ 0.7× ATR: {settings.minPrevD1RangeAtr >= 0.7 ? 'ON' : 'OFF'}
        </button>

        {/* Skip With HTF SMA50 Toggle */}
        <button
          type="button"
          aria-pressed={settings.skipWithHtf}
          onClick={() => update({ skipWithHtf: !settings.skipWithHtf })}
          title="Skip sweeps trading WITH both H4 & D1 SMA50 (keep Fade & Neutral HTF)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.skipWithHtf
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Skip With HTF: {settings.skipWithHtf ? 'ON' : 'OFF'}
        </button>

        {/* Max FVG Width Filter */}
        <button
          type="button"
          aria-pressed={settings.maxFvgAtr > 0}
          onClick={() => update({ maxFvgAtr: settings.maxFvgAtr > 0 ? 0 : 1.0 })}
          title="Optional filter: skip wide M5 FVGs ≥ 1.0× M5 ATR(14) (higher WR/PF long-term, fewer trades)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.maxFvgAtr > 0
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          FVG &lt; 1.0×: {settings.maxFvgAtr > 0 ? 'ON' : 'OFF'}
        </button>

        {/* Max SL Risk Filter */}
        <button
          type="button"
          aria-pressed={settings.maxRiskAtr > 0}
          onClick={() => update({ maxRiskAtr: settings.maxRiskAtr > 0 ? 0 : 3.0 })}
          title="Skip over-extended setups where SL risk is ≥ 3.0× M5 ATR(14)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.maxRiskAtr > 0
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Risk &lt; 3.0×: {settings.maxRiskAtr > 0 ? 'ON' : 'OFF'}
        </button>

        {/* SL Buffer */}
        <div
          className="inline-flex items-center rounded-lg border border-[#1b2535] bg-[#0b0f17] p-0.5"
          role="group"
          aria-label="H1 PDH/PDL SL buffer"
        >
          {([0.2, 0.1] as const).map((buf) => {
            const active = settings.bufferAtr === buf;
            return (
              <button
                key={buf}
                type="button"
                aria-pressed={active}
                onClick={() => update({ bufferAtr: buf })}
                title={`Sweep SL buffer: ${buf.toFixed(1)}× M5 ATR(14)`}
                className={`whitespace-nowrap rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#3b82f6]/20 text-[#93c5fd]'
                    : 'text-[#8da0b8] hover:text-[#e8edf5]'
                }`}
              >
                {buf.toFixed(1)}×
              </button>
            );
          })}
        </div>

        {/* Market Scope */}
        <button
          type="button"
          aria-pressed={settings.forexOnly}
          onClick={() => update({ forexOnly: !settings.forexOnly })}
          title="Filter H1 PDH/PDL setups and Telegram alerts to Forex pairs only (73–76% baseline WR)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.forexOnly
              ? 'border-[#00E5CC]/50 bg-[#00E5CC]/15 text-[#00E5CC]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          {settings.forexOnly ? 'Forex Only' : 'All 18'}
        </button>
      </div>

      <span
        className={`font-mono text-[10px] font-medium ${
          syncState === 'synced'
            ? 'text-[#22c28a]'
            : syncState === 'syncing'
              ? 'text-[#f5b942]'
              : syncState === 'error'
                ? 'text-[#fda4af]'
                : 'text-[#5b6b82]'
        }`}
      >
        {syncState === 'synced'
          ? 'Synced to Telegram scanner'
          : syncState === 'syncing'
            ? 'Syncing alerts…'
            : syncState === 'error'
              ? 'Alert sync offline'
              : '0.5 / 1.0 / 1.5w · 3R risk'}
      </span>
    </section>
  );
};

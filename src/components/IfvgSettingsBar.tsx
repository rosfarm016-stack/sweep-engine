import React from 'react';
import { Crosshair, SlidersHorizontal } from 'lucide-react';
import { IFVG_SETTINGS_STORAGE_KEY } from '../engine/m15IfvgModel';
import type { IfvgModelSettings } from '../types/scanner';

interface IfvgSettingsBarProps {
  settings: IfvgModelSettings;
  onChange: (next: IfvgModelSettings) => void;
  syncState?: 'idle' | 'syncing' | 'synced' | 'error';
}

export const IfvgSettingsBar: React.FC<IfvgSettingsBarProps> = ({
  settings,
  onChange,
  syncState = 'idle',
}) => {
  const update = (patch: Partial<IfvgModelSettings>) => {
    onChange({ ...settings, ...patch });
  };

  return (
    <section
      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-2.5"
      aria-label="M15 A+ iFVG model settings"
      data-storage-key={IFVG_SETTINGS_STORAGE_KEY}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold uppercase tracking-wide text-[#f472b6]">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>M15 A+ iFVG</span>
        </span>

        {/* Model Master Toggle */}
        <button
          type="button"
          aria-pressed={settings.enabled}
          onClick={() => update({ enabled: !settings.enabled })}
          title="Enable or disable M15 A+ iFVG across Scanner, Setups, Live Trades, Trade Logs & Telegram alerts"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
            settings.enabled
              ? 'border-[#f472b6]/55 bg-[#f472b6]/15 text-[#fbcfe8]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Model: {settings.enabled ? 'ON' : 'OFF'}
        </button>

        {/* IWRZ D1 Aligned */}
        <button
          type="button"
          aria-pressed={settings.requireIwrzD1}
          onClick={() => update({ requireIwrzD1: !settings.requireIwrzD1 })}
          title="Require causal IWRZ Daily (D1) bias alignment with the setup direction"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.requireIwrzD1
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          IWRZ D1: {settings.requireIwrzD1 ? 'ON' : 'OFF'}
        </button>

        {/* Min Delivery FVG Size */}
        <button
          type="button"
          aria-pressed={settings.minDelivSizeAtr >= 0.35}
          onClick={() =>
            update({ minDelivSizeAtr: settings.minDelivSizeAtr >= 0.35 ? 0 : 0.35 })
          }
          title="Skip tiny delivery FVGs smaller than 0.35× M15 ATR(14)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.minDelivSizeAtr >= 0.35
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Deliv ≥ 0.35×: {settings.minDelivSizeAtr >= 0.35 ? 'ON' : 'OFF'}
        </button>

        {/* Max SL Risk Filter (cycles 2.5× -> 3.0× -> OFF) */}
        <button
          type="button"
          aria-pressed={settings.maxRiskAtr > 0}
          onClick={() =>
            update({
              maxRiskAtr:
                settings.maxRiskAtr === 2.5 ? 3.0 : settings.maxRiskAtr > 0 ? 0 : 2.5,
            })
          }
          title="Cycle max SL risk cap in M15 ATR(14): 2.5× → 3.0× → OFF"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.maxRiskAtr > 0
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          {settings.maxRiskAtr > 0 ? `Risk ≤ ${settings.maxRiskAtr.toFixed(1)}×` : 'Risk Cap: OFF'}
        </button>

        {/* Sniper Overlap Mode */}
        <button
          type="button"
          aria-pressed={settings.sniperOnly}
          onClick={() => update({ sniperOnly: !settings.sniperOnly })}
          title="Optional: require iFVG to overlap the delivering opposing FVG"
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.sniperOnly
              ? 'border-[#f5b942]/55 bg-[#241d10] text-[#fde68a]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          <Crosshair className="h-3 w-3" />
          <span>Sniper Overlap: {settings.sniperOnly ? 'ON' : 'OFF'}</span>
        </button>

        {/* Skip With HTF SMA50 */}
        <button
          type="button"
          aria-pressed={settings.skipWithHtf}
          onClick={() => update({ skipWithHtf: !settings.skipWithHtf })}
          title="Independent filter: skip setups aligned WITH both H4 & D1 SMA50 (defaults OFF for M15 A+ iFVG)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.skipWithHtf
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Skip With HTF: {settings.skipWithHtf ? 'ON' : 'OFF'}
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
              : settings.requireIwrzD1 &&
                  settings.maxRiskAtr === 2.5 &&
                  settings.minDelivSizeAtr >= 0.35 &&
                  !settings.sniperOnly &&
                  !settings.skipWithHtf
                ? '51t · 62.7% WR · PF 1.72'
                : settings.sniperOnly
                  ? 'Sniper Overlap ON'
                  : 'Custom M15 A+ filters'}
      </span>
    </section>
  );
};

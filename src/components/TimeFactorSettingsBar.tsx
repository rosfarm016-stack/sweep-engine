import React from 'react';
import { Clock, SlidersHorizontal } from 'lucide-react';
import { TF_SETTINGS_STORAGE_KEY } from '../engine/timeFactorModel';
import type { TimeFactorModelSettings } from '../types/scanner';

interface TimeFactorSettingsBarProps {
  settings: TimeFactorModelSettings;
  onChange: (next: TimeFactorModelSettings) => void;
  syncState?: 'idle' | 'syncing' | 'synced' | 'error';
}

export const TimeFactorSettingsBar: React.FC<TimeFactorSettingsBarProps> = ({
  settings,
  onChange,
  syncState = 'idle',
}) => {
  const update = (patch: Partial<TimeFactorModelSettings>) => {
    onChange({ ...settings, ...patch });
  };

  return (
    <section
      className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-2.5"
      aria-label="Time Factor model settings"
      data-storage-key={TF_SETTINGS_STORAGE_KEY}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 pr-1 text-[11px] font-semibold uppercase tracking-wide text-[#38bdf8]">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Time Factor</span>
        </span>

        {/* Model Master Toggle */}
        <button
          type="button"
          aria-pressed={settings.enabled}
          onClick={() => update({ enabled: !settings.enabled })}
          title="Enable or disable Time Factor across Scanner, Setups, Live Trades, Trade Logs & Telegram alerts"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
            settings.enabled
              ? 'border-[#38bdf8]/55 bg-[#38bdf8]/15 text-[#bae6fd]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Model: {settings.enabled ? 'ON' : 'OFF'}
        </button>

        {/* Real Markets Only */}
        <button
          type="button"
          aria-pressed={settings.realMarketsOnly}
          onClick={() => update({ realMarketsOnly: !settings.realMarketsOnly })}
          title="Restrict to the 11 real markets (Forex, Commodities & Crypto). Synthetics lost money in backtests."
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.realMarketsOnly
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Real Markets (11): {settings.realMarketsOnly ? 'ON' : 'OFF'}
        </button>

        {/* Hours 3–6 UTC */}
        <button
          type="button"
          aria-pressed={settings.hours3To6Only}
          onClick={() => update({ hours3To6Only: !settings.hours3To6Only })}
          title="Restrict marked H1 candle to hours 03:00–06:59 UTC"
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.hours3To6Only
              ? 'border-[#38bdf8]/50 bg-[#0d2233] text-[#bae6fd]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          <Clock className="h-3 w-3" />
          <span>H3–6: {settings.hours3To6Only ? 'ON' : 'OFF'}</span>
        </button>

        {/* Strong Break Body */}
        <button
          type="button"
          aria-pressed={settings.requireStrongBody}
          onClick={() => update({ requireStrongBody: !settings.requireStrongBody })}
          title="Require M15 break candle body ≥ 50% of its range"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.requireStrongBody
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          Body ≥50%: {settings.requireStrongBody ? 'ON' : 'OFF'}
        </button>

        {/* M15 FVG on Break */}
        <button
          type="button"
          aria-pressed={settings.requireFvgOnBreak}
          onClick={() => update({ requireFvgOnBreak: !settings.requireFvgOnBreak })}
          title="Require an M15 Fair Value Gap formed on the break impulse"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.requireFvgOnBreak
              ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          FVG: {settings.requireFvgOnBreak ? 'ON' : 'OFF'}
        </button>

        {/* M15 iFVG Flip */}
        <button
          type="button"
          aria-pressed={settings.requireIfvgFlip}
          onClick={() => update({ requireIfvgFlip: !settings.requireIfvgFlip })}
          title="Require an opposing M15 FVG inverted by body close in trade direction (64.3% WR · PF 3.07 with FVG)"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.requireIfvgFlip
              ? 'border-[#f5b942]/55 bg-[#241d10] text-[#fde68a]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          iFVG Flip: {settings.requireIfvgFlip ? 'ON' : 'OFF'}
        </button>

        {/* Optional IWRZ D1 Alignment */}
        <button
          type="button"
          aria-pressed={settings.requireIwrzD1}
          onClick={() => update({ requireIwrzD1: !settings.requireIwrzD1 })}
          title="Optional stricter filter: also require Daily IWRZ CHoCH bias alignment"
          className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
            settings.requireIwrzD1
              ? 'border-[#00E5CC]/55 bg-[#092425] text-[#00E5CC]'
              : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
          }`}
        >
          IWRZ D1: {settings.requireIwrzD1 ? 'ON' : 'OFF'}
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
              : settings.requireFvgOnBreak && settings.requireIfvgFlip
                ? 'FVG+iFVG 64.3% WR · PF 3.07'
                : 'Base 59.7% WR · PF 2.12'}
      </span>
    </section>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Crosshair, Power, Search } from 'lucide-react';
import {
  SYMS,
  formatPrice,
  getStats,
  getSymbolStage,
  getTrades,
  getWeekCut,
  type StageTone,
} from '../engine/crtModel';
import { getIfvgActiveSetups } from '../engine/m15IfvgModel';
import { getTimeFactorActiveSetups } from '../engine/timeFactorModel';
import type {
  AssetCategory,
  IfvgModelSettings,
  ModelFilters,
  SymbolMeta,
  SymbolState,
  TimeFactorModelSettings,
} from '../types/scanner';

interface ScannerViewProps {
  symbols: Record<string, SymbolState>;
  filters: ModelFilters;
  ifvgSettings: IfvgModelSettings;
  onChangeIfvgSettings: (next: IfvgModelSettings) => void;
  onOpenM15Ifvg: () => void;
  timeFactorSettings: TimeFactorModelSettings;
  onChangeTimeFactorSettings: (next: TimeFactorModelSettings) => void;
  onOpenTimeFactor: () => void;
  onSelectSymbol: (meta: SymbolMeta) => void;
}

const CATEGORIES: Array<'All' | AssetCategory> = [
  'All',
  'Commodities',
  'Forex',
  'Indices',
  'Crypto',
  'Synthetics',
];

function getStageTextClass(tone: StageTone): string {
  switch (tone) {
    case 'in-trade':
      return 'text-[#c084fc] font-semibold';
    case 'near':
      return 'text-[#22c28a] font-semibold';
    case 'cisd':
      return 'text-[#3b82f6] font-semibold';
    case 'swept':
      return 'text-[#f5b942] font-medium';
    case 'loading':
      return 'text-[#5b6b82]';
    case 'scanning':
    default:
      return 'text-[#8da0b8]';
  }
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  symbols,
  filters,
  ifvgSettings,
  onChangeIfvgSettings,
  onOpenM15Ifvg,
  timeFactorSettings,
  onChangeTimeFactorSettings,
  onOpenTimeFactor,
  onSelectSymbol,
}) => {
  const [category, setCategory] = useState<'All' | AssetCategory>('All');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 15000);
    return () => window.clearInterval(id);
  }, []);

  const cut = getWeekCut(now);

  const filteredSymbols = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SYMS.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const stageSummary = useMemo(() => {
    let activeCount = 0;
    let sweptCount = 0;
    let readyCount = 0;
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      if (s.loadedH1 && s.loadedM5) readyCount++;
      const stage = getSymbolStage(s, now, filters);
      if (stage.tone === 'in-trade' || stage.tone === 'near' || stage.tone === 'cisd') {
        activeCount++;
      } else if (stage.tone === 'swept') {
        sweptCount++;
      }
    }
    return { activeCount, sweptCount, readyCount };
  }, [filters, now, symbols]);

  const ifvgSummary = useMemo(() => {
    let activeCount = 0;
    let sniperCount = 0;
    if (ifvgSettings.enabled) {
      for (const meta of SYMS) {
        const s = symbols[meta.code];
        if (!s) continue;
        const list = getIfvgActiveSetups(s, now, ifvgSettings);
        if (list.length > 0) {
          activeCount += list.length;
          sniperCount += list.filter((x) => x.sniper).length;
        }
      }
    }
    return { activeCount, sniperCount };
  }, [ifvgSettings, now, symbols]);

  const tfSummary = useMemo(() => {
    let activeCount = 0;
    let liveCount = 0;
    if (timeFactorSettings.enabled) {
      for (const meta of SYMS) {
        const s = symbols[meta.code];
        if (!s) continue;
        const list = getTimeFactorActiveSetups(s, now, timeFactorSettings, true);
        activeCount += list.length;
        liveCount += list.filter((x) => x.status === 'ENTERED').length;
      }
    }
    return { activeCount, liveCount };
  }, [now, symbols, timeFactorSettings]);

  const tfStrictFlip =
    timeFactorSettings.hours3To6Only &&
    timeFactorSettings.requireStrongBody &&
    timeFactorSettings.requireFvgOnBreak &&
    timeFactorSettings.requireIfvgFlip;

  return (
    <div className="space-y-4">
      {/* Main Page M15 A+ iFVG Toggle Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={ifvgSettings.enabled}
            onClick={() =>
              onChangeIfvgSettings({ ...ifvgSettings, enabled: !ifvgSettings.enabled })
            }
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f472b6] ${
              ifvgSettings.enabled
                ? 'border-[#f472b6]/60 bg-[#f472b6]/15 text-[#fbcfe8]'
                : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>M15 A+ iFVG: {ifvgSettings.enabled ? 'ON' : 'OFF'}</span>
          </button>

          {ifvgSettings.enabled && (
            <>
              <button
                type="button"
                aria-pressed={ifvgSettings.requireIwrzD1}
                onClick={() =>
                  onChangeIfvgSettings({
                    ...ifvgSettings,
                    requireIwrzD1: !ifvgSettings.requireIwrzD1,
                  })
                }
                title="Require causal IWRZ Daily (D1) bias alignment (with Risk ≤ 2.5× & Deliv ≥ 0.35×: 51t · 62.7% WR · +13.7R · PF 1.72 · DD −4.7R)"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  ifvgSettings.requireIwrzD1
                    ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4]'
                    : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
                }`}
              >
                <span>IWRZ D1: {ifvgSettings.requireIwrzD1 ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                aria-pressed={ifvgSettings.sniperOnly}
                onClick={() =>
                  onChangeIfvgSettings({ ...ifvgSettings, sniperOnly: !ifvgSettings.sniperOnly })
                }
                title="Optional: require iFVG overlapping the delivering opposing FVG"
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  ifvgSettings.sniperOnly
                    ? 'border-[#f5b942]/55 bg-[#241d10] text-[#fde68a]'
                    : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
                }`}
              >
                <Crosshair className="h-3 w-3" />
                <span>Sniper: {ifvgSettings.sniperOnly ? 'ON' : 'OFF'}</span>
              </button>
            </>
          )}

          <span className="font-mono text-[11px] text-[#8da0b8]">
            {ifvgSettings.enabled ? (
              <>
                {ifvgSettings.requireIwrzD1 &&
                ifvgSettings.maxRiskAtr === 2.5 &&
                ifvgSettings.minDelivSizeAtr >= 0.35 &&
                !ifvgSettings.sniperOnly &&
                !ifvgSettings.skipWithHtf
                  ? '62.7% WR · PF 1.72 · DD −4.7R'
                  : [
                      ifvgSettings.requireIwrzD1 ? 'IWRZ D1' : null,
                      ifvgSettings.maxRiskAtr > 0
                        ? `R≤${ifvgSettings.maxRiskAtr.toFixed(1)}×`
                        : null,
                      ifvgSettings.minDelivSizeAtr > 0
                        ? `Deliv≥${ifvgSettings.minDelivSizeAtr.toFixed(2)}×`
                        : null,
                      ifvgSettings.sniperOnly ? 'Sniper' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'All A+'}
                {ifvgSummary.activeCount > 0 && (
                  <strong className="ml-2 text-[#fbcfe8]">
                    {ifvgSummary.activeCount} active
                    {ifvgSummary.sniperCount > 0 ? ` (${ifvgSummary.sniperCount} Sniper)` : ''}
                  </strong>
                )}
              </>
            ) : (
              'Hidden across Scanner, Setups, Live Trades, Trade Logs & Alerts'
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenM15Ifvg}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5 text-[11px] font-semibold text-[#fbcfe8] transition-colors hover:border-[#f472b6]/60 hover:text-white"
        >
          <span>Open M15 A+ iFVG</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      {/* Main Page Time Factor Toggle Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={timeFactorSettings.enabled}
            onClick={() =>
              onChangeTimeFactorSettings({
                ...timeFactorSettings,
                enabled: !timeFactorSettings.enabled,
              })
            }
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8] ${
              timeFactorSettings.enabled
                ? 'border-[#38bdf8]/60 bg-[#38bdf8]/15 text-[#bae6fd]'
                : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            <Power className="h-3.5 w-3.5" />
            <span>Time Factor: {timeFactorSettings.enabled ? 'ON' : 'OFF'}</span>
          </button>

          {timeFactorSettings.enabled && (
            <button
              type="button"
              aria-pressed={timeFactorSettings.requireIfvgFlip}
              onClick={() =>
                onChangeTimeFactorSettings({
                  ...timeFactorSettings,
                  requireFvgOnBreak: true,
                  requireIfvgFlip: !timeFactorSettings.requireIfvgFlip,
                })
              }
              title="Require M15 FVG on break + opposing iFVG flip (64.3% WR · PF 3.07)"
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                timeFactorSettings.requireIfvgFlip
                  ? 'border-[#38bdf8]/55 bg-[#0d2233] text-[#bae6fd]'
                  : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
              }`}
            >
              <Crosshair className="h-3 w-3" />
              <span>FVG + iFVG Flip: {timeFactorSettings.requireIfvgFlip ? 'ON' : 'OFF'}</span>
            </button>
          )}

          <span className="font-mono text-[11px] text-[#8da0b8]">
            {timeFactorSettings.enabled ? (
              <>
                {tfStrictFlip ? '64.3% WR · PF 3.07 · H3–6' : 'Custom Time Factor filters'}
                {tfSummary.activeCount > 0 && (
                  <strong className="ml-2 text-[#bae6fd]">
                    {tfSummary.activeCount} active
                    {tfSummary.liveCount > 0 ? ` (${tfSummary.liveCount} live)` : ''}
                  </strong>
                )}
              </>
            ) : (
              'Hidden across Scanner, Setups, Live Trades, Trade Logs & Alerts'
            )}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenTimeFactor}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5 text-[11px] font-semibold text-[#bae6fd] transition-colors hover:border-[#38bdf8]/60 hover:text-white"
        >
          <span>Open Time Factor</span>
          <ArrowUpRight className="h-3 w-3" />
        </button>
      </div>

      {/* Workspace Filter Toolbar */}
      <div className="flex flex-col gap-3 border-b border-[#1b2535] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1b2535] bg-[#0f1520] p-1">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                category === cat
                  ? 'bg-[#3b82f6] text-white'
                  : 'text-[#8da0b8] hover:text-[#e8edf5]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#8da0b8] font-mono tabular-nums">
            <span>{stageSummary.readyCount}/{SYMS.length} feeds ready</span>
            <span aria-hidden="true">·</span>
            <span className={stageSummary.sweptCount > 0 ? 'text-[#f5b942]' : ''}>
              {stageSummary.sweptCount} C2 swept
            </span>
            <span aria-hidden="true">·</span>
            <span className={stageSummary.activeCount > 0 ? 'text-[#22c28a]' : ''}>
              {stageSummary.activeCount} active setups
            </span>
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5b6b82]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter symbol..."
              aria-label="Filter symbol"
              className="w-full rounded-lg border border-[#1b2535] bg-[#0f1520] py-1.5 pl-8 pr-3 text-xs text-[#e8edf5] placeholder-[#5b6b82] transition-colors focus:border-[#3b82f6] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Asset Grid */}
      {filteredSymbols.length === 0 ? (
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
          No symbols match your filter criteria.
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {filteredSymbols.map((meta) => {
            const s = symbols[meta.code];
            const stage = s
              ? getSymbolStage(s, now, filters)
              : { label: 'Loading', tone: 'loading' as const };
            const stats = s
              ? getStats(getTrades(s, cut, filters))
              : { w: 0, l: 0, be: 0, o: 0, totalR: 0, setups: 0, wr: null };

            const priceClass =
              !s || s.px == null || s.pv == null || s.px === s.pv
                ? 'text-[#e8edf5]'
                : s.px > s.pv
                  ? 'text-[#22c28a]'
                  : 'text-[#f0506e]';

            const wrText =
              stats.wr == null
                ? stats.o > 0
                  ? `${stats.o} open`
                  : '3W: —'
                : stats.o > 0
                  ? `WR ${stats.wr}% (${stats.w}W/${stats.o}O)`
                  : `WR ${stats.wr}% (${stats.w}W/${stats.l}L)`;

            const wrClass =
              stats.wr == null
                ? 'text-[#5b6b82]'
                : stats.wr >= 50
                  ? 'text-[#22c28a]'
                  : 'text-[#f0506e]';

            return (
              <button
                key={meta.code}
                type="button"
                onClick={() => onSelectSymbol(meta)}
                className="group flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-[#1b2535] bg-[#0f1520] p-2.5 text-left transition-colors duration-150 hover:border-[#2c3c55] hover:bg-[#121a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] sm:p-4"
              >
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center justify-between gap-1">
                    <span className="min-w-0 truncate text-[12px] font-bold tracking-tight text-[#e8edf5] sm:text-[15px] md:text-[16px]">
                      {meta.name}
                    </span>
                    <span
                      className={`shrink-0 truncate text-[10px] sm:text-xs ${
                        s?.error && !s.px ? 'text-[#5b6b82]' : getStageTextClass(stage.tone)
                      }`}
                    >
                      {s?.error && !s.px ? 'N/A' : stage.label}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-1 border-b border-[#1b2535] pb-2 text-[10px] text-[#5b6b82] sm:mt-1.5 sm:pb-2.5 sm:text-xs">
                    <span className="truncate">
                      {meta.code} <span className="hidden sm:inline" aria-hidden="true">· </span>
                      <span className="hidden sm:inline">{meta.category}</span>
                    </span>
                    <ArrowUpRight className="h-3 w-3 shrink-0 text-[#5b6b82] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#e8edf5] sm:h-3.5 sm:w-3.5" />
                  </div>
                </div>

                <div className="mt-2 flex flex-col gap-0.5 sm:mt-3 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-3 sm:gap-y-1">
                  <span
                    className={`truncate font-mono text-[12px] font-bold tabular-nums sm:text-[16px] md:text-[17px] ${priceClass}`}
                  >
                    {formatPrice(s?.px)}
                  </span>
                  <span
                    className={`truncate font-mono text-[10px] tabular-nums sm:text-xs ${wrClass}`}
                  >
                    {wrText}
                  </span>
                </div>

                {(() => {
                  const ifvgAct =
                    s && ifvgSettings.enabled
                      ? getIfvgActiveSetups(s, now, ifvgSettings)[0]
                      : undefined;
                  const tfAct =
                    s && timeFactorSettings.enabled
                      ? getTimeFactorActiveSetups(s, now, timeFactorSettings, true)[0]
                      : undefined;
                  const hasGz = (s?.iwrz?.priceInGoldenZoneTfs.length ?? 0) > 0;
                  if (!s?.iwrz && !ifvgAct && !tfAct) return null;
                  return (
                    <div className="mt-1.5 flex items-center justify-between gap-1 border-t border-[#1b2535]/70 pt-1.5 text-[9px] font-mono sm:text-[10px]">
                      {s?.iwrz ? (
                        <span
                          className={`truncate font-semibold ${
                            s.iwrz.htfBias > 0
                              ? 'text-[#00E5CC]'
                              : s.iwrz.htfBias < 0
                                ? 'text-[#FF3B5C]'
                                : 'text-[#8da0b8]'
                          }`}
                        >
                          {s.iwrz.htfBias > 0
                            ? `▲ D1 ${s.iwrz.htfStrength}%`
                            : s.iwrz.htfBias < 0
                              ? `▼ D1 ${s.iwrz.htfStrength}%`
                              : '— D1 Flat'}
                        </span>
                      ) : (
                        <span className="truncate text-[#5b6b82]">D1 —</span>
                      )}
                      <div className="flex shrink-0 items-center gap-1">
                        {ifvgAct && (
                          <span
                            className={`rounded px-1 font-bold ${
                              ifvgAct.sniper
                                ? 'bg-[#241d10] text-[#fde68a]'
                                : 'bg-[#2a1322] text-[#fbcfe8]'
                            }`}
                          >
                            {ifvgAct.sniper ? 'SNIPER' : 'A+'}
                          </span>
                        )}
                        {tfAct && (
                          <span className="rounded bg-[#0d2233] px-1 font-bold text-[#38bdf8]">
                            TF
                          </span>
                        )}
                        {hasGz && s?.iwrz && (
                          <span className="font-bold text-[#F5C542]">
                            GZ {s.iwrz.priceInGoldenZoneTfs.join('/')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

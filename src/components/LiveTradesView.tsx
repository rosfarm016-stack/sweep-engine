import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Clock } from 'lucide-react';
import {
  SYMS,
  formatFullUtcDate,
  formatLocalDateTime,
  formatR,
  getLiveTradeRrr,
  passesFilters,
} from '../engine/crtModel';
import { getWeeklyActiveSetups, getWeeklyLiveRrr } from '../engine/h4WeeklyModel';
import { getDailyActiveSetups, getDailyLiveRrr } from '../engine/h1DailyModel';
import { getIfvgActiveSetups, getIfvgLiveRrr } from '../engine/m15IfvgModel';
import { getTimeFactorActiveSetups, getTimeFactorLiveRrr } from '../engine/timeFactorModel';
import type {
  CrtSetup,
  DailyModelSettings,
  DailySweepSetup,
  IfvgModelSettings,
  IfvgSetup,
  ModelFilters,
  SymbolMeta,
  SymbolState,
  TimeFactorModelSettings,
  TimeFactorSetup,
  WeeklySweepSetup,
} from '../types/scanner';
import { DailySettingsBar } from './DailySettingsBar';
import { DailySetupCard } from './DailySetupCard';
import { IfvgSettingsBar } from './IfvgSettingsBar';
import { IfvgSetupCard } from './IfvgSetupCard';
import { SetupCard } from './SetupCard';
import { TimeFactorSettingsBar } from './TimeFactorSettingsBar';
import { TimeFactorSetupCard } from './TimeFactorSetupCard';
import { WeeklySetupCard } from './WeeklySetupCard';

interface LiveTradesViewProps {
  symbols: Record<string, SymbolState>;
  filters: ModelFilters;
  dailySettings: DailyModelSettings;
  onChangeDailySettings: (next: DailyModelSettings) => void;
  dailySyncState: 'idle' | 'syncing' | 'synced' | 'error';
  ifvgSettings: IfvgModelSettings;
  onChangeIfvgSettings: (next: IfvgModelSettings) => void;
  ifvgSyncState: 'idle' | 'syncing' | 'synced' | 'error';
  timeFactorSettings: TimeFactorModelSettings;
  onChangeTimeFactorSettings: (next: TimeFactorModelSettings) => void;
  timeFactorSyncState: 'idle' | 'syncing' | 'synced' | 'error';
  pendingCount: number;
  onSwitchToSetups: () => void;
  onInspectTrade: (meta: SymbolMeta, setup: CrtSetup) => void;
  onInspectWeeklyTrade: (meta: SymbolMeta, setup: WeeklySweepSetup) => void;
  onInspectDailyTrade: (meta: SymbolMeta, setup: DailySweepSetup) => void;
  onInspectIfvgTrade: (meta: SymbolMeta, setup: IfvgSetup) => void;
  onInspectTimeFactorTrade: (meta: SymbolMeta, setup: TimeFactorSetup) => void;
}

type LiveStrategyTab = 'all' | 'crt' | 'weekly' | 'daily' | 'ifvg' | 'timefactor';

type LiveRow =
  | {
      kind: 'crt';
      meta: SymbolMeta;
      setup: CrtSetup;
      state: SymbolState;
      matchesFilter: boolean;
      entryT: number;
    }
  | {
      kind: 'weekly';
      meta: SymbolMeta;
      setup: WeeklySweepSetup;
      state: SymbolState;
      entryT: number;
    }
  | {
      kind: 'daily';
      meta: SymbolMeta;
      setup: DailySweepSetup;
      state: SymbolState;
      entryT: number;
    }
  | {
      kind: 'ifvg';
      meta: SymbolMeta;
      setup: IfvgSetup;
      state: SymbolState;
      entryT: number;
    }
  | {
      kind: 'timefactor';
      meta: SymbolMeta;
      setup: TimeFactorSetup;
      state: SymbolState;
      entryT: number;
    };

export const LiveTradesView: React.FC<LiveTradesViewProps> = ({
  symbols,
  filters,
  dailySettings,
  onChangeDailySettings,
  dailySyncState,
  ifvgSettings,
  onChangeIfvgSettings,
  ifvgSyncState,
  timeFactorSettings,
  onChangeTimeFactorSettings,
  timeFactorSyncState,
  pendingCount,
  onSwitchToSetups,
  onInspectTrade,
  onInspectWeeklyTrade,
  onInspectDailyTrade,
  onInspectIfvgTrade,
  onInspectTimeFactorTrade,
}) => {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [includeUnfiltered, setIncludeUnfiltered] = useState(false);
  const [strategyTab, setStrategyTab] = useState<LiveStrategyTab>('all');
  const [leoOnly, setLeoOnly] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  const { allCrtLive, filteredCrtLive, weeklyLive, dailyLive, ifvgLive, tfLive } = useMemo(() => {
    const crtAll: Array<Extract<LiveRow, { kind: 'crt' }>> = [];
    const wkAll: Array<Extract<LiveRow, { kind: 'weekly' }>> = [];
    const dlAll: Array<Extract<LiveRow, { kind: 'daily' }>> = [];
    const ifAll: Array<Extract<LiveRow, { kind: 'ifvg' }>> = [];
    const tfAll: Array<Extract<LiveRow, { kind: 'timefactor' }>> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of s.set) {
        if (setup.st[3] !== 1 || setup.status !== 'ENTERED') continue;
        crtAll.push({
          kind: 'crt',
          meta,
          setup,
          state: s,
          matchesFilter: passesFilters(setup, filters),
          entryT: setup.et ?? setup.t2,
        });
      }
      for (const setup of getWeeklyActiveSetups(s, now, filters.skipWithHtf)) {
        if (setup.status !== 'ENTERED') continue;
        wkAll.push({
          kind: 'weekly',
          meta,
          setup,
          state: s,
          entryT: setup.et ?? setup.sweepT,
        });
      }
      for (const setup of getDailyActiveSetups(s, now, dailySettings.skipWithHtf)) {
        if (setup.status !== 'ENTERED') continue;
        dlAll.push({
          kind: 'daily',
          meta,
          setup,
          state: s,
          entryT: setup.et ?? setup.sweepT,
        });
      }
      if (ifvgSettings.enabled) {
        for (const setup of getIfvgActiveSetups(s, now, ifvgSettings)) {
          if (setup.status !== 'ENTERED') continue;
          ifAll.push({
            kind: 'ifvg',
            meta,
            setup,
            state: s,
            entryT: setup.et ?? setup.invT,
          });
        }
      }
      if (timeFactorSettings.enabled) {
        for (const setup of getTimeFactorActiveSetups(s, now, timeFactorSettings, false)) {
          if (setup.status !== 'ENTERED') continue;
          tfAll.push({
            kind: 'timefactor',
            meta,
            setup,
            state: s,
            entryT: setup.et ?? setup.markedH1T,
          });
        }
      }
    }
    crtAll.sort((a, b) => b.entryT - a.entryT);
    wkAll.sort((a, b) => b.entryT - a.entryT);
    dlAll.sort((a, b) => b.entryT - a.entryT);
    ifAll.sort((a, b) => b.entryT - a.entryT);
    tfAll.sort((a, b) => b.entryT - a.entryT);
    return {
      allCrtLive: crtAll,
      filteredCrtLive: crtAll.filter((item) => item.matchesFilter),
      weeklyLive: wkAll,
      dailyLive: dlAll,
      ifvgLive: ifAll,
      tfLive: tfAll,
    };
  }, [dailySettings.skipWithHtf, filters, ifvgSettings, now, symbols, timeFactorSettings]);

  const hiddenCrtCount = allCrtLive.length - filteredCrtLive.length;
  const visibleCrt = includeUnfiltered ? allCrtLive : filteredCrtLive;

  const tabTrades = useMemo<LiveRow[]>(() => {
    if (strategyTab === 'crt') return visibleCrt;
    if (strategyTab === 'weekly') return weeklyLive;
    if (strategyTab === 'daily') return dailyLive;
    if (strategyTab === 'ifvg') return ifvgLive;
    if (strategyTab === 'timefactor') return tfLive;
    const merged: LiveRow[] = [...visibleCrt, ...weeklyLive, ...dailyLive, ...ifvgLive, ...tfLive];
    merged.sort((a, b) => b.entryT - a.entryT);
    return merged;
  }, [dailyLive, ifvgLive, strategyTab, tfLive, visibleCrt, weeklyLive]);

  const leoMatchCount = useMemo(
    () => tabTrades.filter((row) => row.setup.leo?.matched).length,
    [tabTrades]
  );

  const visibleTrades = useMemo<LiveRow[]>(
    () => (leoOnly ? tabTrades.filter((row) => row.setup.leo?.matched) : tabTrades),
    [leoOnly, tabTrades]
  );

  const totalLiveBadge =
    filteredCrtLive.length + weeklyLive.length + dailyLive.length + ifvgLive.length + tfLive.length;

  const summary = useMemo(() => {
    let openLegs = 0;
    let bankedR = 0;
    let floatingR = 0;
    let hasFloating = false;
    for (const row of visibleTrades) {
      const legsOpen = row.setup.openLegs ?? 3;
      openLegs += legsOpen;
      bankedR += row.setup.realizedR ?? 0;
      if (row.kind === 'daily') {
        const dRrr = getDailyLiveRrr(row.setup, row.state.px);
        if (dRrr && dRrr.floatingR != null) {
          floatingR += dRrr.floatingR;
          hasFloating = true;
        }
      } else if (row.kind === 'ifvg') {
        const iRrr = getIfvgLiveRrr(row.setup, row.state.px);
        if (iRrr) {
          floatingR += iRrr.floatingLegR;
          hasFloating = true;
        }
      } else if (row.kind === 'timefactor') {
        const tRrr = getTimeFactorLiveRrr(row.setup, row.state.px);
        if (tRrr) {
          floatingR += tRrr.floatingLegR;
          hasFloating = true;
        }
      } else {
        const rrr =
          row.kind === 'crt'
            ? getLiveTradeRrr(row.setup, row.state.px)
            : getWeeklyLiveRrr(row.setup, row.state.px);
        if (rrr && rrr.liveR != null) {
          floatingR += rrr.liveR * legsOpen;
          hasFloating = true;
        }
      }
    }
    return {
      count: visibleTrades.length,
      openLegs,
      bankedR,
      floatingR: hasFloating ? floatingR : null,
    };
  }, [visibleTrades]);

  const toggleBar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div
          className="inline-flex flex-wrap items-center rounded-lg border border-[#1b2535] bg-[#0f1520] p-0.5"
          role="group"
          aria-label="Toggle between current setups and live trades"
        >
          <button
            type="button"
            onClick={onSwitchToSetups}
            className="rounded-md px-3 py-1.5 text-xs font-semibold text-[#8da0b8] transition-colors hover:text-[#e8edf5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
          >
            Current Setups{pendingCount > 0 ? ` (${pendingCount})` : ''}
          </button>
          <button
            type="button"
            aria-pressed="true"
            className="inline-flex items-center gap-1.5 rounded-md bg-[#c084fc]/20 px-3 py-1.5 text-xs font-semibold text-[#e9d5ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c084fc]"
          >
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                totalLiveBadge > 0 ? 'bg-[#c084fc]' : 'bg-[#5b6b82]'
              }`}
              aria-hidden="true"
            />
            <span>Live Trades{totalLiveBadge > 0 ? ` (${totalLiveBadge})` : ''}</span>
          </button>
        </div>

        {strategyTab !== 'weekly' && strategyTab !== 'daily' && strategyTab !== 'ifvg' && strategyTab !== 'timefactor' && (hiddenCrtCount > 0 || includeUnfiltered) && (
          <button
            type="button"
            onClick={() => setIncludeUnfiltered((v) => !v)}
            aria-pressed={includeUnfiltered}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b942] ${
              includeUnfiltered
                ? 'border-[#f5b942]/50 bg-[#241d10] text-[#fde68a]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            <span>
              {includeUnfiltered
                ? `Showing all CRT live (${allCrtLive.length})`
                : `Show filtered-out CRT (+${hiddenCrtCount})`}
            </span>
          </button>
        )}
      </div>

      <span className="font-mono text-xs tabular-nums text-[#8da0b8]">
        Today: {formatFullUtcDate(now)} · Local {formatLocalDateTime(now)}
      </span>
    </div>
  );

  const strategySubTabs = (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2535] pb-3"
      role="tablist"
      aria-label="Live trades strategy tabs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'all'}
        onClick={() => setStrategyTab('all')}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'all'
            ? 'border-[#c084fc] bg-[#c084fc]/15 text-[#e9d5ff]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        All Live ({visibleCrt.length + weeklyLive.length + dailyLive.length + ifvgLive.length + tfLive.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'crt'}
        onClick={() => setStrategyTab('crt')}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'crt'
            ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-[#93c5fd]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        CRT H1 ({visibleCrt.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'weekly'}
        onClick={() => setStrategyTab('weekly')}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'weekly'
            ? 'border-[#00E5CC] bg-[#00E5CC]/15 text-[#00E5CC]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        H4 PWH/PWL ({weeklyLive.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'daily'}
        onClick={() => setStrategyTab('daily')}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'daily'
            ? 'border-[#f5b942] bg-[#f5b942]/15 text-[#fde68a]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        H1 PDH/PDL ({dailyLive.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'ifvg'}
        onClick={() => setStrategyTab('ifvg')}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'ifvg'
            ? 'border-[#f472b6] bg-[#f472b6]/15 text-[#fbcfe8]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        M15 A+ iFVG ({ifvgLive.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'timefactor'}
        onClick={() => setStrategyTab('timefactor')}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'timefactor'
            ? 'border-[#38bdf8] bg-[#38bdf8]/15 text-[#bae6fd]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        Time Factor ({tfLive.length})
      </button>
      </div>

      <button
        type="button"
        onClick={() => setLeoOnly((v) => !v)}
        aria-pressed={leoOnly}
        className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
          leoOnly
            ? 'border-[#22c28a]/55 bg-[#12382c]/60 text-[#7ef0c4]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
        title="Optional filter: show only live trades with causal MACD+BB Leo confluence"
      >
        Leo only ({leoMatchCount})
      </button>
    </div>
  );

  return (
    <div className="space-y-4">
      {toggleBar}
      {strategySubTabs}
      {strategyTab === 'daily' && (
        <DailySettingsBar
          settings={dailySettings}
          onChange={onChangeDailySettings}
          syncState={dailySyncState}
        />
      )}
      {strategyTab === 'ifvg' && (
        <IfvgSettingsBar
          settings={ifvgSettings}
          onChange={onChangeIfvgSettings}
          syncState={ifvgSyncState}
        />
      )}
      {strategyTab === 'timefactor' && (
        <TimeFactorSettingsBar
          settings={timeFactorSettings}
          onChange={onChangeTimeFactorSettings}
          syncState={timeFactorSyncState}
        />
      )}

      {visibleTrades.length > 0 && (
        <section
          className="grid grid-cols-2 gap-3 rounded-xl border border-[#1b2535] bg-[#0f1520] p-4 sm:grid-cols-4"
          aria-label="Live trades summary"
        >
          <div>
            <span className="block text-[11px] font-medium text-[#5b6b82]">Active Trades</span>
            <span className="mt-0.5 block font-mono text-lg font-bold tabular-nums text-[#e9d5ff]">
              {summary.count}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-[#5b6b82]">Open Legs</span>
            <span className="mt-0.5 block font-mono text-lg font-bold tabular-nums text-[#e8edf5]">
              {summary.openLegs} running
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-[#5b6b82]">Banked R (Closed)</span>
            <span
              className={`mt-0.5 block font-mono text-lg font-bold tabular-nums ${
                summary.bankedR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]'
              }`}
            >
              {formatR(summary.bankedR)}
            </span>
          </div>
          <div>
            <span className="block text-[11px] font-medium text-[#5b6b82]">Floating R (Open Legs)</span>
            <span
              className={`mt-0.5 block font-mono text-lg font-bold tabular-nums ${
                summary.floatingR == null
                  ? 'text-[#8da0b8]'
                  : summary.floatingR >= 0
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {summary.floatingR != null ? formatR(summary.floatingR) : '—'}
            </span>
          </div>
        </section>
      )}

      {visibleTrades.length === 0 ? (
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
          <Activity className="mx-auto h-6 w-6 text-[#5b6b82]" />
          <p className="mt-3 text-sm font-medium text-[#e8edf5]">
            {leoOnly && tabTrades.length > 0
              ? 'No open live trades in this tab currently have Leo confluence.'
              : strategyTab === 'weekly'
                ? 'No live H4 PWH/PWL trades are currently open.'
                : strategyTab === 'daily'
                  ? 'No live H1 PDH/PDL trades are currently open.'
                  : strategyTab === 'ifvg'
                    ? `No live M15 A+ iFVG${ifvgSettings.sniperOnly ? ' Sniper' : ''} trades are currently open.`
                    : strategyTab === 'timefactor'
                      ? 'No live Time Factor trades are currently open.'
                      : strategyTab === 'crt' && hiddenCrtCount > 0
                        ? `No live CRT H1 trades match the active model filters (${hiddenCrtCount} unfiltered live trade${hiddenCrtCount === 1 ? ' is' : 's are'} running).`
                        : 'No live trades are currently open.'}
          </p>
          <p className="mt-2 text-xs text-[#5b6b82]">
            {leoOnly && tabTrades.length > 0
              ? `${tabTrades.length} live trade${tabTrades.length === 1 ? ' is' : 's are'} hidden while Leo only is enabled.`
              : strategyTab === 'weekly'
                ? 'Once an H4 wick-only sweep breaks M15 CISD and retests the furthest M15 FVG, it moves here automatically.'
                : strategyTab === 'daily'
                  ? 'Once an H1 PDH/PDL exhaustion sweep breaks M5 CISD and touches the furthest M5 FVG, it moves here automatically.'
                  : strategyTab === 'ifvg'
                    ? 'Once a closed M15 candle inverts a singular FVG with sweep + delivery FVG confluence, it moves here automatically.'
                    : strategyTab === 'timefactor'
                      ? 'Once a Time Factor break with FVG + iFVG Flip fills at the 50% pullback midpoint, it moves here automatically.'
                      : 'Once a pending CRT H1, H4 PWH/PWL, H1 PDH/PDL, M15 A+ iFVG, or Time Factor setup triggers, it moves here automatically.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {leoOnly && tabTrades.length > 0 && (
              <button
                type="button"
                onClick={() => setLeoOnly(false)}
                className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#22c28a] hover:text-white"
              >
                Show all {tabTrades.length} live trade{tabTrades.length === 1 ? '' : 's'}
              </button>
            )}
            {strategyTab !== 'weekly' && strategyTab !== 'daily' && strategyTab !== 'ifvg' && strategyTab !== 'timefactor' && hiddenCrtCount > 0 && (
              <button
                type="button"
                onClick={() => setIncludeUnfiltered(true)}
                className="rounded-lg border border-[#f5b942]/50 bg-[#241d10] px-3.5 py-2 text-xs font-semibold text-[#fde68a] transition-colors hover:bg-[#2f2514] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b942]"
              >
                Show {hiddenCrtCount} unfiltered CRT live trade{hiddenCrtCount === 1 ? '' : 's'}
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToSetups}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
            >
              <Clock className="h-3.5 w-3.5" />
              <span>View Current Setups{pendingCount > 0 ? ` (${pendingCount})` : ''}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleTrades.map((row) =>
            row.kind === 'crt' ? (
              <SetupCard
                key={`crt-${row.meta.code}-${row.setup.f}-${row.setup.t2}`}
                meta={row.meta}
                setup={row.setup}
                state={row.state}
                now={now}
                unfilteredBadge={!row.matchesFilter}
                onInspect={onInspectTrade}
              />
            ) : row.kind === 'weekly' ? (
              <WeeklySetupCard
                key={`wk-${row.meta.code}-${row.setup.level}-${row.setup.sweepH4T}`}
                meta={row.meta}
                setup={row.setup}
                state={row.state}
                now={now}
                onInspect={onInspectWeeklyTrade}
              />
            ) : row.kind === 'ifvg' ? (
              <IfvgSetupCard
                key={`ifvg-${row.meta.code}-${row.setup.invT}-${row.setup.et}`}
                meta={row.meta}
                setup={row.setup}
                state={row.state}
                now={now}
                onInspect={onInspectIfvgTrade}
              />
            ) : row.kind === 'timefactor' ? (
              <TimeFactorSetupCard
                key={`tf-${row.meta.code}-${row.setup.dayT}-${row.setup.markedH1T}`}
                meta={row.meta}
                setup={row.setup}
                state={row.state}
                now={now}
                onInspect={onInspectTimeFactorTrade}
              />
            ) : (
              <DailySetupCard
                key={`dl-${row.meta.code}-${row.setup.level}-${row.setup.sweepH1T}`}
                meta={row.meta}
                setup={row.setup}
                state={row.state}
                now={now}
                onInspect={onInspectDailyTrade}
              />
            )
          )}
        </div>
      )}
    </div>
  );
};

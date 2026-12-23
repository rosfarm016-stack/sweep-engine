import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  BookOpen,
  ChevronDown,
  ChevronUp,
  LineChart,
} from 'lucide-react';
import {
  C1_EXPANSION_MIN,
  RETEST_WINDOW,
  SYMS,
  THIN_FVG_ATR_RATIO,
  formatDuration,
  formatFullUtcDate,
  formatLocalDateTime,
  formatPrice,
  getActiveSetups,
  passesFilters,
} from '../engine/crtModel';
import { getWeeklyActiveSetups } from '../engine/h4WeeklyModel';
import { getDailyActiveSetups, getDailyPresetTargets } from '../engine/h1DailyModel';
import { getIfvgActiveSetups } from '../engine/m15IfvgModel';
import { getTimeFactorActiveSetups } from '../engine/timeFactorModel';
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

interface CurrentSetupsViewProps {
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
  liveTradeCount: number;
  onSwitchToLiveTrades: () => void;
  onSwitchToH4Weekly: () => void;
  onSwitchToH1Daily: () => void;
  onSwitchToM15Ifvg: () => void;
  onSwitchToTimeFactor: () => void;
  onInspectSetup: (meta: SymbolMeta, setup: CrtSetup) => void;
  onInspectWeeklySetup: (meta: SymbolMeta, setup: WeeklySweepSetup | null) => void;
  onInspectDailySetup: (meta: SymbolMeta, setup: DailySweepSetup | null) => void;
  onInspectIfvgSetup: (meta: SymbolMeta, setup: IfvgSetup | null) => void;
  onInspectTimeFactorSetup: (meta: SymbolMeta, setup: TimeFactorSetup | null) => void;
}

const STATUS_ORDER: Record<string, number> = {
  NEAR: 0,
  WAIT: 1,
};

const CANCELLED_LOOKBACK_SECS = 24 * 3600; // last 24 hours

function formatCancelledReason(note: string): string {
  if (!note) return 'Cancelled';
  return note.charAt(0).toUpperCase() + note.slice(1);
}

export const CurrentSetupsView: React.FC<CurrentSetupsViewProps> = ({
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
  liveTradeCount,
  onSwitchToLiveTrades,
  onSwitchToH4Weekly,
  onSwitchToH1Daily,
  onSwitchToM15Ifvg,
  onSwitchToTimeFactor,
  onInspectSetup,
  onInspectWeeklySetup,
  onInspectDailySetup,
  onInspectIfvgSetup,
  onInspectTimeFactorSetup,
}) => {
  const [strategyTab, setStrategyTab] = useState<'crt' | 'weekly' | 'daily' | 'ifvg' | 'timefactor'>('crt');
  const [userPickedTab, setUserPickedTab] = useState(false);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [showGuide, setShowGuide] = useState(true);
  const [showCancelled, setShowCancelled] = useState(true);
  const [showAllCancelled, setShowAllCancelled] = useState(false);
  const [leoOnly, setLeoOnly] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pendingList = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: CrtSetup; state: SymbolState }> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getActiveSetups(s, now, filters)) {
        if (setup.status === 'ENTERED') continue;
        rows.push({ meta, setup, state: s });
      }
    }
    rows.sort(
      (a, b) =>
        (STATUS_ORDER[a.setup.status] ?? 9) - (STATUS_ORDER[b.setup.status] ?? 9) ||
        b.setup.t2 - a.setup.t2
    );
    return rows;
  }, [filters, now, symbols]);

  // Recently cancelled/expired setups that had already reached CISD+FVG (so users see why they disappeared)
  const { allCancelled, filteredCancelled } = useMemo(() => {
    const cutoff = now - CANCELLED_LOOKBACK_SECS;
    const all: Array<{
      meta: SymbolMeta;
      setup: CrtSetup;
      cancelT: number;
      matchesFilter: boolean;
    }> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of s.set) {
        if (setup.st[3] !== 1) continue;
        if (setup.status !== 'INVALID' && setup.status !== 'EXPIRED') continue;
        const cancelT = setup.exitT ?? setup.t2 + 3600 + RETEST_WINDOW;
        if (cancelT < cutoff) continue;
        all.push({
          meta,
          setup,
          cancelT,
          matchesFilter: passesFilters(setup, filters),
        });
      }
    }
    all.sort((a, b) => b.cancelT - a.cancelT);
    return {
      allCancelled: all,
      filteredCancelled: all.filter((item) => item.matchesFilter),
    };
  }, [filters, now, symbols]);

  const hiddenCancelledCount = allCancelled.length - filteredCancelled.length;
  const visibleCancelled = (showAllCancelled ? allCancelled : filteredCancelled).slice(0, 12);

  const sweptSetups = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: CrtSetup }> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const r of s.set) {
        if (
          r.st[2] === 1 &&
          r.st[3] === 0 &&
          r.status === 'WAIT' &&
          now < r.t2 + 3600 + RETEST_WINDOW &&
          (!filters.requireMultiPoi || r.poi.length >= 2) &&
          (!filters.requireC1Expansion ||
            r.c1AtrRatio == null ||
            r.c1AtrRatio >= C1_EXPANSION_MIN) &&
          (!filters.skipWithHtf || r.leo?.htfContext !== 'with')
        ) {
          rows.push({ meta, setup: r });
        }
      }
    }
    rows.sort((a, b) => b.setup.t2 - a.setup.t2);
    return rows;
  }, [filters, now, symbols]);
  const sweptCount = sweptSetups.length;

  const { weeklyPending, weeklyLiveCount, weeklyCancelled } = useMemo(() => {
    const cutoff = now - CANCELLED_LOOKBACK_SECS;
    const pRows: Array<{ meta: SymbolMeta; setup: WeeklySweepSetup; state: SymbolState }> = [];
    let wLive = 0;
    const cRows: Array<{ meta: SymbolMeta; setup: WeeklySweepSetup; cancelT: number }> = [];

    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getWeeklyActiveSetups(s, now, filters.skipWithHtf)) {
        if (setup.status === 'ENTERED') wLive++;
        else pRows.push({ meta, setup, state: s });
      }
      for (const setup of s.weeklySet) {
        if (setup.st[1] !== 1) continue;
        if (setup.status !== 'INVALID' && setup.status !== 'EXPIRED') continue;
        const cancelT =
          setup.exitT ??
          (Math.max(setup.cisdBreakT ?? 0, setup.fvgT ?? 0) || setup.sweepH4T + 14400);
        if (cancelT >= cutoff) cRows.push({ meta, setup, cancelT });
      }
    }
    pRows.sort(
      (a, b) =>
        (STATUS_ORDER[a.setup.status] ?? 9) - (STATUS_ORDER[b.setup.status] ?? 9) ||
        b.setup.sweepT - a.setup.sweepT
    );
    cRows.sort((a, b) => b.cancelT - a.cancelT);
    return { weeklyPending: pRows, weeklyLiveCount: wLive, weeklyCancelled: cRows };
  }, [filters.skipWithHtf, now, symbols]);

  const { dailyPending, dailyLiveCount, dailyCancelled } = useMemo(() => {
    const cutoff = now - CANCELLED_LOOKBACK_SECS;
    const pRows: Array<{ meta: SymbolMeta; setup: DailySweepSetup; state: SymbolState }> = [];
    let dLive = 0;
    const cRows: Array<{ meta: SymbolMeta; setup: DailySweepSetup; cancelT: number }> = [];

    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getDailyActiveSetups(s, now, dailySettings.skipWithHtf)) {
        if (setup.status === 'ENTERED') dLive++;
        else pRows.push({ meta, setup, state: s });
      }
      for (const setup of s.dailySet) {
        if (setup.st[1] !== 1) continue;
        if (setup.status !== 'INVALID' && setup.status !== 'EXPIRED') continue;
        const cancelT =
          setup.exitT ??
          (Math.max(setup.cisdBreakT ?? 0, setup.fvgT ?? 0) || setup.sweepH1T + 3600);
        if (cancelT >= cutoff) cRows.push({ meta, setup, cancelT });
      }
    }
    pRows.sort(
      (a, b) =>
        (STATUS_ORDER[a.setup.status] ?? 9) - (STATUS_ORDER[b.setup.status] ?? 9) ||
        b.setup.sweepT - a.setup.sweepT
    );
    cRows.sort((a, b) => b.cancelT - a.cancelT);
    return { dailyPending: pRows, dailyLiveCount: dLive, dailyCancelled: cRows };
  }, [dailySettings.skipWithHtf, now, symbols]);

  const { ifvgPending, ifvgLiveCount } = useMemo(() => {
    const pRows: Array<{ meta: SymbolMeta; setup: IfvgSetup; state: SymbolState }> = [];
    let iLive = 0;
    if (ifvgSettings.enabled) {
      for (const meta of SYMS) {
        const s = symbols[meta.code];
        if (!s) continue;
        for (const setup of getIfvgActiveSetups(s, now, ifvgSettings)) {
          if (setup.status === 'ENTERED') iLive++;
          else pRows.push({ meta, setup, state: s });
        }
      }
    }
    pRows.sort(
      (a, b) =>
        (STATUS_ORDER[a.setup.status] ?? 9) - (STATUS_ORDER[b.setup.status] ?? 9) ||
        b.setup.invT - a.setup.invT
    );
    return { ifvgPending: pRows, ifvgLiveCount: iLive };
  }, [ifvgSettings, now, symbols]);

  const { tfPending, tfLiveCount } = useMemo(() => {
    const pRows: Array<{ meta: SymbolMeta; setup: TimeFactorSetup; state: SymbolState }> = [];
    let tLive = 0;
    if (timeFactorSettings.enabled) {
      for (const meta of SYMS) {
        const s = symbols[meta.code];
        if (!s) continue;
        for (const setup of getTimeFactorActiveSetups(s, now, timeFactorSettings, true)) {
          if (setup.status === 'ENTERED') tLive++;
          else pRows.push({ meta, setup, state: s });
        }
      }
    }
    pRows.sort(
      (a, b) =>
        (STATUS_ORDER[a.setup.status] ?? 9) - (STATUS_ORDER[b.setup.status] ?? 9) ||
        (b.setup.breakT ?? b.setup.markedH1T) - (a.setup.breakT ?? a.setup.markedH1T)
    );
    return { tfPending: pRows, tfLiveCount: tLive };
  }, [now, symbols, timeFactorSettings]);

  useEffect(() => {
    if (userPickedTab) return;
    if (pendingList.length === 0 && weeklyPending.length > 0 && strategyTab !== 'weekly') {
      setStrategyTab('weekly');
    } else if (
      pendingList.length === 0 &&
      weeklyPending.length === 0 &&
      dailyPending.length > 0 &&
      strategyTab !== 'daily'
    ) {
      setStrategyTab('daily');
    } else if (
      pendingList.length === 0 &&
      weeklyPending.length === 0 &&
      dailyPending.length === 0 &&
      ifvgPending.length > 0 &&
      strategyTab !== 'ifvg'
    ) {
      setStrategyTab('ifvg');
    } else if (
      pendingList.length === 0 &&
      weeklyPending.length === 0 &&
      dailyPending.length === 0 &&
      ifvgPending.length === 0 &&
      tfPending.length > 0 &&
      strategyTab !== 'timefactor'
    ) {
      setStrategyTab('timefactor');
    } else if (pendingList.length > 0 && strategyTab !== 'crt') {
      setStrategyTab('crt');
    }
  }, [
    dailyPending.length,
    ifvgPending.length,
    pendingList.length,
    strategyTab,
    tfPending.length,
    userPickedTab,
    weeklyPending.length,
  ]);

  const displayedPending = useMemo(
    () => (leoOnly ? pendingList.filter((item) => item.setup.leo?.matched) : pendingList),
    [leoOnly, pendingList]
  );
  const displayedWeeklyPending = useMemo(
    () => (leoOnly ? weeklyPending.filter((item) => item.setup.leo?.matched) : weeklyPending),
    [leoOnly, weeklyPending]
  );
  const displayedDailyPending = useMemo(
    () => (leoOnly ? dailyPending.filter((item) => item.setup.leo?.matched) : dailyPending),
    [leoOnly, dailyPending]
  );
  const displayedIfvgPending = useMemo(
    () => (leoOnly ? ifvgPending.filter((item) => item.setup.leo?.matched) : ifvgPending),
    [ifvgPending, leoOnly]
  );
  const displayedTfPending = useMemo(
    () => (leoOnly ? tfPending.filter((item) => item.setup.leo?.matched) : tfPending),
    [leoOnly, tfPending]
  );
  const totalLeoPending =
    pendingList.filter((item) => item.setup.leo?.matched).length +
    weeklyPending.filter((item) => item.setup.leo?.matched).length +
    dailyPending.filter((item) => item.setup.leo?.matched).length +
    ifvgPending.filter((item) => item.setup.leo?.matched).length +
    tfPending.filter((item) => item.setup.leo?.matched).length;

  const totalPendingCount =
    pendingList.length +
    weeklyPending.length +
    dailyPending.length +
    ifvgPending.length +
    tfPending.length;

  const strategySubTabs = (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2535] pb-3"
      role="tablist"
      aria-label="Current setups strategy tabs"
    >
      <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'crt'}
        onClick={() => {
          setUserPickedTab(true);
          setStrategyTab('crt');
        }}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'crt'
            ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-[#93c5fd]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        CRT H1 ({pendingList.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'weekly'}
        onClick={() => {
          setUserPickedTab(true);
          setStrategyTab('weekly');
        }}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'weekly'
            ? 'border-[#00E5CC] bg-[#00E5CC]/15 text-[#00E5CC]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        H4 PWH/PWL ({weeklyPending.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'daily'}
        onClick={() => {
          setUserPickedTab(true);
          setStrategyTab('daily');
        }}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'daily'
            ? 'border-[#f5b942] bg-[#f5b942]/15 text-[#fde68a]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        H1 PDH/PDL ({dailyPending.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'ifvg'}
        onClick={() => {
          setUserPickedTab(true);
          setStrategyTab('ifvg');
        }}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'ifvg'
            ? 'border-[#f472b6] bg-[#f472b6]/15 text-[#fbcfe8]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        M15 A+ iFVG ({ifvgPending.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={strategyTab === 'timefactor'}
        onClick={() => {
          setUserPickedTab(true);
          setStrategyTab('timefactor');
        }}
        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
          strategyTab === 'timefactor'
            ? 'border-[#38bdf8] bg-[#38bdf8]/15 text-[#bae6fd]'
            : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
        }`}
      >
        Time Factor ({tfPending.length})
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
        title="Optional filter: show only setups with causal MACD+BB Leo confluence"
      >
        Leo only ({totalLeoPending})
      </button>
    </div>
  );

  const toggleBar = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div
        className="inline-flex flex-wrap items-center rounded-lg border border-[#1b2535] bg-[#0f1520] p-0.5"
        role="group"
        aria-label="Toggle between current setups and live trades"
      >
        <button
          type="button"
          aria-pressed="true"
          className="rounded-md bg-[#3b82f6]/20 px-3 py-1.5 text-xs font-semibold text-[#93c5fd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
        >
          Current Setups{totalPendingCount > 0 ? ` (${totalPendingCount})` : ''}
        </button>
        <button
          type="button"
          onClick={onSwitchToLiveTrades}
          className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold text-[#8da0b8] transition-colors hover:text-[#e8edf5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c084fc]"
        >
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              liveTradeCount > 0 ? 'bg-[#c084fc]' : 'bg-[#5b6b82]'
            }`}
            aria-hidden="true"
          />
          <span>Live Trades{liveTradeCount > 0 ? ` (${liveTradeCount})` : ''}</span>
        </button>
      </div>

      <span className="font-mono text-xs tabular-nums text-[#8da0b8]">
        Today: {formatFullUtcDate(now)} · Local {formatLocalDateTime(now)}
      </span>
    </div>
  );

  const guideCard = (
    <section
      className="rounded-xl border border-[#1b2535] bg-[#0f1520]"
      aria-label="How to enter trades guide"
    >
      <button
        type="button"
        onClick={() => setShowGuide((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[#121a28]"
        aria-expanded={showGuide}
      >
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen className="h-4 w-4 shrink-0 text-[#3b82f6]" />
          <span className="text-xs font-semibold text-[#e8edf5]">
            How to Enter Trades (M5-Close Confirmation · 3-Leg CRT H1)
          </span>
        </div>
        {showGuide ? (
          <ChevronUp className="h-4 w-4 text-[#5b6b82]" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#5b6b82]" />
        )}
      </button>

      {showGuide && (
        <div className="grid grid-cols-1 gap-3 border-t border-[#1b2535] px-4 py-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="font-mono font-bold text-[#60a5fa]">1. Confirm filters &amp; C3 open</span>
            <p className="mt-1 text-[#8da0b8]">
              Keep the 3 CRT quality filters ON (<strong className="text-[#cbd5e1]">OTE ∩ FVG/CISD</strong>, <strong className="text-[#cbd5e1]">2+ POIs</strong>, <strong className="text-[#cbd5e1]">C1 ≥ 1× ATR</strong>). Wait for C3 to open and watch for <strong className="text-[#f5b942]">THIN FVG</strong> warnings.
            </p>
          </div>
          <div>
            <span className="font-mono font-bold text-[#22c28a]">2. Enter zone / M5 close</span>
            <p className="mt-1 text-[#8da0b8]">
              The scanner triggers on <strong className="text-[#cbd5e1]">Entry Zone touch</strong> in C3/C4 and cancels on an M5 close past the FVG. For manual discretion, wait for an M5 candle to tap and <strong className="text-[#cbd5e1]">close back</strong> inside/away from the FVG.
            </p>
          </div>
          <div>
            <span className="font-mono font-bold text-[#f5b942]">3. Place SL &amp; 3 TPs</span>
            <p className="mt-1 text-[#8da0b8]">
              On the confirmed M5 close, open 3 equal orders with initial <strong className="text-[#cbd5e1]">SL = 2× ATR</strong>: TP1 <strong className="text-[#cbd5e1]">2× (+1R)</strong>, TP2 <strong className="text-[#cbd5e1]">3× (+1.5R)</strong>, TP3 <strong className="text-[#cbd5e1]">4× (+2R)</strong>.
            </p>
          </div>
          <div>
            <span className="font-mono font-bold text-[#c084fc]">4. Manage TP1 &amp; TP2</span>
            <p className="mt-1 text-[#8da0b8]">
              At <strong className="text-[#cbd5e1]">TP1</strong>, keep SL at 2× ATR for Legs 2 &amp; 3. Once <strong className="text-[#cbd5e1]">TP2</strong> hits, move <strong className="text-[#cbd5e1]">Leg 3's SL to Entry (BE)</strong> and hold for TP3.
            </p>
          </div>
        </div>
      )}
    </section>
  );

  const cancelledCard = allCancelled.length > 0 && (
    <section
      className="rounded-xl border border-[#1b2535] bg-[#0f1520]"
      aria-label="Recently cancelled setups"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setShowCancelled((v) => !v)}
          className="flex items-center gap-2 text-left transition-opacity hover:opacity-85"
          aria-expanded={showCancelled}
        >
          <Ban className="h-4 w-4 text-[#f0506e]" />
          <span className="text-xs font-semibold text-[#e8edf5]">
            Recently Cancelled (Last 24h)
          </span>
          <span className="rounded bg-[#1b2535] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#8da0b8]">
            {showAllCancelled ? allCancelled.length : filteredCancelled.length}
          </span>
          {showCancelled ? (
            <ChevronUp className="h-4 w-4 text-[#5b6b82]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#5b6b82]" />
          )}
        </button>

        {(hiddenCancelledCount > 0 || showAllCancelled) && (
          <button
            type="button"
            onClick={() => setShowAllCancelled((v) => !v)}
            aria-pressed={showAllCancelled}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              showAllCancelled
                ? 'border-[#f5b942]/50 bg-[#241d10] text-[#fde68a]'
                : 'border-[#1b2535] bg-[#0b0f17] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            {showAllCancelled
              ? `Showing all (${allCancelled.length})`
              : `Show filtered-out (+${hiddenCancelledCount})`}
          </button>
        )}
      </div>

      {showCancelled && (
        <div className="border-t border-[#1b2535]">
          {visibleCancelled.length === 0 ? (
            <p className="px-4 py-5 text-center text-xs text-[#5b6b82]">
              No cancelled setups match your current model filters in the last 24 hours.
            </p>
          ) : (
            <div className="divide-y divide-[#1b2535]">
              {visibleCancelled.map(({ meta, setup, cancelT, matchesFilter }) => {
                const { fvg, atr } = setup.lv;
                const fvgWidth =
                  fvg && Number.isFinite(fvg[0]) && Number.isFinite(fvg[1])
                    ? Math.abs(fvg[1] - fvg[0])
                    : null;
                const ratio =
                  fvgWidth != null && atr != null && Number.isFinite(atr) && atr > 0
                    ? fvgWidth / atr
                    : null;
                const isThin = ratio != null && ratio < THIN_FVG_ATR_RATIO;

                return (
                  <div
                    key={`${meta.code}-${setup.f}-${setup.t2}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-bold text-[#e8edf5]">{meta.name}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          setup.dir === 'BUY'
                            ? 'bg-[#12382c] text-[#22c28a]'
                            : 'bg-[#3d1520] text-[#f0506e]'
                        }`}
                      >
                        {setup.dir}
                      </span>
                      <span className="font-medium text-[#fda4af]">
                        {formatCancelledReason(setup.note)}
                      </span>
                      {isThin && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#f5b942]/45 bg-[#241d10] px-1.5 py-0.5 text-[10px] font-semibold text-[#f5b942]">
                          <AlertTriangle className="h-2.5 w-2.5" />
                          <span>Thin FVG ({Math.round(ratio! * 100)}% ATR)</span>
                        </span>
                      )}
                      {!matchesFilter && (
                        <span className="rounded border border-[#1b2535] bg-[#0b0f17] px-1.5 py-0.5 text-[10px] text-[#5b6b82]">
                          Filtered out
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-[#8da0b8]">
                        {fvg && (
                          <span>
                            FVG {formatPrice(fvg[0])}–{formatPrice(fvg[1])}
                            {fvgWidth != null ? ` (${formatPrice(fvgWidth)})` : ''}
                          </span>
                        )}
                        <span className="text-[#5b6b82]">·</span>
                        <span>
                          {formatLocalDateTime(cancelT)} ({formatDuration(Math.max(0, now - cancelT))} ago)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onInspectSetup(meta, setup)}
                        className="inline-flex items-center gap-1 rounded border border-[#1b2535] bg-[#0b0f17] px-2 py-1 text-[11px] font-medium text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white"
                      >
                        <LineChart className="h-3 w-3" />
                        <span>Inspect</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-4">
      {toggleBar}
      {strategySubTabs}

      {strategyTab === 'crt' ? (
        <>
          {guideCard}

          {displayedPending.length === 0 ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                {leoOnly && pendingList.length > 0
                  ? 'No pending CRT H1 setups currently have Leo M5 confluence.'
                  : 'No pending CRT H1 setups waiting for entry right now.'}
              </p>
              <p className="mt-2 text-xs text-[#5b6b82]">
                {leoOnly && pendingList.length > 0
                  ? `${pendingList.length} standard pending CRT H1 setup${pendingList.length === 1 ? ' is' : 's are'} hidden while Leo only is enabled.`
                  : sweptCount > 0
                    ? `${sweptCount} developing setup${sweptCount === 1 ? ' has' : 's have'} swept C1 and ${sweptCount === 1 ? 'is' : 'are'} currently awaiting a M5 CISD displacement + FVG.`
                    : 'The scanner continuously monitors all 18 instruments on H1 and M5 candle closes.'}
              </p>
              {leoOnly && pendingList.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setLeoOnly(false)}
                  className="mt-4 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#22c28a] hover:text-white"
                >
                  Show all {pendingList.length} pending setups
                </button>
              ) : (
                liveTradeCount > 0 && (
                  <button
                    type="button"
                    onClick={onSwitchToLiveTrades}
                    className="mt-4 rounded-lg border border-[#c084fc]/40 bg-[#1a1426] px-3.5 py-2 text-xs font-semibold text-[#e9d5ff] transition-colors hover:bg-[#231b33] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c084fc]"
                  >
                    View {liveTradeCount} Live Trade{liveTradeCount === 1 ? '' : 's'}
                  </button>
                )
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {displayedPending.map(({ meta, setup, state }) => (
                <SetupCard
                  key={`${meta.code}-${setup.f}-${setup.t2}`}
                  meta={meta}
                  setup={setup}
                  state={state}
                  now={now}
                  onInspect={onInspectSetup}
                />
              ))}
            </div>
          )}

          {sweptSetups.length > 0 && (
            <section
              className="rounded-xl border border-[#1b2535] bg-[#0f1520]"
              aria-label="Developing CRT H1 sweeps"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2535] px-4 py-2.5">
                <span className="text-xs font-semibold text-[#e8edf5]">
                  Developing · C1 Swept (Awaiting M5 CISD + FVG)
                </span>
                <span className="rounded bg-[#10203a] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#93c5fd]">
                  {sweptSetups.length}
                </span>
              </div>
              <div className="divide-y divide-[#1b2535]">
                {sweptSetups.slice(0, 12).map(({ meta, setup }) => {
                  const isBuy = setup.dir === 'BUY';
                  const sweepLvl = isBuy ? setup.lv.c1l : setup.lv.c1h;
                  return (
                    <div
                      key={`sw-${meta.code}-${setup.f}-${setup.t2}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#e8edf5]">{meta.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            isBuy ? 'bg-[#12382c] text-[#22c28a]' : 'bg-[#3d1520] text-[#f0506e]'
                          }`}
                        >
                          {setup.dir}
                        </span>
                        <span className="rounded border border-[#3b82f6]/40 bg-[#10203a] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#93c5fd]">
                          WAIT
                        </span>
                        <span className="font-mono text-[11px] text-[#8da0b8]">
                          C1 {isBuy ? 'Low' : 'High'}{' '}
                          <span className="text-[#cbd5e1]">{formatPrice(sweepLvl)}</span>
                          {setup.poi.length > 0 ? ` · ${setup.poi.length} POI` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[11px] text-[#5b6b82]">
                          C2 {formatLocalDateTime(setup.t2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onInspectSetup(meta, setup)}
                          className="inline-flex items-center gap-1 rounded border border-[#1b2535] bg-[#0b0f17] px-2 py-1 text-[11px] font-medium text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white"
                        >
                          <LineChart className="h-3 w-3" />
                          <span>Inspect</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {cancelledCard}
        </>
      ) : strategyTab === 'weekly' ? (
        <>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3 text-xs text-[#8da0b8]">
            <strong className="text-[#00E5CC]">H4 PWH/PWL Rules:</strong> Wait for an H4{' '}
            <strong className="text-[#cbd5e1]">wick-only reversal-body sweep</strong> of PWH/PWL (bearish close on PWH, bullish on PWL; any close beyond invalidates the level for the week). Enter on the{' '}
            <strong className="text-[#cbd5e1]">furthest M15 FVG retest after CISD</strong> with SL at the sweep extreme (+0.2× ATR, max <strong className="text-[#cbd5e1]">4× ATR</strong>), targets{' '}
            <strong className="text-[#cbd5e1]">1R / 75% (cap 3R) / Wk Range (cap 4.5R)</strong> (1.5R/2R fallback), and move SL to{' '}
            <strong className="text-[#f5b942]">BE after TP1</strong>.
          </div>

          {displayedWeeklyPending.length === 0 ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                {leoOnly && weeklyPending.length > 0
                  ? 'No pending H4 PWH/PWL setups currently have Leo confluence.'
                  : 'No pending H4 PWH/PWL setups waiting right now.'}
              </p>
              <p className="mt-2 text-xs text-[#5b6b82]">
                {leoOnly && weeklyPending.length > 0
                  ? `${weeklyPending.length} standard pending H4 setup${weeklyPending.length === 1 ? ' is' : 's are'} hidden while Leo only is enabled.`
                  : "Monitoring all 18 instruments for H4 wick-only reversal-body sweeps of the previous week's high/low (SL ≤ 4× ATR)."}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {leoOnly && weeklyPending.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLeoOnly(false)}
                    className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#22c28a] hover:text-white"
                  >
                    Show all {weeklyPending.length} pending setups
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToH4Weekly}
                  className="rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/10 px-3.5 py-2 text-xs font-semibold text-[#00E5CC] transition-colors hover:bg-[#00E5CC]/20"
                >
                  Open H4 PWH/PWL Scanner
                </button>
                {weeklyLiveCount > 0 && (
                  <button
                    type="button"
                    onClick={onSwitchToLiveTrades}
                    className="rounded-lg border border-[#c084fc]/40 bg-[#1a1426] px-3.5 py-2 text-xs font-semibold text-[#e9d5ff] transition-colors hover:bg-[#231b33]"
                  >
                    View {weeklyLiveCount} Live H4 Trade{weeklyLiveCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedWeeklyPending.map(({ meta, setup, state }) => (
                <WeeklySetupCard
                  key={`${meta.code}-${setup.level}-${setup.sweepH4T}`}
                  meta={meta}
                  setup={setup}
                  state={state}
                  now={now}
                  onInspect={onInspectWeeklySetup}
                />
              ))}
            </div>
          )}

          {weeklyCancelled.length > 0 && (
            <section
              className="rounded-xl border border-[#1b2535] bg-[#0f1520]"
              aria-label="Recently cancelled H4 PWH/PWL setups"
            >
              <div className="flex items-center gap-2 px-4 py-3">
                <Ban className="h-4 w-4 text-[#f0506e]" />
                <span className="text-xs font-semibold text-[#e8edf5]">
                  Recently Cancelled H4 PWH/PWL (Last 24h)
                </span>
                <span className="rounded bg-[#1b2535] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#8da0b8]">
                  {weeklyCancelled.length}
                </span>
              </div>
              <div className="divide-y divide-[#1b2535] border-t border-[#1b2535]">
                {weeklyCancelled.slice(0, 10).map(({ meta, setup, cancelT }) => (
                  <div
                    key={`${meta.code}-${setup.level}-${setup.sweepH4T}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-bold text-[#e8edf5]">{meta.name}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          setup.dir === 'BUY'
                            ? 'bg-[#12382c] text-[#22c28a]'
                            : 'bg-[#3d1520] text-[#f0506e]'
                        }`}
                      >
                        {setup.dir} · {setup.level}
                      </span>
                      <span className="font-medium text-[#fda4af]">
                        {formatCancelledReason(setup.note)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8da0b8]">
                      <span>
                        {formatLocalDateTime(cancelT)} ({formatDuration(Math.max(0, now - cancelT))} ago)
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectWeeklySetup(meta, setup)}
                        className="inline-flex items-center gap-1 rounded border border-[#1b2535] bg-[#0b0f17] px-2 py-1 text-[11px] font-medium text-[#cbd5e1] transition-colors hover:border-[#00E5CC] hover:text-white"
                      >
                        <LineChart className="h-3 w-3" />
                        <span>Inspect</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : strategyTab === 'ifvg' ? (
        <>
          <IfvgSettingsBar
            settings={ifvgSettings}
            onChange={onChangeIfvgSettings}
            syncState={ifvgSyncState}
          />

          {!ifvgSettings.enabled ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                M15 A+ iFVG is currently turned OFF.
              </p>
              <button
                type="button"
                onClick={() => onChangeIfvgSettings({ ...ifvgSettings, enabled: true })}
                className="mt-4 rounded-lg border border-[#f472b6]/55 bg-[#f472b6]/15 px-4 py-2 text-xs font-semibold text-[#fbcfe8] transition-colors hover:bg-[#f472b6]/25"
              >
                Turn M15 A+ iFVG ON
              </button>
            </div>
          ) : displayedIfvgPending.length === 0 ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                {leoOnly && ifvgPending.length > 0
                  ? 'No forming M15 A+ iFVG setups currently have Leo M15 confluence.'
                  : `No forming M15 A+ iFVG${ifvgSettings.sniperOnly ? ' Sniper' : ''} setups right now.`}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {leoOnly && ifvgPending.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLeoOnly(false)}
                    className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#22c28a] hover:text-white"
                  >
                    Show all {ifvgPending.length} forming setups
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToM15Ifvg}
                  className="rounded-lg border border-[#f472b6]/40 bg-[#f472b6]/10 px-3.5 py-2 text-xs font-semibold text-[#fbcfe8] transition-colors hover:bg-[#f472b6]/20"
                >
                  Open M15 A+ iFVG Scanner
                </button>
                {ifvgLiveCount > 0 && (
                  <button
                    type="button"
                    onClick={onSwitchToLiveTrades}
                    className="rounded-lg border border-[#c084fc]/40 bg-[#1a1426] px-3.5 py-2 text-xs font-semibold text-[#e9d5ff] transition-colors hover:bg-[#231b33]"
                  >
                    View {ifvgLiveCount} Live iFVG Trade{ifvgLiveCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedIfvgPending.map(({ meta, setup, state }) => (
                <IfvgSetupCard
                  key={`${meta.code}-${setup.invFvgT}-${setup.invT}`}
                  meta={meta}
                  setup={setup}
                  state={state}
                  now={now}
                  onInspect={onInspectIfvgSetup}
                />
              ))}
            </div>
          )}
        </>
      ) : strategyTab === 'timefactor' ? (
        <>
          <TimeFactorSettingsBar
            settings={timeFactorSettings}
            onChange={onChangeTimeFactorSettings}
            syncState={timeFactorSyncState}
          />

          {!timeFactorSettings.enabled ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                Time Factor is currently turned OFF.
              </p>
              <button
                type="button"
                onClick={() =>
                  onChangeTimeFactorSettings({ ...timeFactorSettings, enabled: true })
                }
                className="mt-4 rounded-lg border border-[#38bdf8]/55 bg-[#38bdf8]/15 px-4 py-2 text-xs font-semibold text-[#bae6fd] transition-colors hover:bg-[#38bdf8]/25"
              >
                Turn Time Factor ON
              </button>
            </div>
          ) : displayedTfPending.length === 0 ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                {leoOnly && tfPending.length > 0
                  ? 'No forming Time Factor setups currently have Leo confluence.'
                  : 'No Time Factor setups waiting for break or 50% pullback right now.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {leoOnly && tfPending.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLeoOnly(false)}
                    className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#22c28a] hover:text-white"
                  >
                    Show all {tfPending.length} forming setups
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToTimeFactor}
                  className="rounded-lg border border-[#38bdf8]/40 bg-[#38bdf8]/10 px-3.5 py-2 text-xs font-semibold text-[#bae6fd] transition-colors hover:bg-[#38bdf8]/20"
                >
                  Open Time Factor Scanner
                </button>
                {tfLiveCount > 0 && (
                  <button
                    type="button"
                    onClick={onSwitchToLiveTrades}
                    className="rounded-lg border border-[#c084fc]/40 bg-[#1a1426] px-3.5 py-2 text-xs font-semibold text-[#e9d5ff] transition-colors hover:bg-[#231b33]"
                  >
                    View {tfLiveCount} Live Time Factor Trade{tfLiveCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedTfPending.map(({ meta, setup, state }) => (
                <TimeFactorSetupCard
                  key={`tf-${meta.code}-${setup.dayT}-${setup.markedH1T}`}
                  meta={meta}
                  setup={setup}
                  state={state}
                  now={now}
                  onInspect={onInspectTimeFactorSetup}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <DailySettingsBar
            settings={dailySettings}
            onChange={onChangeDailySettings}
            syncState={dailySyncState}
          />

          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3 text-xs text-[#8da0b8]">
            <strong className="text-[#f5b942]">H1 PDH/PDL Rules:</strong>{' '}
            {dailySettings.exhaustionOnly ? (
              <>
                <strong className="text-[#cbd5e1]">Exhaustion-Day only</strong> (SELL PDH after
                GREEN D1 · BUY PDL after RED D1).{' '}
              </>
            ) : (
              'All prior D1 directions. '
            )}
            {dailySettings.minPrevD1RangeAtr >= 0.7 && (
              <>
                Skip compressed days (<strong className="text-[#cbd5e1]">D1 ≥ 0.7× ATR</strong>).{' '}
              </>
            )}
            {dailySettings.skipWithHtf && (
              <>
                <strong className="text-[#cbd5e1]">Skip With HTF SMA50</strong> (keep Fade &amp;
                Neutral).{' '}
              </>
            )}
            {(dailySettings.maxFvgAtr > 0 || dailySettings.maxRiskAtr > 0) && (
              <>
                <strong className="text-[#cbd5e1]">
                  {[
                    dailySettings.maxFvgAtr > 0
                      ? `FVG < ${dailySettings.maxFvgAtr.toFixed(1)}× ATR`
                      : null,
                    dailySettings.maxRiskAtr > 0
                      ? `Risk < ${dailySettings.maxRiskAtr.toFixed(1)}× ATR`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </strong>
                .{' '}
              </>
            )}
            Enter on <strong className="text-[#cbd5e1]">furthest M5 FVG touch after CISD</strong>{' '}
            with SL at sweep +{' '}
            <strong className="text-[#cbd5e1]">{dailySettings.bufferAtr.toFixed(1)}× ATR</strong>{' '}
            and targets{' '}
            <strong className="text-[#fde68a]">
              {getDailyPresetTargets(dailySettings.exitPreset).label}
            </strong>{' '}
            (0.5/1.0/1.5w).
          </div>

          {displayedDailyPending.length === 0 ? (
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#e8edf5]">
                {leoOnly && dailyPending.length > 0
                  ? 'No pending H1 PDH/PDL setups currently have Leo M5 confluence.'
                  : 'No pending H1 PDH/PDL setups waiting right now.'}
              </p>
              <p className="mt-2 text-xs text-[#5b6b82]">
                {leoOnly && dailyPending.length > 0
                  ? `${dailyPending.length} standard pending H1 setup${dailyPending.length === 1 ? ' is' : 's are'} hidden while Leo only is enabled.`
                  : `Monitoring ${dailySettings.forexOnly ? 'all 8 Forex pairs' : 'all 18 instruments'} for H1 wick-only PDH/PDL sweeps matching your active settings.`}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {leoOnly && dailyPending.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setLeoOnly(false)}
                    className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-3.5 py-2 text-xs font-semibold text-[#cbd5e1] transition-colors hover:border-[#22c28a] hover:text-white"
                  >
                    Show all {dailyPending.length} pending setups
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToH1Daily}
                  className="rounded-lg border border-[#f5b942]/40 bg-[#f5b942]/10 px-3.5 py-2 text-xs font-semibold text-[#fde68a] transition-colors hover:bg-[#f5b942]/20"
                >
                  Open H1 PDH/PDL Scanner
                </button>
                {dailyLiveCount > 0 && (
                  <button
                    type="button"
                    onClick={onSwitchToLiveTrades}
                    className="rounded-lg border border-[#c084fc]/40 bg-[#1a1426] px-3.5 py-2 text-xs font-semibold text-[#e9d5ff] transition-colors hover:bg-[#231b33]"
                  >
                    View {dailyLiveCount} Live H1 Trade{dailyLiveCount === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {displayedDailyPending.map(({ meta, setup, state }) => (
                <DailySetupCard
                  key={`${meta.code}-${setup.level}-${setup.sweepH1T}`}
                  meta={meta}
                  setup={setup}
                  state={state}
                  now={now}
                  onInspect={onInspectDailySetup}
                />
              ))}
            </div>
          )}

          {dailyCancelled.length > 0 && (
            <section
              className="rounded-xl border border-[#1b2535] bg-[#0f1520]"
              aria-label="Recently cancelled H1 PDH/PDL setups"
            >
              <div className="flex items-center gap-2 px-4 py-3">
                <Ban className="h-4 w-4 text-[#f0506e]" />
                <span className="text-xs font-semibold text-[#e8edf5]">
                  Recently Cancelled H1 PDH/PDL (Last 24h)
                </span>
                <span className="rounded bg-[#1b2535] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#8da0b8]">
                  {dailyCancelled.length}
                </span>
              </div>
              <div className="divide-y divide-[#1b2535] border-t border-[#1b2535]">
                {dailyCancelled.slice(0, 10).map(({ meta, setup, cancelT }) => (
                  <div
                    key={`${meta.code}-${setup.level}-${setup.sweepH1T}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-bold text-[#e8edf5]">{meta.name}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          setup.dir === 'BUY'
                            ? 'bg-[#12382c] text-[#22c28a]'
                            : 'bg-[#3d1520] text-[#f0506e]'
                        }`}
                      >
                        {setup.dir} · {setup.level}
                      </span>
                      <span className="font-medium text-[#fda4af]">
                        {formatCancelledReason(setup.note)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8da0b8]">
                      <span>
                        {formatLocalDateTime(cancelT)} ({formatDuration(Math.max(0, now - cancelT))} ago)
                      </span>
                      <button
                        type="button"
                        onClick={() => onInspectDailySetup(meta, setup)}
                        className="inline-flex items-center gap-1 rounded border border-[#1b2535] bg-[#0b0f17] px-2 py-1 text-[11px] font-medium text-[#cbd5e1] transition-colors hover:border-[#f5b942] hover:text-white"
                      >
                        <LineChart className="h-3 w-3" />
                        <span>Inspect</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

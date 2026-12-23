import React, { useMemo, useState } from 'react';
import {
  SYMS,
  formatPrice,
  formatR,
  formatUtcTime,
  getLiveTradeRrr,
  getStats,
  getTrades,
  getWeekCut,
} from '../engine/crtModel';
import {
  getWeeklyBacktestCut,
  getWeeklyLiveRrr,
  getWeeklyStats,
  getWeeklyTradeLevelStats,
  getWeeklyTrades,
} from '../engine/h4WeeklyModel';
import {
  getDailyBacktestCut,
  getDailyLiveRrr,
  getDailyPresetTargets,
  getDailyStats,
  getDailyTrades,
} from '../engine/h1DailyModel';
import {
  getIfvgBacktestCut,
  getIfvgLegStats,
  getIfvgLiveRrr,
  getIfvgStats,
  getIfvgTrades,
} from '../engine/m15IfvgModel';
import {
  getTimeFactorBacktestCut,
  getTimeFactorLegStats,
  getTimeFactorLiveRrr,
  getTimeFactorStats,
  getTimeFactorTrades,
} from '../engine/timeFactorModel';
import { DailySettingsBar } from './DailySettingsBar';
import { IfvgSettingsBar } from './IfvgSettingsBar';
import { TimeFactorSettingsBar } from './TimeFactorSettingsBar';
import type {
  CrtSetup,
  DailyModelSettings,
  DailySweepSetup,
  IfvgModelSettings,
  IfvgSetup,
  LegStatus,
  ModelFilters,
  SymbolMeta,
  SymbolState,
  TimeFactorModelSettings,
  TimeFactorSetup,
  TradeLeg,
  WeeklySweepSetup,
  WinRateStats,
} from '../types/scanner';

interface TradeLogsViewProps {
  symbols: Record<string, SymbolState>;
  filters: ModelFilters;
  dailySettings: DailyModelSettings;
  onChangeDailySettings?: (next: DailyModelSettings) => void;
  dailySyncState?: 'idle' | 'syncing' | 'synced' | 'error';
  ifvgSettings: IfvgModelSettings;
  onChangeIfvgSettings?: (next: IfvgModelSettings) => void;
  ifvgSyncState?: 'idle' | 'syncing' | 'synced' | 'error';
  timeFactorSettings: TimeFactorModelSettings;
  onChangeTimeFactorSettings?: (next: TimeFactorModelSettings) => void;
  timeFactorSyncState?: 'idle' | 'syncing' | 'synced' | 'error';
  onToggleSkipWithHtf?: () => void;
  onInspectTrade: (meta: SymbolMeta, setup: CrtSetup) => void;
  onInspectWeeklyTrade: (meta: SymbolMeta, setup: WeeklySweepSetup | null) => void;
  onInspectDailyTrade: (meta: SymbolMeta, setup: DailySweepSetup | null) => void;
  onInspectIfvgTrade: (meta: SymbolMeta, setup: IfvgSetup | null) => void;
  onInspectTimeFactorTrade: (meta: SymbolMeta, setup: TimeFactorSetup | null) => void;
}

type LogTab = 'crt' | 'weekly' | 'daily' | 'ifvg' | 'timefactor' | 'overall';
type ResultFilter = 'ALL' | LegStatus;

interface CrtLegRow {
  kind: 'crt';
  meta: SymbolMeta;
  setup: CrtSetup;
  leg: TradeLeg;
  livePx: number | null;
  entryT: number;
}

interface WeeklyLegRow {
  kind: 'weekly';
  meta: SymbolMeta;
  setup: WeeklySweepSetup;
  leg: TradeLeg;
  livePx: number | null;
  entryT: number;
}

interface DailyLegRow {
  kind: 'daily';
  meta: SymbolMeta;
  setup: DailySweepSetup;
  leg: TradeLeg;
  livePx: number | null;
  entryT: number;
}

interface IfvgLegRow {
  kind: 'ifvg';
  meta: SymbolMeta;
  setup: IfvgSetup;
  leg: TradeLeg;
  livePx: number | null;
  entryT: number;
}

interface TimeFactorLegRow {
  kind: 'timefactor';
  meta: SymbolMeta;
  setup: TimeFactorSetup;
  leg: TradeLeg;
  livePx: number | null;
  entryT: number;
}

type AnyLegRow = CrtLegRow | WeeklyLegRow | DailyLegRow | IfvgLegRow | TimeFactorLegRow;

function combineStats(a: WinRateStats, b: WinRateStats): WinRateStats {
  const w = a.w + b.w;
  const l = a.l + b.l;
  const be = a.be + b.be;
  const o = a.o + b.o;
  const totalR = a.totalR + b.totalR;
  const setups = a.setups + b.setups;
  const dec = w + l;
  return {
    w,
    l,
    be,
    o,
    totalR,
    setups,
    wr: dec > 0 ? Math.round((100 * w) / dec) : null,
  };
}

function renderHtfTag(ctx?: 'fade' | 'with' | 'neutral') {
  if (ctx === 'fade') {
    return (
      <span className="inline-block rounded border border-[#22c28a]/35 bg-[#12382c]/45 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#7ef0c4]">
        Fade
      </span>
    );
  }
  if (ctx === 'with') {
    return (
      <span className="inline-block rounded border border-[#f0506e]/40 bg-[#3d1520]/60 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#fda4af]">
        With
      </span>
    );
  }
  if (ctx === 'neutral') {
    return (
      <span className="inline-block rounded border border-[#26344a] bg-[#0b0f17] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#8da0b8]">
        Neutral
      </span>
    );
  }
  return <span className="font-mono text-[10px] text-[#5b6b82]">—</span>;
}

export const TradeLogsView: React.FC<TradeLogsViewProps> = ({
  symbols,
  filters,
  dailySettings,
  onChangeDailySettings,
  dailySyncState = 'idle',
  ifvgSettings,
  onChangeIfvgSettings,
  ifvgSyncState = 'idle',
  timeFactorSettings,
  onChangeTimeFactorSettings,
  timeFactorSyncState = 'idle',
  onToggleSkipWithHtf,
  onInspectTrade,
  onInspectWeeklyTrade,
  onInspectDailyTrade,
  onInspectIfvgTrade,
  onInspectTimeFactorTrade,
}) => {
  const [logTab, setLogTab] = useState<LogTab>('crt');
  const [resultFilter, setResultFilter] = useState<ResultFilter>('ALL');

  const skipWithHtf = filters.skipWithHtf;
  const cut = getWeekCut();
  const weeklyCut = getWeeklyBacktestCut();
  const dailyCut = getDailyBacktestCut();
  const ifvgCut = getIfvgBacktestCut();
  const tfCut = getTimeFactorBacktestCut();

  const dailyWindowLabel = useMemo(() => {
    let oldest = Infinity;
    let newest = 0;
    for (const meta of SYMS) {
      const m5 = symbols[meta.code]?.m5;
      if (!m5 || m5.length === 0) continue;
      if (m5[0].t < oldest) oldest = m5[0].t;
      const lastT = m5[m5.length - 1].t;
      if (lastT > newest) newest = lastT;
    }
    if (!Number.isFinite(oldest) || newest <= oldest) return 'M5 window';
    const days = Math.max(1, Math.round((newest - oldest) / 86400));
    return `${days}d loaded`;
  }, [symbols]);

  const crtSetups = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: CrtSetup; livePx: number | null }> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getTrades(s, cut, filters)) {
        rows.push({ meta, setup, livePx: s.px });
      }
    }
    rows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));
    return rows;
  }, [cut, filters, symbols]);

  const weeklySetups = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: WeeklySweepSetup; livePx: number | null }> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getWeeklyTrades(s, weeklyCut, skipWithHtf)) {
        rows.push({ meta, setup, livePx: s.px });
      }
    }
    rows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));
    return rows;
  }, [skipWithHtf, symbols, weeklyCut]);

  const dailySetups = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: DailySweepSetup; livePx: number | null }> = [];
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getDailyTrades(s, dailyCut, dailySettings.skipWithHtf)) {
        rows.push({ meta, setup, livePx: s.px });
      }
    }
    rows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));
    return rows;
  }, [dailyCut, dailySettings.skipWithHtf, symbols]);

  const ifvgSetups = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: IfvgSetup; livePx: number | null }> = [];
    if (ifvgSettings.enabled) {
      for (const meta of SYMS) {
        const s = symbols[meta.code];
        if (!s) continue;
        for (const setup of getIfvgTrades(s, ifvgCut, ifvgSettings)) {
          rows.push({ meta, setup, livePx: s.px });
        }
      }
    }
    rows.sort((a, b) => (b.setup.et ?? b.setup.invT) - (a.setup.et ?? a.setup.invT));
    return rows;
  }, [ifvgCut, ifvgSettings, symbols]);

  const tfSetups = useMemo(() => {
    const rows: Array<{ meta: SymbolMeta; setup: TimeFactorSetup; livePx: number | null }> = [];
    if (timeFactorSettings.enabled) {
      for (const meta of SYMS) {
        const s = symbols[meta.code];
        if (!s) continue;
        for (const setup of getTimeFactorTrades(s, tfCut, timeFactorSettings)) {
          rows.push({ meta, setup, livePx: s.px });
        }
      }
    }
    rows.sort((a, b) => (b.setup.et ?? b.setup.markedH1T) - (a.setup.et ?? a.setup.markedH1T));
    return rows;
  }, [symbols, tfCut, timeFactorSettings]);

  const withHtfCounts = useMemo(() => {
    const noSkipFilters: ModelFilters = { ...filters, skipWithHtf: false };
    const noSkipIfvg: IfvgModelSettings = { ...ifvgSettings, skipWithHtf: false };
    let crt = 0;
    let weekly = 0;
    let daily = 0;
    let ifvg = 0;
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getTrades(s, cut, noSkipFilters)) {
        if (setup.leo?.htfContext === 'with') crt++;
      }
      for (const setup of getWeeklyTrades(s, weeklyCut, false)) {
        if (setup.leo?.htfContext === 'with') weekly++;
      }
      for (const setup of getDailyTrades(s, dailyCut, false)) {
        if (setup.leo?.htfContext === 'with') daily++;
      }
      if (ifvgSettings.enabled) {
        for (const setup of getIfvgTrades(s, ifvgCut, noSkipIfvg)) {
          if (setup.leo?.htfContext === 'with') ifvg++;
        }
      }
    }
    return { crt, weekly, daily, ifvg, timefactor: 0, overall: crt + weekly + daily + ifvg };
  }, [cut, dailyCut, filters, ifvgCut, ifvgSettings, symbols, weeklyCut]);

  const crtLegs = useMemo<CrtLegRow[]>(() => {
    const rows: CrtLegRow[] = [];
    for (const item of crtSetups) {
      for (const leg of item.setup.legs ?? []) {
        rows.push({
          kind: 'crt',
          meta: item.meta,
          setup: item.setup,
          leg,
          livePx: item.livePx,
          entryT: item.setup.et ?? 0,
        });
      }
    }
    return rows;
  }, [crtSetups]);

  const weeklyLegs = useMemo<WeeklyLegRow[]>(() => {
    const rows: WeeklyLegRow[] = [];
    for (const item of weeklySetups) {
      for (const leg of item.setup.legs ?? []) {
        rows.push({
          kind: 'weekly',
          meta: item.meta,
          setup: item.setup,
          leg,
          livePx: item.livePx,
          entryT: item.setup.et ?? 0,
        });
      }
    }
    return rows;
  }, [weeklySetups]);

  const dailyLegs = useMemo<DailyLegRow[]>(() => {
    const rows: DailyLegRow[] = [];
    for (const item of dailySetups) {
      for (const leg of item.setup.legs ?? []) {
        rows.push({
          kind: 'daily',
          meta: item.meta,
          setup: item.setup,
          leg,
          livePx: item.livePx,
          entryT: item.setup.et ?? 0,
        });
      }
    }
    return rows;
  }, [dailySetups]);

  const ifvgLegs = useMemo<IfvgLegRow[]>(() => {
    const rows: IfvgLegRow[] = [];
    for (const item of ifvgSetups) {
      for (const leg of item.setup.legs ?? []) {
        rows.push({
          kind: 'ifvg',
          meta: item.meta,
          setup: item.setup,
          leg,
          livePx: item.livePx,
          entryT: item.setup.et ?? item.setup.invT,
        });
      }
    }
    return rows;
  }, [ifvgSetups]);

  const tfLegs = useMemo<TimeFactorLegRow[]>(() => {
    const rows: TimeFactorLegRow[] = [];
    for (const item of tfSetups) {
      for (const leg of item.setup.legs ?? []) {
        rows.push({
          kind: 'timefactor',
          meta: item.meta,
          setup: item.setup,
          leg,
          livePx: item.livePx,
          entryT: item.setup.et ?? item.setup.markedH1T,
        });
      }
    }
    return rows;
  }, [tfSetups]);

  const combinedLegs = useMemo<AnyLegRow[]>(() => {
    const all: AnyLegRow[] = [...crtLegs, ...weeklyLegs, ...dailyLegs, ...ifvgLegs, ...tfLegs];
    all.sort((a, b) => b.entryT - a.entryT || a.leg.index - b.leg.index);
    return all;
  }, [crtLegs, dailyLegs, ifvgLegs, tfLegs, weeklyLegs]);

  const crtOverallStats = useMemo(
    () => getStats(crtSetups.map((r) => r.setup)),
    [crtSetups]
  );

  const weeklyOverallStats = useMemo(
    () => getWeeklyStats(weeklySetups.map((r) => r.setup)),
    [weeklySetups]
  );

  const weeklyTradeStats = useMemo(
    () => getWeeklyTradeLevelStats(weeklySetups.map((r) => r.setup)),
    [weeklySetups]
  );

  const dailyPerfStats = useMemo(
    () => getDailyStats(dailySetups.map((r) => r.setup)),
    [dailySetups]
  );

  const dailyLegStats = useMemo<WinRateStats>(() => {
    let w = 0;
    let l = 0;
    let be = 0;
    let o = 0;
    let totalR = 0;
    for (const item of dailySetups) {
      for (const leg of item.setup.legs ?? []) {
        if (leg.status === 'WIN') w++;
        else if (leg.status === 'LOSS') l++;
        else if (leg.status === 'BE') be++;
        else o++;
      }
      totalR += item.setup.realizedR ?? 0;
    }
    const dec = w + l;
    return {
      w,
      l,
      be,
      o,
      totalR,
      setups: dailySetups.length,
      wr: dec > 0 ? Math.round((100 * w) / dec) : null,
    };
  }, [dailySetups]);

  const dailyTradeLevel = useMemo(() => {
    const closed = dailySetups.filter((r) => r.setup.status === 'WIN' || r.setup.status === 'LOSS');
    const anyTp = closed.filter((r) => (r.setup.tp ?? 0) >= 1).length;
    return {
      closedTrades: closed.length,
      tradeWins: dailyPerfStats.wins,
      anyTpTrades: anyTp,
      tradeWr: dailyPerfStats.realWr,
      anyTpPct: closed.length > 0 ? Math.round((100 * anyTp) / closed.length) : null,
    };
  }, [dailyPerfStats.realWr, dailyPerfStats.wins, dailySetups]);

  const ifvgLegStats = useMemo(
    () => getIfvgLegStats(ifvgSetups.map((r) => r.setup)),
    [ifvgSetups]
  );

  const ifvgPerfStats = useMemo(
    () => getIfvgStats(ifvgSetups.map((r) => r.setup)),
    [ifvgSetups]
  );

  const tfLegStats = useMemo(
    () => getTimeFactorLegStats(tfSetups.map((r) => r.setup)),
    [tfSetups]
  );

  const tfPerfStats = useMemo(
    () => getTimeFactorStats(tfSetups.map((r) => r.setup)),
    [tfSetups]
  );

  const combinedStats = useMemo(
    () =>
      combineStats(
        combineStats(
          combineStats(combineStats(crtOverallStats, weeklyOverallStats), dailyLegStats),
          ifvgLegStats
        ),
        tfLegStats
      ),
    [crtOverallStats, dailyLegStats, ifvgLegStats, tfLegStats, weeklyOverallStats]
  );

  const crtTradeLevel = useMemo(() => {
    const closed = crtSetups.filter((r) => r.setup.status === 'WIN' || r.setup.status === 'LOSS');
    const wins = closed.filter((r) => r.setup.status === 'WIN').length;
    const anyTp = closed.filter((r) => (r.setup.tp ?? 0) >= 1).length;
    return {
      closedTrades: closed.length,
      tradeWins: wins,
      anyTpTrades: anyTp,
      tradeWr: closed.length > 0 ? Math.round((100 * wins) / closed.length) : null,
      anyTpPct: closed.length > 0 ? Math.round((100 * anyTp) / closed.length) : null,
    };
  }, [crtSetups]);

  const combinedTradeLevel = useMemo(() => {
    const closed =
      crtTradeLevel.closedTrades +
      weeklyTradeStats.closedTrades +
      dailyTradeLevel.closedTrades +
      ifvgPerfStats.closedTrades +
      tfPerfStats.closedTrades;
    const wins =
      crtTradeLevel.tradeWins +
      weeklyTradeStats.tradeWins +
      dailyTradeLevel.tradeWins +
      ifvgPerfStats.wins +
      tfPerfStats.wins;
    const anyTp =
      crtTradeLevel.anyTpTrades +
      weeklyTradeStats.anyTpTrades +
      dailyTradeLevel.anyTpTrades +
      ifvgPerfStats.wins +
      tfPerfStats.wins;
    return {
      closed,
      wins,
      anyTp,
      tradeWr: closed > 0 ? Math.round((100 * wins) / closed) : null,
      anyTpPct: closed > 0 ? Math.round((100 * anyTp) / closed) : null,
    };
  }, [crtTradeLevel, dailyTradeLevel, ifvgPerfStats, tfPerfStats, weeklyTradeStats]);

  const crtWeeklyStats = useMemo(() => {
    const labels = ['Week -2', 'Week -1', 'This week'] as const;
    return [0, 1, 2].map((i) => {
      const start = cut + i * 7 * 86400;
      const end = cut + (i + 1) * 7 * 86400;
      const subset = crtSetups
        .filter((r) => (r.setup.et ?? 0) >= start && (r.setup.et ?? 0) < end)
        .map((r) => r.setup);
      return {
        label: labels[i],
        stats: getStats(subset),
      };
    });
  }, [crtSetups, cut]);

  const activeLegs =
    logTab === 'crt'
      ? crtLegs
      : logTab === 'weekly'
        ? weeklyLegs
        : logTab === 'daily'
          ? dailyLegs
          : logTab === 'ifvg'
            ? ifvgLegs
            : logTab === 'timefactor'
              ? tfLegs
              : combinedLegs;
  const filteredLegs = useMemo(() => {
    if (resultFilter === 'ALL') return activeLegs;
    return activeLegs.filter((r) => r.leg.status === resultFilter);
  }, [activeLegs, resultFilter]);

  const renderStatCard = (title: string, stats: WinRateStats, subtitle?: string) => {
    const wrColor =
      stats.wr == null
        ? 'text-[#e8edf5]'
        : stats.wr >= 50
          ? 'text-[#22c28a]'
          : 'text-[#f0506e]';

    const rColor =
      stats.totalR > 0
        ? 'text-[#22c28a]'
        : stats.totalR < 0
          ? 'text-[#f0506e]'
          : 'text-[#8da0b8]';

    return (
      <div
        key={title}
        className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5"
      >
        <span className="block text-xs text-[#5b6b82]">{title}</span>
        <div className="mt-1 flex items-baseline justify-between gap-2">
          <b className={`font-mono text-2xl font-bold tabular-nums ${wrColor}`}>
            {stats.wr == null ? '—' : `${stats.wr}%`}
          </b>
          <span className={`font-mono text-xs font-semibold tabular-nums ${rColor}`}>
            {stats.setups > 0 ? `${formatR(stats.totalR, 1)} net` : '—'}
          </span>
        </div>
        <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
          {stats.w}W / {stats.l}L{stats.be ? ` / ${stats.be} BE` : ''}
          {stats.o ? ` / ${stats.o} open` : ''}
          {subtitle ? ` · ${subtitle}` : ''}
        </span>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Strategy Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1b2535] pb-3">
        <div
          className="inline-flex flex-wrap items-center gap-1.5"
          role="tablist"
          aria-label="Trade log strategy tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={logTab === 'crt'}
            onClick={() => setLogTab('crt')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              logTab === 'crt'
                ? 'border-[#3b82f6] bg-[#3b82f6]/15 text-[#93c5fd]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            CRT H1 ({crtSetups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={logTab === 'weekly'}
            onClick={() => setLogTab('weekly')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              logTab === 'weekly'
                ? 'border-[#00E5CC] bg-[#00E5CC]/15 text-[#00E5CC]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            H4 PWH/PWL ({weeklySetups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={logTab === 'daily'}
            onClick={() => setLogTab('daily')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              logTab === 'daily'
                ? 'border-[#f5b942] bg-[#f5b942]/15 text-[#fde68a]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            H1 PDH/PDL ({dailySetups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={logTab === 'ifvg'}
            onClick={() => setLogTab('ifvg')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              logTab === 'ifvg'
                ? 'border-[#f472b6] bg-[#f472b6]/15 text-[#fbcfe8]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            M15 A+ iFVG ({ifvgSetups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={logTab === 'timefactor'}
            onClick={() => setLogTab('timefactor')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              logTab === 'timefactor'
                ? 'border-[#38bdf8] bg-[#38bdf8]/15 text-[#bae6fd]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            Time Factor ({tfSetups.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={logTab === 'overall'}
            onClick={() => setLogTab('overall')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              logTab === 'overall'
                ? 'border-[#22c28a] bg-[#12382c]/60 text-[#22c28a]'
                : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
            }`}
          >
            Overall Win Rate ({crtSetups.length + weeklySetups.length + dailySetups.length + ifvgSetups.length + tfSetups.length})
          </button>
        </div>

        <span className="font-mono text-[11px] tabular-nums text-[#5b6b82]">
          {logTab === 'crt'
            ? '3-week window · SL 2× ATR · BE @ TP2'
            : logTab === 'weekly'
              ? '9-week window · Sweep SL · BE @ TP1 · TP2→TP1'
              : logTab === 'daily'
                ? `${dailyWindowLabel} · ${getDailyPresetTargets(dailySettings.exitPreset).label}`
                : logTab === 'ifvg'
                  ? `M15 history · ${
                      [
                        ifvgSettings.requireIwrzD1 ? 'IWRZ D1' : null,
                        ifvgSettings.maxRiskAtr > 0
                          ? `R≤${ifvgSettings.maxRiskAtr.toFixed(1)}×`
                          : null,
                        ifvgSettings.minDelivSizeAtr > 0
                          ? `Deliv≥${ifvgSettings.minDelivSizeAtr.toFixed(2)}×`
                          : null,
                        ifvgSettings.sniperOnly ? 'Sniper' : 'All A+',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    } · 1/2/3R`
                  : logTab === 'timefactor'
                    ? `M15 history · ${timeFactorSettings.requireIfvgFlip ? 'FVG + iFVG Flip' : 'All breaks'} · 1/2/3R · BE@TP1`
                    : `Combined CRT H1 + H4 PWH/PWL + H1 PDH/PDL${ifvgSettings.enabled ? ' + M15 A+ iFVG' : ''}${timeFactorSettings.enabled ? ' + Time Factor' : ''}`}
        </span>
      </div>

      {logTab === 'daily' && onChangeDailySettings && (
        <DailySettingsBar
          settings={dailySettings}
          onChange={onChangeDailySettings}
          syncState={dailySyncState}
        />
      )}

      {logTab === 'ifvg' && onChangeIfvgSettings && (
        <IfvgSettingsBar
          settings={ifvgSettings}
          onChange={onChangeIfvgSettings}
          syncState={ifvgSyncState}
        />
      )}

      {logTab === 'timefactor' && onChangeTimeFactorSettings && (
        <TimeFactorSettingsBar
          settings={timeFactorSettings}
          onChange={onChangeTimeFactorSettings}
          syncState={timeFactorSyncState}
        />
      )}

      {/* KPI Summary Strip */}
      {logTab === 'crt' && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {renderStatCard(
            `CRT H1 Leg WR (BE @ TP2 · ${crtOverallStats.setups} setups)`,
            crtOverallStats
          )}
          {crtWeeklyStats.map((w) => renderStatCard(w.label, w.stats))}
        </div>
      )}

      {logTab === 'weekly' && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {renderStatCard(
            `H4 PWH/PWL Leg WR (BE @ TP1 · TP2→TP1 · ${weeklyOverallStats.setups} setups)`,
            weeklyOverallStats
          )}
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Trade Win Rate (9w)</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                weeklyTradeStats.tradeWr == null
                  ? 'text-[#e8edf5]'
                  : weeklyTradeStats.tradeWr >= 50
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {weeklyTradeStats.tradeWr == null ? '—' : `${weeklyTradeStats.tradeWr}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {weeklyTradeStats.tradeWins}/{weeklyTradeStats.closedTrades} closed trades
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Hit Any TP</span>
            <b className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#22c28a]">
              {weeklyTradeStats.anyTpPct == null ? '—' : `${weeklyTradeStats.anyTpPct}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {weeklyTradeStats.anyTpTrades}/{weeklyTradeStats.closedTrades} closed trades
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Avg R per Closed Trade</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                weeklyOverallStats.totalR > 0
                  ? 'text-[#22c28a]'
                  : weeklyOverallStats.totalR < 0
                    ? 'text-[#f0506e]'
                    : 'text-[#e8edf5]'
              }`}
            >
              {weeklyTradeStats.closedTrades > 0
                ? formatR(weeklyOverallStats.totalR / weeklyTradeStats.closedTrades, 2)
                : '—'}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              Furthest M15 FVG · Wk Range targets
            </span>
          </div>
        </div>
      )}

      {logTab === 'daily' && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {renderStatCard(
            `H1 PDH/PDL Leg WR (0.5/1/1.5w · ${dailyLegStats.setups} setups)`,
            dailyLegStats,
            dailyPerfStats.open > 0 &&
              Math.abs(dailyLegStats.totalR - dailyPerfStats.totalR) > 0.05
              ? `${formatR(dailyPerfStats.totalR, 1)} closed`
              : undefined
          )}
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">
              Trade Win Rate ({dailyWindowLabel})
            </span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                dailyPerfStats.realWr == null
                  ? 'text-[#e8edf5]'
                  : dailyPerfStats.realWr >= 50
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {dailyPerfStats.realWr == null ? '—' : `${dailyPerfStats.realWr}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {dailyPerfStats.wins}W / {dailyPerfStats.losses}L
              {dailyPerfStats.be > 0 ? ` / ${dailyPerfStats.be} BE` : ''}
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Hit Any TP</span>
            <b className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#22c28a]">
              {dailyTradeLevel.anyTpPct == null ? '—' : `${dailyTradeLevel.anyTpPct}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {dailyTradeLevel.anyTpTrades}/{dailyTradeLevel.closedTrades} closed trades
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Profit Factor</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                dailyPerfStats.profitFactor == null
                  ? 'text-[#e8edf5]'
                  : dailyPerfStats.profitFactor >= 1.5
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {dailyPerfStats.profitFactor == null
                ? '—'
                : dailyPerfStats.profitFactor === Infinity
                  ? '∞'
                  : dailyPerfStats.profitFactor.toFixed(2)}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              Max DD {dailyPerfStats.closedTrades > 0 ? `-${dailyPerfStats.maxDd.toFixed(1)}R` : '—'}
            </span>
          </div>
        </div>
      )}

      {logTab === 'ifvg' && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {renderStatCard(
            `M15 A+ iFVG Leg WR (${ifvgLegStats.setups} setups)`,
            ifvgLegStats
          )}
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Trade Win Rate (1R/trade)</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                ifvgPerfStats.tradeWr == null
                  ? 'text-[#e8edf5]'
                  : ifvgPerfStats.tradeWr >= 55
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {ifvgPerfStats.tradeWr == null ? '—' : `${ifvgPerfStats.tradeWr}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {ifvgPerfStats.wins}W / {ifvgPerfStats.losses}L · {formatR(ifvgPerfStats.totalR, 1)} net
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Sniper Overlap WR</span>
            <b className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#fde68a]">
              {ifvgPerfStats.sniperWr == null ? '—' : `${ifvgPerfStats.sniperWr}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {ifvgPerfStats.sniperTrades} closed Sniper trades
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Profit Factor</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                ifvgPerfStats.profitFactor == null
                  ? 'text-[#e8edf5]'
                  : ifvgPerfStats.profitFactor >= 1.5
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {ifvgPerfStats.profitFactor == null
                ? '—'
                : ifvgPerfStats.profitFactor === Infinity
                  ? '∞'
                  : ifvgPerfStats.profitFactor.toFixed(2)}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              Max DD {ifvgPerfStats.closedTrades > 0 ? `-${ifvgPerfStats.maxDd.toFixed(1)}R` : '—'}
            </span>
          </div>
        </div>
      )}

      {logTab === 'timefactor' && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {renderStatCard(
            `Time Factor Leg WR (BE @ TP1 · ${tfLegStats.setups} setups)`,
            tfLegStats
          )}
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Trade Win Rate (1R/trade)</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                tfPerfStats.tradeWr == null
                  ? 'text-[#e8edf5]'
                  : tfPerfStats.tradeWr >= 55
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {tfPerfStats.tradeWr == null ? '—' : `${tfPerfStats.tradeWr}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {tfPerfStats.wins}W / {tfPerfStats.losses}L · {formatR(tfPerfStats.totalR, 1)} net
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">IWRZ D1 Aligned WR</span>
            <b className="mt-1 block font-mono text-2xl font-bold tabular-nums text-[#bae6fd]">
              {tfPerfStats.iwrzWr == null ? '—' : `${tfPerfStats.iwrzWr}%`}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {tfPerfStats.iwrzTrades} closed IWRZ trades
            </span>
          </div>
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-3.5">
            <span className="block text-xs text-[#5b6b82]">Profit Factor</span>
            <b
              className={`mt-1 block font-mono text-2xl font-bold tabular-nums ${
                tfPerfStats.profitFactor == null
                  ? 'text-[#e8edf5]'
                  : tfPerfStats.profitFactor >= 1.5
                    ? 'text-[#22c28a]'
                    : 'text-[#f0506e]'
              }`}
            >
              {tfPerfStats.profitFactor == null
                ? '—'
                : tfPerfStats.profitFactor === Infinity
                  ? '∞'
                  : tfPerfStats.profitFactor.toFixed(2)}
            </b>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              Max DD {tfPerfStats.closedTrades > 0 ? `-${tfPerfStats.maxDd.toFixed(1)}R` : '—'}
            </span>
          </div>
        </div>
      )}

      {logTab === 'overall' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {renderStatCard(
            `Combined Leg WR (${combinedStats.setups} entries)`,
            combinedStats
          )}
          <div className="rounded-xl border border-[#22c28a]/35 bg-[#12382c]/25 px-4 py-3.5">
            <span className="block text-xs text-[#8da0b8]">Combined Trade Win Rate</span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <b className="font-mono text-2xl font-bold tabular-nums text-[#22c28a]">
                {combinedTradeLevel.tradeWr == null ? '—' : `${combinedTradeLevel.tradeWr}%`}
              </b>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#cbd5e1]">
                {combinedTradeLevel.anyTpPct == null ? '—' : `${combinedTradeLevel.anyTpPct}% any TP`}
              </span>
            </div>
            <span className="mt-1 block font-mono text-[11px] tabular-nums text-[#8da0b8]">
              {combinedTradeLevel.wins}/{combinedTradeLevel.closed} closed trades winning
            </span>
          </div>
          {renderStatCard(
            `CRT H1 (3w · ${crtOverallStats.setups} entries)`,
            crtOverallStats,
            crtTradeLevel.tradeWr != null ? `${crtTradeLevel.tradeWr}% trade WR` : undefined
          )}
          {renderStatCard(
            `H4 PWH/PWL (9w · ${weeklyOverallStats.setups} entries)`,
            weeklyOverallStats,
            weeklyTradeStats.tradeWr != null ? `${weeklyTradeStats.tradeWr}% trade WR` : undefined
          )}
          {renderStatCard(
            `H1 PDH/PDL (${dailyWindowLabel} · ${dailyLegStats.setups} entries)`,
            dailyLegStats,
            dailyTradeLevel.tradeWr != null ? `${dailyTradeLevel.tradeWr}% trade WR` : undefined
          )}
          {renderStatCard(
            `M15 A+ iFVG (${ifvgLegStats.setups} entries)`,
            ifvgLegStats,
            ifvgPerfStats.tradeWr != null ? `${ifvgPerfStats.tradeWr}% trade WR` : undefined
          )}
          {renderStatCard(
            `Time Factor (${tfLegStats.setups} entries)`,
            tfLegStats,
            tfPerfStats.tradeWr != null ? `${tfPerfStats.tradeWr}% trade WR` : undefined
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#1b2535] bg-[#0f1520] p-1">
          {(
            [
              { key: 'ALL', label: 'All Legs' },
              { key: 'WIN', label: 'Wins' },
              { key: 'LOSS', label: 'Losses' },
              { key: 'BE', label: 'BE (0R)' },
              { key: 'OPEN', label: 'Open' },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setResultFilter(item.key)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                resultFilter === item.key
                  ? 'bg-[#3b82f6] text-white'
                  : 'text-[#8da0b8] hover:text-[#e8edf5]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {logTab === 'timefactor' ? (
            <span className="font-mono text-[11px] text-[#bae6fd]">
              HTF SMA50 required (H4 &amp; D1 with trend)
            </span>
          ) : (() => {
            const activeWithHtf = withHtfCounts[logTab];
            const isIfvgTab = logTab === 'ifvg';
            const isSkipping =
              logTab === 'daily'
                ? dailySettings.skipWithHtf
                : isIfvgTab
                  ? ifvgSettings.skipWithHtf
                  : skipWithHtf;
            const toggleHandler = isIfvgTab
              ? onChangeIfvgSettings
                ? () => onChangeIfvgSettings({ ...ifvgSettings, skipWithHtf: !ifvgSettings.skipWithHtf })
                : undefined
              : onToggleSkipWithHtf;
            const tooltip = isIfvgTab
              ? 'Toggle independent Skip With HTF SMA50 filter for M15 A+ iFVG'
              : logTab === 'overall'
                ? 'Toggle Skip With HTF SMA50 for CRT H1, H4 PWH/PWL, and H1 PDH/PDL (M15 A+ iFVG has its own toggle)'
                : 'Toggle Skip With HTF SMA50 across CRT H1, H4 PWH/PWL, and H1 PDH/PDL';
            return toggleHandler ? (
              <button
                type="button"
                onClick={toggleHandler}
                aria-pressed={isSkipping}
                className={`whitespace-nowrap rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                  isSkipping
                    ? 'border-[#22c28a]/50 bg-[#12382c]/50 text-[#7ef0c4] hover:border-[#22c28a]'
                    : 'border-[#f0506e]/40 bg-[#3d1520]/45 text-[#fda4af] hover:border-[#f0506e]'
                }`}
                title={tooltip}
              >
                {isSkipping
                  ? `Skip With HTF: ON (${activeWithHtf} hidden)`
                  : `Skip With HTF: OFF (${activeWithHtf} shown)`}
              </button>
            ) : (
              <span className="font-mono text-[11px] text-[#8da0b8]">
                {isSkipping
                  ? `${activeWithHtf} With HTF hidden`
                  : `${activeWithHtf} With HTF shown`}
              </span>
            );
          })()}

          <span className="font-mono text-xs tabular-nums text-[#5b6b82]">
            Showing {filteredLegs.length} of {activeLegs.length} trade legs
          </span>
        </div>
      </div>

      {/* 3-Leg Trade Table */}
      {filteredLegs.length === 0 ? (
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
          {activeLegs.length === 0
            ? 'No trades recorded yet (history may still be loading).'
            : 'No trade legs match the selected result filter.'}
        </div>
      ) : (
        <>
          {/* Mobile vertical card list (no horizontal scrolling) */}
          <div className="space-y-2 md:hidden">
            {filteredLegs.map((row) => {
              const { meta, leg, livePx } = row;
              const isOpen = leg.status === 'OPEN';
              const isCrt = row.kind === 'crt';
              const isDaily = row.kind === 'daily';
              const isIfvg = row.kind === 'ifvg';
              const isTimeFactor = row.kind === 'timefactor';
              const dir = row.setup.dir;
              const entryPrice = isCrt ? row.setup.lv.entry : row.setup.entry;
              const isTp1Trail =
                !isCrt && !isTimeFactor && (row.setup.tp ?? 0) >= 2 && leg.index === 3;
              const isBeSl = isCrt
                ? Boolean(row.setup.beMoved && leg.index === 3)
                : isTimeFactor
                  ? Boolean(row.setup.beMoved && leg.index >= 2)
                  : Boolean(
                      row.setup.beMoved &&
                        !isTp1Trail &&
                        ((isDaily && (row.setup.tp ?? 0) === 0) || leg.index >= 2)
                    );
              const slTag = isTp1Trail ? 'TP1' : isBeSl ? 'BE' : '';
              const liveR = isOpen
                ? row.kind === 'crt'
                  ? getLiveTradeRrr(row.setup, livePx)?.liveR ?? null
                  : row.kind === 'weekly'
                    ? getWeeklyLiveRrr(row.setup, livePx)?.liveR ?? null
                    : row.kind === 'ifvg'
                      ? getIfvgLiveRrr(row.setup, livePx)?.liveR ?? null
                      : row.kind === 'timefactor'
                        ? getTimeFactorLiveRrr(row.setup, livePx)?.liveR ?? null
                        : getDailyLiveRrr(row.setup, livePx)?.liveR ?? null
                : null;
              const weight = leg.weight ?? 1;

              const resultClass =
                leg.status === 'WIN'
                  ? 'text-[#22c28a]'
                  : leg.status === 'LOSS'
                    ? 'text-[#f0506e]'
                    : leg.status === 'BE'
                      ? 'text-[#f5b942]'
                      : 'text-[#c084fc]';

              const rrrDisplay =
                isOpen && liveR != null
                  ? {
                      primary: `${formatR(liveR)} live`,
                      cls: liveR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]',
                    }
                  : leg.status === 'WIN'
                    ? {
                        primary: `+${(leg.rResult ?? leg.targetR * weight).toFixed(2)}R`,
                        cls: 'text-[#22c28a]',
                      }
                    : leg.status === 'LOSS'
                      ? { primary: `-${weight.toFixed(2)}R`, cls: 'text-[#f0506e]' }
                      : leg.status === 'BE'
                        ? { primary: '0.00R', cls: 'text-[#f5b942]' }
                        : { primary: '—', cls: 'text-[#5b6b82]' };

              const rowKey =
                row.kind === 'crt'
                  ? `m-crt-${meta.code}-${row.setup.f}-${row.setup.t2}-${row.setup.et}-L${leg.index}`
                  : row.kind === 'weekly'
                    ? `m-wk-${meta.code}-${row.setup.level}-${row.setup.sweepH4T}-${row.setup.et}-L${leg.index}`
                    : row.kind === 'ifvg'
                      ? `m-ifvg-${meta.code}-${row.setup.invT}-${row.setup.et}-L${leg.index}`
                      : row.kind === 'timefactor'
                        ? `m-tf-${meta.code}-${row.setup.dayT}-${row.setup.markedH1T}-L${leg.index}`
                        : `m-dl-${meta.code}-${row.setup.level}-${row.setup.sweepH1T}-${row.setup.et}-L${leg.index}`;

              return (
                <button
                  key={rowKey}
                  type="button"
                  onClick={() => {
                    if (row.kind === 'crt') onInspectTrade(meta, row.setup);
                    else if (row.kind === 'weekly') onInspectWeeklyTrade(meta, row.setup);
                    else if (row.kind === 'ifvg') onInspectIfvgTrade(meta, row.setup);
                    else if (row.kind === 'timefactor') onInspectTimeFactorTrade(meta, row.setup);
                    else onInspectDailyTrade(meta, row.setup);
                  }}
                  className="w-full min-w-0 rounded-xl border border-[#1b2535] bg-[#0f1520] p-3 text-left text-xs transition-colors hover:border-[#2c3c55]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[#e8edf5]">{meta.name}</span>
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          dir === 'BUY'
                            ? 'bg-[#12382c] text-[#22c28a]'
                            : 'bg-[#3d1520] text-[#f0506e]'
                        }`}
                      >
                        {dir}
                        {isIfvg
                          ? ` · ${row.setup.sniper ? 'SNIPER' : 'A+'}`
                          : isTimeFactor
                            ? ` · ${String(row.setup.markedHour).padStart(2, '0')}h`
                            : !isCrt
                              ? ` · ${row.setup.level}`
                              : ''}
                      </span>
                      <span className="font-mono text-[10px] text-[#8da0b8]">
                        TP{leg.index} (+{leg.targetR.toFixed(1)}R{isDaily ? ` · ${weight}w` : ''})
                      </span>
                      {renderHtfTag(row.setup.leo?.htfContext)}
                    </div>
                    <div className="flex items-center gap-2 font-mono font-semibold tabular-nums">
                      <span className={resultClass}>{leg.status}</span>
                      <span className={rrrDisplay.cls}>{rrrDisplay.primary}</span>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-[#8da0b8]">
                    <span>Entry: <strong className="text-[#e8edf5]">{formatPrice(entryPrice)}</strong></span>
                    <span>
                      SL:{' '}
                      <strong className={slTag ? 'text-[#f5b942]' : 'text-[#f0506e]'}>
                        {formatPrice(leg.slPrice)}{slTag ? ` ${slTag}` : ''}
                      </strong>
                    </span>
                    <span>Target: <strong className="text-[#22c28a]">{formatPrice(leg.targetPrice)}</strong></span>
                    <span>
                      {isOpen ? 'Live' : 'Exit'}:{' '}
                      <strong className="text-[#cbd5e1]">
                        {isOpen ? formatPrice(livePx) : leg.exitPrice != null ? formatPrice(leg.exitPrice) : '—'}
                      </strong>
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[#5b6b82]">
                    <span>{row.entryT ? `${formatUtcTime(row.entryT)} UTC` : '—'}</span>
                    <span>
                      {row.kind === 'crt'
                        ? 'CRT H1'
                        : row.kind === 'weekly'
                          ? 'H4 WK'
                          : row.kind === 'ifvg'
                            ? 'M15 A+'
                            : row.kind === 'timefactor'
                              ? 'TF'
                              : 'H1 DL'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[#1b2535] bg-[#0f1520] md:block">
            <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#1b2535] text-[#5b6b82]">
                <th className="whitespace-nowrap px-3.5 py-3 font-medium">Entry (UTC)</th>
                {logTab === 'overall' && (
                  <th className="whitespace-nowrap px-3.5 py-3 font-medium">Strategy</th>
                )}
                <th className="whitespace-nowrap px-3.5 py-3 font-medium">Asset</th>
                <th className="whitespace-nowrap px-3.5 py-3 font-medium">Side</th>
                <th className="whitespace-nowrap px-3.5 py-3 font-medium">HTF</th>
                <th className="whitespace-nowrap px-3.5 py-3 font-medium">Leg</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-medium">Entry</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-medium">SL</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-medium">Target</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-medium">Exit / Live</th>
                <th className="whitespace-nowrap px-3.5 py-3 font-medium">Result</th>
                <th className="whitespace-nowrap px-3.5 py-3 text-right font-medium">RRR Hit</th>
              </tr>
            </thead>
            <tbody>
              {filteredLegs.map((row) => {
                const { meta, leg, livePx } = row;
                const isOpen = leg.status === 'OPEN';
                const isCrt = row.kind === 'crt';
                const isDaily = row.kind === 'daily';
                const isIfvg = row.kind === 'ifvg';
                const isTimeFactor = row.kind === 'timefactor';
                const dir = row.setup.dir;
                const entryPrice = isCrt ? row.setup.lv.entry : row.setup.entry;
                const isTp1Trail =
                  !isCrt && !isTimeFactor && (row.setup.tp ?? 0) >= 2 && leg.index === 3;
                const isBeSl = isCrt
                  ? Boolean(row.setup.beMoved && leg.index === 3)
                  : isTimeFactor
                    ? Boolean(row.setup.beMoved && leg.index >= 2)
                    : Boolean(
                        row.setup.beMoved &&
                          !isTp1Trail &&
                          ((isDaily && (row.setup.tp ?? 0) === 0) || leg.index >= 2)
                      );
                const slTag = isTp1Trail ? 'TP1' : isBeSl ? 'BE' : '';
                const liveR = isOpen
                  ? row.kind === 'crt'
                    ? getLiveTradeRrr(row.setup, livePx)?.liveR ?? null
                    : row.kind === 'weekly'
                      ? getWeeklyLiveRrr(row.setup, livePx)?.liveR ?? null
                      : row.kind === 'ifvg'
                        ? getIfvgLiveRrr(row.setup, livePx)?.liveR ?? null
                        : row.kind === 'timefactor'
                          ? getTimeFactorLiveRrr(row.setup, livePx)?.liveR ?? null
                          : getDailyLiveRrr(row.setup, livePx)?.liveR ?? null
                  : null;
                const weight = leg.weight ?? 1;

                const resultClass =
                  leg.status === 'WIN'
                    ? 'text-[#22c28a]'
                    : leg.status === 'LOSS'
                      ? 'text-[#f0506e]'
                      : leg.status === 'BE'
                        ? 'text-[#f5b942]'
                        : 'text-[#c084fc]';

                const rrrDisplay =
                  isOpen && liveR != null
                    ? {
                        primary: `${formatR(liveR)} live`,
                        cls: liveR >= 0 ? 'text-[#22c28a]' : 'text-[#f0506e]',
                      }
                    : leg.status === 'WIN'
                      ? {
                          primary: `+${(leg.rResult ?? leg.targetR * weight).toFixed(2)}R`,
                          cls: 'text-[#22c28a]',
                        }
                      : leg.status === 'LOSS'
                        ? { primary: `-${weight.toFixed(2)}R`, cls: 'text-[#f0506e]' }
                        : leg.status === 'BE'
                          ? { primary: '0.00R', cls: 'text-[#f5b942]' }
                          : { primary: '—', cls: 'text-[#5b6b82]' };

                const rowKey =
                  row.kind === 'crt'
                    ? `crt-${meta.code}-${row.setup.f}-${row.setup.t2}-${row.setup.et}-L${leg.index}`
                    : row.kind === 'weekly'
                      ? `wk-${meta.code}-${row.setup.level}-${row.setup.sweepH4T}-${row.setup.et}-L${leg.index}`
                      : row.kind === 'ifvg'
                        ? `ifvg-${meta.code}-${row.setup.invT}-${row.setup.et}-L${leg.index}`
                        : row.kind === 'timefactor'
                          ? `tf-${meta.code}-${row.setup.dayT}-${row.setup.markedH1T}-L${leg.index}`
                          : `dl-${meta.code}-${row.setup.level}-${row.setup.sweepH1T}-${row.setup.et}-L${leg.index}`;

                return (
                  <tr
                    key={rowKey}
                    onClick={() => {
                      if (row.kind === 'crt') onInspectTrade(meta, row.setup);
                      else if (row.kind === 'weekly') onInspectWeeklyTrade(meta, row.setup);
                      else if (row.kind === 'ifvg') onInspectIfvgTrade(meta, row.setup);
                      else if (row.kind === 'timefactor') onInspectTimeFactorTrade(meta, row.setup);
                      else onInspectDailyTrade(meta, row.setup);
                    }}
                    className={`cursor-pointer border-b border-[#1b2535]/70 last:border-b-0 transition-colors hover:bg-[#141c2b] ${
                      leg.index === 1 ? 'border-t border-t-[#26344a]' : ''
                    }`}
                  >
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono tabular-nums text-[#cbd5e1]">
                      {row.entryT ? formatUtcTime(row.entryT) : '—'}
                    </td>
                    {logTab === 'overall' && (
                      <td className="whitespace-nowrap px-3.5 py-2.5">
                        <span
                          className={`inline-block rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            row.kind === 'crt'
                              ? 'border-[#3b82f6]/40 bg-[#10203a] text-[#93c5fd]'
                              : row.kind === 'weekly'
                                ? 'border-[#00E5CC]/40 bg-[#00E5CC]/10 text-[#00E5CC]'
                                : row.kind === 'ifvg'
                                  ? 'border-[#f472b6]/40 bg-[#f472b6]/10 text-[#fbcfe8]'
                                  : row.kind === 'timefactor'
                                    ? 'border-[#38bdf8]/40 bg-[#0d2233] text-[#bae6fd]'
                                    : 'border-[#f5b942]/40 bg-[#f5b942]/10 text-[#fde68a]'
                          }`}
                        >
                          {row.kind === 'crt'
                            ? 'CRT H1'
                            : row.kind === 'weekly'
                              ? 'H4 WK'
                              : row.kind === 'ifvg'
                                ? 'M15 A+'
                                : row.kind === 'timefactor'
                                  ? 'TF'
                                  : 'H1 DL'}
                        </span>
                      </td>
                    )}
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-semibold text-[#e8edf5]">
                      {meta.name}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-bold ${
                          dir === 'BUY'
                            ? 'bg-[#12382c] text-[#22c28a]'
                            : 'bg-[#3d1520] text-[#f0506e]'
                        }`}
                      >
                        {dir}
                        {isIfvg
                          ? ` · ${row.setup.sniper ? 'SNIPER' : 'A+'}`
                          : isTimeFactor
                            ? ` · ${String(row.setup.markedHour).padStart(2, '0')}h`
                            : !isCrt
                              ? ` · ${row.setup.level}`
                              : ''}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      {renderHtfTag(row.setup.leo?.htfContext)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-mono text-[#cbd5e1]">
                      TP{leg.index} (+{leg.targetR.toFixed(1)}R{isDaily ? ` · ${weight}w` : ''})
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums text-[#e8edf5]">
                      {formatPrice(entryPrice)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums">
                      <span className={slTag ? 'text-[#f5b942]' : 'text-[#f0506e]'}>
                        {formatPrice(leg.slPrice)}
                      </span>
                      {slTag && (
                        <span className="ml-1 text-[10px] font-semibold text-[#f5b942]">
                          {slTag}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums text-[#22c28a]">
                      {formatPrice(leg.targetPrice)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-mono tabular-nums text-[#8da0b8]">
                      {isOpen
                        ? formatPrice(livePx)
                        : leg.exitPrice != null
                          ? formatPrice(leg.exitPrice)
                          : '—'}
                    </td>
                    <td className={`whitespace-nowrap px-3.5 py-2.5 font-semibold ${resultClass}`}>
                      {leg.status}
                    </td>
                    <td className={`whitespace-nowrap px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums ${rrrDisplay.cls}`}>
                      {rrrDisplay.primary}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
};

/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { Bell, RefreshCw } from 'lucide-react';
import { AlertsModal, type ServerAlertsStatus } from './components/AlertsModal';
import { CurrentSetupsView } from './components/CurrentSetupsView';
import { DailyDetailModal } from './components/DailyDetailModal';
import { H1CrtView } from './components/H1CrtView';
import { H1DailyView } from './components/H1DailyView';
import { H4WeeklyView } from './components/H4WeeklyView';
import { IfvgDetailModal } from './components/IfvgDetailModal';
import { LiveTradesView } from './components/LiveTradesView';
import { M15IfvgView } from './components/M15IfvgView';
import { ObtView } from './components/ObtView';
import { QualityFiltersBar } from './components/QualityFiltersBar';
import { ScannerView } from './components/ScannerView';
import { SymbolDetailModal } from './components/SymbolDetailModal';
import { TimeFactorDetailModal } from './components/TimeFactorDetailModal';
import { TimeFactorView } from './components/TimeFactorView';
import { TradeLogsView } from './components/TradeLogsView';
import { WeeklyDetailModal } from './components/WeeklyDetailModal';
import {
  DEFAULT_MODEL_FILTERS,
  SYMS,
  getActiveSetups,
  getTrades,
  getWeekCut,
} from './engine/crtModel';
import { getWeeklyActiveSetups, getWeeklyBacktestCut, getWeeklyTrades } from './engine/h4WeeklyModel';
import {
  getDailyActiveSetups,
  getDailyBacktestCut,
  getDailyTrades,
  loadSavedDailySettings,
  saveDailySettings,
} from './engine/h1DailyModel';
import {
  getIfvgActiveSetups,
  getIfvgBacktestCut,
  getIfvgTrades,
  loadSavedIfvgSettings,
  saveIfvgSettings,
} from './engine/m15IfvgModel';
import {
  getTimeFactorActiveSetups,
  getTimeFactorBacktestCut,
  getTimeFactorTrades,
  loadSavedTimeFactorSettings,
  saveTimeFactorSettings,
} from './engine/timeFactorModel';
import { useDerivScanner } from './hooks/useDerivScanner';
import type {
  CrtSetup,
  DailyModelSettings,
  DailySweepSetup,
  IfvgModelSettings,
  IfvgSetup,
  ModelFilters,
  ScannerPage,
  SymbolMeta,
  TimeFactorModelSettings,
  TimeFactorSetup,
  WeeklySweepSetup,
} from './types/scanner';

const FILTERS_STORAGE_KEY = 'crt-h1-model-filters-v4';

function loadSavedFilters(): ModelFilters {
  try {
    const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);
    if (!raw) return DEFAULT_MODEL_FILTERS;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_MODEL_FILTERS;
    }
    const obj = parsed as Partial<ModelFilters>;
    return {
      requireOverlap:
        typeof obj.requireOverlap === 'boolean'
          ? obj.requireOverlap
          : DEFAULT_MODEL_FILTERS.requireOverlap,
      requireMultiPoi:
        typeof obj.requireMultiPoi === 'boolean'
          ? obj.requireMultiPoi
          : DEFAULT_MODEL_FILTERS.requireMultiPoi,
      requireC1Expansion:
        typeof obj.requireC1Expansion === 'boolean'
          ? obj.requireC1Expansion
          : DEFAULT_MODEL_FILTERS.requireC1Expansion,
      skipWithHtf:
        typeof obj.skipWithHtf === 'boolean'
          ? obj.skipWithHtf
          : DEFAULT_MODEL_FILTERS.skipWithHtf,
    };
  } catch {
    return DEFAULT_MODEL_FILTERS;
  }
}

export default function App() {
  const [dailySettings, setDailySettings] = useState<DailyModelSettings>(loadSavedDailySettings);
  const [dailySyncState, setDailySyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>(
    'idle'
  );
  const [ifvgSettings, setIfvgSettings] = useState<IfvgModelSettings>(loadSavedIfvgSettings);
  const [ifvgSyncState, setIfvgSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>(
    'idle'
  );
  const [timeFactorSettings, setTimeFactorSettings] = useState<TimeFactorModelSettings>(
    loadSavedTimeFactorSettings
  );
  const [timeFactorSyncState, setTimeFactorSyncState] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >('idle');
  const { symbols, status, reconnect } = useDerivScanner(dailySettings);
  const [page, setPage] = useState<ScannerPage>('scan');
  const [filters, setFilters] = useState<ModelFilters>(() => {
    const saved = loadSavedFilters();
    return { ...saved, skipWithHtf: loadSavedDailySettings().skipWithHtf };
  });
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolMeta | null>(null);
  const [selectedSetup, setSelectedSetup] = useState<CrtSetup | null>(null);
  const [selectedWeekly, setSelectedWeekly] = useState<{
    meta: SymbolMeta;
    setup: WeeklySweepSetup | null;
  } | null>(null);
  const [selectedDaily, setSelectedDaily] = useState<{
    meta: SymbolMeta;
    setup: DailySweepSetup | null;
  } | null>(null);
  const [selectedIfvg, setSelectedIfvg] = useState<{
    meta: SymbolMeta;
    setup: IfvgSetup | null;
  } | null>(null);
  const [selectedTimeFactor, setSelectedTimeFactor] = useState<{
    meta: SymbolMeta;
    setup: TimeFactorSetup | null;
  } | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now() / 1000);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alertsStatus, setAlertsStatus] = useState<ServerAlertsStatus | null>(null);

  useEffect(() => {
    saveDailySettings(dailySettings);
    let active = true;
    setDailySyncState('syncing');
    fetch('/api/alerts/daily-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dailySettings),
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setDailySyncState('error');
          return;
        }
        const json = (await res.json()) as { status?: ServerAlertsStatus };
        if (json.status && active) setAlertsStatus(json.status);
        setDailySyncState('synced');
      })
      .catch(() => {
        if (active) setDailySyncState('error');
      });
    return () => {
      active = false;
    };
  }, [dailySettings]);

  useEffect(() => {
    saveIfvgSettings(ifvgSettings);
    let active = true;
    setIfvgSyncState('syncing');
    fetch('/api/alerts/ifvg-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ifvgSettings),
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setIfvgSyncState('error');
          return;
        }
        const json = (await res.json()) as { status?: ServerAlertsStatus };
        if (json.status && active) setAlertsStatus(json.status);
        setIfvgSyncState('synced');
      })
      .catch(() => {
        if (active) setIfvgSyncState('error');
      });
    return () => {
      active = false;
    };
  }, [ifvgSettings]);

  useEffect(() => {
    saveTimeFactorSettings(timeFactorSettings);
    let active = true;
    setTimeFactorSyncState('syncing');
    fetch('/api/alerts/timefactor-settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(timeFactorSettings),
    })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          setTimeFactorSyncState('error');
          return;
        }
        const json = (await res.json()) as { status?: ServerAlertsStatus };
        if (json.status && active) setAlertsStatus(json.status);
        setTimeFactorSyncState('synced');
      })
      .catch(() => {
        if (active) setTimeFactorSyncState('error');
      });
    return () => {
      active = false;
    };
  }, [timeFactorSettings]);

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now() / 1000), 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    const fetchStatus = async () => {
      try {
        const res = await fetch('/api/alerts/status', { cache: 'no-store' });
        if (!res.ok) return;
        const json = (await res.json()) as ServerAlertsStatus;
        if (active) setAlertsStatus(json);
      } catch {
        // ignore transient poll errors
      }
    };
    void fetchStatus();
    const id = window.setInterval(() => void fetchStatus(), 30000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters));
    } catch {
      // ignore storage errors
    }
  }, [filters]);

  const handleChangeFilters = (next: ModelFilters) => {
    setFilters(next);
    if (next.skipWithHtf !== dailySettings.skipWithHtf) {
      setDailySettings((prev) =>
        prev.skipWithHtf === next.skipWithHtf
          ? prev
          : { ...prev, skipWithHtf: next.skipWithHtf }
      );
    }
  };

  const handleChangeDailySettings = (next: DailyModelSettings) => {
    setDailySettings(next);
    if (next.skipWithHtf !== filters.skipWithHtf) {
      setFilters((prev) =>
        prev.skipWithHtf === next.skipWithHtf
          ? prev
          : { ...prev, skipWithHtf: next.skipWithHtf }
      );
    }
  };

  const handleChangeIfvgSettings = (next: IfvgModelSettings) => {
    setIfvgSettings(next);
  };

  const handleToggleSkipWithHtf = () => {
    const nextVal = !filters.skipWithHtf;
    setFilters((prev) => ({ ...prev, skipWithHtf: nextVal }));
    setDailySettings((prev) => ({ ...prev, skipWithHtf: nextVal }));
  };

  const {
    pendingSetupCount,
    liveTradeCount,
    crtH1BadgeCount,
    weeklyBadgeCount,
    dailyBadgeCount,
    ifvgBadgeCount,
    tfBadgeCount,
  } = useMemo(() => {
    const now = clockNow;
    let pending = 0;
    let live = 0;
    let weeklyPending = 0;
    let weeklyLive = 0;
    let dailyPending = 0;
    let dailyLive = 0;
    let ifvgPending = 0;
    let ifvgLive = 0;
    let tfPending = 0;
    let tfLive = 0;
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getActiveSetups(s, now, filters)) {
        if (setup.status === 'ENTERED') live++;
        else pending++;
      }
      for (const ws of getWeeklyActiveSetups(s, now, filters.skipWithHtf)) {
        if (ws.status === 'ENTERED') weeklyLive++;
        else weeklyPending++;
      }
      for (const ds of getDailyActiveSetups(s, now, dailySettings.skipWithHtf)) {
        if (ds.status === 'ENTERED') dailyLive++;
        else dailyPending++;
      }
      if (ifvgSettings.enabled) {
        for (const is of getIfvgActiveSetups(s, now, ifvgSettings)) {
          if (is.status === 'ENTERED') ifvgLive++;
          else ifvgPending++;
        }
      }
      if (timeFactorSettings.enabled) {
        for (const tf of getTimeFactorActiveSetups(s, now, timeFactorSettings, true)) {
          if (tf.status === 'ENTERED') tfLive++;
          else tfPending++;
        }
      }
    }
    return {
      pendingSetupCount: pending + weeklyPending + dailyPending + ifvgPending + tfPending,
      liveTradeCount: live + weeklyLive + dailyLive + ifvgLive + tfLive,
      crtH1BadgeCount: pending + live,
      weeklyBadgeCount: weeklyPending + weeklyLive,
      dailyBadgeCount: dailyPending + dailyLive,
      ifvgBadgeCount: ifvgPending + ifvgLive,
      tfBadgeCount: tfPending + tfLive,
    };
  }, [clockNow, dailySettings.skipWithHtf, filters, ifvgSettings, symbols, timeFactorSettings]);

  const tradeCount = useMemo(() => {
    const cut = getWeekCut();
    const wCut = getWeeklyBacktestCut();
    const dCut = getDailyBacktestCut();
    const iCut = getIfvgBacktestCut();
    const tCut = getTimeFactorBacktestCut();
    let count = 0;
    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getTrades(s, cut, filters)) {
        count += setup.legs?.length ?? 3;
      }
      for (const ws of getWeeklyTrades(s, wCut, filters.skipWithHtf)) {
        count += ws.legs?.length ?? 3;
      }
      for (const ds of getDailyTrades(s, dCut, dailySettings.skipWithHtf)) {
        count += ds.legs?.length ?? 3;
      }
      if (ifvgSettings.enabled) {
        for (const is of getIfvgTrades(s, iCut, ifvgSettings)) {
          count += is.legs?.length ?? 3;
        }
      }
      if (timeFactorSettings.enabled) {
        for (const tf of getTimeFactorTrades(s, tCut, timeFactorSettings)) {
          count += tf.legs?.length ?? 3;
        }
      }
    }
    return count;
  }, [dailySettings.skipWithHtf, filters, ifvgSettings, symbols, timeFactorSettings]);

  useEffect(() => {
    if (
      !selectedSymbol &&
      !selectedWeekly &&
      !selectedDaily &&
      !selectedIfvg &&
      !selectedTimeFactor &&
      !alertsOpen
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedSymbol(null);
        setSelectedSetup(null);
        setSelectedWeekly(null);
        setSelectedDaily(null);
        setSelectedIfvg(null);
        setSelectedTimeFactor(null);
        setAlertsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedSymbol, selectedWeekly, selectedDaily, selectedIfvg, selectedTimeFactor, alertsOpen]);

  const handleSelectSymbol = (meta: SymbolMeta, setup: CrtSetup | null = null) => {
    setSelectedWeekly(null);
    setSelectedDaily(null);
    setSelectedIfvg(null);
    setSelectedTimeFactor(null);
    setSelectedSymbol(meta);
    setSelectedSetup(setup);
  };

  const handleSelectWeekly = (meta: SymbolMeta, setup: WeeklySweepSetup | null = null) => {
    setSelectedSymbol(null);
    setSelectedSetup(null);
    setSelectedDaily(null);
    setSelectedIfvg(null);
    setSelectedTimeFactor(null);
    setSelectedWeekly({ meta, setup });
  };

  const handleSelectDaily = (meta: SymbolMeta, setup: DailySweepSetup | null = null) => {
    setSelectedSymbol(null);
    setSelectedSetup(null);
    setSelectedWeekly(null);
    setSelectedIfvg(null);
    setSelectedTimeFactor(null);
    setSelectedDaily({ meta, setup });
  };

  const handleSelectIfvg = (meta: SymbolMeta, setup: IfvgSetup | null = null) => {
    setSelectedSymbol(null);
    setSelectedSetup(null);
    setSelectedWeekly(null);
    setSelectedDaily(null);
    setSelectedTimeFactor(null);
    setSelectedIfvg({ meta, setup });
  };

  const handleSelectTimeFactor = (meta: SymbolMeta, setup: TimeFactorSetup | null = null) => {
    setSelectedSymbol(null);
    setSelectedSetup(null);
    setSelectedWeekly(null);
    setSelectedDaily(null);
    setSelectedIfvg(null);
    setSelectedTimeFactor({ meta, setup });
  };

  const statusLabel =
    status === 'live' ? 'Live' : status === 'reconnecting' ? 'Reconnecting' : 'Connecting';

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-[#0b0f17] text-[#e8edf5]">
      <header className="border-b border-[#1b2535] bg-[#0b0f17]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2.5 px-4 py-3.5 sm:px-6">
          {/* Zone 1: Single-line Brand Title */}
          <h1 className="whitespace-nowrap shrink-0 text-[16px] font-bold tracking-tight text-[#e8edf5]">
            CRT H1 Model Scanner
          </h1>

          {/* Zone 2: Primary Navigation Tabs */}
          <nav className="flex flex-wrap items-center gap-1.5" aria-label="Scanner sections">
            <button
              type="button"
              onClick={() => setPage('scan')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                page === 'scan'
                  ? 'border-[#3b82f6] bg-[#3b82f6] text-white'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
              }`}
            >
              Scanner
            </button>
            <button
              type="button"
              onClick={() => setPage('cur')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                page === 'cur'
                  ? 'border-[#3b82f6] bg-[#3b82f6] text-white'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
              }`}
            >
              Current Setups{pendingSetupCount > 0 ? ` (${pendingSetupCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setPage('live')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c084fc] ${
                page === 'live'
                  ? 'border-[#c084fc] bg-[#c084fc] text-[#0b0f17]'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
              }`}
            >
              {liveTradeCount > 0 && (
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    page === 'live' ? 'bg-[#0b0f17]' : 'bg-[#c084fc]'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span>Live Trades{liveTradeCount > 0 ? ` (${liveTradeCount})` : ''}</span>
            </button>
            <button
              type="button"
              onClick={() => setPage('h1crt')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                page === 'h1crt'
                  ? 'border-[#3b82f6] bg-[#3b82f6] text-white'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#3b82f6]/50 hover:text-[#93c5fd]'
              }`}
            >
              CRT H1{crtH1BadgeCount > 0 ? ` (${crtH1BadgeCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setPage('h4weekly')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5CC] ${
                page === 'h4weekly'
                  ? 'border-[#00E5CC] bg-[#00E5CC] text-[#0b0f17]'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#00E5CC]/50 hover:text-[#00E5CC]'
              }`}
            >
              H4 PWH/PWL{weeklyBadgeCount > 0 ? ` (${weeklyBadgeCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setPage('h1daily')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f5b942] ${
                page === 'h1daily'
                  ? 'border-[#f5b942] bg-[#f5b942] text-[#0b0f17]'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#f5b942]/50 hover:text-[#fde68a]'
              }`}
            >
              H1 PDH/PDL{dailyBadgeCount > 0 ? ` (${dailyBadgeCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setPage('m15ifvg')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f472b6] ${
                page === 'm15ifvg'
                  ? 'border-[#f472b6] bg-[#f472b6] text-[#0b0f17]'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#f472b6]/50 hover:text-[#fbcfe8]'
              }`}
            >
              M15 A+ iFVG{ifvgSettings.enabled && ifvgBadgeCount > 0 ? ` (${ifvgBadgeCount})` : !ifvgSettings.enabled ? ' (OFF)' : ''}
            </button>
            <button
              type="button"
              onClick={() => setPage('timefactor')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38bdf8] ${
                page === 'timefactor'
                  ? 'border-[#38bdf8] bg-[#38bdf8] text-[#0b0f17]'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#38bdf8]/50 hover:text-[#bae6fd]'
              }`}
            >
              Time Factor{timeFactorSettings.enabled && tfBadgeCount > 0 ? ` (${tfBadgeCount})` : !timeFactorSettings.enabled ? ' (OFF)' : ''}
            </button>
            <button
              type="button"
              onClick={() => setPage('obt')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#26a69a] ${
                page === 'obt'
                  ? 'border-[#26a69a] bg-[#26a69a] text-[#0b0f17]'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#26a69a]/50 hover:text-[#26a69a]'
              }`}
            >
              FVG
            </button>
            <button
              type="button"
              onClick={() => setPage('log')}
              className={`whitespace-nowrap shrink-0 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6] ${
                page === 'log'
                  ? 'border-[#3b82f6] bg-[#3b82f6] text-white'
                  : 'border-[#1b2535] bg-[#0f1520] text-[#8da0b8] hover:border-[#2c3c55] hover:text-[#e8edf5]'
              }`}
            >
              Trade Logs{tradeCount > 0 ? ` (${tradeCount})` : ''}
            </button>
          </nav>

          {/* Zone 3: Live WebSocket Feed Action / Telemetry */}
          <div className="flex items-center gap-3 shrink-0">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-[#8da0b8] whitespace-nowrap">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  status === 'live'
                    ? 'bg-[#22c28a]'
                    : status === 'reconnecting'
                      ? 'bg-[#f5b942]'
                      : 'bg-[#5b6b82]'
                }`}
                aria-hidden="true"
              />
              <span>{statusLabel}</span>
            </span>
            <button
              type="button"
              onClick={() => setAlertsOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#1b2535] bg-[#0f1520] px-3 py-1.5 text-xs font-medium text-[#cbd5e1] transition-colors duration-150 hover:border-[#2c3c55] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5CC]"
              title="Server-side Telegram alerts"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Alerts</span>
              {alertsStatus && (
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    alertsStatus.telegramConfigured && alertsStatus.preferences.enabled
                      ? 'bg-[#22c28a]'
                      : alertsStatus.telegramConfigured
                        ? 'bg-[#5b6b82]'
                        : 'bg-[#f5b942]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>
            <button
              type="button"
              onClick={reconnect}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#1b2535] bg-[#0f1520] px-3 py-1.5 text-xs font-medium text-[#cbd5e1] transition-colors duration-150 hover:border-[#2c3c55] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
              title="Reconnect Deriv WebSocket feed"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reconnect</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-5 pb-14 sm:px-6">
        {page !== 'h4weekly' &&
          page !== 'h1daily' &&
          page !== 'm15ifvg' &&
          page !== 'timefactor' &&
          page !== 'obt' && (
            <QualityFiltersBar filters={filters} onChange={handleChangeFilters} />
          )}

        {page === 'scan' && (
          <ScannerView
            symbols={symbols}
            filters={filters}
            ifvgSettings={ifvgSettings}
            onChangeIfvgSettings={handleChangeIfvgSettings}
            onOpenM15Ifvg={() => setPage('m15ifvg')}
            timeFactorSettings={timeFactorSettings}
            onChangeTimeFactorSettings={setTimeFactorSettings}
            onOpenTimeFactor={() => setPage('timefactor')}
            onSelectSymbol={(meta) => handleSelectSymbol(meta, null)}
          />
        )}
        {page === 'cur' && (
          <CurrentSetupsView
            symbols={symbols}
            filters={filters}
            dailySettings={dailySettings}
            onChangeDailySettings={handleChangeDailySettings}
            dailySyncState={dailySyncState}
            ifvgSettings={ifvgSettings}
            onChangeIfvgSettings={handleChangeIfvgSettings}
            ifvgSyncState={ifvgSyncState}
            timeFactorSettings={timeFactorSettings}
            onChangeTimeFactorSettings={setTimeFactorSettings}
            timeFactorSyncState={timeFactorSyncState}
            liveTradeCount={liveTradeCount}
            onSwitchToLiveTrades={() => setPage('live')}
            onSwitchToH4Weekly={() => setPage('h4weekly')}
            onSwitchToH1Daily={() => setPage('h1daily')}
            onSwitchToM15Ifvg={() => setPage('m15ifvg')}
            onSwitchToTimeFactor={() => setPage('timefactor')}
            onInspectSetup={(meta, setup) => handleSelectSymbol(meta, setup)}
            onInspectWeeklySetup={(meta, setup) => handleSelectWeekly(meta, setup)}
            onInspectDailySetup={(meta, setup) => handleSelectDaily(meta, setup)}
            onInspectIfvgSetup={(meta, setup) => handleSelectIfvg(meta, setup)}
            onInspectTimeFactorSetup={(meta, setup) => handleSelectTimeFactor(meta, setup)}
          />
        )}
        {page === 'live' && (
          <LiveTradesView
            symbols={symbols}
            filters={filters}
            dailySettings={dailySettings}
            onChangeDailySettings={handleChangeDailySettings}
            dailySyncState={dailySyncState}
            ifvgSettings={ifvgSettings}
            onChangeIfvgSettings={handleChangeIfvgSettings}
            ifvgSyncState={ifvgSyncState}
            timeFactorSettings={timeFactorSettings}
            onChangeTimeFactorSettings={setTimeFactorSettings}
            timeFactorSyncState={timeFactorSyncState}
            pendingCount={pendingSetupCount}
            onSwitchToSetups={() => setPage('cur')}
            onInspectTrade={(meta, setup) => handleSelectSymbol(meta, setup)}
            onInspectWeeklyTrade={(meta, setup) => handleSelectWeekly(meta, setup)}
            onInspectDailyTrade={(meta, setup) => handleSelectDaily(meta, setup)}
            onInspectIfvgTrade={(meta, setup) => handleSelectIfvg(meta, setup)}
            onInspectTimeFactorTrade={(meta, setup) => handleSelectTimeFactor(meta, setup)}
          />
        )}
        {page === 'h1crt' && (
          <H1CrtView
            symbols={symbols}
            filters={filters}
            onInspect={(meta, setup) => handleSelectSymbol(meta, setup)}
          />
        )}
        {page === 'h4weekly' && (
          <H4WeeklyView
            symbols={symbols}
            skipWithHtf={filters.skipWithHtf}
            onInspect={(meta, setup) => handleSelectWeekly(meta, setup)}
          />
        )}
        {page === 'h1daily' && (
          <H1DailyView
            symbols={symbols}
            settings={dailySettings}
            onChangeSettings={handleChangeDailySettings}
            syncState={dailySyncState}
            onInspect={(meta, setup) => handleSelectDaily(meta, setup)}
          />
        )}
        {page === 'm15ifvg' && (
          <M15IfvgView
            symbols={symbols}
            settings={ifvgSettings}
            onChangeSettings={handleChangeIfvgSettings}
            syncState={ifvgSyncState}
            onInspect={(meta, setup) => handleSelectIfvg(meta, setup)}
          />
        )}
        {page === 'timefactor' && (
          <TimeFactorView
            symbols={symbols}
            settings={timeFactorSettings}
            onChangeSettings={setTimeFactorSettings}
            syncState={timeFactorSyncState}
            onInspect={(meta, setup) => handleSelectTimeFactor(meta, setup)}
          />
        )}
        {page === 'obt' && <ObtView symbols={symbols} />}
        {page === 'log' && (
          <TradeLogsView
            symbols={symbols}
            filters={filters}
            dailySettings={dailySettings}
            onChangeDailySettings={handleChangeDailySettings}
            dailySyncState={dailySyncState}
            ifvgSettings={ifvgSettings}
            onChangeIfvgSettings={handleChangeIfvgSettings}
            ifvgSyncState={ifvgSyncState}
            timeFactorSettings={timeFactorSettings}
            onChangeTimeFactorSettings={setTimeFactorSettings}
            timeFactorSyncState={timeFactorSyncState}
            onToggleSkipWithHtf={handleToggleSkipWithHtf}
            onInspectTrade={(meta, setup) => handleSelectSymbol(meta, setup)}
            onInspectWeeklyTrade={(meta, setup) => handleSelectWeekly(meta, setup)}
            onInspectDailyTrade={(meta, setup) => handleSelectDaily(meta, setup)}
            onInspectIfvgTrade={(meta, setup) => handleSelectIfvg(meta, setup)}
            onInspectTimeFactorTrade={(meta, setup) => handleSelectTimeFactor(meta, setup)}
          />
        )}
      </main>

      {selectedSymbol && symbols[selectedSymbol.code] && (
        <SymbolDetailModal
          meta={selectedSymbol}
          state={symbols[selectedSymbol.code]}
          filters={filters}
          initialSetup={selectedSetup}
          onClose={() => {
            setSelectedSymbol(null);
            setSelectedSetup(null);
          }}
        />
      )}

      {selectedWeekly && symbols[selectedWeekly.meta.code] && (
        <WeeklyDetailModal
          meta={selectedWeekly.meta}
          state={symbols[selectedWeekly.meta.code]}
          setup={selectedWeekly.setup}
          onClose={() => setSelectedWeekly(null)}
        />
      )}

      {selectedDaily && symbols[selectedDaily.meta.code] && (
        <DailyDetailModal
          meta={selectedDaily.meta}
          state={symbols[selectedDaily.meta.code]}
          setup={selectedDaily.setup}
          onClose={() => setSelectedDaily(null)}
        />
      )}

      {selectedIfvg && symbols[selectedIfvg.meta.code] && (
        <IfvgDetailModal
          meta={selectedIfvg.meta}
          state={symbols[selectedIfvg.meta.code]}
          setup={selectedIfvg.setup}
          onClose={() => setSelectedIfvg(null)}
        />
      )}

      {selectedTimeFactor && symbols[selectedTimeFactor.meta.code] && (
        <TimeFactorDetailModal
          meta={selectedTimeFactor.meta}
          state={symbols[selectedTimeFactor.meta.code]}
          setup={selectedTimeFactor.setup}
          onClose={() => setSelectedTimeFactor(null)}
        />
      )}

      {alertsOpen && (
        <AlertsModal
          onClose={() => setAlertsOpen(false)}
          onStatusUpdate={setAlertsStatus}
        />
      )}
    </div>
  );
}

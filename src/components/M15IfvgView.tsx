import React, { useEffect, useMemo, useState } from 'react';
import { Crosshair, Power } from 'lucide-react';
import { SYMS, formatPrice, formatR } from '../engine/crtModel';
import {
  getIfvgActiveSetups,
  getIfvgBacktestCut,
  getIfvgStats,
  getIfvgTrades,
} from '../engine/m15IfvgModel';
import type {
  IfvgModelSettings,
  IfvgSetup,
  SymbolMeta,
  SymbolState,
} from '../types/scanner';
import { IfvgSettingsBar } from './IfvgSettingsBar';
import { IfvgSetupCard } from './IfvgSetupCard';

interface M15IfvgViewProps {
  symbols: Record<string, SymbolState>;
  settings: IfvgModelSettings;
  onChangeSettings: (next: IfvgModelSettings) => void;
  syncState: 'idle' | 'syncing' | 'synced' | 'error';
  onInspect: (meta: SymbolMeta, setup: IfvgSetup | null) => void;
}

type IfvgTab = 'grid' | 'forming' | 'live' | 'closed';

export const M15IfvgView: React.FC<M15IfvgViewProps> = ({
  symbols,
  settings,
  onChangeSettings,
  syncState,
  onInspect,
}) => {
  const [tab, setTab] = useState<IfvgTab>('grid');
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  const { forming, live, closedRows, stats } = useMemo(() => {
    const cut = getIfvgBacktestCut(now);
    const fRows: Array<{ meta: SymbolMeta; setup: IfvgSetup; state: SymbolState }> = [];
    const lRows: Array<{ meta: SymbolMeta; setup: IfvgSetup; state: SymbolState }> = [];
    const cRows: Array<{ meta: SymbolMeta; setup: IfvgSetup; state: SymbolState }> = [];
    const tradesList: IfvgSetup[] = [];

    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getIfvgActiveSetups(s, now, settings)) {
        if (setup.status === 'ENTERED') lRows.push({ meta, setup, state: s });
        else fRows.push({ meta, setup, state: s });
      }
      for (const t of getIfvgTrades(s, cut, settings)) {
        tradesList.push(t);
        if (t.status === 'WIN' || t.status === 'LOSS') {
          cRows.push({ meta, setup: t, state: s });
        }
      }
    }

    fRows.sort((a, b) => (a.setup.status === 'NEAR' ? -1 : 1) - (b.setup.status === 'NEAR' ? -1 : 1) || b.setup.invT - a.setup.invT);
    lRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));
    cRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));

    return {
      forming: fRows,
      live: lRows,
      closedRows: cRows,
      stats: getIfvgStats(tradesList),
    };
  }, [now, settings, symbols]);

  const loadedCount = useMemo(
    () => SYMS.filter((m) => symbols[m.code]?.loadedM15).length,
    [symbols]
  );

  return (
    <div className="space-y-4">
      {/* Rules Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#f472b6]">
            <Crosshair className="h-4 w-4" />
            <span>M15 A+ iFVG{settings.sniperOnly ? ' · SNIPER' : ''}</span>
          </span>
          <span className="text-[#5b6b82]">·</span>
          <span className="text-[#cbd5e1]">
            Sweep + unbroken Delivery FVG · Singular iFVG close (body ≥ 55%, chop ≤ 1) · P/D 50% ·
            Liq target ≥ 1.5R ·{' '}
            {settings.requireIwrzD1 ? (
              <strong className="text-[#7ef0c4]">IWRZ D1 Aligned · </strong>
            ) : null}
            {settings.minDelivSizeAtr > 0 ? (
              <strong className="text-[#7ef0c4]">
                Deliv ≥ {settings.minDelivSizeAtr.toFixed(2)}× ATR ·{' '}
              </strong>
            ) : null}
            {settings.maxRiskAtr > 0 ? (
              <strong className="text-[#7ef0c4]">
                Risk ≤ {settings.maxRiskAtr.toFixed(1)}× ATR ·{' '}
              </strong>
            ) : null}
            {settings.sniperOnly ? (
              <strong className="text-[#fde68a]">iFVG ∩ Delivery Overlap · </strong>
            ) : null}
            {settings.skipWithHtf ? 'Skip With HTF · ' : ''}
            {settings.minPrevD1RangeAtr >= 0.7 ? 'D1 ≥ 0.7× ATR · ' : ''}
            1R / 2R / 3R (BE@TP1, TP2→TP1)
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#8da0b8]">
          {loadedCount}/{SYMS.length} M15 ready
        </span>
      </div>

      <IfvgSettingsBar
        settings={settings}
        onChange={onChangeSettings}
        syncState={syncState}
      />

      {!settings.enabled ? (
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-14 text-center">
          <Power className="mx-auto mb-3 h-7 w-7 text-[#5b6b82]" />
          <p className="text-sm font-semibold text-[#cbd5e1]">M15 A+ iFVG is currently turned OFF</p>
          <p className="mt-1 text-xs text-[#5b6b82]">
            Enable it to scan all 18 markets across Scanner, Setups, Live Trades, Trade Logs, and
            Telegram alerts.
          </p>
          <button
            type="button"
            onClick={() => onChangeSettings({ ...settings, enabled: true })}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#f472b6]/55 bg-[#f472b6]/15 px-4 py-2 text-xs font-semibold text-[#fbcfe8] transition-colors hover:bg-[#f472b6]/25"
          >
            <Power className="h-3.5 w-3.5" />
            <span>Turn M15 A+ iFVG ON</span>
          </button>
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
              <span className="block text-[11px] text-[#5b6b82]">Forming</span>
              <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#f472b6]">
                {forming.length}
              </b>
            </div>
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
              <span className="block text-[11px] text-[#5b6b82]">Live Trades</span>
              <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#c084fc]">
                {live.length}
              </b>
            </div>
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
              <span className="block text-[11px] text-[#5b6b82]">Trade Win Rate</span>
              <b
                className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
                  stats.tradeWr == null
                    ? 'text-[#e8edf5]'
                    : stats.tradeWr >= 55
                      ? 'text-[#22c28a]'
                      : 'text-[#f0506e]'
                }`}
              >
                {stats.tradeWr == null ? '—' : `${stats.tradeWr}%`}
              </b>
              <span className="block font-mono text-[10px] text-[#8da0b8]">
                {stats.wins}W / {stats.losses}L
              </span>
            </div>
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
              <span className="block text-[11px] text-[#5b6b82]">Profit Factor</span>
              <b
                className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
                  stats.profitFactor == null
                    ? 'text-[#e8edf5]'
                    : stats.profitFactor >= 1.5
                      ? 'text-[#22c28a]'
                      : 'text-[#f0506e]'
                }`}
              >
                {stats.profitFactor == null
                  ? '—'
                  : stats.profitFactor === Infinity
                    ? '∞'
                    : stats.profitFactor.toFixed(2)}
              </b>
              <span className="block font-mono text-[10px] text-[#8da0b8]">
                {stats.sniperTrades > 0
                  ? `Sniper ${stats.sniperWr ?? 0}% (${stats.sniperTrades})`
                  : '0 closed'}
              </span>
            </div>
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
              <span className="block text-[11px] text-[#5b6b82]">Max Drawdown</span>
              <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#fda4af]">
                {stats.closedTrades > 0 ? `-${stats.maxDd.toFixed(1)}R` : '—'}
              </b>
              <span className="block font-mono text-[10px] text-[#8da0b8]">1R max risk/trade</span>
            </div>
            <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
              <span className="block text-[11px] text-[#5b6b82]">Net Return</span>
              <b
                className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
                  stats.totalR > 0
                    ? 'text-[#22c28a]'
                    : stats.totalR < 0
                      ? 'text-[#f0506e]'
                      : 'text-[#e8edf5]'
                }`}
              >
                {stats.closedTrades > 0 ? formatR(stats.totalR, 1) : '—'}
              </b>
              <span className="block font-mono text-[10px] text-[#8da0b8]">
                {stats.closedTrades} closed trades
              </span>
            </div>
          </div>

          {/* Sub-view Toggle */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#1b2535] bg-[#0f1520] p-1">
            {(
              [
                { key: 'grid', label: 'All 18 Markets' },
                { key: 'forming', label: `Forming (${forming.length})` },
                { key: 'live', label: `Live Trades (${live.length})` },
                { key: 'closed', label: `Closed (${closedRows.length})` },
              ] as const
            ).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === item.key
                    ? 'bg-[#f472b6]/20 text-[#fbcfe8]'
                    : 'text-[#8da0b8] hover:text-[#e8edf5]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'forming' &&
            (forming.length === 0 ? (
              <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
                No forming M15 A+ iFVG{settings.sniperOnly ? ' Sniper' : ''} setups right now.
              </div>
            ) : (
              <div className="space-y-4">
                {forming.map(({ meta, setup, state }) => (
                  <IfvgSetupCard
                    key={`${meta.code}-${setup.invFvgT}-${setup.invT}`}
                    meta={meta}
                    setup={setup}
                    state={state}
                    now={now}
                    onInspect={onInspect}
                  />
                ))}
              </div>
            ))}

          {tab === 'live' &&
            (live.length === 0 ? (
              <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
                No live M15 A+ iFVG{settings.sniperOnly ? ' Sniper' : ''} trades open right now.
              </div>
            ) : (
              <div className="space-y-4">
                {live.map(({ meta, setup, state }) => (
                  <IfvgSetupCard
                    key={`${meta.code}-${setup.invT}-${setup.et}`}
                    meta={meta}
                    setup={setup}
                    state={state}
                    now={now}
                    onInspect={onInspect}
                  />
                ))}
              </div>
            ))}

          {tab === 'closed' &&
            (closedRows.length === 0 ? (
              <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
                No closed M15 A+ iFVG{settings.sniperOnly ? ' Sniper' : ''} trades inside the loaded
                M15 window.
              </div>
            ) : (
              <div className="space-y-4">
                {closedRows.slice(0, 20).map(({ meta, setup, state }) => (
                  <IfvgSetupCard
                    key={`${meta.code}-${setup.invT}-${setup.et}-${setup.exitT ?? 0}`}
                    meta={meta}
                    setup={setup}
                    state={state}
                    now={now}
                    onInspect={onInspect}
                  />
                ))}
              </div>
            ))}

          {tab === 'grid' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {SYMS.map((meta) => {
                const s = symbols[meta.code];
                const activeForSym = s ? getIfvgActiveSetups(s, now, settings) : [];
                const active = activeForSym[0] ?? null;
                const symTrades = s ? getIfvgTrades(s, getIfvgBacktestCut(now), settings) : [];
                const symStats = getIfvgStats(symTrades);

                return (
                  <button
                    key={meta.code}
                    type="button"
                    onClick={() => onInspect(meta, active ?? symTrades[0] ?? null)}
                    className="flex flex-col gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] p-3.5 text-left transition-colors hover:border-[#f472b6]/60 hover:bg-[#121926]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-bold text-[#e8edf5]">
                          {meta.name}
                        </span>
                        <span className="text-[10px] font-medium text-[#5b6b82]">
                          {meta.category}
                        </span>
                      </div>
                      {active ? (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            active.status === 'ENTERED'
                              ? 'bg-[#1a1426] text-[#e9d5ff]'
                              : active.status === 'NEAR'
                                ? 'bg-[#2a1322] text-[#fbcfe8]'
                                : 'bg-[#10203a] text-[#93c5fd]'
                          }`}
                        >
                          {active.sniper ? 'SNIPER · ' : ''}
                          {active.status}
                        </span>
                      ) : (
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#cbd5e1]">
                          {formatPrice(s?.px ?? null)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                      <span className="text-[#8da0b8]">
                        {symStats.closedTrades} trade{symStats.closedTrades === 1 ? '' : 's'}
                        {symStats.tradeWr != null ? (
                          <strong
                            className={`ml-1.5 ${
                              symStats.tradeWr >= 55 ? 'text-[#22c28a]' : 'text-[#f0506e]'
                            }`}
                          >
                            {symStats.tradeWr}% WR
                          </strong>
                        ) : null}
                      </span>
                      <span
                        className={`font-semibold ${
                          symStats.totalR > 0
                            ? 'text-[#22c28a]'
                            : symStats.totalR < 0
                              ? 'text-[#f0506e]'
                              : 'text-[#5b6b82]'
                        }`}
                      >
                        {symStats.closedTrades > 0 ? formatR(symStats.totalR, 1) : '—'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 font-mono text-[10px] text-[#8da0b8]">
                      <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                        <span className="block text-[#5b6b82]">Sniper Trades</span>
                        <span className="font-semibold text-[#fde68a]">
                          {symStats.sniperTrades}
                          {symStats.sniperWr != null ? ` (${symStats.sniperWr}%)` : ''}
                        </span>
                      </div>
                      <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                        <span className="block text-[#5b6b82]">Active</span>
                        <span className="font-semibold text-[#cbd5e1]">
                          {active ? `${active.dir} · ${active.liqType}` : s?.loadedM15 ? 'Scanning' : 'Loading…'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};

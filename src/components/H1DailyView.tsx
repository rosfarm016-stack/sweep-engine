import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { SYMS, formatPrice, formatR } from '../engine/crtModel';
import {
  getDailyActiveSetups,
  getDailyBacktestCut,
  getDailyPresetTargets,
  getDailyStats,
  getDailyTrades,
  isDailySymbolEnabled,
} from '../engine/h1DailyModel';
import type {
  DailyModelSettings,
  DailySweepSetup,
  SymbolMeta,
  SymbolState,
} from '../types/scanner';
import { DailySettingsBar } from './DailySettingsBar';
import { DailySetupCard } from './DailySetupCard';

interface H1DailyViewProps {
  symbols: Record<string, SymbolState>;
  settings: DailyModelSettings;
  onChangeSettings: (next: DailyModelSettings) => void;
  syncState: 'idle' | 'syncing' | 'synced' | 'error';
  onInspect: (meta: SymbolMeta, setup: DailySweepSetup | null) => void;
}

type DailyTab = 'grid' | 'pending' | 'live' | 'closed';

export const H1DailyView: React.FC<H1DailyViewProps> = ({
  symbols,
  settings,
  onChangeSettings,
  syncState,
  onInspect,
}) => {
  const [tab, setTab] = useState<DailyTab>('grid');
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  const { pending, live, closedRows, stats } = useMemo(() => {
    const cut = getDailyBacktestCut(now);
    const pendingRows: Array<{ meta: SymbolMeta; setup: DailySweepSetup; state: SymbolState }> = [];
    const liveRows: Array<{ meta: SymbolMeta; setup: DailySweepSetup; state: SymbolState }> = [];
    const cRows: Array<{ meta: SymbolMeta; setup: DailySweepSetup; state: SymbolState }> = [];
    const tradesList: DailySweepSetup[] = [];

    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getDailyActiveSetups(s, now, settings.skipWithHtf)) {
        if (setup.status === 'ENTERED') liveRows.push({ meta, setup, state: s });
        else pendingRows.push({ meta, setup, state: s });
      }
      for (const t of getDailyTrades(s, cut, settings.skipWithHtf)) {
        tradesList.push(t);
        if (t.status === 'WIN' || t.status === 'LOSS') {
          cRows.push({ meta, setup: t, state: s });
        }
      }
    }

    pendingRows.sort((a, b) => b.setup.sweepT - a.setup.sweepT);
    liveRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));
    cRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));

    return {
      pending: pendingRows,
      live: liveRows,
      closedRows: cRows,
      stats: getDailyStats(tradesList),
    };
  }, [now, settings.skipWithHtf, symbols]);

  const loadedCount = useMemo(
    () => SYMS.filter((m) => symbols[m.code]?.loadedH1 && symbols[m.code]?.loadedM5).length,
    [symbols]
  );

  const preset = getDailyPresetTargets(settings.exitPreset);

  return (
    <div className="space-y-4">
      {/* Rules Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#f5b942]">
            <ShieldCheck className="h-4 w-4" />
            <span>H1 PDH/PDL Sweep · M5 Entry</span>
          </span>
          <span className="text-[#5b6b82]">·</span>
          <span className="text-[#cbd5e1]">
            {settings.exhaustionOnly ? 'Exhaustion-Day only · ' : 'All D1 days · '}
            {settings.minPrevD1RangeAtr >= 0.7 ? 'D1 ≥ 0.7× ATR · ' : ''}
            {settings.skipWithHtf ? 'Skip With HTF SMA50 · ' : ''}
            {settings.maxFvgAtr > 0 ? `FVG < ${settings.maxFvgAtr.toFixed(1)}× ATR · ` : ''}
            {settings.maxRiskAtr > 0 ? `Risk < ${settings.maxRiskAtr.toFixed(1)}× ATR · ` : ''}
            Furthest M5 FVG after CISD · SL {settings.bufferAtr.toFixed(1)}× ATR ·{' '}
            <strong className="text-[#fde68a]">{preset.label}</strong> (0.5/1.0/1.5w)
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#8da0b8]">
          {loadedCount}/{SYMS.length} feeds ready
        </span>
      </div>

      <DailySettingsBar
        settings={settings}
        onChange={onChangeSettings}
        syncState={syncState}
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Pending Setups</span>
          <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#93c5fd]">
            {pending.length}
          </b>
        </div>
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Live Trades</span>
          <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#c084fc]">
            {live.length}
          </b>
        </div>
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Real Win Rate</span>
          <b
            className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
              stats.realWr == null
                ? 'text-[#e8edf5]'
                : stats.realWr >= 55
                  ? 'text-[#22c28a]'
                  : 'text-[#f0506e]'
            }`}
          >
            {stats.realWr == null ? '—' : `${stats.realWr}%`}
          </b>
          <span className="block font-mono text-[10px] text-[#8da0b8]">
            {stats.wins}W / {stats.be}B / {stats.losses}L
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
            {stats.nonLossWr != null ? `${stats.nonLossWr}% non-loss` : '0 closed'}
          </span>
        </div>
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Max Drawdown</span>
          <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#fda4af]">
            {stats.closedTrades > 0 ? `-${stats.maxDd.toFixed(1)}R` : '—'}
          </b>
          <span className="block font-mono text-[10px] text-[#8da0b8]">3R max risk/trade</span>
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
            { key: 'grid', label: settings.forexOnly ? 'Forex Pairs (8)' : 'All 18 Markets' },
            { key: 'pending', label: `Pending (${pending.length})` },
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
                ? 'bg-[#f5b942]/20 text-[#fde68a]'
                : 'text-[#8da0b8] hover:text-[#e8edf5]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'pending' &&
        (pending.length === 0 ? (
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
            No pending H1 PDH/PDL setups waiting right now.
          </div>
        ) : (
          <div className="space-y-4">
            {pending.map(({ meta, setup, state }) => (
              <DailySetupCard
                key={`${meta.code}-${setup.level}-${setup.sweepH1T}`}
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
            No live H1 PDH/PDL trades open right now.
          </div>
        ) : (
          <div className="space-y-4">
            {live.map(({ meta, setup, state }) => (
              <DailySetupCard
                key={`${meta.code}-${setup.level}-${setup.et}`}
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
            No closed H1 PDH/PDL trades inside the loaded M5 window.
          </div>
        ) : (
          <div className="space-y-4">
            {closedRows.slice(0, 20).map(({ meta, setup, state }) => (
              <DailySetupCard
                key={`${meta.code}-${setup.level}-${setup.sweepH1T}-${setup.et}`}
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
          {SYMS.filter((m) => isDailySymbolEnabled(m.code, settings)).map((meta) => {
            const s = symbols[meta.code];
            const lvl = s?.dailyLevels;
            const px = s?.px;
            const activeForSym = s ? getDailyActiveSetups(s, now, settings.skipWithHtf) : [];
            const active = activeForSym[0] ?? null;

            return (
              <button
                key={meta.code}
                type="button"
                onClick={() => onInspect(meta, active)}
                className="flex flex-col gap-2.5 rounded-xl border border-[#1b2535] bg-[#0f1520] p-3.5 text-left transition-colors hover:border-[#f5b942]/60 hover:bg-[#121926]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate text-sm font-bold text-[#e8edf5]">{meta.name}</span>
                    <span className="text-[10px] font-medium text-[#5b6b82]">{meta.category}</span>
                  </div>
                  {active ? (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        active.status === 'ENTERED'
                          ? 'bg-[#1a1426] text-[#e9d5ff]'
                          : 'bg-[#241d10] text-[#fde68a]'
                      }`}
                    >
                      {active.status}
                    </span>
                  ) : (
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#cbd5e1]">
                      {formatPrice(px)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  {lvl ? (
                    <>
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          lvl.prevD1Dir === 'GREEN'
                            ? 'bg-[#12382c]/60 text-[#22c28a]'
                            : lvl.prevD1Dir === 'RED'
                              ? 'bg-[#3d1520]/60 text-[#f0506e]'
                              : 'bg-[#1b2535] text-[#8da0b8]'
                        }`}
                      >
                        Prev {lvl.prevD1Dir}
                        {lvl.prevStreak >= 2 ? ` ${lvl.prevStreak}d` : ''}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          lvl.passesRangeFilter
                            ? 'bg-[#1b2535] text-[#cbd5e1]'
                            : 'bg-[#241d10] text-[#f5b942]'
                        }`}
                      >
                        {lvl.prevD1RangeAtr.toFixed(2)}× ATR
                      </span>
                    </>
                  ) : (
                    <span className="text-[#5b6b82]">Loading D1 levels…</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                  <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="flex items-center justify-between text-[10px] text-[#5b6b82]">
                      <span>PDH</span>
                      <span
                        className={
                          lvl?.pdhInvalidated
                            ? 'text-[#f0506e]'
                            : lvl?.pdhArmed
                              ? 'text-[#f5b942]'
                              : 'text-[#5b6b82]'
                        }
                      >
                        {!lvl
                          ? '—'
                          : lvl.pdhInvalidated
                            ? 'Broken'
                            : lvl.pdhSwept
                              ? 'Swept'
                              : lvl.pdhArmed
                                ? 'Armed'
                                : 'Off'}
                      </span>
                    </span>
                    <span className="font-semibold text-[#e8edf5]">
                      {lvl ? formatPrice(lvl.pdh) : '—'}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="flex items-center justify-between text-[10px] text-[#5b6b82]">
                      <span>PDL</span>
                      <span
                        className={
                          lvl?.pdlInvalidated
                            ? 'text-[#f0506e]'
                            : lvl?.pdlArmed
                              ? 'text-[#22c28a]'
                              : 'text-[#5b6b82]'
                        }
                      >
                        {!lvl
                          ? '—'
                          : lvl.pdlInvalidated
                            ? 'Broken'
                            : lvl.pdlSwept
                              ? 'Swept'
                              : lvl.pdlArmed
                                ? 'Armed'
                                : 'Off'}
                      </span>
                    </span>
                    <span className="font-semibold text-[#e8edf5]">
                      {lvl ? formatPrice(lvl.pdl) : '—'}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

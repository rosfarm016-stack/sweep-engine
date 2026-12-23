import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { SYMS, formatPrice, formatR } from '../engine/crtModel';
import {
  getWeeklyActiveSetups,
  getWeeklyBacktestCut,
  getWeeklyStats,
  getWeeklyTradeLevelStats,
  getWeeklyTrades,
} from '../engine/h4WeeklyModel';
import type { SymbolMeta, SymbolState, WeeklySweepSetup } from '../types/scanner';
import { WeeklySetupCard } from './WeeklySetupCard';

interface H4WeeklyViewProps {
  symbols: Record<string, SymbolState>;
  skipWithHtf?: boolean;
  onInspect: (meta: SymbolMeta, setup: WeeklySweepSetup | null) => void;
}

type WeeklyTab = 'grid' | 'pending' | 'live';

export const H4WeeklyView: React.FC<H4WeeklyViewProps> = ({
  symbols,
  skipWithHtf = true,
  onInspect,
}) => {
  const [tab, setTab] = useState<WeeklyTab>('grid');
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  const { pending, live, allTrades, stats, tradeStats } = useMemo(() => {
    const cut = getWeeklyBacktestCut(now);
    const pendingRows: Array<{ meta: SymbolMeta; setup: WeeklySweepSetup; state: SymbolState }> = [];
    const liveRows: Array<{ meta: SymbolMeta; setup: WeeklySweepSetup; state: SymbolState }> = [];
    const tradesList: WeeklySweepSetup[] = [];

    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getWeeklyActiveSetups(s, now, skipWithHtf)) {
        if (setup.status === 'ENTERED') liveRows.push({ meta, setup, state: s });
        else pendingRows.push({ meta, setup, state: s });
      }
      tradesList.push(...getWeeklyTrades(s, cut, skipWithHtf));
    }

    pendingRows.sort((a, b) => b.setup.sweepT - a.setup.sweepT);
    liveRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));

    return {
      pending: pendingRows,
      live: liveRows,
      allTrades: tradesList,
      stats: getWeeklyStats(tradesList),
      tradeStats: getWeeklyTradeLevelStats(tradesList),
    };
  }, [now, skipWithHtf, symbols]);

  const loadedCount = useMemo(
    () => SYMS.filter((m) => symbols[m.code]?.loadedH4 && symbols[m.code]?.loadedM15).length,
    [symbols]
  );

  return (
    <div className="space-y-4">
      {/* Model Rules Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#00E5CC]">
            <ShieldCheck className="h-4 w-4" />
            <span>H4 PWH/PWL Wick-Only</span>
          </span>
          <span className="text-[#5b6b82]">·</span>
          <span className="text-[#cbd5e1]">
            Reversal-body H4 close · {skipWithHtf ? 'Skip With HTF SMA50 · ' : ''}Furthest M15 FVG after CISD · SL sweep + 0.2× ATR (≤4× ATR) · TP 1R / 75% (cap 3R) / Wk (cap 4.5R) ·{' '}
            <strong className="text-[#f5b942]">BE @ TP1 · TP2→TP1</strong>
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#8da0b8]">
          {loadedCount}/{SYMS.length} feeds ready · 9-week window
        </span>
      </div>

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
          <span className="block text-[11px] text-[#5b6b82]">Trade Win Rate (9w)</span>
          <b
            className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
              tradeStats.tradeWr == null
                ? 'text-[#e8edf5]'
                : tradeStats.tradeWr >= 50
                  ? 'text-[#22c28a]'
                  : 'text-[#f0506e]'
            }`}
          >
            {tradeStats.tradeWr == null ? '—' : `${tradeStats.tradeWr}%`}
          </b>
          <span className="block font-mono text-[10px] text-[#8da0b8]">
            {tradeStats.tradeWins}/{tradeStats.closedTrades} trades
          </span>
        </div>
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Leg Win Rate</span>
          <b
            className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
              stats.wr == null
                ? 'text-[#e8edf5]'
                : stats.wr >= 50
                  ? 'text-[#22c28a]'
                  : 'text-[#f0506e]'
            }`}
          >
            {stats.wr == null ? '—' : `${stats.wr}%`}
          </b>
          <span className="block font-mono text-[10px] text-[#8da0b8]">
            {stats.w}W / {stats.l}L / {stats.be} BE
          </span>
        </div>
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Hit Any TP</span>
          <b className="mt-0.5 block font-mono text-xl font-bold tabular-nums text-[#22c28a]">
            {tradeStats.anyTpPct == null ? '—' : `${tradeStats.anyTpPct}%`}
          </b>
          <span className="block font-mono text-[10px] text-[#8da0b8]">
            {tradeStats.anyTpTrades}/{tradeStats.closedTrades} trades
          </span>
        </div>
        <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-3.5 py-3">
          <span className="block text-[11px] text-[#5b6b82]">Net Return (9w)</span>
          <b
            className={`mt-0.5 block font-mono text-xl font-bold tabular-nums ${
              stats.totalR > 0
                ? 'text-[#22c28a]'
                : stats.totalR < 0
                  ? 'text-[#f0506e]'
                  : 'text-[#e8edf5]'
            }`}
          >
            {allTrades.length > 0 ? formatR(stats.totalR, 1) : '—'}
          </b>
          <span className="block font-mono text-[10px] text-[#8da0b8]">
            {allTrades.length} entries
          </span>
        </div>
      </div>

      {/* Sub-view Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#1b2535] bg-[#0f1520] p-1">
          {(
            [
              { key: 'grid', label: 'All 18 Markets' },
              { key: 'pending', label: `Pending (${pending.length})` },
              { key: 'live', label: `Live Trades (${live.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === item.key
                  ? 'bg-[#00E5CC]/20 text-[#00E5CC]'
                  : 'text-[#8da0b8] hover:text-[#e8edf5]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'pending' && (
        pending.length === 0 ? (
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
            No pending H4 PWH/PWL wick-only setups waiting right now.
          </div>
        ) : (
          <div className="space-y-4">
            {pending.map(({ meta, setup, state }) => (
              <WeeklySetupCard
                key={`${meta.code}-${setup.level}-${setup.sweepH4T}`}
                meta={meta}
                setup={setup}
                state={state}
                now={now}
                onInspect={onInspect}
              />
            ))}
          </div>
        )
      )}

      {tab === 'live' && (
        live.length === 0 ? (
          <div className="rounded-xl border border-[#1b2535] bg-[#0f1520] px-6 py-12 text-center text-sm text-[#5b6b82]">
            No live H4 PWH/PWL trades open right now.
          </div>
        ) : (
          <div className="space-y-4">
            {live.map(({ meta, setup, state }) => (
              <WeeklySetupCard
                key={`${meta.code}-${setup.level}-${setup.et}`}
                meta={meta}
                setup={setup}
                state={state}
                now={now}
                onInspect={onInspect}
              />
            ))}
          </div>
        )
      )}

      {tab === 'grid' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {SYMS.map((meta) => {
            const s = symbols[meta.code];
            const lvl = s?.weeklyLevels;
            const px = s?.px;
            const activeForSym = s ? getWeeklyActiveSetups(s, now, skipWithHtf) : [];
            const active = activeForSym[0] ?? null;

            const distPwh =
              lvl && px != null && px > 0 ? ((lvl.pwh - px) / px) * 100 : null;
            const distPwl =
              lvl && px != null && px > 0 ? ((px - lvl.pwl) / px) * 100 : null;

            const pwhTag = !lvl
              ? 'Loading'
              : lvl.pwhInvalidated
                ? 'Closed above'
                : lvl.pwhSwept
                  ? 'Wick swept'
                  : 'Intact';
            const pwlTag = !lvl
              ? 'Loading'
              : lvl.pwlInvalidated
                ? 'Closed below'
                : lvl.pwlSwept
                  ? 'Wick swept'
                  : 'Intact';

            return (
              <button
                key={meta.code}
                type="button"
                onClick={() => onInspect(meta, active)}
                className="flex min-w-0 w-full flex-col overflow-hidden rounded-xl border border-[#1b2535] bg-[#0f1520] p-3.5 text-left transition-colors hover:border-[#00E5CC]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5CC]"
              >
                <div className="flex w-full min-w-0 items-center justify-between gap-2">
                  <div className="min-w-0 truncate">
                    <span className="text-sm font-bold text-[#e8edf5]">{meta.name}</span>
                    <span className="ml-2 text-[10px] text-[#5b6b82]">{meta.category}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#e8edf5]">
                    {formatPrice(px)}
                  </span>
                </div>

                {/* PWH / PWL rows */}
                <div className="mt-3 w-full space-y-1.5 font-mono text-[11px] tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="text-[#f0506e]">
                      PWH <strong className="text-[#e8edf5]">{formatPrice(lvl?.pwh)}</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      {distPwh != null && (
                        <span className="text-[10px] text-[#8da0b8]">
                          {distPwh >= 0 ? `+${distPwh.toFixed(2)}%` : `${distPwh.toFixed(2)}%`}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-semibold ${
                          lvl?.pwhInvalidated
                            ? 'text-[#5b6b82]'
                            : lvl?.pwhSwept
                              ? 'text-[#f5b942]'
                              : 'text-[#8da0b8]'
                        }`}
                      >
                        {pwhTag}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="text-[#22c28a]">
                      PWL <strong className="text-[#e8edf5]">{formatPrice(lvl?.pwl)}</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      {distPwl != null && (
                        <span className="text-[10px] text-[#8da0b8]">
                          {distPwl >= 0 ? `-${distPwl.toFixed(2)}%` : `+${Math.abs(distPwl).toFixed(2)}%`}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-semibold ${
                          lvl?.pwlInvalidated
                            ? 'text-[#5b6b82]'
                            : lvl?.pwlSwept
                              ? 'text-[#f5b942]'
                              : 'text-[#8da0b8]'
                        }`}
                      >
                        {pwlTag}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Active setup badge or quiet footer */}
                <div className="mt-2.5 flex w-full items-center justify-between text-[11px]">
                  {active ? (
                    <span
                      className={`font-semibold ${
                        active.status === 'ENTERED'
                          ? 'text-[#c084fc]'
                          : active.dir === 'BUY'
                            ? 'text-[#22c28a]'
                            : 'text-[#f0506e]'
                      }`}
                    >
                      {active.status} · {active.dir} {active.level}
                    </span>
                  ) : (
                    <span className="text-[#5b6b82]">
                      {s?.loadedH4 && s?.loadedM15 ? 'Monitoring H4 wicks' : 'Loading history...'}
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-[#5b6b82]">
                    {s?.weeklySet.filter((x) => x.status === 'WIN' || x.status === 'LOSS').length ?? 0} closed
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

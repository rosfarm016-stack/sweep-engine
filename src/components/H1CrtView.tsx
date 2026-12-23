import React, { useEffect, useMemo, useState } from 'react';
import { LineChart, ShieldCheck } from 'lucide-react';
import {
  SYMS,
  formatFullUtcDate,
  formatPrice,
  formatR,
  getActiveSetups,
  getStats,
  getSymbolStage,
  getTrades,
  getWeekCut,
  type StageTone,
} from '../engine/crtModel';
import type {
  CrtSetup,
  ModelFilters,
  SymbolMeta,
  SymbolState,
} from '../types/scanner';
import { LeoBadge } from './LeoBadge';
import { SetupCard } from './SetupCard';

interface H1CrtViewProps {
  symbols: Record<string, SymbolState>;
  filters: ModelFilters;
  onInspect: (meta: SymbolMeta, setup: CrtSetup | null) => void;
}

type CrtTab = 'grid' | 'pending' | 'live' | 'closed';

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

function getCrtTradeLevelStats(trades: CrtSetup[]): {
  closedTrades: number;
  tradeWins: number;
  tradeLosses: number;
  anyTpTrades: number;
  tradeWr: number | null;
  anyTpPct: number | null;
} {
  const closed = trades.filter((t) => t.status === 'WIN' || t.status === 'LOSS');
  let tradeWins = 0;
  let tradeLosses = 0;
  let anyTpTrades = 0;
  for (const t of closed) {
    const netR =
      t.realizedR != null
        ? t.realizedR
        : t.legs && t.legs.length > 0
          ? t.legs.reduce((sum, l) => sum + (l.rResult ?? 0), 0)
          : t.status === 'WIN'
            ? (t.exitR ?? t.tp ?? 1)
            : -1;
    if (netR > 0) tradeWins++;
    else if (netR < 0) tradeLosses++;

    const hitTp =
      (t.tp ?? 0) >= 1 ||
      (t.legs?.some((l) => l.status === 'WIN') ?? false) ||
      t.status === 'WIN';
    if (hitTp) anyTpTrades++;
  }
  return {
    closedTrades: closed.length,
    tradeWins,
    tradeLosses,
    anyTpTrades,
    tradeWr: closed.length > 0 ? Math.round((100 * tradeWins) / closed.length) : null,
    anyTpPct: closed.length > 0 ? Math.round((100 * anyTpTrades) / closed.length) : null,
  };
}

function getLegBreakdown(setup: CrtSetup): { w: number; l: number; be: number; netR: number } {
  if (setup.legs && setup.legs.length > 0) {
    let w = 0;
    let l = 0;
    let be = 0;
    let netR = 0;
    for (const leg of setup.legs) {
      if (leg.status === 'WIN') {
        w++;
        netR += leg.rResult ?? leg.targetR;
      } else if (leg.status === 'LOSS') {
        l++;
        netR += leg.rResult ?? -1;
      } else if (leg.status === 'BE') {
        be++;
      }
    }
    return { w, l, be, netR };
  }
  if (setup.status === 'WIN') return { w: 1, l: 0, be: 0, netR: setup.exitR ?? setup.tp ?? 1 };
  return { w: 0, l: 1, be: 0, netR: setup.exitR ?? -1 };
}

export const H1CrtView: React.FC<H1CrtViewProps> = ({ symbols, filters, onInspect }) => {
  const [tab, setTab] = useState<CrtTab>('grid');
  const [now, setNow] = useState(() => Date.now() / 1000);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(id);
  }, []);

  const { pending, live, closedRows, allTrades, stats, tradeStats, cut } = useMemo(() => {
    const weekCut = getWeekCut(now);
    const pendingRows: Array<{ meta: SymbolMeta; setup: CrtSetup; state: SymbolState }> = [];
    const liveRows: Array<{ meta: SymbolMeta; setup: CrtSetup; state: SymbolState }> = [];
    const cRows: Array<{ meta: SymbolMeta; setup: CrtSetup; state: SymbolState }> = [];
    const tradesList: CrtSetup[] = [];

    for (const meta of SYMS) {
      const s = symbols[meta.code];
      if (!s) continue;
      for (const setup of getActiveSetups(s, now, filters)) {
        if (setup.status === 'ENTERED') liveRows.push({ meta, setup, state: s });
        else pendingRows.push({ meta, setup, state: s });
      }
      for (const t of getTrades(s, weekCut, filters)) {
        tradesList.push(t);
        if (t.status === 'WIN' || t.status === 'LOSS') {
          cRows.push({ meta, setup: t, state: s });
        }
      }
    }

    pendingRows.sort((a, b) => b.setup.t2 - a.setup.t2);
    liveRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));
    cRows.sort((a, b) => (b.setup.et ?? 0) - (a.setup.et ?? 0));

    return {
      pending: pendingRows,
      live: liveRows,
      closedRows: cRows,
      allTrades: tradesList,
      stats: getStats(tradesList),
      tradeStats: getCrtTradeLevelStats(tradesList),
      cut: weekCut,
    };
  }, [filters, now, symbols]);

  const loadedCount = useMemo(
    () => SYMS.filter((m) => symbols[m.code]?.loadedH1 && symbols[m.code]?.loadedM5).length,
    [symbols]
  );

  return (
    <div className="space-y-4">
      {/* Model Rules Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1b2535] bg-[#0f1520] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#3b82f6]">
            <ShieldCheck className="h-4 w-4" />
            <span>CRT H1 Model</span>
          </span>
          <span className="text-[#5b6b82]">·</span>
          <span className="text-[#cbd5e1]">
            C1 ≥ 65% body · C2 close ≤ C1 50% · HTF POI sweep · M5 CISD + FVG · SL 2× ATR · TP 1R / 1.5R / 2R ·{' '}
            <strong className="text-[#f5b942]">BE @ TP2</strong>
          </span>
        </div>
        <span className="font-mono text-[11px] tabular-nums text-[#8da0b8]">
          {loadedCount}/{SYMS.length} feeds ready · 3-week window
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
          <span className="block text-[11px] text-[#5b6b82]">Trade Win Rate (3w)</span>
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
          <span className="block text-[11px] text-[#5b6b82]">Net Return (3w)</span>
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
      <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-[#1b2535] bg-[#0f1520] p-1">
        {(
          [
            { key: 'grid', label: 'All 18 Markets' },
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
                ? 'bg-[#3b82f6]/20 text-[#93c5fd]'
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
            No pending CRT H1 setups waiting right now.
          </div>
        ) : (
          <div className="space-y-4">
            {pending.map(({ meta, setup, state }) => (
              <SetupCard
                key={`${meta.code}-${setup.dir}-${setup.t2}`}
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
            No live CRT H1 trades open right now.
          </div>
        ) : (
          <div className="space-y-4">
            {live.map(({ meta, setup, state }) => (
              <SetupCard
                key={`${meta.code}-${setup.dir}-${setup.et ?? setup.t2}`}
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
            No closed CRT H1 trades inside the 3-week window.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#1b2535] bg-[#0f1520]">
            <table className="w-full min-w-[780px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#1b2535] text-[11px] font-medium text-[#5b6b82]">
                  <th className="px-4 py-2.5">Symbol</th>
                  <th className="px-3 py-2.5">Dir</th>
                  <th className="px-3 py-2.5">Entered (UTC)</th>
                  <th className="px-3 py-2.5">Entry / SL</th>
                  <th className="px-3 py-2.5">TP1 / TP2 / TP3</th>
                  <th className="px-3 py-2.5">Legs</th>
                  <th className="px-3 py-2.5 text-right">Net R</th>
                  <th className="px-3 py-2.5">Confluence</th>
                  <th className="px-4 py-2.5 text-right">Chart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1b2535]/70 font-mono tabular-nums">
                {closedRows.slice(0, 60).map(({ meta, setup }) => {
                  const legs = getLegBreakdown(setup);
                  const isWin = legs.netR > 0;
                  const fvgWidth =
                    setup.lv.fvg && setup.lv.atr && setup.lv.atr > 0
                      ? Math.round((Math.abs(setup.lv.fvg[1] - setup.lv.fvg[0]) / setup.lv.atr) * 100)
                      : null;
                  return (
                    <tr
                      key={`${meta.code}-${setup.dir}-${setup.t2}-${setup.et ?? 0}`}
                      className="transition-colors hover:bg-[#131b29]"
                    >
                      <td className="px-4 py-2.5 font-sans font-semibold text-[#e8edf5]">
                        {meta.name}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded px-1.5 py-0.5 font-sans text-[10px] font-bold ${
                            setup.dir === 'BUY'
                              ? 'bg-[#12382c] text-[#22c28a]'
                              : 'bg-[#3d1520] text-[#f0506e]'
                          }`}
                        >
                          {setup.dir}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#cbd5e1]">
                        {setup.et ? formatFullUtcDate(setup.et) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#8da0b8]">
                        <span className="text-[#e8edf5]">{formatPrice(setup.lv.entry)}</span>
                        {' / '}
                        <span className="text-[#f0506e]">{formatPrice(setup.lv.sl)}</span>
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-[#22c28a]">
                        {formatPrice(setup.lv.tp1)} / {formatPrice(setup.lv.tp2)} /{' '}
                        {formatPrice(setup.lv.tp3)}
                      </td>
                      <td className="px-3 py-2.5 text-[11px]">
                        <span className="text-[#22c28a]">{legs.w}W</span>
                        <span className="text-[#5b6b82]"> / </span>
                        <span className="text-[#f0506e]">{legs.l}L</span>
                        {legs.be > 0 && (
                          <>
                            <span className="text-[#5b6b82]"> / </span>
                            <span className="text-[#f5b942]">{legs.be}B</span>
                          </>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-bold ${
                          isWin ? 'text-[#22c28a]' : legs.netR < 0 ? 'text-[#f0506e]' : 'text-[#8da0b8]'
                        }`}
                      >
                        {formatR(legs.netR, 1)}
                      </td>
                      <td className="px-3 py-2.5 font-sans">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {fvgWidth != null && (
                            <span className="rounded border border-[#3b82f6]/30 bg-[#10203a]/60 px-1.5 py-0.5 font-mono text-[10px] text-[#93c5fd]">
                              FVG {fvgWidth}%
                            </span>
                          )}
                          <LeoBadge leo={setup.leo} />
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-sans">
                        <button
                          type="button"
                          onClick={() => onInspect(meta, setup)}
                          className="inline-flex items-center gap-1 rounded border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1 text-[11px] font-medium text-[#cbd5e1] transition-colors hover:border-[#3b82f6] hover:text-white"
                        >
                          <LineChart className="h-3 w-3" />
                          <span>Inspect</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}

      {tab === 'grid' && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {SYMS.map((meta) => {
            const s = symbols[meta.code];
            const px = s?.px;
            const activeForSym = s ? getActiveSetups(s, now, filters) : [];
            const active = activeForSym[0] ?? null;
            const stage = s
              ? getSymbolStage(s, now, filters)
              : { label: 'Loading', tone: 'loading' as const };
            const symTrades = s ? getTrades(s, cut, filters) : [];
            const symStats = getStats(symTrades);
            const symClosed = symTrades.filter(
              (x) => x.status === 'WIN' || x.status === 'LOSS'
            ).length;

            return (
              <button
                key={meta.code}
                type="button"
                onClick={() => onInspect(meta, active)}
                className="flex min-w-0 w-full flex-col overflow-hidden rounded-xl border border-[#1b2535] bg-[#0f1520] p-3.5 text-left transition-colors hover:border-[#3b82f6]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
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

                {/* 3-Week Stats Summary */}
                <div className="mt-3 grid w-full grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                  <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="block font-sans text-[10px] text-[#5b6b82]">Leg WR</span>
                    <span
                      className={`font-semibold ${
                        symStats.wr == null
                          ? 'text-[#5b6b82]'
                          : symStats.wr >= 50
                            ? 'text-[#22c28a]'
                            : 'text-[#f0506e]'
                      }`}
                    >
                      {symStats.wr == null ? '—' : `${symStats.wr}%`}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="block font-sans text-[10px] text-[#5b6b82]">W / L / B</span>
                    <span className="font-semibold text-[#cbd5e1]">
                      {symStats.w}/{symStats.l}/{symStats.be}
                    </span>
                  </div>
                  <div className="rounded-lg border border-[#1b2535] bg-[#0b0f17] px-2.5 py-1.5">
                    <span className="block font-sans text-[10px] text-[#5b6b82]">Net R</span>
                    <span
                      className={`font-semibold ${
                        symTrades.length === 0
                          ? 'text-[#5b6b82]'
                          : symStats.totalR > 0
                            ? 'text-[#22c28a]'
                            : symStats.totalR < 0
                              ? 'text-[#f0506e]'
                              : 'text-[#cbd5e1]'
                      }`}
                    >
                      {symTrades.length === 0 ? '—' : formatR(symStats.totalR, 1)}
                    </span>
                  </div>
                </div>

                {/* Stage + D1 IWRZ Footer */}
                <div className="mt-2.5 flex w-full items-center justify-between gap-2 text-[11px]">
                  <div className="flex min-w-0 items-center gap-2">
                    {active ? (
                      <span
                        className={`truncate font-semibold ${
                          active.status === 'ENTERED'
                            ? 'text-[#c084fc]'
                            : active.dir === 'BUY'
                              ? 'text-[#22c28a]'
                              : 'text-[#f0506e]'
                        }`}
                      >
                        {active.status} · {active.dir}
                      </span>
                    ) : (
                      <span className={`truncate ${getStageTextClass(stage.tone)}`}>
                        {stage.label}
                      </span>
                    )}
                    {s?.iwrz && (
                      <span
                        className={`shrink-0 font-mono text-[10px] font-semibold ${
                          s.iwrz.htfBias > 0
                            ? 'text-[#00E5CC]'
                            : s.iwrz.htfBias < 0
                              ? 'text-[#FF3B5C]'
                              : 'text-[#5b6b82]'
                        }`}
                      >
                        {s.iwrz.htfBias > 0
                          ? `▲ D1 ${s.iwrz.htfStrength}%`
                          : s.iwrz.htfBias < 0
                            ? `▼ D1 ${s.iwrz.htfStrength}%`
                            : '— D1'}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[#5b6b82]">
                    {symClosed} closed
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

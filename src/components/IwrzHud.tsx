import React from 'react';
import { formatPrice } from '../engine/crtModel';
import type { IwrzMtfHud, IwrzTfSummary, IwrzTrend } from '../types/scanner';

interface IwrzHudProps {
  hud: IwrzMtfHud;
}

function biasBadge(bias: IwrzTrend) {
  if (bias > 0) return { label: '▲ Bull', cls: 'bg-[#00E5CC]/20 text-[#00E5CC] border-[#00E5CC]/40' };
  if (bias < 0) return { label: '▼ Bear', cls: 'bg-[#FF3B5C]/20 text-[#FF3B5C] border-[#FF3B5C]/40' };
  return { label: '— Flat', cls: 'bg-[#1b2535] text-[#8da0b8] border-[#26344a]' };
}

function strengthBars(value: number): string {
  const filled = Math.round(Math.min(100, Math.max(0, value)) / 20);
  let s = '';
  for (let i = 1; i <= 5; i++) s += i <= filled ? '▰' : '▱';
  return s;
}

function zoneStateLabel(state: 0 | 1 | 2 | 3) {
  if (state === 1) return { label: 'IN ZONE', cls: 'text-[#F5C542] font-bold' };
  if (state === 2) return { label: 'TP1 HIT', cls: 'text-[#A78BFA]' };
  if (state === 3) return { label: 'STOPPED', cls: 'text-[#E05260]' };
  return { label: 'WAIT', cls: 'text-[#8da0b8]' };
}

export const IwrzHud: React.FC<IwrzHudProps> = ({ hud }) => {
  const rows: Array<{ row: IwrzTfSummary; isChart: boolean }> = [
    { row: hud.h1, isChart: true },
    { row: hud.h4, isChart: false },
    { row: hud.d1, isChart: false },
  ];

  const bullDots = Array.from({ length: hud.totalVotes }, (_, i) =>
    i < hud.bullVotes ? '●' : '○'
  ).join('');
  const bearDots = Array.from({ length: hud.totalVotes }, (_, i) =>
    i < hud.bearVotes ? '●' : '○'
  ).join('');

  const verdictBg =
    hud.htfBias > 0
      ? 'bg-[#00E5CC] text-[#0A0A0A]'
      : hud.htfBias < 0
        ? 'bg-[#FF3B5C] text-white'
        : 'bg-[#2c3448] text-[#e8edf5]';

  return (
    <section
      className="rounded-xl border border-[#2c2c52]/60 bg-[#0B0B18] overflow-hidden"
      aria-label="Multi-Timeframe Structure HUD"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#161634] px-4 py-2.5">
        <span className="text-xs font-bold tracking-wide text-[#D8D8FF]">
          ◆ MULTI-TF STRUCTURE (IWRZ)
        </span>
        {hud.priceInGoldenZoneTfs.length > 0 && (
          <span className="rounded border border-[#F5C542]/50 bg-[#F5C542]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#F5C542]">
            IN GOLDEN ZONE: {hud.priceInGoldenZoneTfs.join(' · ')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-0 lg:grid-cols-12">
        {/* Left: MTF Table matching Pine HUD */}
        <div className="min-w-0 border-b border-[#1f223d] lg:col-span-6 lg:border-b-0 lg:border-r">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-[#111226] text-[10px] font-semibold tracking-wider text-[#6E6E9A]">
                <th className="w-[34%] px-2 py-2 text-left sm:px-3.5">TF</th>
                <th className="w-[26%] px-1.5 py-2 text-center sm:px-3">BIAS</th>
                <th className="w-[40%] px-2 py-2 text-center sm:px-3.5">STRENGTH</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ row, isChart }, idx) => {
                const badge = biasBadge(row.bias);
                const counter = isChart && hud.htfBias !== 0 && row.bias * hud.htfBias < 0;
                const barColor =
                  row.bias > 0 ? 'text-[#00E5CC]' : row.bias < 0 ? 'text-[#FF3B5C]' : 'text-[#8888AA]';
                return (
                  <tr
                    key={row.tf}
                    className={idx % 2 === 0 ? 'bg-[#0B0B18]' : 'bg-[#12122A]'}
                  >
                    <td
                      className={`break-words px-2 py-2 font-mono text-[11px] font-semibold sm:px-3.5 sm:text-xs ${
                        counter ? 'text-[#F5A623]' : 'text-[#B8B8DA]'
                      }`}
                    >
                      {row.tf}
                      {isChart
                        ? counter
                          ? ' ▸ pullback'
                          : ' ▸'
                        : row.tf === 'H4'
                          ? ' (ref)'
                          : ' ★'}
                    </td>
                    <td className="px-1.5 py-2 text-center sm:px-3">
                      <span
                        className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-semibold sm:px-2 sm:text-[11px] ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td className={`px-2 py-2 text-center font-mono text-[10px] sm:px-3.5 sm:text-[11px] ${barColor}`}>
                      {strengthBars(row.strength)}{' '}
                      <span className="ml-0.5 text-[10px] text-[#8da0b8]">{row.strength}%</span>
                    </td>
                  </tr>
                );
              })}
              <tr className="border-t border-[#1f223d] bg-[#111226] text-[10px] font-mono sm:text-[11px]">
                <td className="px-2 py-1.5 text-[10px] font-semibold tracking-wider text-[#6E6E9A] sm:px-3.5">
                  ALIGN (D1)
                </td>
                <td
                  className={`px-1.5 py-1.5 text-center sm:px-3 ${
                    hud.bullVotes > 0 ? 'text-[#00E5CC]' : 'text-[#55556E]'
                  }`}
                >
                  {bullDots} ▲
                </td>
                <td
                  className={`px-2 py-1.5 text-center sm:px-3.5 ${
                    hud.bearVotes > 0 ? 'text-[#FF3B5C]' : 'text-[#55556E]'
                  }`}
                >
                  {bearDots} ▼
                </td>
              </tr>
            </tbody>
          </table>

          <div className={`px-3.5 py-2 text-center text-xs font-bold tracking-wide ${verdictBg}`}>
            {hud.verdict}
          </div>
          <div className="bg-[#111226] px-3.5 py-2 font-mono text-xs text-[#B8B8DA]">
            ↳ PLAN: <span className="font-semibold text-[#e8edf5]">{hud.plan}</span>
            {hud.htfBias !== 0 && (
              <span className="ml-2 text-[10px] text-[#6E6E9A]">
                (D1 ADX {hud.htfStrength}% · H4 ignored)
              </span>
            )}
          </div>
        </div>

        {/* Right: Active 0.382–0.618 Golden / Reversal Zones */}
        <div className="p-3.5 lg:col-span-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#6E6E9A]">
            <span>Golden / Reversal Zones (0.382 – 0.618)</span>
            <span>Impulse Score ≥ 55</span>
          </div>
          <div className="space-y-2">
            {rows.map(({ row }) => {
              const z = row.activeZone;
              if (!z) {
                return (
                  <div
                    key={row.tf}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1f223d] bg-[#101124] px-3 py-2 text-xs text-[#5b6b82]"
                  >
                    <span className="font-mono font-semibold text-[#8da0b8]">{row.tf}</span>
                    <span>No qualified impulse leg yet ({row.pivotCount} pivots)</span>
                  </div>
                );
              }
              const st = zoneStateLabel(z.state);
              const isBuy = z.side > 0;
              return (
                <div
                  key={row.tf}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    z.state === 1
                      ? 'border-[#F5C542]/50 bg-[#201b0c]'
                      : 'border-[#1f223d] bg-[#101124]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#e8edf5]">{row.tf}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          isBuy
                            ? 'bg-[#00E5CC]/15 text-[#00E5CC]'
                            : 'bg-[#FF3B5C]/15 text-[#FF3B5C]'
                        }`}
                      >
                        {isBuy ? 'BUY ZONE' : 'SELL ZONE'}
                      </span>
                      <span className="font-mono text-[10px] text-[#6E6E9A]">
                        Q:{z.score}
                      </span>
                    </div>
                    <span className={`font-mono text-[10px] ${st.cls}`}>{st.label}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                    <span className="text-[#F5C542]">
                      {formatPrice(z.zLo)} – {formatPrice(z.zHi)}
                    </span>
                    <span className="text-[#8da0b8]">
                      TP1 {formatPrice(z.tp1)} · SL {formatPrice(z.sl)}
                      {z.rr != null ? ` · R:R ${z.rr.toFixed(1)}` : ''}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

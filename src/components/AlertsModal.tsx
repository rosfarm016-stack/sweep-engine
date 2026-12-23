import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, Loader2, Send, ShieldAlert, X } from 'lucide-react';

import type {
  DailyModelSettings,
  IfvgModelSettings,
  TimeFactorModelSettings,
} from '../types/scanner';
import { getDailyPresetTargets } from '../engine/h1DailyModel';

export interface AlertPreferences {
  enabled: boolean;
  crtSetups: boolean;
  crtLive: boolean;
  weeklySetups: boolean;
  weeklyLive: boolean;
  dailySetups: boolean;
  dailyLive: boolean;
  ifvgSetups: boolean;
  ifvgLive: boolean;
  timeFactorSetups: boolean;
  timeFactorLive: boolean;
  testingFvgD1: boolean;
  brokenFvgD1: boolean;
}

export interface SentAlertRecord {
  id: string;
  sentAt: number;
  kind:
    | 'crt-setup'
    | 'crt-live'
    | 'weekly-setup'
    | 'weekly-live'
    | 'daily-setup'
    | 'daily-live'
    | 'ifvg-setup'
    | 'ifvg-live'
    | 'tf-setup'
    | 'tf-live'
    | 'testing-fvg-d1'
    | 'broken-fvg-d1'
    | 'test';
  title: string;
  detail: string;
  delivered: boolean;
  error?: string;
}

export interface ServerAlertsStatus {
  status: 'connecting' | 'live' | 'reconnecting';
  telegramConfigured: boolean;
  armed: boolean;
  readySymbols: number;
  totalSymbols: number;
  lastScanAt: number | null;
  pendingRetries?: number;
  activeCounts: {
    crtPending: number;
    crtLive: number;
    weeklyPending: number;
    weeklyLive: number;
    dailyPending: number;
    dailyLive: number;
    ifvgPending?: number;
    ifvgLive?: number;
    timeFactorPending?: number;
    timeFactorLive?: number;
  };
  dailySettings?: DailyModelSettings;
  ifvgSettings?: IfvgModelSettings;
  timeFactorSettings?: TimeFactorModelSettings;
  preferences: AlertPreferences;
  recentAlerts: SentAlertRecord[];
}

interface AlertsModalProps {
  onClose: () => void;
  onStatusUpdate: (status: ServerAlertsStatus) => void;
}

function formatUtcTime(epochSec: number | null): string {
  if (!epochSec || !Number.isFinite(epochSec)) return '—';
  return new Date(epochSec * 1000).toISOString().replace('T', ' ').slice(5, 19) + ' UTC';
}

const TOGGLE_ITEMS: Array<{
  key: Exclude<keyof AlertPreferences, 'enabled'>;
  label: string;
  description: string;
}> = [
  {
    key: 'crtSetups',
    label: 'CRT H1 Current Setups',
    description: 'Alert when a new filtered CRT H1 setup appears under Current Setups',
  },
  {
    key: 'crtLive',
    label: 'CRT H1 Live Trades',
    description: 'Alert the moment price enters a CRT H1 setup',
  },
  {
    key: 'weeklySetups',
    label: 'H4 PWH/PWL Current Setups',
    description: 'Alert once a reversal-body sweep confirms M15 CISD and furthest FVG',
  },
  {
    key: 'weeklyLive',
    label: 'H4 PWH/PWL Live Trades',
    description: 'Alert the moment price touches the furthest M15 FVG entry',
  },
  {
    key: 'dailySetups',
    label: 'H1 PDH/PDL Current Setups',
    description: 'Alert once an exhaustion-day sweep confirms M5 CISD and furthest FVG',
  },
  {
    key: 'dailyLive',
    label: 'H1 PDH/PDL Live Trades',
    description: 'Alert the moment price touches the furthest M5 FVG entry (0.5/1/1.5w)',
  },
  {
    key: 'ifvgSetups',
    label: 'M15 A+ iFVG Forming Setups',
    description: 'Alert when an open M15 candle is breaking a singular iFVG awaiting close',
  },
  {
    key: 'ifvgLive',
    label: 'M15 A+ iFVG Live Trades',
    description: 'Alert when a closed M15 candle confirms an A+ iFVG entry (respects active M15 A+ filters)',
  },
  {
    key: 'timeFactorSetups',
    label: 'Time Factor Pending Pullbacks',
    description: 'Alert when an M15 body-close break confirms FVG + iFVG Flip awaiting 50% fill',
  },
  {
    key: 'timeFactorLive',
    label: 'Time Factor Live Trades',
    description: 'Alert when price fills the 50% pullback midpoint entry (1/2/3R · BE @ TP1)',
  },
  {
    key: 'testingFvgD1',
    label: 'D1 Testing FVGs (Prem/Disc)',
    description: 'Alert when live price tests an unbroken D1 FVG in Premium or Discount zone',
  },
  {
    key: 'brokenFvgD1',
    label: 'D1 Broken FVGs (Prem/Disc)',
    description: 'Alert when a confirmed D1 candle closes through a D1 FVG',
  },
];

export function AlertsModal({ onClose, onStatusUpdate }: AlertsModalProps) {
  const [data, setData] = useState<ServerAlertsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<keyof AlertPreferences | null>(null);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const onStatusUpdateRef = useRef(onStatusUpdate);
  useEffect(() => {
    onStatusUpdateRef.current = onStatusUpdate;
  }, [onStatusUpdate]);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/alerts/status', { cache: 'no-store' });
      if (!res.ok) throw new Error('Unable to reach server scanner');
      const json = (await res.json()) as ServerAlertsStatus;
      setData(json);
      setFeedback((prev) =>
        prev?.text === 'Could not reach the background scanner right now.' ? null : prev
      );
      onStatusUpdateRef.current(json);
    } catch {
      setFeedback({ kind: 'err', text: 'Could not reach the background scanner right now.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const id = window.setInterval(() => void loadStatus(), 15000);
    return () => window.clearInterval(id);
  }, [loadStatus]);

  const handleToggle = async (key: keyof AlertPreferences) => {
    if (!data || savingKey) return;
    const nextValue = !data.preferences[key];
    setSavingKey(key);
    setFeedback(null);
    try {
      const res = await fetch('/api/alerts/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: nextValue }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        status?: ServerAlertsStatus;
      };
      if (!res.ok || !json.ok || !json.status) {
        throw new Error(json.error ?? 'Could not save alert preference');
      }
      setData(json.status);
      onStatusUpdateRef.current(json.status);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update alert setting.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  const handleSendTest = async () => {
    if (testing) return;
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        status?: ServerAlertsStatus;
      };
      if (json.status) {
        setData(json.status);
        onStatusUpdateRef.current(json.status);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? 'Failed to deliver test alert');
      }
      setFeedback({ kind: 'ok', text: 'Test message sent to your Telegram chat.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to deliver test alert.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="alerts-modal-title"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#1b2535] bg-[#0b0f17] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[#1b2535] bg-[#0b0f17] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="h-4 w-4 shrink-0 text-[#00E5CC]" />
            <h2 id="alerts-modal-title" className="truncate text-sm font-bold text-[#e8edf5]">
              Server-Side Telegram Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-1.5 text-[#8da0b8] transition-colors hover:border-[#2c3c55] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3b82f6]"
            aria-label="Close alerts modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#8da0b8]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Checking background scanner…</span>
            </div>
          ) : data ? (
            <>
              {/* Background scanner status summary */}
              <div className="rounded-lg border border-[#1b2535] bg-[#0f1520] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        data.status === 'live'
                          ? 'bg-[#22c28a]'
                          : data.status === 'reconnecting'
                            ? 'bg-[#f5b942]'
                            : 'bg-[#5b6b82]'
                      }`}
                    />
                    <span className="text-xs font-semibold text-[#e8edf5]">
                      24/7 Server Scanner ·{' '}
                      {data.status === 'live'
                        ? 'Live'
                        : data.status === 'reconnecting'
                          ? 'Reconnecting'
                          : 'Connecting'}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-[#8da0b8]">
                    {data.readySymbols}/{data.totalSymbols} markets ·{' '}
                    {data.armed ? 'Monitoring' : 'Priming…'}
                  </span>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#8da0b8]">
                  Runs on the server even when your browser or tab is closed. Scans all 18 markets
                  and sends Telegram messages only for newly confirmed setups and live entries.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#cbd5e1]">
                  <span>
                    CRT: {data.activeCounts.crtPending} setup · {data.activeCounts.crtLive} live
                  </span>
                  <span>
                    H4: {data.activeCounts.weeklyPending} setup · {data.activeCounts.weeklyLive}{' '}
                    live
                  </span>
                  <span>
                    PDHL: {data.activeCounts.dailyPending ?? 0} setup ·{' '}
                    {data.activeCounts.dailyLive ?? 0} live
                  </span>
                  <span>
                    iFVG: {data.activeCounts.ifvgPending ?? 0} forming ·{' '}
                    {data.activeCounts.ifvgLive ?? 0} live
                  </span>
                  <span>
                    TF: {data.activeCounts.timeFactorPending ?? 0} setup ·{' '}
                    {data.activeCounts.timeFactorLive ?? 0} live
                  </span>
                  <span className="text-[#8da0b8]">Last scan: {formatUtcTime(data.lastScanAt)}</span>
                  {(data.pendingRetries ?? 0) > 0 && (
                    <span className="text-[#f5b942]">
                      Retrying: {data.pendingRetries}
                    </span>
                  )}
                </div>
                {data.dailySettings && (
                  <p className="mt-2 border-t border-[#1b2535] pt-2 font-mono text-[10px] text-[#fde68a]">
                    Active PDHL Alerts:{' '}
                    {getDailyPresetTargets(data.dailySettings.exitPreset).shortLabel} ·{' '}
                    {data.dailySettings.exhaustionOnly ? 'Exhaustion ON' : 'All D1'} ·{' '}
                    {data.dailySettings.minPrevD1RangeAtr >= 0.7 ? 'D1 ≥ 0.7× ATR' : 'Any D1 range'}{' '}
                    · {data.dailySettings.bufferAtr.toFixed(1)}× SL ·{' '}
                    {data.dailySettings.skipWithHtf !== false ? 'Skip With HTF · ' : ''}
                    {(data.dailySettings.maxFvgAtr ?? 0) > 0
                      ? `FVG < ${(data.dailySettings.maxFvgAtr ?? 0).toFixed(1)}× · `
                      : ''}
                    {(data.dailySettings.maxRiskAtr ?? 0) > 0
                      ? `Risk < ${(data.dailySettings.maxRiskAtr ?? 0).toFixed(1)}× · `
                      : ''}
                    {data.dailySettings.forexOnly ? 'Forex Only' : 'All 18'}
                  </p>
                )}
                {data.ifvgSettings && (
                  <p className="mt-1.5 font-mono text-[10px] text-[#fbcfe8]">
                    Active M15 A+ iFVG:{' '}
                    {data.ifvgSettings.enabled ? 'ON' : 'OFF'} ·{' '}
                    {data.ifvgSettings.requireIwrzD1 ? 'IWRZ D1 · ' : ''}
                    {data.ifvgSettings.minDelivSizeAtr > 0
                      ? `Deliv ≥ ${data.ifvgSettings.minDelivSizeAtr.toFixed(2)}× · `
                      : ''}
                    {data.ifvgSettings.maxRiskAtr > 0
                      ? `Risk ≤ ${data.ifvgSettings.maxRiskAtr.toFixed(1)}×`
                      : 'Any Risk'}
                    {data.ifvgSettings.sniperOnly ? ' · Sniper Overlap' : ' · All A+'}
                    {data.ifvgSettings.skipWithHtf ? ' · Skip With HTF' : ''}
                    {data.ifvgSettings.minPrevD1RangeAtr >= 0.7 ? ' · D1 ≥ 0.7×' : ''}
                  </p>
                )}
                {data.timeFactorSettings && (
                  <p className="mt-1.5 font-mono text-[10px] text-[#bae6fd]">
                    Active Time Factor:{' '}
                    {data.timeFactorSettings.enabled ? 'ON' : 'OFF'} ·{' '}
                    {data.timeFactorSettings.realMarketsOnly ? 'Real Markets (11)' : 'All 18'} ·{' '}
                    {data.timeFactorSettings.hours3To6Only ? 'H3–6 · ' : 'All Hrs · '}
                    {data.timeFactorSettings.requireStrongBody ? 'Body ≥50% · ' : ''}
                    {data.timeFactorSettings.requireFvgOnBreak ? 'FVG · ' : ''}
                    {data.timeFactorSettings.requireIfvgFlip ? 'iFVG Flip · ' : ''}
                    {data.timeFactorSettings.requireIwrzD1 ? 'IWRZ D1' : 'No IWRZ gate'}
                  </p>
                )}
              </div>

              {/* Telegram configuration banner */}
              {data.telegramConfigured ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#22c28a]/30 bg-[#22c28a]/10 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#7ef0c4]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Telegram bot connected via server secrets</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSendTest()}
                    disabled={testing}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#22c28a]/50 bg-[#0f1520] px-3 py-1.5 text-xs font-semibold text-[#e8edf5] transition-colors hover:bg-[#162133] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {testing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{testing ? 'Sending…' : 'Send Test Alert'}</span>
                  </button>
                </div>
              ) : (
                <div className="rounded-lg border border-[#f5b942]/35 bg-[#f5b942]/10 p-3.5">
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#f5b942]" />
                    <div className="min-w-0 space-y-1.5 text-[11px] leading-relaxed text-[#e8edf5]">
                      <p className="font-semibold text-[#f7cb6a]">
                        Connect your Telegram bot in Settings → Secrets
                      </p>
                      <p className="text-[#cbd5e1]">
                        For security, bot credentials stay strictly on the server. Add these two
                        secrets in your app environment, then restart or redeploy:
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4 text-[#cbd5e1]">
                        <li>
                          <code className="rounded bg-[#0b0f17] px-1 py-0.5 text-[#00E5CC]">
                            TELEGRAM_BOT_TOKEN
                          </code>{' '}
                          — from <span className="font-medium">@BotFather</span>
                        </li>
                        <li>
                          <code className="rounded bg-[#0b0f17] px-1 py-0.5 text-[#00E5CC]">
                            TELEGRAM_CHAT_ID
                          </code>{' '}
                          — your chat or channel ID (message your bot first)
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    feedback.kind === 'ok'
                      ? 'border-[#22c28a]/35 bg-[#22c28a]/10 text-[#7ef0c4]'
                      : 'border-[#ef4444]/35 bg-[#ef4444]/10 text-[#fca5a5]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {/* Alert toggles */}
              <div className="rounded-lg border border-[#1b2535] bg-[#0f1520] divide-y divide-[#1b2535]">
                <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#e8edf5]">Enable Telegram Alerts</p>
                    <p className="text-[11px] text-[#8da0b8]">
                      Master switch for all server-sent notifications
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={data.preferences.enabled}
                    disabled={savingKey !== null}
                    onClick={() => void handleToggle('enabled')}
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                      data.preferences.enabled ? 'bg-[#00E5CC]' : 'bg-[#2c3c55]'
                    } disabled:opacity-60`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#0b0f17] transition-transform ${
                        data.preferences.enabled ? 'left-[18px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                {TOGGLE_ITEMS.map((item) => {
                  const checked = data.preferences[item.key];
                  return (
                    <div
                      key={item.key}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${
                        data.preferences.enabled ? '' : 'opacity-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#e8edf5]">{item.label}</p>
                        <p className="text-[11px] text-[#8da0b8]">{item.description}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        disabled={savingKey !== null || !data.preferences.enabled}
                        onClick={() => void handleToggle(item.key)}
                        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                          checked && data.preferences.enabled ? 'bg-[#3b82f6]' : 'bg-[#2c3c55]'
                        } disabled:cursor-not-allowed`}
                      >
                        <span
                          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                            checked ? 'left-[18px]' : 'left-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Recent alerts log */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#8da0b8]">
                  Recent Sent Alerts
                </h3>
                {data.recentAlerts.length === 0 ? (
                  <p className="rounded-lg border border-[#1b2535] bg-[#0f1520] px-3.5 py-3 text-xs text-[#8da0b8]">
                    No alerts sent yet since the server started. Existing setups are skipped during
                    startup priming so you won’t be spammed.
                  </p>
                ) : (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-[#1b2535] bg-[#0f1520] divide-y divide-[#1b2535]">
                    {data.recentAlerts.map((alert) => (
                      <div key={`${alert.id}-${alert.sentAt}`} className="px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-medium text-[#e8edf5]">
                            {alert.title}
                          </span>
                          <span
                            className={`shrink-0 text-[10px] font-semibold ${
                              alert.delivered ? 'text-[#22c28a]' : 'text-[#ef4444]'
                            }`}
                          >
                            {alert.delivered ? 'Delivered' : 'Failed'}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 text-[11px] text-[#8da0b8]">
                          <span className="break-words">{alert.detail}</span>
                          <span className="shrink-0">{formatUtcTime(alert.sentAt)}</span>
                        </div>
                        {alert.error && (
                          <p className="mt-1 text-[11px] text-[#fca5a5] break-words">
                            {alert.error}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="py-6 text-center text-xs text-[#8da0b8]">
              Background alert service is unavailable.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

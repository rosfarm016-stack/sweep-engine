import {
  DEFAULT_DERIV_WS_URL,
  DEFAULT_MODEL_FILTERS,
  SYMS,
  createInitialSymbolState,
  getActiveSetups,
  scanSymbol,
} from '../src/engine/crtModel.ts';
import { getWeeklyActiveSetups, scanWeeklySymbol } from '../src/engine/h4WeeklyModel.ts';
import { getDailyActiveSetups, scanDailySymbol } from '../src/engine/h1DailyModel.ts';
import { getIfvgActiveSetups, scanIfvgSymbol } from '../src/engine/m15IfvgModel.ts';
import { getTimeFactorActiveSetups, scanTimeFactorSymbol } from '../src/engine/timeFactorModel.ts';
import {
  attachLeoToCrtSetups,
  attachLeoToDailySetups,
  attachLeoToIfvgSetups,
  attachLeoToTimeFactorSetups,
  attachLeoToWeeklySetups,
} from '../src/engine/leoConfluence.ts';
import { computeBrokenFvgs, computeTestingFvgs } from '../src/engine/obtEngine.ts';
import type {
  Candle,
  DailyModelSettings,
  IfvgModelSettings,
  SymbolMeta,
  SymbolState,
  TimeFactorModelSettings,
} from '../src/types/scanner.ts';
import {
  getAlertPreferences,
  getDailyAlertSettings,
  getIfvgAlertSettings,
  getTimeFactorAlertSettings,
  getRecentAlerts,
  isTelegramConfigured,
  sendBrokenFvgAlert,
  sendCrtLiveAlert,
  sendCrtSetupAlert,
  sendDailyLiveAlert,
  sendDailySetupAlert,
  sendIfvgLiveAlert,
  sendIfvgSetupAlert,
  sendTimeFactorLiveAlert,
  sendTimeFactorSetupAlert,
  sendTestingFvgAlert,
  sendWeeklyLiveAlert,
  sendWeeklySetupAlert,
  type AlertPreferences,
  type SentAlertRecord,
} from './telegramAlerts.ts';

interface HistoryPageConfig {
  gran: number;
  maxCandles: number;
  pageSize: number;
  key: 'd1' | 'h4' | 'h1' | 'm15' | 'm5';
  maxPages: number;
}

const TF_CONFIG: HistoryPageConfig[] = [
  { gran: 86400, maxCandles: 200, pageSize: 200, key: 'd1', maxPages: 1 },
  { gran: 14400, maxCandles: 500, pageSize: 500, key: 'h4', maxPages: 1 },
  { gran: 3600, maxCandles: 800, pageSize: 800, key: 'h1', maxPages: 1 },
  { gran: 900, maxCandles: 6500, pageSize: 2000, key: 'm15', maxPages: 4 },
  { gran: 300, maxCandles: 6500, pageSize: 2000, key: 'm5', maxPages: 4 },
];

const SOCKET_COUNT = 2;
const RECONNECT_DELAY_MS = 5000;
const STAGGER_MS = 450;
const ARM_TIMEOUT_MS = 60_000;
const MAX_SEEN_IDS = 10000;
const STALE_SOCKET_MS = 70_000;
const REPROBE_CLOSED_MS = 10 * 60_000;
const D1_REFRESH_MS = 30 * 60_000;
const MAX_ALERT_RETRY_ROUNDS = 5;
const MAX_BROKEN_FVG_ALERT_AGE_BARS = 2;

export interface BackgroundScannerSnapshot {
  status: 'connecting' | 'live' | 'reconnecting';
  telegramConfigured: boolean;
  armed: boolean;
  readySymbols: number;
  totalSymbols: number;
  lastScanAt: number | null;
  pendingRetries: number;
  activeCounts: {
    crtPending: number;
    crtLive: number;
    weeklyPending: number;
    weeklyLive: number;
    dailyPending: number;
    dailyLive: number;
    ifvgPending: number;
    ifvgLive: number;
    timeFactorPending: number;
    timeFactorLive: number;
  };
  dailySettings: DailyModelSettings;
  ifvgSettings: IfvgModelSettings;
  timeFactorSettings: TimeFactorModelSettings;
  preferences: AlertPreferences;
  recentAlerts: SentAlertRecord[];
}

function parseCandle(raw: {
  epoch?: number | string;
  open?: number | string;
  high?: number | string;
  low?: number | string;
  close?: number | string;
}): Candle | null {
  const t = Number(raw.epoch);
  const o = Number(raw.open);
  const h = Number(raw.high);
  const l = Number(raw.low);
  const c = Number(raw.close);
  if (![t, o, h, l, c].every(Number.isFinite)) return null;
  return { t, o, h, l, c };
}

function mergeCandles(existing: Candle[], incoming: Candle[], maxLen: number): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of existing) map.set(c.t, c);
  for (const c of incoming) map.set(c.t, c);
  const sorted = Array.from(map.values()).sort((a, b) => a.t - b.t);
  return sorted.length > maxLen ? sorted.slice(sorted.length - maxLen) : sorted;
}

function upsertOhlc(list: Candle[], candle: Candle, maxLen: number): Candle[] {
  if (list.length === 0) return [candle];
  const last = list[list.length - 1];
  if (last.t === candle.t) {
    return [...list.slice(0, -1), candle];
  }
  if (candle.t > last.t) {
    const next = [...list, candle];
    return next.length > maxLen ? next.slice(next.length - maxLen) : next;
  }
  return list;
}

function isClosedMarketError(err: { code?: string; message?: string } | undefined): boolean {
  if (!err) return false;
  return (
    err.code === 'MarketIsClosed' ||
    (typeof err.message === 'string' && /market is presently closed/i.test(err.message))
  );
}

class BackgroundScanner {
  private readonly states: Record<string, SymbolState> = {};
  private readonly dirty = new Set<string>();
  private readonly sockets: Array<WebSocket | null> = [];
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly seenIds = new Set<string>();
  private readonly inFlightIds = new Set<string>();
  private readonly retryMeta = new Map<string, { attempts: number; nextAt: number }>();
  private readonly primedCrtDaily = new Set<string>();
  private readonly primedWeekly = new Set<string>();
  private readonly primedIfvg = new Set<string>();
  private readonly primedTimeFactor = new Set<string>();
  private readonly primedTestFvgD1 = new Set<string>();
  private readonly primedD1Fvg = new Set<string>();
  private readonly socketStates: Array<'connecting' | 'live' | 'reconnecting'> = [
    'connecting',
    'connecting',
  ];
  private started = false;
  private stopped = false;
  private armed = false;
  private startedAt = 0;
  private lastScanAt: number | null = null;
  private lastM5Bucket = Math.floor(Date.now() / 300000);
  private lastIfvgEnabled = getIfvgAlertSettings().enabled;
  private lastTfEnabled = getTimeFactorAlertSettings().enabled;
  private flushTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    for (const meta of SYMS) {
      this.states[meta.code] = createInitialSymbolState();
    }
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.stopped = false;
    this.startedAt = Date.now();

    const groups = this.partitionSymbols();
    groups.forEach((group, idx) => this.connectSocket(idx, group));

    // Periodic evaluation flush + 5-minute candle close boundary rescan
    this.flushTimer = setInterval(() => this.flush(), 2000);
  }

  stop(): void {
    this.stopped = true;
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
    for (let i = 0; i < this.sockets.length; i++) {
      const ws = this.sockets[i];
      this.sockets[i] = null;
      if (ws) {
        try {
          ws.close();
        } catch {
          // ignore close error
        }
      }
    }
  }

  private partitionSymbols(): SymbolMeta[][] {
    const half = Math.ceil(SYMS.length / SOCKET_COUNT);
    return [SYMS.slice(0, half), SYMS.slice(half)];
  }

  private rememberId(id: string): void {
    this.seenIds.add(id);
    if (this.seenIds.size > MAX_SEEN_IDS) {
      const oldest = this.seenIds.values().next().value;
      if (oldest) this.seenIds.delete(oldest);
    }
  }

  private connectSocket(socketIdx: number, group: SymbolMeta[]): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(DEFAULT_DERIV_WS_URL);
    } catch {
      this.socketStates[socketIdx] = 'reconnecting';
      this.scheduleReconnect(socketIdx, group);
      return;
    }

    this.sockets[socketIdx] = ws;
    const reqMeta = new Map<
      string,
      {
        code: string;
        cfg: HistoryPageConfig;
        end: string | number;
        depth: number;
        noSub?: boolean;
        probe?: boolean;
        retries?: number;
      }
    >();
    const closedSymbols = new Set<string>();
    const loadedFollowups = new Set<string>();
    const socketTimers = new Set<ReturnType<typeof setTimeout>>();
    const scheduleSocketTimer = (fn: () => void, ms: number) => {
      const timer = setTimeout(() => {
        socketTimers.delete(timer);
        this.timers.delete(timer);
        if (this.stopped) return;
        fn();
      }, ms);
      socketTimers.add(timer);
      this.timers.add(timer);
      return timer;
    };
    let seq = 1;

    const sendHistory = (
      code: string,
      cfg: HistoryPageConfig,
      end: string | number,
      depth: number,
      noSub = false,
      probe = false,
      retries = 0
    ) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const shouldSkipSub = noSub || cfg.key === 'd1' || closedSymbols.has(code);
      const passthrough = `bg_${socketIdx}_${seq++}`;
      reqMeta.set(passthrough, { code, cfg, end, depth, noSub: shouldSkipSub, probe, retries });
      const payload: Record<string, unknown> = {
        ticks_history: code,
        adjust_start_time: 1,
        count: cfg.pageSize,
        end,
        granularity: cfg.gran,
        style: 'candles',
        passthrough: { bgId: passthrough },
      };
      if (depth === 0 && !shouldSkipSub) {
        payload.subscribe = 1;
      }
      ws.send(JSON.stringify(payload));
    };

    const sendFollowupTimeframes = (code: string) => {
      if (loadedFollowups.has(code)) return;
      loadedFollowups.add(code);
      const others = TF_CONFIG.filter((c) => c.key !== 'h1');
      others.forEach((cfg, idx) => {
        scheduleSocketTimer(() => {
          sendHistory(code, cfg, 'latest', 0, cfg.key === 'd1' || closedSymbols.has(code));
        }, idx * 220);
      });
    };

    let lastMessageAt = Date.now();

    const pingId = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastMessageAt > STALE_SOCKET_MS) {
        try {
          ws.close();
        } catch {
          // ignore close error
        }
        return;
      }
      ws.send(JSON.stringify({ ping: 1 }));
    }, 25000);

    // Periodically re-probe closed weekend markets so live OHLC streaming resumes automatically at Sunday open
    const reprobeId = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN || closedSymbols.size === 0) return;
      const h1Cfg = TF_CONFIG.find((c) => c.key === 'h1')!;
      const list = Array.from(closedSymbols);
      list.forEach((code, idx) => {
        scheduleSocketTimer(() => {
          if (ws.readyState !== WebSocket.OPEN || !closedSymbols.has(code)) return;
          // Temporarily allow subscribe:1 probe for this market
          const passthrough = `bg_${socketIdx}_${seq++}`;
          reqMeta.set(passthrough, {
            code,
            cfg: h1Cfg,
            end: 'latest',
            depth: 0,
            noSub: false,
            probe: true,
            retries: 0,
          });
          ws.send(
            JSON.stringify({
              ticks_history: code,
              adjust_start_time: 1,
              count: h1Cfg.pageSize,
              end: 'latest',
              granularity: h1Cfg.gran,
              style: 'candles',
              subscribe: 1,
              passthrough: { bgId: passthrough },
            })
          );
        }, idx * 1500);
      });
    }, REPROBE_CLOSED_MS);

    // D1 uses non-subscribed history fetches, so refresh periodically to catch UTC daily closes.
    const d1RefreshId = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const d1Cfg = TF_CONFIG.find((c) => c.key === 'd1')!;
      group.forEach((meta, idx) => {
        scheduleSocketTimer(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          sendHistory(meta.code, d1Cfg, 'latest', 0, true);
        }, idx * 400);
      });
    }, D1_REFRESH_MS);

    ws.addEventListener('open', () => {
      lastMessageAt = Date.now();
      this.socketStates[socketIdx] = 'live';
      // Probe H1 first per symbol so closed markets (weekends) are detected once
      // without triggering Deriv's 1008 consecutive error disconnect.
      const h1Cfg = TF_CONFIG.find((c) => c.key === 'h1')!;
      group.forEach((meta, i) => {
        scheduleSocketTimer(() => {
          sendHistory(meta.code, h1Cfg, 'latest', 0, false, true);
        }, i * STAGGER_MS);
      });
    });

    ws.addEventListener('message', (event) => {
      lastMessageAt = Date.now();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const echoReq = msg.echo_req as { passthrough?: { bgId?: string } } | undefined;
      const pt = (msg.passthrough ?? echoReq?.passthrough) as { bgId?: string } | undefined;
      const info = pt?.bgId ? reqMeta.get(pt.bgId) : undefined;

      if (msg.error) {
        const errObj = msg.error as { code?: string; message?: string };
        if (pt?.bgId) reqMeta.delete(pt.bgId);
        if (info && info.depth === 0 && !info.noSub && isClosedMarketError(errObj)) {
          closedSymbols.add(info.code);
          const entry = this.states[info.code];
          // Only re-fetch unsubscribed on initial load; skip redundant 800-bar fetches during weekend re-probes.
          if (!entry || entry[info.cfg.key].length === 0) {
            sendHistory(info.code, info.cfg, 'latest', 0, true, info.probe, 0);
          } else if (info.probe) {
            sendFollowupTimeframes(info.code);
          }
          return;
        }
        const isRetryable =
          errObj?.code === 'RateLimit' ||
          errObj?.code === 'CallError' ||
          errObj?.code === 'InternalServerError';
        if (info && isRetryable && (info.retries ?? 0) < 3) {
          const nextRetry = (info.retries ?? 0) + 1;
          scheduleSocketTimer(() => {
            sendHistory(
              info.code,
              info.cfg,
              info.end,
              info.depth,
              info.noSub,
              info.probe,
              nextRetry
            );
          }, 2500 * nextRetry);
          return;
        }
        if (info) {
          const entry = this.states[info.code];
          if (entry) {
            // Only mark loaded on error if we already have data so periodic refreshes can retry and prime safely.
            if (info.cfg.key === 'd1' && entry.d1.length > 0) entry.loadedD1 = true;
            if (info.cfg.key === 'h4' && entry.h4.length > 0) entry.loadedH4 = true;
            if (info.cfg.key === 'h1' && entry.h1.length > 0) entry.loadedH1 = true;
            if (info.cfg.key === 'm15' && entry.m15.length > 0) entry.loadedM15 = true;
            if (info.cfg.key === 'm5' && entry.m5.length > 0) entry.loadedM5 = true;
            this.dirty.add(info.code);
          }
          if (info.probe) sendFollowupTimeframes(info.code);
        }
        return;
      }

      if (msg.msg_type === 'candles' && info && Array.isArray(msg.candles)) {
        const parsed = msg.candles
          .map((c) => parseCandle(c as Record<string, unknown>))
          .filter((c): c is Candle => c != null);
        const entry = this.states[info.code];
        let stillPaginating = false;
        if (entry) {
          const prevOldest = entry[info.cfg.key][0]?.t ?? Infinity;
          if (parsed.length > 0) {
            entry[info.cfg.key] = mergeCandles(entry[info.cfg.key], parsed, info.cfg.maxCandles);
            if (entry.px == null || (info.depth === 0 && info.cfg.key !== 'd1')) {
              entry.pv = entry.px;
              entry.px = entry[info.cfg.key][entry[info.cfg.key].length - 1].c;
            }
          }

          // Paginate older candles if needed before marking m5/m15 fully loaded
          if (parsed.length > 0) {
            const currentLen = entry[info.cfg.key].length;
            const oldest = parsed.reduce((min, c) => (c.t < min ? c.t : min), Infinity);
            const madeProgress = info.depth === 0 || oldest < prevOldest;
            if (
              madeProgress &&
              info.depth + 1 < info.cfg.maxPages &&
              currentLen < info.cfg.maxCandles &&
              parsed.length >= Math.min(info.cfg.pageSize, 500)
            ) {
              stillPaginating = true;
              scheduleSocketTimer(() => {
                sendHistory(info.code, info.cfg, oldest - 1, info.depth + 1, true);
              }, 350);
            }
          }

          if (info.cfg.key === 'd1') entry.loadedD1 = true;
          if (info.cfg.key === 'h4') entry.loadedH4 = true;
          if (info.cfg.key === 'h1') entry.loadedH1 = true;
          if (info.cfg.key === 'm15' && !stillPaginating) entry.loadedM15 = true;
          if (info.cfg.key === 'm5' && !stillPaginating) entry.loadedM5 = true;
          if (!stillPaginating || (entry.loadedM5 && entry.loadedM15)) {
            this.dirty.add(info.code);
          }
        }
        if (info.probe) {
          // If a previously closed market just returned live subscribed candles, upgrade all its feeds
          if (!info.noSub && closedSymbols.delete(info.code)) {
            loadedFollowups.delete(info.code);
          }
          sendFollowupTimeframes(info.code);
        }
        if (pt?.bgId) reqMeta.delete(pt.bgId);
        return;
      }

      if (msg.msg_type === 'ohlc' && msg.ohlc && typeof msg.ohlc === 'object') {
        const ohlc = msg.ohlc as Record<string, unknown>;
        const code = typeof ohlc.symbol === 'string' ? ohlc.symbol : undefined;
        const gran = Number(ohlc.granularity);
        const candle = parseCandle({
          epoch: ohlc.open_time as number | string,
          open: ohlc.open as number | string,
          high: ohlc.high as number | string,
          low: ohlc.low as number | string,
          close: ohlc.close as number | string,
        });
        if (!code || !candle || !this.states[code]) return;
        const entry = this.states[code];
        const cfg = TF_CONFIG.find((c) => c.gran === gran);
        if (!cfg) return;
        entry[cfg.key] = upsertOhlc(entry[cfg.key], candle, cfg.maxCandles);
        entry.pv = entry.px;
        entry.px = candle.c;
        this.dirty.add(code);
      }
    });

    const handleDisconnect = () => {
      clearInterval(pingId);
      clearInterval(reprobeId);
      clearInterval(d1RefreshId);
      for (const timer of socketTimers) {
        clearTimeout(timer);
        this.timers.delete(timer);
      }
      socketTimers.clear();
      if (this.sockets[socketIdx] !== ws) return;
      this.socketStates[socketIdx] = 'reconnecting';
      if (!this.stopped) {
        this.scheduleReconnect(socketIdx, group);
      }
    };

    ws.addEventListener('close', handleDisconnect);
    ws.addEventListener('error', () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // ignore close error
        }
      }
    });
  }

  private scheduleReconnect(socketIdx: number, group: SymbolMeta[]): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.stopped) return;
      this.connectSocket(socketIdx, group);
    }, RECONNECT_DELAY_MS);
    this.timers.add(timer);
  }

  private readySymbolCount(): number {
    let count = 0;
    for (const meta of SYMS) {
      const s = this.states[meta.code];
      if (s && s.loadedH1 && s.loadedM5 && s.loadedH4 && s.loadedM15 && s.loadedD1) count++;
    }
    return count;
  }

  refreshDailySettings(): void {
    const now = Date.now() / 1000;
    const dSettings = getDailyAlertSettings();
    for (const meta of SYMS) {
      const entry = this.states[meta.code];
      if (!entry) continue;
      if (entry.loadedH1 && entry.loadedM5) {
        const dRes = scanDailySymbol(meta.code, entry.h1, entry.m5, entry.d1, dSettings, now);
        entry.dailySet = attachLeoToDailySetups(dRes.setups, entry.m5, entry.h4, entry.d1, now);
        entry.dailyLevels = dRes.levels;
      }
      if (entry.loadedH1 || entry.loadedH4) {
        this.dirty.add(meta.code);
      }
    }
  }

  refreshIfvgSettings(): void {
    const now = Date.now() / 1000;
    const enabled = getIfvgAlertSettings().enabled;
    if (enabled && !this.lastIfvgEnabled) {
      this.primedIfvg.clear();
    }
    this.lastIfvgEnabled = enabled;
    for (const meta of SYMS) {
      const entry = this.states[meta.code];
      if (!entry) continue;
      if (entry.loadedM15 && entry.m15.length >= 65) {
        entry.ifvgSet = attachLeoToIfvgSetups(
          scanIfvgSymbol(meta.code, entry.m15, entry.d1, now, entry.h1),
          entry.m15,
          entry.h4,
          entry.d1,
          now
        );
      }
      if (entry.loadedM15) {
        this.dirty.add(meta.code);
      }
    }
  }

  refreshTimeFactorSettings(): void {
    const now = Date.now() / 1000;
    const enabled = getTimeFactorAlertSettings().enabled;
    if (enabled && !this.lastTfEnabled) {
      this.primedTimeFactor.clear();
    }
    this.lastTfEnabled = enabled;
    for (const meta of SYMS) {
      const entry = this.states[meta.code];
      if (!entry) continue;
      if (entry.loadedM15 && entry.m15.length >= 120) {
        entry.timeFactorSet = attachLeoToTimeFactorSetups(
          scanTimeFactorSymbol(meta.code, entry.m15, entry.h1, entry.h4, entry.d1, now),
          entry.m15,
          entry.h4,
          entry.d1,
          now
        );
      }
      if (entry.loadedM15) {
        this.dirty.add(meta.code);
      }
    }
  }

  private flush(): void {
    const nowMs = Date.now();
    const now = nowMs / 1000;
    const currentBucket = Math.floor(nowMs / 300000);
    if (currentBucket !== this.lastM5Bucket) {
      this.lastM5Bucket = currentBucket;
      for (const meta of SYMS) this.dirty.add(meta.code);
    }

    // Re-evaluate symbols that have failed alerts waiting for retry
    if (this.retryMeta.size > 0) {
      for (const meta of this.retryMeta.values()) {
        if (nowMs >= meta.nextAt) {
          for (const s of SYMS) this.dirty.add(s.code);
          break;
        }
      }
    }

    if (!this.armed && (this.readySymbolCount() >= SYMS.length || nowMs - this.startedAt >= ARM_TIMEOUT_MS)) {
      this.armed = true;
    }

    if (this.dirty.size === 0) return;
    const codes = Array.from(this.dirty);
    this.dirty.clear();

    const prefs = getAlertPreferences();
    const canSend = this.armed && prefs.enabled && isTelegramConfigured();

    const dispatchAlert = (
      id: string,
      symbolPrimed: boolean,
      enabledForType: boolean,
      sender: () => Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }>
    ) => {
      if (this.seenIds.has(id) || this.inFlightIds.has(id)) return;
      // Prime pre-existing signals silently on first complete scan of each symbol
      // even if that symbol finishes loading after ARM_TIMEOUT_MS.
      if (!this.armed || !symbolPrimed) {
        this.rememberId(id);
        return;
      }
      if (!canSend || !enabledForType) {
        this.retryMeta.delete(id);
        return;
      }
      const pending = this.retryMeta.get(id);
      if (pending && Date.now() < pending.nextAt) return;

      this.inFlightIds.add(id);
      void sender()
        .then((res) => {
          this.inFlightIds.delete(id);
          if (res.ok) {
            this.retryMeta.delete(id);
            this.rememberId(id);
            return;
          }
          if (res.nonRetryable) {
            this.retryMeta.delete(id);
            this.rememberId(id);
            return;
          }
          const attempts = (this.retryMeta.get(id)?.attempts ?? 0) + 1;
          if (attempts >= MAX_ALERT_RETRY_ROUNDS) {
            this.retryMeta.delete(id);
            this.rememberId(id);
            return;
          }
          const backoffMs = Math.min(attempts * 30_000, 180_000);
          this.retryMeta.set(id, { attempts, nextAt: Date.now() + backoffMs });
        })
        .catch(() => {
          this.inFlightIds.delete(id);
          const attempts = (this.retryMeta.get(id)?.attempts ?? 0) + 1;
          if (attempts < MAX_ALERT_RETRY_ROUNDS) {
            this.retryMeta.set(id, { attempts, nextAt: Date.now() + Math.min(attempts * 30_000, 180_000) });
          } else {
            this.retryMeta.delete(id);
            this.rememberId(id);
          }
        });
    };

    for (const code of codes) {
      const entry = this.states[code];
      const meta = SYMS.find((m) => m.code === code);
      if (!entry || !meta) continue;

      const crtDailyReady = entry.loadedH1 && entry.loadedM5;
      const weeklyReady = entry.loadedH4 && entry.loadedM15;

      if (crtDailyReady) {
        entry.set = attachLeoToCrtSetups(
          scanSymbol(code, entry.h1, entry.m5, now, entry.d1),
          entry.m5,
          entry.h4,
          entry.d1,
          now
        );
        const dRes = scanDailySymbol(
          code,
          entry.h1,
          entry.m5,
          entry.d1,
          getDailyAlertSettings(),
          now
        );
        entry.dailySet = attachLeoToDailySetups(dRes.setups, entry.m5, entry.h4, entry.d1, now);
        entry.dailyLevels = dRes.levels;
      }
      if (weeklyReady) {
        const res = scanWeeklySymbol(code, entry.h4, entry.m15, entry.d1, now);
        entry.weeklySet = attachLeoToWeeklySetups(
          res.setups,
          entry.m5,
          entry.m15,
          entry.h1,
          entry.h4,
          entry.d1,
          now
        );
        entry.weeklyLevels = res.levels;
      }
      if (entry.loadedM15 && entry.m15.length >= 65) {
        entry.ifvgSet = attachLeoToIfvgSetups(
          scanIfvgSymbol(code, entry.m15, entry.d1, now, entry.h1),
          entry.m15,
          entry.h4,
          entry.d1,
          now
        );
      }
      if (entry.loadedM15 && entry.m15.length >= 120) {
        entry.timeFactorSet = attachLeoToTimeFactorSetups(
          scanTimeFactorSymbol(code, entry.m15, entry.h1, entry.h4, entry.d1, now),
          entry.m15,
          entry.h4,
          entry.d1,
          now
        );
      }

      const skipWithHtf = getDailyAlertSettings().skipWithHtf;
      const crtFilters = { ...DEFAULT_MODEL_FILTERS, skipWithHtf };
      const isCrtDailyPrimed = this.primedCrtDaily.has(code);
      const isWeeklyPrimed = this.primedWeekly.has(code);

      const crtDailyPrimeReady = crtDailyReady && entry.loadedH4 && entry.loadedD1;
      const weeklyPrimeReady = weeklyReady && entry.loadedD1;
      const m15HtfReady = entry.loadedM15 && entry.loadedH1 && entry.loadedH4 && entry.loadedD1;

      if (crtDailyPrimeReady) {
        // Check CRT H1 setups & live trades
        for (const setup of getActiveSetups(entry, now, crtFilters)) {
          if (setup.status === 'ENTERED') {
            const id = `crt:live:${meta.code}:${setup.f}:${setup.t2}:${setup.et ?? 0}`;
            dispatchAlert(id, isCrtDailyPrimed, prefs.crtLive, () => sendCrtLiveAlert(meta, setup));
          } else {
            const id = `crt:setup:${meta.code}:${setup.f}:${setup.t2}`;
            dispatchAlert(id, isCrtDailyPrimed, prefs.crtSetups, () => sendCrtSetupAlert(meta, setup));
          }
        }

        // Check H1 PDH/PDL Exhaustion setups & live trades
        for (const ds of getDailyActiveSetups(entry, now, skipWithHtf)) {
          if (ds.status === 'ENTERED') {
            const id = `dl:live:${meta.code}:${ds.level}:${ds.sweepH1T}:${ds.et ?? 0}`;
            dispatchAlert(id, isCrtDailyPrimed, prefs.dailyLive, () => sendDailyLiveAlert(meta, ds));
          } else if (ds.st[2] === 1 && ds.fvg) {
            const id = `dl:setup:${meta.code}:${ds.level}:${ds.sweepH1T}`;
            dispatchAlert(id, isCrtDailyPrimed, prefs.dailySetups, () => sendDailySetupAlert(meta, ds));
          }
        }

        if (!isCrtDailyPrimed && entry.h1.length >= 30 && entry.m5.length >= 50) {
          this.primedCrtDaily.add(code);
        }
      }

      if (weeklyPrimeReady) {
        // Check H4 PWH/PWL setups & live trades
        for (const ws of getWeeklyActiveSetups(entry, now, skipWithHtf)) {
          if (ws.status === 'ENTERED') {
            const id = `wk:live:${meta.code}:${ws.level}:${ws.sweepH4T}:${ws.et ?? 0}`;
            dispatchAlert(id, isWeeklyPrimed, prefs.weeklyLive, () => sendWeeklyLiveAlert(meta, ws));
          } else if (ws.st[2] === 1 && ws.fvg) {
            // Only alert H4 PWH/PWL pending setups once reversal-body sweep + M15 CISD + furthest FVG are confirmed
            const id = `wk:setup:${meta.code}:${ws.level}:${ws.sweepH4T}`;
            dispatchAlert(id, isWeeklyPrimed, prefs.weeklySetups, () => sendWeeklySetupAlert(meta, ws));
          }
        }

        if (!isWeeklyPrimed && entry.h4.length > 0 && entry.m15.length > 0) {
          this.primedWeekly.add(code);
        }
      }

      if (m15HtfReady && entry.m15.length >= 65) {
        const ifvgCfg = getIfvgAlertSettings();
        const isIfvgPrimed = this.primedIfvg.has(code);
        if (ifvgCfg.enabled) {
          for (const is of getIfvgActiveSetups(entry, now, ifvgCfg)) {
            if (is.status === 'ENTERED') {
              const id = `ifvg:live:${meta.code}:${is.invT}:${is.et ?? 0}`;
              dispatchAlert(id, isIfvgPrimed, prefs.ifvgLive, () => sendIfvgLiveAlert(meta, is));
            } else if (is.status === 'NEAR') {
              // Alert only once per inverted FVG while breaking (avoid re-alerting each 15m bar)
              const id = `ifvg:setup:${meta.code}:${is.invFvgT}`;
              dispatchAlert(id, isIfvgPrimed, prefs.ifvgSetups, () => sendIfvgSetupAlert(meta, is));
            }
          }
          if (!isIfvgPrimed) {
            this.primedIfvg.add(code);
          }
        }
      }

      if (m15HtfReady && entry.m15.length >= 120) {
        const tfCfg = getTimeFactorAlertSettings();
        const isTfPrimed = this.primedTimeFactor.has(code);
        if (tfCfg.enabled) {
          for (const tfs of getTimeFactorActiveSetups(entry, now, tfCfg, false)) {
            if (tfs.status === 'ENTERED') {
              const id = `tf:live:${meta.code}:${tfs.dayT}:${tfs.et ?? 0}`;
              dispatchAlert(id, isTfPrimed, prefs.timeFactorLive, () =>
                sendTimeFactorLiveAlert(meta, tfs)
              );
            } else if (tfs.status === 'NEAR') {
              const id = `tf:setup:${meta.code}:${tfs.dayT}:${tfs.markedHour}`;
              dispatchAlert(id, isTfPrimed, prefs.timeFactorSetups, () =>
                sendTimeFactorSetupAlert(meta, tfs)
              );
            }
          }
          if (!isTfPrimed) {
            this.primedTimeFactor.add(code);
          }
        }
      }

      if (entry.loadedD1 && entry.d1.length >= 4) {
        if (entry.d1.length >= 12 && entry.px != null && Number.isFinite(entry.px)) {
          const isD1TestPrimed = this.primedTestFvgD1.has(code);
          for (const fvg of computeTestingFvgs(entry.d1, 'd1', entry.px)) {
            const id = `fvg:test:d1:${meta.code}:${fvg.dir}:${fvg.bornT}`;
            dispatchAlert(id, isD1TestPrimed, prefs.testingFvgD1, () =>
              sendTestingFvgAlert(meta, fvg)
            );
          }
          if (!isD1TestPrimed) this.primedTestFvgD1.add(code);
        }

        const isD1FvgPrimed = this.primedD1Fvg.has(code);
        for (const fvg of computeBrokenFvgs(entry.d1, 'd1')) {
          if (isD1FvgPrimed && fvg.barsSinceBreak > MAX_BROKEN_FVG_ALERT_AGE_BARS) continue;
          const id = `fvg:broken:d1:${meta.code}:${fvg.dir}:${fvg.bornT}:${fvg.brokenT}`;
          dispatchAlert(id, isD1FvgPrimed, prefs.brokenFvgD1, () =>
            sendBrokenFvgAlert(meta, fvg)
          );
        }
        if (!isD1FvgPrimed) {
          this.primedD1Fvg.add(code);
        }
      }
    }

    this.lastScanAt = now;

    // Prime all initial setups/trades silently before arming Telegram alerts
    if (!this.armed) {
      const ready = this.readySymbolCount();
      if (ready >= SYMS.length || nowMs - this.startedAt >= ARM_TIMEOUT_MS) {
        this.armed = true;
      }
    }
  }

  getSnapshot(): BackgroundScannerSnapshot {
    const now = Date.now() / 1000;
    let crtPending = 0;
    let crtLive = 0;
    let weeklyPending = 0;
    let weeklyLive = 0;

    let dailyPending = 0;
    let dailyLive = 0;
    let ifvgPending = 0;
    let ifvgLive = 0;
    let timeFactorPending = 0;
    let timeFactorLive = 0;

    const skipWithHtf = getDailyAlertSettings().skipWithHtf;
    const ifvgCfg = getIfvgAlertSettings();
    const tfCfg = getTimeFactorAlertSettings();
    const crtFilters = { ...DEFAULT_MODEL_FILTERS, skipWithHtf };

    for (const meta of SYMS) {
      const s = this.states[meta.code];
      if (!s) continue;
      for (const setup of getActiveSetups(s, now, crtFilters)) {
        if (setup.status === 'ENTERED') crtLive++;
        else crtPending++;
      }
      for (const ws of getWeeklyActiveSetups(s, now, skipWithHtf)) {
        if (ws.status === 'ENTERED') weeklyLive++;
        else weeklyPending++;
      }
      for (const ds of getDailyActiveSetups(s, now, skipWithHtf)) {
        if (ds.status === 'ENTERED') dailyLive++;
        else dailyPending++;
      }
      if (ifvgCfg.enabled) {
        for (const is of getIfvgActiveSetups(s, now, ifvgCfg)) {
          if (is.status === 'ENTERED') ifvgLive++;
          else ifvgPending++;
        }
      }
      if (tfCfg.enabled) {
        for (const tfs of getTimeFactorActiveSetups(s, now, tfCfg, true)) {
          if (tfs.status === 'ENTERED') timeFactorLive++;
          else timeFactorPending++;
        }
      }
    }

    const overallStatus = this.socketStates.every((st) => st === 'live')
      ? 'live'
      : this.socketStates.some((st) => st === 'reconnecting')
        ? 'reconnecting'
        : 'connecting';

    return {
      status: overallStatus,
      telegramConfigured: isTelegramConfigured(),
      armed: this.armed,
      readySymbols: this.readySymbolCount(),
      totalSymbols: SYMS.length,
      lastScanAt: this.lastScanAt,
      pendingRetries: this.retryMeta.size,
      activeCounts: {
        crtPending,
        crtLive,
        weeklyPending,
        weeklyLive,
        dailyPending,
        dailyLive,
        ifvgPending,
        ifvgLive,
        timeFactorPending,
        timeFactorLive,
      },
      dailySettings: getDailyAlertSettings(),
      ifvgSettings: ifvgCfg,
      timeFactorSettings: tfCfg,
      preferences: getAlertPreferences(),
      recentAlerts: getRecentAlerts(),
    };
  }
}

export const backgroundScanner = new BackgroundScanner();

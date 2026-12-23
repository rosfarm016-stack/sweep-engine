import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_DERIV_WS_URL,
  SYMS,
  createInitialSymbolState,
  getWeekCut,
  scanSymbol,
} from '../engine/crtModel';
import { getWeeklyBacktestCut, scanWeeklySymbol } from '../engine/h4WeeklyModel';
import { DEFAULT_DAILY_SETTINGS, scanDailySymbol } from '../engine/h1DailyModel';
import { scanIfvgSymbol } from '../engine/m15IfvgModel';
import { scanTimeFactorSymbol } from '../engine/timeFactorModel';
import { computeIwrzMtf } from '../engine/iwrzEngine';
import {
  attachLeoToCrtSetups,
  attachLeoToDailySetups,
  attachLeoToIfvgSetups,
  attachLeoToTimeFactorSetups,
  attachLeoToWeeklySetups,
} from '../engine/leoConfluence';
import type {
  Candle,
  ConnectionStatus,
  DailyModelSettings,
  SymbolMeta,
  SymbolState,
} from '../types/scanner';

interface PendingRequest {
  sym: string;
  kind: 'h1' | 'm5' | 'd1' | 'h4' | 'm15';
  depth: number;
  subscribed?: boolean;
  probe?: boolean;
  retries?: number;
  params: Record<string, unknown>;
}

interface DerivCandleRaw {
  epoch: number | string;
  open: number | string;
  high: number | string;
  low: number | string;
  close: number | string;
}

interface DerivOhlcRaw {
  symbol: string;
  granularity: number | string;
  open_time: number | string;
  open: number | string;
  high: number | string;
  low: number | string;
  close: number | string;
}

interface DerivMessage {
  msg_type?: string;
  req_id?: number;
  error?: { message?: string; code?: string };
  candles?: DerivCandleRaw[];
  ohlc?: DerivOhlcRaw;
  tick?: { symbol: string; quote: number | string };
}

function buildEmptyMap(): Record<string, SymbolState> {
  const map: Record<string, SymbolState> = {};
  for (const s of SYMS) {
    map[s.code] = createInitialSymbolState();
  }
  return map;
}

/** Deriv's public WS enforces a 50-subscription cap per connection; split 18 symbols across 2 sockets (27 subs each). */
function chunkSymbols(list: SymbolMeta[], size: number): SymbolMeta[][] {
  const chunks: SymbolMeta[][] = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
}

function parseValidCandles(raw: DerivCandleRaw[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of raw) {
    const t = +c.epoch;
    const o = +c.open;
    const h = +c.high;
    const l = +c.low;
    const close = +c.close;
    if (
      Number.isFinite(t) &&
      Number.isFinite(o) &&
      Number.isFinite(h) &&
      Number.isFinite(l) &&
      Number.isFinite(close)
    ) {
      map.set(t, { t, o, h, l, c: close });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.t - b.t);
}

function mergeCandles(older: Candle[], newer: Candle[]): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of older) map.set(c.t, c);
  for (const c of newer) map.set(c.t, c);
  return Array.from(map.values()).sort((a, b) => a.t - b.t);
}

export function useDerivScanner(
  dailySettings: DailyModelSettings = DEFAULT_DAILY_SETTINGS,
  wsUrl = DEFAULT_DERIV_WS_URL
) {
  const storeRef = useRef<Record<string, SymbolState>>(buildEmptyMap());
  const dailySettingsRef = useRef<DailyModelSettings>(dailySettings);
  const dirtyRef = useRef<boolean>(false);
  const scanTimersRef = useRef<Record<string, number>>({});
  const reqIdRef = useRef<number>(1);
  const sessionTokenRef = useRef<number>(0);

  const [symbols, setSymbols] = useState<Record<string, SymbolState>>(() => buildEmptyMap());
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [reconnectTrigger, setReconnectTrigger] = useState(0);

  useEffect(() => {
    dailySettingsRef.current = dailySettings;
    const nowSec = Date.now() / 1000;
    let changed = false;
    for (const meta of SYMS) {
      const entry = storeRef.current[meta.code];
      if (!entry || (!entry.loadedH1 && entry.h1.length === 0)) continue;
      try {
        const daily = scanDailySymbol(
          meta.code,
          entry.h1,
          entry.m5,
          entry.d1,
          dailySettingsRef.current,
          nowSec
        );
        entry.dailySet = attachLeoToDailySetups(
          daily.setups,
          entry.m5,
          entry.h4,
          entry.d1,
          nowSec
        );
        entry.dailyLevels = daily.levels;
        changed = true;
      } catch (err) {
        console.error(`Daily rescan error for ${meta.code}:`, err);
      }
    }
    if (changed) {
      const next: Record<string, SymbolState> = {};
      for (const key of Object.keys(storeRef.current)) {
        next[key] = { ...storeRef.current[key] };
      }
      setSymbols(next);
    }
  }, [dailySettings]);

  const scheduleScan = useCallback((sym: string) => {
    if (scanTimersRef.current[sym]) return;
    scanTimersRef.current[sym] = window.setTimeout(() => {
      delete scanTimersRef.current[sym];
      const entry = storeRef.current[sym];
      if (!entry) return;
      try {
        const nowSec = Date.now() / 1000;
        entry.set = attachLeoToCrtSetups(
          scanSymbol(sym, entry.h1, entry.m5, nowSec, entry.d1),
          entry.m5,
          entry.h4,
          entry.d1,
          nowSec
        );
        if (entry.h1.length >= 20) {
          entry.iwrz = computeIwrzMtf(entry.h1, undefined, entry.d1);
        }
        const weekly = scanWeeklySymbol(sym, entry.h4, entry.m15, entry.d1, nowSec);
        entry.weeklySet = attachLeoToWeeklySetups(
          weekly.setups,
          entry.m5,
          entry.m15,
          entry.h1,
          entry.h4,
          entry.d1,
          nowSec
        );
        entry.weeklyLevels = weekly.levels;
        const daily = scanDailySymbol(
          sym,
          entry.h1,
          entry.m5,
          entry.d1,
          dailySettingsRef.current,
          nowSec
        );
        entry.dailySet = attachLeoToDailySetups(
          daily.setups,
          entry.m5,
          entry.h4,
          entry.d1,
          nowSec
        );
        entry.dailyLevels = daily.levels;
        if (entry.m15.length >= 65) {
          entry.ifvgSet = attachLeoToIfvgSetups(
            scanIfvgSymbol(sym, entry.m15, entry.d1, nowSec, entry.h1),
            entry.m15,
            entry.h4,
            entry.d1,
            nowSec
          );
        }
        if (entry.m15.length >= 120) {
          entry.timeFactorSet = attachLeoToTimeFactorSetups(
            scanTimeFactorSymbol(sym, entry.m15, entry.h1, entry.h4, entry.d1, nowSec),
            entry.m15,
            entry.h4,
            entry.d1,
            nowSec
          );
        }
      } catch (err) {
        console.error(`Scan error for ${sym}:`, err);
      }
      dirtyRef.current = true;
    }, 800);
  }, []);

  const reconnect = useCallback(() => {
    setStatus('connecting');
    setReconnectTrigger((n) => n + 1);
  }, []);

  useEffect(() => {
    const token = ++sessionTokenRef.current;
    let disposed = false;

    const symbolGroups = chunkSymbols(SYMS, 9);
    const activeSockets = new Set<WebSocket>();
    const openStates = new Array<boolean>(symbolGroups.length).fill(false);
    const localTimers = new Set<number>();
    const localIntervals = new Set<number>();

    const trackTimeout = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        localTimers.delete(id);
        fn();
      }, ms);
      localTimers.add(id);
      return id;
    };

    const updateGlobalStatus = () => {
      if (disposed || sessionTokenRef.current !== token) return;
      const anyOpen = openStates.some(Boolean);
      setStatus(anyOpen ? 'live' : 'reconnecting');
    };

    const connectGroup = (groupIndex: number, groupSymbols: SymbolMeta[]) => {
      if (disposed || sessionTokenRef.current !== token) return;

      const reqMap: Record<number, PendingRequest> = {};
      const ws = new WebSocket(wsUrl);
      activeSockets.add(ws);

      let pingTimer: number | null = null;
      let d1RefreshTimer: number | null = null;
      const lastTickAt: Record<string, number> = {};

      const sendPayload = (payload: Record<string, unknown>) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(payload));
        }
      };

      const requestCandles = (
        sym: string,
        kind: 'h1' | 'm5' | 'd1' | 'h4' | 'm15',
        depth: number,
        params: Record<string, unknown>,
        probe = false,
        retries = 0
      ) => {
        const id = reqIdRef.current++;
        reqMap[id] = {
          sym,
          kind,
          depth,
          subscribed: Boolean(params.subscribe),
          probe,
          retries,
          params,
        };
        sendPayload({
          ticks_history: sym,
          adjust_start_time: 1,
          end: 'latest',
          style: 'candles',
          req_id: id,
          ...params,
        });
      };

      const closedSymbols = new Set<string>();
      const loadedFollowups = new Set<string>();

      const sendFollowupTimeframes = (code: string) => {
        if (loadedFollowups.has(code)) return;
        loadedFollowups.add(code);
        const isClosed = closedSymbols.has(code);
        const subOpt = isClosed ? {} : { subscribe: 1 };

        if (!isClosed) {
          sendPayload({ ticks: code, subscribe: 1 });
        }

        const followups: Array<() => void> = [
          () => requestCandles(code, 'm5', 0, { count: 2000, granularity: 300, ...subOpt }),
          () => requestCandles(code, 'd1', 0, { count: 200, granularity: 86400 }),
          () => requestCandles(code, 'h4', 0, { count: 1000, granularity: 14400, ...subOpt }),
          () => requestCandles(code, 'm15', 0, { count: 4500, granularity: 900, ...subOpt }),
        ];

        followups.forEach((fn, idx) => {
          trackTimeout(() => {
            if (disposed || ws.readyState !== WebSocket.OPEN) return;
            fn();
          }, idx * 150);
        });
      };

      ws.onopen = () => {
        if (disposed || sessionTokenRef.current !== token) {
          ws.close();
          return;
        }
        openStates[groupIndex] = true;
        updateGlobalStatus();

        // Keep-alive ping every 30s (Deriv closes idle sockets after 2 minutes)
        pingTimer = window.setInterval(() => {
          sendPayload({ ping: 1 });
        }, 30000);
        localIntervals.add(pingTimer);

        // Refresh unsubscribed D1 candles every 30 min so all 5 models pick up 00:00 UTC closes
        d1RefreshTimer = window.setInterval(() => {
          if (disposed || ws.readyState !== WebSocket.OPEN) return;
          groupSymbols.forEach((meta, idx) => {
            trackTimeout(() => {
              if (disposed || ws.readyState !== WebSocket.OPEN) return;
              requestCandles(meta.code, 'd1', 0, { count: 200, granularity: 86400 });
            }, idx * 400);
          });
        }, 30 * 60 * 1000);
        localIntervals.add(d1RefreshTimer);

        // Probe H1 first per symbol so closed weekend markets are detected once without error bursts
        groupSymbols.forEach((meta, idx) => {
          trackTimeout(() => {
            if (disposed || ws.readyState !== WebSocket.OPEN) return;
            requestCandles(
              meta.code,
              'h1',
              0,
              {
                count: 1000,
                granularity: 3600,
                subscribe: 1,
              },
              true
            );
          }, idx * 250);
        });
      };

      ws.onclose = () => {
        activeSockets.delete(ws);
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          localIntervals.delete(pingTimer);
          pingTimer = null;
        }
        if (d1RefreshTimer !== null) {
          window.clearInterval(d1RefreshTimer);
          localIntervals.delete(d1RefreshTimer);
          d1RefreshTimer = null;
        }
        openStates[groupIndex] = false;
        if (disposed || sessionTokenRef.current !== token) return;
        updateGlobalStatus();

        trackTimeout(() => {
          if (!disposed && sessionTokenRef.current === token) {
            connectGroup(groupIndex, groupSymbols);
          }
        }, 3000);
      };

      ws.onerror = () => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };

      ws.onmessage = (event) => {
        if (disposed || sessionTokenRef.current !== token) return;
        let data: DerivMessage;
        try {
          data = JSON.parse(event.data as string) as DerivMessage;
        } catch {
          return;
        }

        if (data.msg_type === 'ping') return;

        if (data.error) {
          if (data.req_id != null && reqMap[data.req_id]) {
            const req = reqMap[data.req_id];
            delete reqMap[data.req_id];
            const entry = storeRef.current[req.sym];
            if (entry) {
              // On closed markets (e.g. Forex/Metals/Indices on weekends), Deriv rejects subscribe:1
              // but still serves full historical candles when requested without subscribe.
              if (data.error.code === 'MarketIsClosed' && req.subscribed && req.depth === 0) {
                closedSymbols.add(req.sym);
                const nextParams = { ...req.params };
                delete nextParams.subscribe;
                requestCandles(req.sym, req.kind, 0, nextParams, req.probe, 0);
                return;
              }
              // Retry transient / rate-limit errors on any page (including m5/m15 pagination)
              const isRetryable =
                data.error.code === 'RateLimit' ||
                data.error.code === 'CallError' ||
                data.error.code === 'InternalServerError';
              const retries = req.retries ?? 0;
              if (isRetryable && retries < 3) {
                trackTimeout(() => {
                  if (disposed || ws.readyState !== WebSocket.OPEN) return;
                  requestCandles(
                    req.sym,
                    req.kind,
                    req.depth,
                    req.params,
                    req.probe,
                    retries + 1
                  );
                }, 1500 * (retries + 1));
                return;
              }
              // Only surface error if initial load failed; ignore pagination reaching end of history
              if (req.depth === 0 && (req.kind === 'h1' || req.kind === 'm5')) {
                entry.error = data.error.message || 'Feed unavailable';
              }
              if (req.kind === 'h1') {
                entry.loadedH1 = true;
                if (req.probe) sendFollowupTimeframes(req.sym);
              }
              if (req.kind === 'm5') entry.loadedM5 = true;
              if (req.kind === 'd1') entry.loadedD1 = true;
              if (req.kind === 'h4') entry.loadedH4 = true;
              if (req.kind === 'm15') entry.loadedM15 = true;
              dirtyRef.current = true;
            }
          } else {
            console.warn('Deriv WS notice:', data.error.message);
          }
          return;
        }

        if (data.msg_type === 'candles' && data.req_id != null && data.candles) {
          const req = reqMap[data.req_id];
          if (!req) return;
          delete reqMap[data.req_id];

          const entry = storeRef.current[req.sym];
          if (!entry) return;

          const parsed = parseValidCandles(data.candles);
          if (parsed.length > 0) {
            entry.error = undefined;
          }

          let stillPaginating = false;

          if (req.kind === 'h1') {
            entry.h1 = parsed.length > 0 ? mergeCandles(entry.h1, parsed) : entry.h1;
            entry.loadedH1 = true;
            if (entry.px == null && parsed.length > 0) {
              entry.px = parsed[parsed.length - 1].c;
            }
            if (req.probe) {
              sendFollowupTimeframes(req.sym);
            }
          } else if (req.kind === 'm5') {
            if (req.depth === 0) {
              // Keep existing paginated history and newer live OHLC bars during reconnect
              entry.m5 = parsed.length > 0 ? mergeCandles(entry.m5, parsed) : entry.m5;
            } else if (parsed.length > 0) {
              entry.m5 = mergeCandles(parsed, entry.m5);
            }

            const cut = getWeekCut();
            const oldestTs = entry.m5[0]?.t ?? Infinity;
            if (parsed.length > 0 && oldestTs > cut && req.depth < 3) {
              stillPaginating = true;
              requestCandles(req.sym, 'm5', req.depth + 1, {
                count: 2000,
                granularity: 300,
                end: String(parsed[0].t - 1),
              });
            } else {
              entry.loadedM5 = true;
            }
          } else if (req.kind === 'd1') {
            entry.d1 = parsed.length > 0 ? mergeCandles(entry.d1, parsed) : entry.d1;
            entry.loadedD1 = true;
          } else if (req.kind === 'h4') {
            entry.h4 = parsed.length > 0 ? mergeCandles(entry.h4, parsed) : entry.h4;
            entry.loadedH4 = true;
          } else if (req.kind === 'm15') {
            if (req.depth === 0) {
              entry.m15 = parsed.length > 0 ? mergeCandles(entry.m15, parsed) : entry.m15;
            } else if (parsed.length > 0) {
              entry.m15 = mergeCandles(parsed, entry.m15);
            }
            const weeklyCut = getWeeklyBacktestCut();
            const oldestM15 = entry.m15[0]?.t ?? Infinity;
            if (parsed.length > 0 && oldestM15 > weeklyCut && req.depth < 3) {
              stillPaginating = true;
              requestCandles(req.sym, 'm15', req.depth + 1, {
                count: 4500,
                granularity: 900,
                end: String(parsed[0].t - 1),
              });
            } else {
              entry.loadedM15 = true;
            }
          }

          // Avoid emitting partial Trade Log counts while m5/m15 history pages are still arriving
          if (!stillPaginating || (entry.loadedM5 && entry.loadedM15)) {
            scheduleScan(req.sym);
          }
          dirtyRef.current = true;
        } else if (data.msg_type === 'ohlc' && data.ohlc) {
          const o = data.ohlc;
          const granularity = +o.granularity;
          if (granularity !== 3600 && granularity !== 300 && granularity !== 14400 && granularity !== 900) return;

          const entry = storeRef.current[o.symbol];
          if (!entry) return;

          const t = +o.open_time;
          const op = +o.open;
          const hi = +o.high;
          const lo = +o.low;
          const closePrice = +o.close;
          if (
            !Number.isFinite(t) ||
            !Number.isFinite(op) ||
            !Number.isFinite(hi) ||
            !Number.isFinite(lo) ||
            !Number.isFinite(closePrice)
          ) {
            return;
          }

          const arr =
            granularity === 3600
              ? entry.h1
              : granularity === 14400
                ? entry.h4
                : granularity === 900
                  ? entry.m15
                  : entry.m5;
          const candle: Candle = { t, o: op, h: hi, l: lo, c: closePrice };
          const last = arr[arr.length - 1];
          if (last && last.t === t) {
            arr[arr.length - 1] = candle;
          } else if (!last || t > last.t) {
            arr.push(candle);
          }

          const nowMs = Date.now();
          if (entry.px == null || nowMs - (lastTickAt[o.symbol] ?? 0) > 15000) {
            entry.pv = entry.px;
            entry.px = closePrice;
            dirtyRef.current = true;
          }

          scheduleScan(o.symbol);
        } else if (data.msg_type === 'tick' && data.tick) {
          const entry = storeRef.current[data.tick.symbol];
          const quote = +data.tick.quote;
          if (!entry || !Number.isFinite(quote)) return;
          lastTickAt[data.tick.symbol] = Date.now();
          entry.pv = entry.px;
          entry.px = quote;
          dirtyRef.current = true;
        }
      };
    };

    setStatus('connecting');
    symbolGroups.forEach((group, idx) => connectGroup(idx, group));

    // Trigger boundary rescans across all loaded symbols whenever an M5/M15/H1/H4 bar closes
    // even if a quiet or reconnecting feed hasn't sent a fresh OHLC tick yet.
    let lastM5Bucket = Math.floor(Date.now() / 300000);
    const flushInterval = window.setInterval(() => {
      const curM5Bucket = Math.floor(Date.now() / 300000);
      if (curM5Bucket !== lastM5Bucket) {
        lastM5Bucket = curM5Bucket;
        for (const sym of Object.keys(storeRef.current)) {
          const entry = storeRef.current[sym];
          if (entry && (entry.h1.length > 0 || entry.h4.length > 0)) {
            scheduleScan(sym);
          }
        }
      }
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const next: Record<string, SymbolState> = {};
      for (const key of Object.keys(storeRef.current)) {
        next[key] = { ...storeRef.current[key] };
      }
      setSymbols(next);
    }, 600);

    return () => {
      disposed = true;
      window.clearInterval(flushInterval);
      for (const t of localTimers) window.clearTimeout(t);
      localTimers.clear();
      for (const iv of localIntervals) window.clearInterval(iv);
      localIntervals.clear();
      for (const k of Object.keys(scanTimersRef.current)) {
        window.clearTimeout(scanTimersRef.current[k]);
      }
      scanTimersRef.current = {};

      for (const ws of activeSockets) {
        ws.onopen = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.onmessage = null;
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
      activeSockets.clear();
    };
  }, [reconnectTrigger, scheduleScan, wsUrl]);

  return {
    symbols,
    status,
    reconnect,
  };
}

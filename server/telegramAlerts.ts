import fs from 'node:fs';
import path from 'node:path';
import { formatPrice, formatR } from '../src/engine/crtModel.ts';
import {
  DEFAULT_DAILY_SETTINGS,
  getDailyPresetTargets,
  sanitizeDailySettings,
} from '../src/engine/h1DailyModel.ts';
import {
  DEFAULT_IFVG_SETTINGS,
  sanitizeIfvgSettings,
} from '../src/engine/m15IfvgModel.ts';
import {
  DEFAULT_TIME_FACTOR_SETTINGS,
  sanitizeTimeFactorSettings,
} from '../src/engine/timeFactorModel.ts';
import { formatLeoTelegramLine } from '../src/engine/leoConfluence.ts';
import type { ObtBrokenFvg, ObtTestingFvg } from '../src/engine/obtEngine.ts';
import type {
  CrtSetup,
  DailyModelSettings,
  DailySweepSetup,
  IfvgModelSettings,
  IfvgSetup,
  SymbolMeta,
  TimeFactorModelSettings,
  TimeFactorSetup,
  WeeklySweepSetup,
} from '../src/types/scanner.ts';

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

const DEFAULT_PREFERENCES: AlertPreferences = {
  enabled: true,
  crtSetups: true,
  crtLive: true,
  weeklySetups: true,
  weeklyLive: true,
  dailySetups: true,
  dailyLive: true,
  ifvgSetups: true,
  ifvgLive: true,
  timeFactorSetups: true,
  timeFactorLive: true,
  testingFvgD1: true,
  brokenFvgD1: true,
};

const STATE_DIR = path.resolve(process.cwd(), '.data');
const STATE_FILE = path.join(STATE_DIR, 'alerts-state.json');

function sanitizePreferences(input: unknown): AlertPreferences {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ...DEFAULT_PREFERENCES };
  }
  const obj = input as Partial<AlertPreferences>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_PREFERENCES.enabled,
    crtSetups: typeof obj.crtSetups === 'boolean' ? obj.crtSetups : DEFAULT_PREFERENCES.crtSetups,
    crtLive: typeof obj.crtLive === 'boolean' ? obj.crtLive : DEFAULT_PREFERENCES.crtLive,
    weeklySetups:
      typeof obj.weeklySetups === 'boolean' ? obj.weeklySetups : DEFAULT_PREFERENCES.weeklySetups,
    weeklyLive: typeof obj.weeklyLive === 'boolean' ? obj.weeklyLive : DEFAULT_PREFERENCES.weeklyLive,
    dailySetups:
      typeof obj.dailySetups === 'boolean' ? obj.dailySetups : DEFAULT_PREFERENCES.dailySetups,
    dailyLive: typeof obj.dailyLive === 'boolean' ? obj.dailyLive : DEFAULT_PREFERENCES.dailyLive,
    ifvgSetups:
      typeof obj.ifvgSetups === 'boolean' ? obj.ifvgSetups : DEFAULT_PREFERENCES.ifvgSetups,
    ifvgLive: typeof obj.ifvgLive === 'boolean' ? obj.ifvgLive : DEFAULT_PREFERENCES.ifvgLive,
    timeFactorSetups:
      typeof obj.timeFactorSetups === 'boolean'
        ? obj.timeFactorSetups
        : DEFAULT_PREFERENCES.timeFactorSetups,
    timeFactorLive:
      typeof obj.timeFactorLive === 'boolean'
        ? obj.timeFactorLive
        : DEFAULT_PREFERENCES.timeFactorLive,
    testingFvgD1:
      typeof obj.testingFvgD1 === 'boolean' ? obj.testingFvgD1 : DEFAULT_PREFERENCES.testingFvgD1,
    brokenFvgD1:
      typeof obj.brokenFvgD1 === 'boolean' ? obj.brokenFvgD1 : DEFAULT_PREFERENCES.brokenFvgD1,
  };
}

function sanitizeRecentAlerts(input: unknown): SentAlertRecord[] {
  if (!Array.isArray(input)) return [];
  const validKinds = new Set<SentAlertRecord['kind']>([
    'crt-setup',
    'crt-live',
    'weekly-setup',
    'weekly-live',
    'daily-setup',
    'daily-live',
    'ifvg-setup',
    'ifvg-live',
    'tf-setup',
    'tf-live',
    'testing-fvg-d1',
    'broken-fvg-d1',
    'test',
  ]);
  const out: SentAlertRecord[] = [];
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<SentAlertRecord>;
    if (
      typeof rec.id !== 'string' ||
      typeof rec.sentAt !== 'number' ||
      !Number.isFinite(rec.sentAt) ||
      typeof rec.kind !== 'string' ||
      !validKinds.has(rec.kind as SentAlertRecord['kind']) ||
      typeof rec.title !== 'string' ||
      typeof rec.detail !== 'string' ||
      typeof rec.delivered !== 'boolean'
    ) {
      continue;
    }
    out.push({
      id: rec.id,
      sentAt: rec.sentAt,
      kind: rec.kind as SentAlertRecord['kind'],
      title: rec.title,
      detail: rec.detail,
      delivered: rec.delivered,
      ...(typeof rec.error === 'string' ? { error: rec.error } : {}),
    });
    if (out.length >= MAX_RECENT_ALERTS) break;
  }
  return out;
}

const MAX_RECENT_ALERTS = 25;

function loadPersistedState(): {
  preferences: AlertPreferences;
  dailySettings: DailyModelSettings;
  ifvgSettings: IfvgModelSettings;
  timeFactorSettings: TimeFactorModelSettings;
  recentAlerts: SentAlertRecord[];
} {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      return {
        preferences: { ...DEFAULT_PREFERENCES },
        dailySettings: { ...DEFAULT_DAILY_SETTINGS },
        ifvgSettings: { ...DEFAULT_IFVG_SETTINGS },
        timeFactorSettings: { ...DEFAULT_TIME_FACTOR_SETTINGS },
        recentAlerts: [],
      };
    }
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as {
      preferences?: unknown;
      dailySettings?: unknown;
      ifvgSettings?: unknown;
      timeFactorSettings?: unknown;
      recentAlerts?: unknown;
    };
    return {
      preferences: sanitizePreferences(parsed.preferences),
      dailySettings: sanitizeDailySettings(parsed.dailySettings),
      ifvgSettings: sanitizeIfvgSettings(parsed.ifvgSettings),
      timeFactorSettings: sanitizeTimeFactorSettings(parsed.timeFactorSettings),
      recentAlerts: sanitizeRecentAlerts(parsed.recentAlerts),
    };
  } catch {
    return {
      preferences: { ...DEFAULT_PREFERENCES },
      dailySettings: { ...DEFAULT_DAILY_SETTINGS },
      ifvgSettings: { ...DEFAULT_IFVG_SETTINGS },
      timeFactorSettings: { ...DEFAULT_TIME_FACTOR_SETTINGS },
      recentAlerts: [],
    };
  }
}

function persistState(): void {
  const tmpFile = `${STATE_FILE}.tmp`;
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(
      tmpFile,
      JSON.stringify(
        { preferences, dailySettings, ifvgSettings, timeFactorSettings, recentAlerts },
        null,
        2
      ),
      'utf8'
    );
    fs.renameSync(tmpFile, STATE_FILE);
  } catch {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
  }
}

const initialState = loadPersistedState();
let preferences: AlertPreferences = initialState.preferences;
let dailySettings: DailyModelSettings = initialState.dailySettings;
let ifvgSettings: IfvgModelSettings = initialState.ifvgSettings;
let timeFactorSettings: TimeFactorModelSettings = initialState.timeFactorSettings;
const recentAlerts: SentAlertRecord[] = initialState.recentAlerts;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeSecret(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getTelegramCredentials(): { token: string; chatId: string } | null {
  let token = normalizeSecret(process.env.TELEGRAM_BOT_TOKEN);
  // Strip accidental leading "bot" prefix (e.g. "bot123456:ABC...")
  token = token.replace(/^bot(?=\d+:)/i, '');
  const chatId = normalizeSecret(process.env.TELEGRAM_CHAT_ID);
  if (!token || !chatId) return null;
  return { token, chatId };
}

export function isTelegramConfigured(): boolean {
  return getTelegramCredentials() !== null;
}

export function getAlertPreferences(): AlertPreferences {
  return { ...preferences };
}

export function updateAlertPreferences(partial: Partial<AlertPreferences>): AlertPreferences {
  preferences = { ...preferences, ...partial };
  persistState();
  return getAlertPreferences();
}

export function getDailyAlertSettings(): DailyModelSettings {
  return { ...dailySettings };
}

export function updateDailyAlertSettings(input: unknown): DailyModelSettings {
  dailySettings = sanitizeDailySettings(input);
  persistState();
  return getDailyAlertSettings();
}

export function getIfvgAlertSettings(): IfvgModelSettings {
  return { ...ifvgSettings };
}

export function updateIfvgAlertSettings(input: unknown): IfvgModelSettings {
  ifvgSettings = sanitizeIfvgSettings(input);
  persistState();
  return getIfvgAlertSettings();
}

export function getTimeFactorAlertSettings(): TimeFactorModelSettings {
  return { ...timeFactorSettings };
}

export function updateTimeFactorAlertSettings(input: unknown): TimeFactorModelSettings {
  timeFactorSettings = sanitizeTimeFactorSettings(input);
  persistState();
  return getTimeFactorAlertSettings();
}

export function getRecentAlerts(): SentAlertRecord[] {
  return recentAlerts.slice(0, MAX_RECENT_ALERTS);
}

function recordAlert(entry: SentAlertRecord): void {
  recentAlerts.unshift(entry);
  if (recentAlerts.length > MAX_RECENT_ALERTS) {
    recentAlerts.length = MAX_RECENT_ALERTS;
  }
  persistState();
}

const MAX_SEND_ATTEMPTS = 4;
const MIN_SEND_GAP_MS = 1100;
let lastSendAtMs = 0;
let sendChain: Promise<void> = Promise.resolve();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

function isNonRetryableError(status: number, reason: string): boolean {
  if (status === 401 || status === 403 || status === 404) return true;
  if (status === 400 && !/retry after/i.test(reason) && !/can't parse entities/i.test(reason)) {
    return true;
  }
  return false;
}

async function sendTelegramOnce(
  token: string,
  chatId: string,
  text: string,
  useHtml: boolean
): Promise<{ ok: boolean; status: number; error?: string; retryAfterSec?: number }> {
  try {
    const url = `https://api.telegram.org/bot${token}/sendMessage`;
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    };
    if (useHtml) {
      payload.parse_mode = 'HTML';
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });

    if (res.ok) {
      return { ok: true, status: res.status };
    }

    let reason = `Telegram API error (${res.status})`;
    let retryAfterSec: number | undefined;
    try {
      const body = (await res.json()) as {
        description?: string;
        parameters?: { retry_after?: number };
      };
      if (body && typeof body.description === 'string' && body.description.trim()) {
        reason = body.description.trim().slice(0, 140);
      }
      if (typeof body?.parameters?.retry_after === 'number' && body.parameters.retry_after > 0) {
        retryAfterSec = Math.min(body.parameters.retry_after, 60);
      }
    } catch {
      // ignore JSON parse issues
    }

    if (res.status === 401 || /^unauthorized$/i.test(reason)) {
      reason =
        'Unauthorized — verify TELEGRAM_BOT_TOKEN matches @BotFather exactly (format 123456:ABC..., not revoked) and restart the server.';
    } else if (/chat not found/i.test(reason)) {
      reason =
        'Chat not found — open your bot in Telegram, press Start / send a message, and double-check TELEGRAM_CHAT_ID.';
    }

    return { ok: false, status: res.status, error: reason, retryAfterSec };
  } catch (err) {
    const error = err instanceof Error ? err.message.slice(0, 140) : 'Network request failed';
    return { ok: false, status: 0, error };
  }
}

async function sendTelegramHtml(
  html: string,
  meta: Omit<SentAlertRecord, 'sentAt' | 'delivered' | 'error'>
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const creds = getTelegramCredentials();
  if (!creds) {
    const error = 'Telegram credentials not configured on server';
    return { ok: false, error, nonRetryable: true };
  }

  const run = async (): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> => {
    let useHtml = true;
    let lastError = 'Failed to deliver Telegram message';
    let nonRetryable = false;

    let htmlFallbackUsed = false;

    for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
      const waitGap = MIN_SEND_GAP_MS - (Date.now() - lastSendAtMs);
      if (waitGap > 0) await sleep(waitGap);
      lastSendAtMs = Date.now();

      const res = await sendTelegramOnce(
        creds.token,
        creds.chatId,
        useHtml ? html : stripHtmlTags(html),
        useHtml
      );

      if (res.ok) {
        recordAlert({ ...meta, sentAt: Date.now() / 1000, delivered: true });
        return { ok: true };
      }

      lastError = res.error ?? lastError;

      // Fall back to plain text if Telegram rejected HTML entity formatting
      if (useHtml && !htmlFallbackUsed && res.status === 400 && /can't parse entities/i.test(lastError)) {
        useHtml = false;
        htmlFallbackUsed = true;
        // Don't drop the fallback when the entity error occurred on the final attempt
        if (attempt === MAX_SEND_ATTEMPTS) {
          const fallbackRes = await sendTelegramOnce(
            creds.token,
            creds.chatId,
            stripHtmlTags(html),
            false
          );
          if (fallbackRes.ok) {
            recordAlert({ ...meta, sentAt: Date.now() / 1000, delivered: true });
            return { ok: true };
          }
          lastError = fallbackRes.error ?? lastError;
          nonRetryable = isNonRetryableError(fallbackRes.status, lastError);
          break;
        }
        continue;
      }

      if (isNonRetryableError(res.status, lastError)) {
        nonRetryable = true;
        break;
      }

      if (attempt < MAX_SEND_ATTEMPTS) {
        const delayMs = res.retryAfterSec
          ? (res.retryAfterSec + 1) * 1000
          : [2000, 6000, 15000][attempt - 1] ?? 15000;
        await sleep(delayMs);
      }
    }

    recordAlert({ ...meta, sentAt: Date.now() / 1000, delivered: false, error: lastError });
    return { ok: false, error: lastError, nonRetryable };
  };

  // Serialize sends so burst signals don't trigger Telegram per-chat 429 limits
  const resultPromise = sendChain.then(run, run);
  sendChain = resultPromise.then(
    () => undefined,
    () => undefined
  );
  return resultPromise;
}

export async function sendTestTelegramAlert(): Promise<{ ok: boolean; error?: string }> {
  const utc = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const html = [
    '<b>CRT H1 Model Scanner — Test Alert</b>',
    'Server-side Telegram notifications are active.',
    `Time: <code>${escapeHtml(utc)}</code>`,
    'You will receive alerts for new Current Setups and Live Trades even when your browser is closed.',
  ].join('\n');

  return sendTelegramHtml(html, {
    id: `test:${Date.now()}`,
    kind: 'test',
    title: 'Test alert sent',
    detail: utc,
  });
}

export async function sendCrtSetupAlert(
  meta: SymbolMeta,
  setup: CrtSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const lv = setup.lv;
  const ezText = lv.ez ? `${formatPrice(lv.ez[0])} – ${formatPrice(lv.ez[1])}` : '—';
  const fvgText = lv.fvg ? `${formatPrice(lv.fvg[0])} – ${formatPrice(lv.fvg[1])}` : '—';
  const invalEdge = lv.fvg ? (setup.dir === 'BUY' ? lv.fvg[0] : lv.fvg[1]) : null;
  const pois = setup.poi.length > 0 ? setup.poi.join(' · ') : '—';

  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>NEW SETUP · CRT H1</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${escapeHtml(setup.status)})`,
    `Entry Zone: <code>${escapeHtml(ezText)}</code>`,
    `FVG: <code>${escapeHtml(fvgText)}</code>`,
    `SL (2× ATR): <code>${escapeHtml(formatPrice(lv.sl))}</code>`,
    `TP1 / TP2 / TP3: <code>${escapeHtml(formatPrice(lv.tp1))} / ${escapeHtml(formatPrice(lv.tp2))} / ${escapeHtml(formatPrice(lv.tp3))}</code>`,
    `HTF POI: ${escapeHtml(pois)}`,
    leoLine ? escapeHtml(leoLine) : '',
    invalEdge != null
      ? `Cancel if M5 closes ${setup.dir === 'BUY' ? 'below' : 'above'} <code>${escapeHtml(formatPrice(invalEdge))}</code>`
      : '',
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `crt:setup:${meta.code}:${setup.f}:${setup.t2}`,
    kind: 'crt-setup',
    title: `CRT H1 Setup · ${meta.name} ${setup.dir}`,
    detail: `Zone ${ezText}`,
  });
}

export async function sendCrtLiveAlert(
  meta: SymbolMeta,
  setup: CrtSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const lv = setup.lv;
  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>LIVE TRADE · CRT H1</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b>`,
    `Entry: <code>${escapeHtml(formatPrice(lv.entry))}</code>`,
    `SL (2× ATR): <code>${escapeHtml(formatPrice(lv.sl))}</code>`,
    `TP1 (1R): <code>${escapeHtml(formatPrice(lv.tp1))}</code>`,
    `TP2 (1.5R · BE): <code>${escapeHtml(formatPrice(lv.tp2))}</code>`,
    `TP3 (2R): <code>${escapeHtml(formatPrice(lv.tp3))}</code>`,
    leoLine ? escapeHtml(leoLine) : '',
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `crt:live:${meta.code}:${setup.f}:${setup.t2}:${setup.et ?? 0}`,
    kind: 'crt-live',
    title: `CRT H1 Live · ${meta.name} ${setup.dir}`,
    detail: `Entry ${formatPrice(lv.entry)}`,
  });
}

export async function sendWeeklySetupAlert(
  meta: SymbolMeta,
  setup: WeeklySweepSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const fvgText = setup.fvg ? `${formatPrice(setup.fvg[0])} – ${formatPrice(setup.fvg[1])}` : '—';
  const entryEdge = setup.fvg
    ? formatPrice(setup.dir === 'BUY' ? setup.fvg[1] : setup.fvg[0])
    : '—';
  const tp2Tag = `+${(setup.tp2R ?? 1.5).toFixed(1)}R${setup.tp2Label ? ` · ${setup.tp2Label}` : ''}`;
  const tp3Tag = `+${(setup.tp3R ?? 2).toFixed(1)}R${setup.tp3Label ? ` · ${setup.tp3Label}` : ''}`;

  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>NEW SETUP · H4 PWH/PWL</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${escapeHtml(setup.level)} Wick Sweep)`,
    `Furthest M15 FVG: <code>${escapeHtml(fvgText)}</code> (touch ${escapeHtml(entryEdge)})`,
    `Sweep SL (≤4× ATR): <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 (+1.0R): <code>${escapeHtml(formatPrice(setup.tp1))}</code>`,
    `TP2 (${escapeHtml(tp2Tag)}): <code>${escapeHtml(formatPrice(setup.tp2))}</code>`,
    `TP3 (${escapeHtml(tp3Tag)}): <code>${escapeHtml(formatPrice(setup.tp3))}</code>`,
    leoLine ? escapeHtml(leoLine) : '',
    `Rule: Move SL to Entry (BE) after TP1`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `wk:setup:${meta.code}:${setup.level}:${setup.sweepH4T}`,
    kind: 'weekly-setup',
    title: `H4 ${setup.level} Setup · ${meta.name} ${setup.dir}`,
    detail: `FVG ${fvgText}`,
  });
}

export async function sendWeeklyLiveAlert(
  meta: SymbolMeta,
  setup: WeeklySweepSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const tp2Tag = `+${(setup.tp2R ?? 1.5).toFixed(1)}R${setup.tp2Label ? ` · ${setup.tp2Label}` : ''}`;
  const tp3Tag = `+${(setup.tp3R ?? 2).toFixed(1)}R${setup.tp3Label ? ` · ${setup.tp3Label}` : ''}`;

  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>LIVE TRADE · H4 PWH/PWL</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${escapeHtml(setup.level)})`,
    `Entry: <code>${escapeHtml(formatPrice(setup.entry))}</code>`,
    `SL: <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 (+1.0R): <code>${escapeHtml(formatPrice(setup.tp1))}</code>`,
    `TP2 (${escapeHtml(tp2Tag)}): <code>${escapeHtml(formatPrice(setup.tp2))}</code>`,
    `TP3 (${escapeHtml(tp3Tag)}): <code>${escapeHtml(formatPrice(setup.tp3))}</code>`,
    leoLine ? escapeHtml(leoLine) : '',
    `Banked: <code>${escapeHtml(formatR(setup.realizedR ?? 0, 1))}</code> · BE @ TP1 · TP2→TP1`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `wk:live:${meta.code}:${setup.level}:${setup.sweepH4T}:${setup.et ?? 0}`,
    kind: 'weekly-live',
    title: `H4 ${setup.level} Live · ${meta.name} ${setup.dir}`,
    detail: `Entry ${formatPrice(setup.entry)}`,
  });
}

export async function sendDailySetupAlert(
  meta: SymbolMeta,
  setup: DailySweepSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const fvgText = setup.fvg ? `${formatPrice(setup.fvg[0])} – ${formatPrice(setup.fvg[1])}` : '—';
  const entryEdge = setup.fvg
    ? formatPrice(setup.dir === 'BUY' ? setup.fvg[1] : setup.fvg[0])
    : '—';
  const preset = getDailyPresetTargets(setup.exitPreset);
  const d1Context = `${setup.prevD1Dir} D1 (${setup.prevD1RangeAtr.toFixed(2)}× ATR${setup.prevStreak >= 2 ? `, ${setup.prevStreak}d streak` : ''})`;
  const beRule =
    preset.earlyBeR != null
      ? `Early BE @ +${preset.earlyBeR.toFixed(2)}R & TP1 · Trail Leg 3 SL to TP1 at TP2`
      : 'BE @ TP1 · Trail Leg 3 SL to TP1 at TP2';

  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>NEW SETUP · H1 PDH/PDL</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${escapeHtml(setup.level)} Wick Sweep)`,
    `Context: ${escapeHtml(d1Context)}${setup.exhaustion ? ' · Exhaustion' : ''}`,
    leoLine ? escapeHtml(leoLine) : '',
    `Furthest M5 FVG: <code>${escapeHtml(fvgText)}</code> (touch ${escapeHtml(entryEdge)})`,
    `SL (${setup.bufferAtr.toFixed(1)}× ATR buf): <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 (+${(setup.tp1R ?? preset.tp1R).toFixed(1)}R · 0.5w): <code>${escapeHtml(formatPrice(setup.tp1))}</code>`,
    `TP2 (+${(setup.tp2R ?? preset.tp2R).toFixed(1)}R · 1.0w): <code>${escapeHtml(formatPrice(setup.tp2))}</code>`,
    `TP3 (+${(setup.tp3R ?? preset.tp3R).toFixed(1)}R · 1.5w): <code>${escapeHtml(formatPrice(setup.tp3))}</code>`,
    `Rule: ${escapeHtml(beRule)}`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `dl:setup:${meta.code}:${setup.level}:${setup.sweepH1T}`,
    kind: 'daily-setup',
    title: `H1 ${setup.level} Setup · ${meta.name} ${setup.dir}`,
    detail: `FVG ${fvgText} · ${preset.shortLabel}`,
  });
}

export async function sendDailyLiveAlert(
  meta: SymbolMeta,
  setup: DailySweepSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const preset = getDailyPresetTargets(setup.exitPreset);
  const d1Context = `${setup.prevD1Dir} D1 (${setup.prevD1RangeAtr.toFixed(2)}× ATR)`;
  const beRule =
    preset.earlyBeR != null
      ? `Early BE @ +${preset.earlyBeR.toFixed(2)}R · TP2→TP1`
      : 'BE @ TP1 · TP2→TP1';

  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>LIVE TRADE · H1 PDH/PDL</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${escapeHtml(setup.level)})`,
    `Context: ${escapeHtml(d1Context)}${setup.exhaustion ? ' · Exhaustion' : ''}`,
    leoLine ? escapeHtml(leoLine) : '',
    `Entry: <code>${escapeHtml(formatPrice(setup.entry))}</code>`,
    `SL (${setup.bufferAtr.toFixed(1)}× ATR): <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 (+${(setup.tp1R ?? preset.tp1R).toFixed(1)}R · 0.5w): <code>${escapeHtml(formatPrice(setup.tp1))}</code>`,
    `TP2 (+${(setup.tp2R ?? preset.tp2R).toFixed(1)}R · 1.0w): <code>${escapeHtml(formatPrice(setup.tp2))}</code>`,
    `TP3 (+${(setup.tp3R ?? preset.tp3R).toFixed(1)}R · 1.5w): <code>${escapeHtml(formatPrice(setup.tp3))}</code>`,
    `Banked: <code>${escapeHtml(formatR(setup.realizedR ?? 0, 1))}</code> · ${escapeHtml(beRule)}`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `dl:live:${meta.code}:${setup.level}:${setup.sweepH1T}:${setup.et ?? 0}`,
    kind: 'daily-live',
    title: `H1 ${setup.level} Live · ${meta.name} ${setup.dir}`,
    detail: `Entry ${formatPrice(setup.entry)} · ${preset.shortLabel}`,
  });
}

export async function sendIfvgSetupAlert(
  meta: SymbolMeta,
  setup: IfvgSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const tags = [
    setup.sniper ? 'SNIPER (iFVG ∩ Delivery)' : '',
    setup.iwrzD1Aligned ? 'IWRZ D1' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const tag = tags ? ` · ${tags}` : '';
  const invText = `${formatPrice(setup.invFvg[0])} – ${formatPrice(setup.invFvg[1])}`;
  const delivText = `${formatPrice(setup.delivFvg[0])} – ${formatPrice(setup.delivFvg[1])}`;
  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>FORMING SETUP · M15 A+ iFVG${escapeHtml(tag)}</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${escapeHtml(setup.status)})`,
    `iFVG Zone: <code>${escapeHtml(invText)}</code>`,
    `Delivery FVG: <code>${escapeHtml(delivText)}</code> (${setup.delivSizeAtr.toFixed(2)}× ATR)`,
    `Est. Entry: <code>${escapeHtml(formatPrice(setup.entry))}</code> · SL (0.1× ATR): <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 / TP2 / TP3 (1/2/3R): <code>${escapeHtml(formatPrice(setup.tp1))} / ${escapeHtml(formatPrice(setup.tp2))} / ${escapeHtml(formatPrice(setup.tp3))}</code>`,
    `Target: ${escapeHtml(setup.liqType)} (${setup.liqR.toFixed(1)}R) · P/D ${Math.round(setup.pdPct)}% · Risk ${setup.riskAtr.toFixed(2)}× ATR`,
    leoLine ? escapeHtml(leoLine) : '',
    `Wait for M15 candle close to confirm inversion.`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `ifvg:setup:${meta.code}:${setup.invFvgT}`,
    kind: 'ifvg-setup',
    title: `M15 A+ iFVG${setup.sniper ? ' SNIPER' : ''} · ${meta.name} ${setup.dir}`,
    detail: `iFVG ${invText} · Watching close`,
  });
}

export async function sendIfvgLiveAlert(
  meta: SymbolMeta,
  setup: IfvgSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const tags = [
    setup.sniper ? 'SNIPER (iFVG ∩ Delivery)' : '',
    setup.iwrzD1Aligned ? 'IWRZ D1' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const tag = tags ? ` · ${tags}` : '';
  const invText = `${formatPrice(setup.invFvg[0])} – ${formatPrice(setup.invFvg[1])}`;
  const delivText = `${formatPrice(setup.delivFvg[0])} – ${formatPrice(setup.delivFvg[1])}`;
  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>LIVE TRADE · M15 A+ iFVG${escapeHtml(tag)}</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b>`,
    `Entry: <code>${escapeHtml(formatPrice(setup.entry))}</code>`,
    `SL (0.1× ATR): <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 (+1.0R): <code>${escapeHtml(formatPrice(setup.tp1))}</code>`,
    `TP2 (+2.0R): <code>${escapeHtml(formatPrice(setup.tp2))}</code>`,
    `TP3 (+3.0R): <code>${escapeHtml(formatPrice(setup.tp3))}</code>`,
    `iFVG: <code>${escapeHtml(invText)}</code> · Delivery: <code>${escapeHtml(delivText)}</code>`,
    `Target: ${escapeHtml(setup.liqType)} (${setup.liqR.toFixed(1)}R) · P/D ${Math.round(setup.pdPct)}% · Risk ${setup.riskAtr.toFixed(2)}× ATR`,
    leoLine ? escapeHtml(leoLine) : '',
    `Rule: BE @ TP1 · Trail Leg 3 SL to TP1 at TP2`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `ifvg:live:${meta.code}:${setup.invT}:${setup.et ?? 0}`,
    kind: 'ifvg-live',
    title: `M15 A+ iFVG${setup.sniper ? ' SNIPER' : ''} Live · ${meta.name} ${setup.dir}`,
    detail: `Entry ${formatPrice(setup.entry)}`,
  });
}

export async function sendTimeFactorSetupAlert(
  meta: SymbolMeta,
  setup: TimeFactorSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const hrLabel = `${String(setup.markedHour).padStart(2, '0')}h UTC`;
  const tags = [
    setup.hasFvgOnBreak ? 'FVG' : '',
    setup.hasIfvgFlip ? 'iFVG Flip' : '',
    setup.iwrzD1Aligned ? 'IWRZ D1' : '',
  ]
    .filter(Boolean)
    .join(' + ');
  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>NEW SETUP · TIME FACTOR (${escapeHtml(hrLabel)})</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${tags || 'Breakout'})`,
    `Dist: ${setup.distHours.toFixed(1)}h → TF ${setup.timeFactorHours.toFixed(2)}h`,
    `Marked H1: <code>${escapeHtml(formatPrice(setup.markLow))} – ${escapeHtml(formatPrice(setup.markHigh))}</code>`,
    `50% Entry Limit: <code>${escapeHtml(formatPrice(setup.entry))}</code> · SL: <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 / TP2 / TP3 (1/2/3R): <code>${escapeHtml(formatPrice(setup.tp1))} / ${escapeHtml(formatPrice(setup.tp2))} / ${escapeHtml(formatPrice(setup.tp3))}</code>`,
    `Body: ${Math.round(setup.bodyRatio * 100)}% · HTF SMA50 aligned`,
    leoLine ? escapeHtml(leoLine) : '',
    `Wait for 50% pullback fill. Move SL to BE at TP1.`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `tf:setup:${meta.code}:${setup.dayT}:${setup.markedHour}`,
    kind: 'tf-setup',
    title: `Time Factor Setup · ${meta.name} ${setup.dir}`,
    detail: `${hrLabel} · 50% PB ${formatPrice(setup.entry)}`,
  });
}

export async function sendTimeFactorLiveAlert(
  meta: SymbolMeta,
  setup: TimeFactorSetup
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const hrLabel = `${String(setup.markedHour).padStart(2, '0')}h UTC`;
  const tags = [
    setup.hasFvgOnBreak ? 'FVG' : '',
    setup.hasIfvgFlip ? 'iFVG Flip' : '',
    setup.iwrzD1Aligned ? 'IWRZ D1' : '',
  ]
    .filter(Boolean)
    .join(' + ');
  const leoLine = formatLeoTelegramLine(setup.leo);
  const lines = [
    `<b>LIVE TRADE · TIME FACTOR (${escapeHtml(hrLabel)})</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${escapeHtml(setup.dir)}</b> (${tags || 'Breakout'})`,
    `Entry (50% PB): <code>${escapeHtml(formatPrice(setup.entry))}</code>`,
    `SL (0.1× H1 ATR): <code>${escapeHtml(formatPrice(setup.sl))}</code>`,
    `TP1 (+1.0R): <code>${escapeHtml(formatPrice(setup.tp1))}</code>`,
    `TP2 (+2.0R): <code>${escapeHtml(formatPrice(setup.tp2))}</code>`,
    `TP3 (+3.0R): <code>${escapeHtml(formatPrice(setup.tp3))}</code>`,
    leoLine ? escapeHtml(leoLine) : '',
    `Rule: Move SL to Entry (BE) after TP1`,
  ].filter(Boolean);

  return sendTelegramHtml(lines.join('\n'), {
    id: `tf:live:${meta.code}:${setup.dayT}:${setup.et ?? 0}`,
    kind: 'tf-live',
    title: `Time Factor Live · ${meta.name} ${setup.dir}`,
    detail: `${hrLabel} · Entry ${formatPrice(setup.entry)}`,
  });
}

export async function sendTestingFvgAlert(
  meta: SymbolMeta,
  fvg: ObtTestingFvg
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const isBull = fvg.dir === 1;
  const fvgText = `${formatPrice(fvg.bot)} – ${formatPrice(fvg.top)}`;
  const statusLabel =
    fvg.testStatus === 'LIVE_INSIDE'
      ? 'Price inside FVG'
      : fvg.testStatus === 'BREACHING'
        ? 'Intrabar breach (unconfirmed)'
        : fvg.testStatus === 'WICK_TEST'
          ? 'Wick test'
          : 'Recent confirmed retest';
  const zoneText = `${fvg.pdZone} (${Math.round(fvg.rangePct)}%)${fvg.aligned ? ' · Aligned' : ''}`;
  const lines = [
    `<b>FVG TEST · D1 · ${escapeHtml(fvg.pdZone)}</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${isBull ? 'BULL FVG' : 'BEAR FVG'}</b> (${escapeHtml(statusLabel)})`,
    `Zone: <b>${escapeHtml(zoneText)}</b> · EQ (50%): <code>${escapeHtml(formatPrice(fvg.eq))}</code>`,
    `FVG Range: <code>${escapeHtml(fvgText)}</code>`,
    `Price: <code>${escapeHtml(formatPrice(fvg.testPrice))}</code> · Far edge: <code>${escapeHtml(formatPrice(fvg.farP))}</code>`,
    `Age: ${fvg.ageBars} D1 bar${fvg.ageBars === 1 ? '' : 's'} · Touches: ${fvg.touchCount}`,
  ];

  return sendTelegramHtml(lines.join('\n'), {
    id: `fvg:test:d1:${meta.code}:${fvg.dir}:${fvg.bornT}`,
    kind: 'testing-fvg-d1',
    title: `D1 ${fvg.pdZone} ${isBull ? 'Bull' : 'Bear'} FVG Test · ${meta.name}`,
    detail: `${fvgText} (${Math.round(fvg.rangePct)}%) · ${statusLabel}`,
  });
}

export async function sendBrokenFvgAlert(
  meta: SymbolMeta,
  fvg: ObtBrokenFvg
): Promise<{ ok: boolean; error?: string; nonRetryable?: boolean }> {
  const isBull = fvg.dir === 1;
  const fvgText = `${formatPrice(fvg.bot)} – ${formatPrice(fvg.top)}`;
  const breakDirText = isBull ? 'Closed below bottom edge' : 'Closed above top edge';
  const brokenUtc = Number.isFinite(fvg.brokenT)
    ? new Date(fvg.brokenT * 1000).toISOString().replace('T', ' ').slice(5, 16) + ' UTC'
    : '—';
  const zoneText =
    fvg.pdZone != null && fvg.rangePct != null
      ? `${fvg.pdZone} (${Math.round(fvg.rangePct)}%)${fvg.aligned ? ' · Aligned' : ''}`
      : '—';
  const eqText = fvg.eq != null ? ` · EQ (50%): <code>${escapeHtml(formatPrice(fvg.eq))}</code>` : '';
  const lines = [
    `<b>BROKEN FVG · D1${fvg.pdZone ? ` · ${escapeHtml(fvg.pdZone)}` : ''}</b>`,
    `<b>${escapeHtml(meta.name)}</b> · <b>${isBull ? 'BULL FVG' : 'BEAR FVG'}</b> (${breakDirText})`,
    `Zone: <b>${escapeHtml(zoneText)}</b>${eqText}`,
    `FVG Range: <code>${escapeHtml(fvgText)}</code>`,
    `Broken At: <code>${escapeHtml(formatPrice(fvg.brokenPrice))}</code> (Far edge: <code>${escapeHtml(formatPrice(fvg.farP))}</code>)`,
    `Type: ${fvg.wasTouched ? 'After touch' : 'Direct'} · Lasted ${fvg.ageBars} D1 bar${fvg.ageBars === 1 ? '' : 's'}`,
    `Break Candle: <code>${escapeHtml(brokenUtc)}</code>`,
  ];

  return sendTelegramHtml(lines.join('\n'), {
    id: `fvg:broken:d1:${meta.code}:${fvg.dir}:${fvg.bornT}:${fvg.brokenT}`,
    kind: 'broken-fvg-d1',
    title: `D1 Broken ${fvg.pdZone ? `${fvg.pdZone} ` : ''}${isBull ? 'Bull' : 'Bear'} FVG · ${meta.name}`,
    detail: `Zone ${fvgText} · At ${formatPrice(fvg.brokenPrice)}`,
  });
}

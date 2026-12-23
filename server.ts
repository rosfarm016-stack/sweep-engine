import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backgroundScanner } from './server/backgroundScanner.ts';
import {
  isTelegramConfigured,
  sendTestTelegramAlert,
  updateAlertPreferences,
  updateDailyAlertSettings,
  updateIfvgAlertSettings,
  updateTimeFactorAlertSettings,
  type AlertPreferences,
} from './server/telegramAlerts.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_PREF_KEYS: Array<keyof AlertPreferences> = [
  'enabled',
  'crtSetups',
  'crtLive',
  'weeklySetups',
  'weeklyLive',
  'dailySetups',
  'dailyLive',
  'ifvgSetups',
  'ifvgLive',
  'timeFactorSetups',
  'timeFactorLive',
  'testingFvgD1',
  'brokenFvgD1',
];

const TEST_COOLDOWN_MS = 15_000;
let lastTestAttemptAt = 0;

function verifySameOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (!origin) {
    next();
    return;
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = (req.get('x-forwarded-host')?.split(',')[0].trim() || req.get('host') || '').toLowerCase();
    if (!requestHost || originHost !== requestHost) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked' });
      return;
    }
    next();
  } catch {
    res.status(403).json({ ok: false, error: 'Invalid origin header' });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const snap = backgroundScanner.getSnapshot();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      status: snap.status,
      armed: snap.armed,
      readySymbols: snap.readySymbols,
      totalSymbols: snap.totalSymbols,
      telegramConfigured: snap.telegramConfigured,
      pendingRetries: snap.pendingRetries,
    });
  });

  app.get('/api/alerts/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(backgroundScanner.getSnapshot());
  });

  app.post('/api/alerts/preferences', verifySameOrigin, (req: Request, res: Response) => {
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, error: 'Invalid request body' });
      return;
    }

    const input = body as Record<string, unknown>;
    const updates: Partial<AlertPreferences> = {};
    for (const key of ALLOWED_PREF_KEYS) {
      if (key in input) {
        if (typeof input[key] !== 'boolean') {
          res.status(400).json({ ok: false, error: `Invalid value for ${key}` });
          return;
        }
        updates[key] = input[key] as boolean;
      }
    }

    const preferences = updateAlertPreferences(updates);
    res.json({ ok: true, preferences, status: backgroundScanner.getSnapshot() });
  });

  app.post('/api/alerts/daily-settings', verifySameOrigin, (req: Request, res: Response) => {
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, error: 'Invalid request body' });
      return;
    }
    const dailySettings = updateDailyAlertSettings(body);
    backgroundScanner.refreshDailySettings();
    res.json({ ok: true, dailySettings, status: backgroundScanner.getSnapshot() });
  });

  app.post('/api/alerts/ifvg-settings', verifySameOrigin, (req: Request, res: Response) => {
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, error: 'Invalid request body' });
      return;
    }
    const ifvgSettings = updateIfvgAlertSettings(body);
    backgroundScanner.refreshIfvgSettings();
    res.json({ ok: true, ifvgSettings, status: backgroundScanner.getSnapshot() });
  });

  app.post('/api/alerts/timefactor-settings', verifySameOrigin, (req: Request, res: Response) => {
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, error: 'Invalid request body' });
      return;
    }
    const timeFactorSettings = updateTimeFactorAlertSettings(body);
    backgroundScanner.refreshTimeFactorSettings();
    res.json({ ok: true, timeFactorSettings, status: backgroundScanner.getSnapshot() });
  });

  app.post('/api/alerts/test', verifySameOrigin, async (_req: Request, res: Response) => {
    if (!isTelegramConfigured()) {
      res.status(400).json({
        ok: false,
        error: 'Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Settings → Secrets first.',
      });
      return;
    }

    const now = Date.now();
    const waitMs = TEST_COOLDOWN_MS - (now - lastTestAttemptAt);
    if (waitMs > 0) {
      res.status(429).json({
        ok: false,
        error: `Please wait ${Math.ceil(waitMs / 1000)}s before sending another test alert.`,
      });
      return;
    }
    lastTestAttemptAt = now;

    const result = await sendTestTelegramAlert();
    if (!result.ok) {
      res.status(502).json({
        ok: false,
        error: result.error ?? 'Failed to send test alert',
        status: backgroundScanner.getSnapshot(),
      });
      return;
    }

    res.json({ ok: true, status: backgroundScanner.getSnapshot() });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'Endpoint not found' });
  });

  if (!IS_PROD) {
    // Vite 8 still injects /@vite/client and attempts a ws://localhost:24678 connection
    // in middlewareMode even with hmr: false and ws: false. Serve a minimal no-WS shim
    // so CSS injection and import.meta.hot calls work without failing WebSocket errors.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        [
          'export function createHotContext() {',
          '  return { accept() {}, dispose() {}, prune() {}, invalidate() {}, on() {}, off() {}, send() {}, data: {} };',
          '}',
          'export function updateStyle(id, content) {',
          '  let style = Array.from(document.querySelectorAll("style[data-vite-dev-id]")).find((el) => el.getAttribute("data-vite-dev-id") === id);',
          '  if (!style) {',
          '    style = document.createElement("style");',
          '    style.setAttribute("data-vite-dev-id", id);',
          '    document.head.appendChild(style);',
          '  }',
          '  style.textContent = content;',
          '}',
          'export function removeStyle(id) {',
          '  const style = Array.from(document.querySelectorAll("style[data-vite-dev-id]")).find((el) => el.getAttribute("data-vite-dev-id") === id);',
          '  if (style) style.remove();',
          '}',
          'export function injectQuery(url) { return url; }',
          'export class ErrorOverlay extends HTMLElement {}',
        ].join('\n')
      );
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || !fs.existsSync(indexPath)) {
        next();
        return;
      }
      res.sendFile(indexPath);
    });
  }

  backgroundScanner.start();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CRT H1 Model Scanner server running on port ${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });

  const shutdown = () => {
    backgroundScanner.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection in server:', reason instanceof Error ? reason.message : String(reason));
});

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : err);
  process.exit(1);
});

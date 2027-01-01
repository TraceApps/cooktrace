import 'dotenv/config';
import { rememberAdminOrigin } from './lib/public-url.js';
import { privateFieldsOut } from './lib/private-fields.js';
import { corsOrigin } from './lib/cors.js';
import { framingHeaders, parseFrameAncestors } from './lib/frame-ancestors.js';
import { crossSiteGuard } from './lib/cross-site.js';
// Every outbound fetch goes through undici 8, which doesn't crash
// when a site closes the connection early (cooktrace#96), and
// forward-proxy support (#177) when HTTP_PROXY / HTTPS_PROXY /
// NO_PROXY (or lowercase equivalents) are set. Must import right
// after dotenv/config so any module-init outbound fetch uses it.
import './lib/proxy-agent.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import proxyRoutes  from './routes/proxy.js';
import authRoutes   from './routes/auth.js';
import twoStepRoutes from './routes/two-step.js';
import dataRoutes   from './routes/data.js';
import uploadRoutes from './routes/upload.js';
import settingsRoutes  from './routes/settings.js';
import appConfigRoutes  from './routes/app-config.js';
import offLocalRoutes   from './routes/off-local.js';
import aiRoutes         from './routes/ai.js';
import fullBackupRoutes from './routes/full-backup.js';
import syncRoutes       from './routes/sync.js';
import oidcRoutes       from './routes/oidc.js';
import oidcAdminRoutes  from './routes/oidc-admin.js';
import recipesRoutes    from './routes/recipes.js';
import pantryRoutes     from './routes/pantry.js';
import cookDiaryRoutes  from './routes/cook-diary.js';
import shoppingRoutes   from './routes/shopping.js';
import ntFederationRoutes from './routes/nt-federation.js';
import notifyRoutes       from './routes/notify.js';
import unitsRoutes        from './routes/units.js';
import offContributeRoutes from './routes/off-contribute.js';
import cookbooksRoutes    from './routes/cookbooks.js';
import shareRoutes, { getPublicRecipe } from './routes/share.js';
import kitchensRoutes     from './routes/kitchens.js';
import updatesRoutes      from './routes/updates.js';
import apiTokensRoutes    from './routes/api-tokens.js';
import webhooksRoutes     from './routes/webhooks.js';
import mcpRoutes          from './routes/mcp.js';
import v1ApiRoutes        from './routes/api/v1/index.js';
import { logger }   from './logger.js';
import { authenticate, userMgmtActive, setupRequired } from './middleware/auth.js';
import { csrfProtect } from './middleware/csrf.js';
import { seedSmtpFromEnv } from './email.js';
import { seedAiFromEnv } from './ai.js';
import { initUpdateCheckSetting } from './lib/update-check.js';
import { seedOidcFromEnv } from './lib/oidc-env.js';

// Initialise DB (runs schema)
import db from './db.js';
import { isPrivateUploadPath, UPLOAD_RESPONSE_HEADERS } from './lib/upload-paths.js';
import { publicRecipeHead, injectPublicHead, publicPageHtml } from './lib/public-recipe-meta.js';

// Seed config from env vars if provided (env vars take priority over UI)
seedSmtpFromEnv();
seedAiFromEnv();
seedOidcFromEnv();

// Update checks: existing instances keep checking, fresh ones wait for setup to ask.
initUpdateCheckSetting();

const app  = express();
const PORT = process.env.PORT || 3003;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Reverse-proxy / subpath support ───────────────────────────────────────
// BASE_URL lets users mount CookTrace at a path other than root, e.g. for
// `https://example.com/cooktrace/` set BASE_URL=/cooktrace. Empty string
// (default) keeps current root-mounted behavior — no migration needed for
// existing installs.
const BASE_URL = (process.env.BASE_URL || '').replace(/\/$/, '');
if (BASE_URL && !BASE_URL.startsWith('/')) {
  console.error(`[server] BASE_URL must start with '/' — got: ${BASE_URL}`);
  process.exit(1);
}
// Everything route-related goes on this router; mounted at BASE_URL or '/'.
// Using a sub-router keeps `req.path` in middleware (e.g. csrf.js skip lists)
// relative to the mount point so existing path checks keep working.
const router = express.Router();

// Only CookTrace itself, and the addresses in FRAME_ANCESTORS, may show it
// in a frame (lib/frame-ancestors.js), so no other site can frame it to
// trick a click. First, so every answer has it, a refused body included.
const FRAMING = framingHeaders(process.env.FRAME_ANCESTORS);
for (const w of parseFrameAncestors(process.env.FRAME_ANCESTORS).warnings) console.warn(`[cooktrace] FRAME_ANCESTORS: ${w}`);
router.use((req, res, next) => { res.set(FRAMING); next(); });

// Per-route JSON limits for endpoints that legitimately handle large payloads
// (full data export/import, full-history sync push). Registered BEFORE the
// global parser so they win — by the time the global parser runs, req.body
// is already populated and it short-circuits.
router.use('/api/data/import', express.json({ limit: '64mb' }));
// The push's clock correction is measured from when the request arrived,
// before its body uploads, so a slow upload doesn't read as a slow clock.
router.use('/api/sync/push',   (req, res, next) => { req.receivedAt = Date.now(); next(); });
router.use('/api/sync/push',   express.json({ limit: '25mb' }));
// Global cap: 1 MB. Prevents a single authed user from filling memory with
// repeated large requests. Anything above belongs on a per-route opt-in.
// A picture taken with no connection travels inside the row it belongs to,
// since there is nowhere to upload it to, and is turned into a file on
// arrival. The web app keeps those well under a megabyte; these routes allow
// headroom so one is never refused for its size after the person has already
// been told it was saved.
const EMBEDDED_PHOTO_LIMIT = '6mb';
for (const path of ['/api/recipes', '/api/cook-diary', '/api/pantry', '/api/cookbooks', '/api/auth/profile']) {
  router.use(path, express.json({ limit: EMBEDDED_PHOTO_LIMIT }));
}
// MCP's set_recipe_image takes a photo as base64 (up to 12 MB of image,
// about 16 MB of text).
router.use('/api/mcp', express.json({ limit: '18mb' }));
// Trace's relay carries a photo attached to a message, as the provider takes
// it (#117).
router.use('/api/ai/relay', express.json({ limit: '12mb' }));
router.use(express.json({ limit: '1mb' }));
router.use(cookieParser());

// CORS: the Android app's WebView (https://app.cooktrace.local, see
// capacitor.config.ts, and https://localhost from versions before it) and
// PUBLIC_URL, each compared exactly (lib/cors.js). The web app calls its own
// address and needs none. The answer depends on Origin, so caches are told.
router.use((req, res, next) => {
  res.vary('Origin');
  if (req.headers.origin) {
    const origin = corsOrigin(req, { appOrigins: ['https://app.cooktrace.local', 'https://localhost'] });
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-CSRF-Token');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
  }
  next();
});

// A change (anything but GET, HEAD, OPTIONS) from a page on another site
// is refused (lib/cross-site.js). The browser says where a request comes
// from; the web app on its own address, the WebView origins above and
// PUBLIC_URL pass, and so does anything that isn't a browser page (the
// Android app's native code, the watch, MCP, scripts, other servers).
// Without it, a page on any site could make the browser of someone using
// a server with no accounts send a backup restore or an upload, and a
// page on the same site could do it with the sign-in cookie.
router.use(crossSiteGuard({ appOrigins: ['https://app.cooktrace.local', 'https://localhost'], warn: (m) => logger.warn(m) }));

// Serve uploaded images BEFORE auth — images are public (needed for Android WebView
// which can't send Authorization headers on <img src> requests)
const uploadsPath = process.env.UPLOADS_PATH || './uploads';
// Backup archives are NOT public. BACKUPS_PATH defaults to a directory
// inside UPLOADS_PATH, so without this the whole database dump was
// downloadable by anyone who could reach the server, even though every
// /api/full-backup route is admin-only.
//
// The guard tests the RESOLVED path rather than the URL text. A prefix
// route on '/uploads/backups' looks equivalent and is not: express.static
// percent-decodes before opening the file while the router matches the raw
// path, so /uploads/%62ackups/x.zip and /uploads//backups/x.zip read
// straight through it. A flat 404 rather than a 401, so the response says
// nothing about whether a given filename exists.
router.use('/uploads', (req, res, next) => {
  if (isPrivateUploadPath(req.path)) return res.status(404).json({ error: 'Not found' });
  next();
});

router.use('/uploads', express.static(uploadsPath, {
  setHeaders(res) { res.set('Cache-Control', 'public, max-age=3600'); res.set(UPLOAD_RESPONSE_HEADERS); }
}));
// A picture that isn't there is not found, never the app's own page: a phone
// keeps what it's sent as the picture, and wouldn't ask again.
router.use('/uploads', (req, res) => res.status(404).end());

// Proxy also before auth — used by Android WebView to load external images
// (DuckDuckGo, Walmart, etc. block direct WebView requests)
router.use('/api/proxy', proxyRoutes);

router.use(authenticate);   // attach req.user on every request
// Remember the address an admin uses, so emailed links (password reset,
// invite, sharing) go there instead of to whatever Host a request claims.
router.use((req, res, next) => {
  if (req.user?.role === 'admin') rememberAdminOrigin(req);
  next();
});
router.use(csrfProtect);   // CSRF protection for cookie-based sessions

// ── Request logging ────────────────────────────────────────────────────────
router.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms   = Date.now() - start;
    const lvl  = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    logger[lvl](`${req.method} ${req.path} → ${res.statusCode} (${ms}ms)`);
  });
  next();
});

// Prevent browser/proxy caching of all API responses
router.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
// No answer carries when each field of a row changed (lib/private-fields.js).
router.use('/api', privateFieldsOut);

// Older docs gave the OIDC callback as /api/oidc/callback. An IdP set up from
// them sends people here; forward to the real callback (which finds the
// provider from the sign-in state) instead of letting the SPA fallback show
// a blank page. Before the setup gate so OIDC-first installs work too.
router.get('/api/oidc/callback', (req, res) => {
  const q = req.originalUrl.indexOf('?');
  res.redirect(307, `${BASE_URL}/api/auth/oidc/callback${q >= 0 ? req.originalUrl.slice(q) : ''}`);
});

// Health answers before setup too: the server is up and only needs its first
// account, which the Android app's connect screen says instead of "not
// reachable". A server that is set up still answers exactly { ok: true }.
router.get('/api/health', (req, res) => res.json(setupRequired() ? { ok: true, setup_required: true } : { ok: true }));

// Setup enforcement — block data APIs until the first user account is created.
// /api/auth/* is allowed so the client can register the admin. /api/r/*
// (public share-link reads) is also allowed so a recipient with a
// shared link doesn't 503 on a fresh install (the token still has to
// exist in the DB to return anything).
//
// In intentional single-user mode (admin explicitly disabled user management
// via DELETE /api/auth/management or POST /api/auth/recover), there are no
// users by design and data APIs should be open. The single_user_mode flag in
// app_config distinguishes this from a true fresh install. Mirrors the
// NutriTrace #34 part-2 fix.
router.use('/api', (req, res, next) => {
  if (req.path.startsWith('/auth')) return next();
  if (req.path.startsWith('/r/'))   return next();
  // Everyone's defaults, for the setup wizard (cooktrace#93).
  if (req.method === 'GET' && req.path === '/app-config/defaults') return next();
  if (!setupRequired()) return next();              // set up, or single-user mode by choice
  res.status(503).json({ error: 'Setup required', setup_required: true });
});

// API routes
// OIDC public routes mount BEFORE authRoutes so /api/auth/oidc/* never falls
// into authRoutes' 404 path. Both are exempt from the setup-required gate
// above (it allows anything under /auth) so OIDC can bootstrap a fresh
// install.
router.use('/api/auth/oidc', oidcRoutes);
// Two-step sign-in (nutritrace#222): before authRoutes, under /api/auth like sign-in.
router.use('/api/auth/two-step', twoStepRoutes);
router.use('/api/auth',   authRoutes);
// OIDC admin (provider CRUD) — gated by requireAuth + requireAdmin inside
// the router; setup-required gate blocks it until a user exists, which is
// the right ordering (no admin UI before the first user).
router.use('/api/admin/oidc', oidcAdminRoutes);
// proxy already registered before auth (line 64)
router.use('/api/data',         dataRoutes);
router.use('/api/upload',       uploadRoutes);
router.use('/api/settings',     settingsRoutes);
router.use('/api/app-config',   appConfigRoutes);
router.use('/api/off-local',    offLocalRoutes);
router.use('/api/ai',           aiRoutes);
router.use('/api/full-backup',  fullBackupRoutes);
router.use('/api/updates',      updatesRoutes);
router.use('/api/sync',         syncRoutes);
router.use('/api/recipes',      recipesRoutes);
router.use('/api/pantry',       pantryRoutes);
router.use('/api/cook-diary',   cookDiaryRoutes);
router.use('/api/shopping',     shoppingRoutes);
router.use('/api/nt',           ntFederationRoutes);
router.use('/api/notify',       notifyRoutes);
router.use('/api/units',        unitsRoutes);
router.use('/api/off',          offContributeRoutes);
router.use('/api/cookbooks',    cookbooksRoutes);
router.use('/api/kitchens',     kitchensRoutes);
// Any signed-in user's own tokens; /api/admin/api-tokens stays for older
// Android builds.
router.use('/api/tokens', apiTokensRoutes);
router.use('/api/admin/api-tokens', apiTokensRoutes);
router.use('/api/admin/webhooks', webhooksRoutes);
router.use('/api/mcp',          mcpRoutes);
router.use('/api/v1',           v1ApiRoutes);
router.use('/api/r',            shareRoutes);   // public share-link reads

// Serve Svelte frontend (production build) — anything except index.html.
// Content-hashed assets (in /assets/) are safe to cache forever — new deploy =
// new filename. The index.html itself goes through the SPA fallback below so
// it can be templated with __CT_CONFIG__.
router.use(express.static(path.join(__dirname, 'dist'), {
  index: false,                  // skip index.html — handled by templated fallback
  setHeaders(res, filePath) {
    if (filePath.includes('/assets/')) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.set('Cache-Control', 'no-cache');
    }
  }
}));

// Read the built index.html once at startup and inject __CT_CONFIG__ so the
// client knows its base path at runtime. Empty BASE_URL → empty basePath →
// behaviorally identical to a deploy without this feature.
const _indexHtmlPath = path.join(__dirname, 'dist', 'index.html');
let _indexHtmlTemplated = '';
try {
  const raw = fs.readFileSync(_indexHtmlPath, 'utf8');
  _indexHtmlTemplated = raw.replace(
    '</head>',
    `<script>window.__CT_CONFIG__ = { basePath: ${JSON.stringify(BASE_URL)} };</script></head>`
  );
} catch (e) {
  logger.warn(`[server] could not pre-template dist/index.html: ${e.message}`);
}

// A public recipe link. Same app page, with the recipe's name, a line about
// it, and its photo in <head> so chat apps can preview the link. An unknown
// or removed token still gets the page (it says the link is gone) but with
// a 404, so a preview shows nothing.
router.get('/r/:token', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  if (!_indexHtmlTemplated) return res.sendFile(_indexHtmlPath);
  const html = publicPageHtml(_indexHtmlTemplated, BASE_URL);
  const recipe = getPublicRecipe(req.params.token);
  if (!recipe) return res.status(404).set('Content-Type', 'text/html').send(html);
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const origin = `${proto}://${req.headers['x-forwarded-host'] || req.get('host')}`;
  const pageUrl = `${origin}${BASE_URL}/r/${encodeURIComponent(req.params.token)}`;
  const head = publicRecipeHead(recipe, { origin, basePath: BASE_URL, pageUrl });
  res.set('Content-Type', 'text/html').send(injectPublicHead(html, head));
});

// SPA fallback — serves the templated index.html for any route under BASE_URL.
// Express 5 / path-to-regexp 8 requires named splat syntax for catch-alls;
// `/{*splat}` matches every path including the root, so the SPA HTML is
// served for any non-API GET that fell through.
router.get('/{*splat}', (req, res) => {
  res.set('Cache-Control', 'no-cache');
  if (_indexHtmlTemplated) {
    res.set('Content-Type', 'text/html').send(_indexHtmlTemplated);
  } else {
    res.sendFile(_indexHtmlPath);
  }
});

// Mount the router at BASE_URL (or root if unset).
app.use(BASE_URL || '/', router);

// ── Global error handler ───────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  logger.error(`${req.method} ${req.path} — ${err.stack || err.message}`);
  if (!res.headersSent) {
    res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
  }
});

// ── Process-level safety nets ─────────────────────────────────────────────
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection:', reason instanceof Error ? reason.stack : reason);
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught exception:', err.stack || err.message);
  process.exit(1);
});

app.listen(PORT, async () => {
  logger.info(`CookTrace running on port ${PORT}`);

  // One-time repair for instances that enabled user management on a build
  // where the handover was incomplete (TraceApps/docs#2). No-op once clean.
  try {
    const { repairOrphanedData } = await import('./lib/claim-anonymous-data.js');
    const r = repairOrphanedData();
    if (r.ambiguous) {
      logger.warn(`[claim] ${r.rows} row(s) from single-user mode are unowned, but this instance has more than one account so they cannot be attributed automatically. See https://traceapps.github.io/docs/auth/local-users/`);
    } else if (r.rows) {
      logger.info(`[claim] adopted ${r.rows} row(s) left over from single-user mode into user ${r.repaired}`);
    }
  } catch (e) {
    logger.warn(`[claim] orphan repair skipped: ${e.message}`);
  }

  // Photos stored embedded in their rows (pushed by the Android app before
  // the push turned them into files) become files. After listening, so it
  // never holds up startup; it tries again on every start until all are done.
  import('./lib/inline-photos.js').then(({ repairInlinePhotos }) => repairInlinePhotos()).catch(e => {
    logger.warn(`[inline-photos] repair skipped: ${e.message}`);
  });

  // Stored keys and tokens that a public secret locked get this server's own (lib/relock-stored.js).
  import('./lib/relock-stored.js').then(({ relockStored }) => { relockStored(db); })
    .catch(e => logger.warn(`[secrets] not locked again: ${e.message}`));

  // Secrets people saved in their settings before #92 are stored encrypted.
  import('./lib/secret-settings.js').then(({ sealStoredSecrets }) => {
    const n = sealStoredSecrets(db);
    if (n) logger.info(`[secrets] encrypted ${n} saved secret(s) in user settings`);
  }).catch(e => logger.warn(`[secrets] not sealed: ${e.message}`));

  // The local Open Food Facts mirror (OFF_LOCAL_DB): open it, or start the
  // first download in the background, then refresh it on its schedule.
  import('./lib/off-local.js').then(({ primeFromStartup }) => primeFromStartup()).catch(e => {
    logger.warn(`[off-local] prime failed: ${e.message}`);
  });
  import('./lib/off-local-scheduler.js').then(({ startOffLocalScheduler }) => startOffLocalScheduler()).catch(e => {
    logger.warn(`[off-local-scheduler] failed to start: ${e.message}`);
  });

  // Start the notification + sync scheduler
  import('./lib/scheduler.js').then(({ startScheduler }) => startScheduler()).catch(e => {
    logger.warn(`[scheduler] failed to start: ${e.message}`);
  });

});

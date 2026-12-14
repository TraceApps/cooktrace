import { writable, get, derived } from 'svelte/store';
import { pickInitialLocale } from '../i18n/index.js';
import { DB } from '../lib/db.js';
import { settingPrefix, settingScope } from '../lib/setting-key.js';
import { FACTS_COLUMN_DEFAULT } from '../lib/facts-column.js';
import { regionalDefault, rememberInstanceDefaults } from '../lib/regional-defaults.js';
import { REGIONAL_OPTIONS } from '../../server/lib/regional-options.js';
// Whose settings: the account (and server) they're kept for.
const _userKey = () => settingPrefix();

const _dlog = import.meta.env?.DEV
  ? console.log
  : (...a) => { try { if (localStorage.getItem('ct:verboseLogging') === '1') console.log(...a); } catch {} };

// ── Settings categorization ────────────────────────────────────────────────
//
// USER_PREFS — synced to server, travel with the user across devices.
// DEVICE_PREFS — local-only, never synced.
// SERVER_ADMIN — server-only (filtered in server/lib/server-only-keys.js).
//
export const USER_PREFS = new Set([
  // Locale + display
  'language','accentColor','pageBanners','bannerStyle','bannerAnimation','startPage',
  'dateFormat','timeFormat','timezone',
  // Cooking prefs (used by CookTrace features as they ship)
  'measurementSystem',         // 'metric' | 'imperial' — physical units only
  'energyUnit',                // 'kcal' | 'kJ' — separate from measurementSystem (AU/NZ
                               // are metric+kJ but UK/EU/Canada are metric+kcal)
  'defaultServings',           // number
  'dietaryPrefs',              // string[] (e.g. ['vegetarian','gluten-free'])
  'allergens',                 // string[]
  // Who you cook for (lib/allergens.js cleanHousehold): names, allergies,
  // diets, dislikes and the days each is home. Allergy warnings and planned
  // servings follow it.
  'household',
  'visibleNutriments',         // string[] of nutriment ids shown in the FDA box
  'customNutriments',          // { id, label, unit }[] the user added (same as NutriTrace)
  'nutritionFactsColumn',      // 'dv' | 'per100': the FDA box's right column (same as NutriTrace #297)
  'customUnits',               // string[] of user-defined unit abbreviations
  // NutriTrace federation (Phase 2)
  'ntInstanceUrl','ntInstanceToken','ntFederationEnabled','ntConnectionVerified',
  // AI Assistant ("Trace" persona)
  'aiEnabled','aiProvider','aiApiKey','aiModel','aiBaseUrl','aiAssistantName','aiKeyVerified',
  // CookTrace-only mascot flourish: render the same animated TraceFace
  // with a chef hat layered on top everywhere it appears.
  'traceChefHat',
  // Smart Log (hold-to-record on the FAB → AI parses spoken intent → tool execution)
  'smartLogEnabled',
  // Language the Smart Log microphone listens for ('auto' = device locale)
  'smartLogVoiceLang',
  // URL Import Engine — 'standard' | 'enhanced' (recipe-scrapers) | 'smart' (AI)
  'urlImportEngine','urlImportFallback',
  // Pantry view mode — 'grid' (default photo cards) | 'list' (compact rows)
  'pantryView',
  // Diary view the Diary opens on — 'list' (default) | 'week' | 'month' | 'photos'
  'diaryView',
  // Shopping list grouping — 'aisle' (default) | 'recipe' | 'flat'
  'shoppingGroupBy',
  // What happens to items after check — 'bottom' (default, sink to end
  // of group) | 'hide' (soft-remove until Show Checked toggled)
  'shoppingCheckedBehavior',
  // When true, recipes shared with the user (via a Kitchen or a
  // direct grant) also appear in the main Recipes list alongside
  // their own, badged so ownership is still clear. Off by default —
  // the Shared tab stays as the canonical view for "not mine but
  // I can cook from it". Users who prefer Mealie's one-pool feel
  // flip this on.
  'mixSharedIntoRecipes',
  // When true (default false), saving a recipe whose ingredients aren't
  // already linked to a pantry row will auto-create a pantry row by
  // ingredient name. Off by default — typing "flour" shouldn't silently
  // populate the pantry catalog. Users opt in to grow their pantry as
  // they cook.
  'autoCreatePantryFromRecipes',
  // Active kitchen for users with multiple memberships
  'currentKitchenId',
  // Notifications
  'notifLocalEnabled','notifPushService',
  'appriseUrl','appriseTag','gotifyUrl','gotifyToken','ntfyUrl','ntfyTopic','ntfyToken',
  // Pantry expiration digest. Enable ships a once-a-day roll-up of
  // items expiring within the user-picked window; keeps the delivery
  // channel(s) consistent with every other reminder (local + configured
  // push service).
  'notifExpiryEnabled','notifExpiryDaysBefore','notifExpiryTime',
  // Open Food Facts. Search prefs + contribution credentials.
  'offEnabled','offSearchLanguage','offSearchCountry',
  'offUsername','offPassword','offUploadCountry',
  // USDA FoodData Central.
  'usdaEnabled','usdaApiKey',
  // Which source chip the Pantry page opens on. See createSettingStore
  // for defaults + behavior. Ported from NutriTrace #128.
  'pantryDefaultSource',
  // Barcode scanner preferences (matches NT key names).
  'barcodeBeep','barcodeFlashlight',
  // Hours between automatic update checks: 1, 4, 12, 24, or 0 for manual only.
  'updateCheckInterval',
]);

export const DEVICE_PREFS = new Set([
  'appearance','navStyle','sidebarPersistent','disableAnimations',
  'forceMobileLayout',     // per-device layout opt-out (mirrors NT/LT)
  'biometricLoginEnabled', // Android-only, per-device biometric unlock for sign-in
]);

const SERVER_SETTINGS = USER_PREFS;

import { isNative, getServerUrl, getAuthToken, apiUrl } from '../lib/platform.js';

function _settingsUrl() { return apiUrl('/api/settings'); }

function _authHeaders() {
  const h = { 'Content-Type': 'application/json' };
  if (isNative && getServerUrl()) {
    const token = getAuthToken();
    if (token) h['Authorization'] = `Bearer ${token}`;
  } else if (!isNative) {
    const csrf = localStorage.getItem('ct:csrf');
    if (csrf) h['X-CSRF-Token'] = csrf;
  }
  return h;
}

const _saveQueue = {};
const _recentlyChanged = new Map();
export function isRecentlyChanged(key) {
  const ts = _recentlyChanged.get(key);
  return ts && Date.now() - ts < 10000;
}
let _suppressSync = false;

export function _applySetting(key, value) {
  _suppressSync = true;
  DB.setSetting(key, value);
  _suppressSync = false;
}

function _isLoggedIn() { return !!localStorage.getItem('wl:userId'); }
function _shouldSyncToServer() { return _isLoggedIn() && !(isNative && !getServerUrl()); }

export function scheduleSave(key, value) {
  if (!SERVER_SETTINGS.has(key)) return;
  if (_suppressSync) return;
  clearTimeout(_saveQueue[key]);
  // The account the change was made for: if another one is signed in by
  // the time it goes, it doesn't go (it would land in that account).
  const forUser = _userKey();
  _saveQueue[key] = setTimeout(async () => {
    if (_userKey() !== forUser) return;
    if (!_shouldSyncToServer()) return;
    // The phone's copy as it is before it goes, so only that copy is marked
    // sent: one changed again meanwhile stays waiting for the sync.
    const stamps = isNative ? await _settingStamps({ [key]: value }) : [];
    try {
      const url = _settingsUrl();
      _dlog(`[settings] pushing ${key}=${JSON.stringify(value)} to ${url}`);
      const res = await fetch(url, {
        method: 'PUT',
        credentials: 'include',
        headers: _authHeaders(),
        body: JSON.stringify({ key, value }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`Server responded ${res.status}`);
      if (isNative) {
        try {
          const { dbMarkSettingsSynced } = await import('../lib/db-native.js');
          await dbMarkSettingsSynced(stamps);
        } catch {}
      }
    } catch (e) {
      console.warn(`[settings] direct push failed for ${key}:`, e.message);
    }
  }, 600);
}

// The phone's copy of these settings now (lib/db-native.js dbSettingStamps),
// where it holds the value about to go (`values`: key to value) and is this
// account's copy (lib/local-account.js): a change still waiting for another
// account, or made since, isn't marked sent.
async function _settingStamps(values) {
  try {
    const { localDataIsThisAccount } = await import('../lib/local-account.js');
    if (!(await localDataIsThisAccount().catch(() => false))) return [];
    const stamps = await (await import('../lib/db-native.js')).dbSettingStamps(Object.keys(values));
    return stamps.filter(r => r.value === (values[r.key] == null ? null : JSON.stringify(values[r.key])));
  } catch { return []; }
}

/**
 * A setting changed here, into the phone's copy (Android), where the sync
 * sends it and an account switch counts it as a change waiting. Only into
 * a copy that is this account's: the account signing in writes its own
 * settings as the app starts, before the app has checked whose copy the
 * phone holds (lib/local-account.js), and they'd count as the last
 * account's changes. Nor while signed out. They still go straight to the
 * server (scheduleSave).
 */
export async function mirrorSetting(key, value) {
  if (!isNative) return;
  // Signed out on a server: nobody's change (the app sets defaults as it
  // starts on the sign-in screen).
  if (getServerUrl() && !getAuthToken()) return;
  const { localDataIsThisAccount } = await import('../lib/local-account.js');
  if (!(await localDataIsThisAccount().catch(() => false))) return;
  const { dbUpsertSetting } = await import('../lib/db-native.js');
  await dbUpsertSetting(key, value);
}

export async function bulkSet(settingsObj) {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  const entries = Object.entries(settingsObj);
  if (entries.length === 0) return;
  const userPrefEntries = entries.filter(([k]) => USER_PREFS.has(k));

  _suppressSync = true;
  try {
    for (const [key, value] of entries) DB.setSetting(key, value);
  } finally { _suppressSync = false; }

  if (isNative && userPrefEntries.length > 0) {
    try {
      for (const [key, value] of userPrefEntries) await mirrorSetting(key, value);
    } catch (e) {
      console.warn('[settings] bulk native upsert failed:', e.message);
    }
  }

  if (!_shouldSyncToServer() || userPrefEntries.length === 0) return;
  const stamps = isNative ? await _settingStamps(Object.fromEntries(userPrefEntries)) : [];
  try {
    const url = _settingsUrl() + '/bulk';
    const bulkObj = Object.fromEntries(userPrefEntries);
    const res = await fetch(url, {
      method: 'PUT',
      credentials: 'include',
      headers: _authHeaders(),
      body: JSON.stringify({ settings: bulkObj }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Server responded ${res.status}`);
    if (isNative) {
      try {
        const { dbMarkSettingsSynced } = await import('../lib/db-native.js');
        await dbMarkSettingsSynced(stamps);
      } catch {}
    }
  } catch (e) {
    console.warn('[settings] bulk push failed:', e.message);
  }
}

/**
 * The server's values into this device's settings, the setting stores
 * following at once (wl:setting); nothing is sent back. `skip(key)` keeps a
 * key as it is here (a sync's pull: a change made here that hasn't gone up).
 * `reset` lists keys reset on the server (Clear All Settings): they go back
 * to their defaults here.
 */
export function applyServerSettings(values, { skip = () => false, reset = [] } = {}) {
  _suppressSync = true;
  try {
    // CRITICAL: skip DEVICE_PREFS keys. These are local-only (form-factor
    // or hardware specific) and should never be overwritten by server
    // values. Stale rows can exist from before the device-pref filter
    // was added on the write path; without this filter every settings
    // poll would overwrite a tablet's `sidebarPersistent: true` with a
    // phone's `false` and the persistent-sidebar toggle would silently
    // turn off mid-session.
    for (const [key, value] of Object.entries(values || {})) {
      if (DEVICE_PREFS.has(key) || skip(key)) continue;
      DB.setSetting(key, value, true);
    }
    for (const key of reset) {
      if (DEVICE_PREFS.has(key) || skip(key)) continue;
      DB.removeSetting(key);
      window.dispatchEvent(new CustomEvent('wl:setting', { detail: { key } }));
    }
  } finally { _suppressSync = false; }
}

export async function loadServerSettings() {
  if (!_shouldSyncToServer()) return;
  try {
    const res = await fetch(_settingsUrl(), { credentials: 'include', headers: _authHeaders(), signal: AbortSignal.timeout(8000) });
    if (!res.ok) return;
    const serverSettings = await res.json();
    applyServerSettings(serverSettings);
    _suppressSync = true;
    // Only into a copy that is this account's: signing in as someone else
    // loads their settings before the app has checked whose copy the phone
    // holds (lib/local-account.js), and they'd land in the last account's.
    const ownCopy = isNative && await import('../lib/local-account.js').then(m => m.localDataIsThisAccount()).catch(() => false);
    if (ownCopy) {
      try {
        const { dbUpsertSetting, dbMarkSettingsSynced } = await import('../lib/db-native.js');
        const keys = [];
        // Same DEVICE_PREFS skip as the localStorage loop above.
        for (const [key, value] of Object.entries(serverSettings)) {
          if (DEVICE_PREFS.has(key)) continue;
          await dbUpsertSetting(key, value);
          keys.push(key);
        }
        if (keys.length) await dbMarkSettingsSynced(await _settingStamps(Object.fromEntries(keys.map(k => [k, serverSettings[k]]))));
      } catch (e) {
        console.warn('[settings] native SQLite mirror failed:', e.message);
      }
    }
    _suppressSync = false;

    try {
      if (typeof window !== 'undefined') {
        const accent = DB.getSetting('accentColor', 'mint');
        const appearanceVal = DB.getSetting('appearance', 'system');
        applyAccentColor(accent);
        applyAppearance(appearanceVal);
      }
    } catch {}
  } catch { _suppressSync = false; }
}

// Global wl:setting listener — catches direct DB.setSetting() calls and
// pushes USER_PREFS keys to server. Mirrors the NutriTrace pattern.
if (typeof window !== 'undefined') {
  window.addEventListener('wl:setting', (e) => {
    const key = e.detail?.key;
    if (!key) return;
    if (!USER_PREFS.has(key)) return;
    if (_suppressSync) return;
    const value = DB.getSetting(key, undefined);
    _recentlyChanged.set(key, Date.now());
    if (isNative) mirrorSetting(key, value).catch(() => {});
    scheduleSave(key, value);
  });
}

// Every setting store, so they can all be read again for another account
// (reloadSettingStores). Settings are kept per account in this app's
// storage (lib/db.js, lib/setting-key.js), but a store holds the value it
// read when the app started; without this, the next account to sign in saw
// the last one's values (units, AI keys, kitchen...) and could save them
// as its own.
const _settingStores = [];
let _storesUser = _userKey();

/** Read every setting store again if the signed-in account changed (or
 *  `force`), and drop the last account's changes still waiting to go to
 *  the server. Values are set straight into the stores: nothing is
 *  written or sent. */
export function reloadSettingStores({ force = false } = {}) {
  const now = _userKey();
  if (!force && now === _storesUser) return false;
  _storesUser = now;
  for (const k of Object.keys(_saveQueue)) { clearTimeout(_saveQueue[k]); delete _saveQueue[k]; }
  _recentlyChanged.clear();
  for (const { key, defaultValue, store } of _settingStores) store.set(DB.getSetting(key, _resolve(defaultValue)));
  return true;
}

// A store's default may be a function, worked out each time it's needed:
// the regional ones follow the server's defaults and this device's locale
// (regionalStore, below).
const _resolve = d => (typeof d === 'function' ? d() : d);

function createSettingStore(key, defaultValue) {
  const store = writable(DB.getSetting(key, _resolve(defaultValue)));
  _settingStores.push({ key, defaultValue, store });

  window.addEventListener('wl:setting', (e) => {
    if (e.detail && e.detail.key === key) {
      const next = DB.getSetting(key, _resolve(defaultValue));
      const prev = get(store);
      if (JSON.stringify(prev) !== JSON.stringify(next)) store.set(next);
    }
  });

  return {
    subscribe: store.subscribe,
    set(value) {
      const current = DB.getSetting(key, _resolve(defaultValue));
      if (JSON.stringify(current) === JSON.stringify(value)) {
        store.set(value);
        return;
      }
      DB.setSetting(key, value);
      store.set(value);
      if (_suppressSync) return;
      _recentlyChanged.set(key, Date.now());
      if (isNative && SERVER_SETTINGS.has(key)) mirrorSetting(key, value).catch(() => {});
      scheduleSave(key, value);
    },
    update(fn) {
      const current = DB.getSetting(key, _resolve(defaultValue));
      this.set(fn(current));
    },
    get() { return get(store); }
  };
}

// ── Regional defaults (cooktrace#93) ─────────────────────────────────────
// Language, units, date and time, and food search start, for someone who
// never chose, from the server's defaults (Settings > Users), else this
// device's locale, else `fallback`. Their own choice always wins, and the
// default is never saved as theirs.

/** Whose defaults: the server's, as settings are kept per server (the
 *  Android app can switch servers; lib/setting-key.js). */
export function instanceDefaultsScope() {
  return settingScope();
}

function regionalStore(key, fallback) {
  const allowed = REGIONAL_OPTIONS[key]?.values || null;
  return createSettingStore(key, () => regionalDefault(key, fallback, { scope: instanceDefaultsScope(), allowed }));
}

/** What a regional setting shows for someone who hasn't chosen: for a
 *  module that reads settings without the stores (lib/off.js). */
export function regionalFallback(key, fallback) {
  return regionalDefault(key, fallback, { scope: instanceDefaultsScope(), allowed: REGIONAL_OPTIONS[key]?.values || null });
}

/**
 * The server's defaults, kept for offline, and every store showing a
 * default (nobody chose) moved to them at once. Nothing is written into
 * the account or sent.
 */
export function applyInstanceDefaults(values) {
  if (!rememberInstanceDefaults(values, instanceDefaultsScope())) return false;
  for (const { key, defaultValue, store } of _settingStores) {
    if (typeof defaultValue === 'function') store.set(DB.getSetting(key, defaultValue()));
  }
  return true;
}

/** Ask the server for its defaults (signed in or not). Offline, the last
 *  ones stay. In the Android app's Local mode there's no server: the
 *  phone's locale alone. */
export async function loadInstanceDefaults() {
  if (isNative && !getServerUrl()) return;
  try {
    const res = await fetch(apiUrl('/api/app-config/defaults'), { credentials: 'include', signal: AbortSignal.timeout(8000) });
    if (!res.ok) return;
    const body = await res.json();
    applyInstanceDefaults(body?.values || {});
  } catch { /* offline: the last ones stay */ }
}

// ── Device prefs (local-only) ──────────────────────────────────────────────
export const appearance        = createSettingStore('appearance',        'system');
export const navStyle          = createSettingStore('navStyle',          'both');
export const sidebarPersistent = createSettingStore('sidebarPersistent', false);
export const disableAnimations = createSettingStore('disableAnimations', false);
export const biometricLoginEnabled = createSettingStore('biometricLoginEnabled', false);
// Force-mobile layout: keep the mobile single-column pattern even on
// wide viewports. Gates every desktop @media rule via the
// :global(html:not(.force-mobile-layout)) prefix in Settings. Off by
// default; the App.svelte reactive toggles the .force-mobile-layout
// class on <html> so any future desktop-only layout can opt in.
export const forceMobileLayout = createSettingStore('forceMobileLayout', false);

// ── User prefs (server-synced) ─────────────────────────────────────────────
// The browser or phone's own language until one is chosen (nutritrace#323).
export const language    = regionalStore('language',    pickInitialLocale);
export const accentColor = createSettingStore('accentColor', 'mint');
// Page banners — three styles:
//   'animated' = tall header with the page's illustrated SVG
//   'gradient' = compact header filled with the active accent gradient (default)
//   'off'      = compact header, no decoration
// `pageBanners` is kept as a derived alias so existing call sites (route
// has-banner class, padding maths) continue to mean "show the tall illustrated
// header layout" — true ONLY for 'animated'.
//
// Migration matrix:
//   - Saved bannerStyle → keep the explicit pick (any return user who's been
//     in Settings → Appearance since the gradient setting shipped).
//   - Legacy pageBanners=false → 'off' (user explicitly hid banners; respect it).
//   - Anything else (including the legacy default pageBanners=true) → 'gradient',
//     since the prior 'true' default was never an explicit "I want the
//     illustrated banner" choice. Resolved value is persisted so subsequent
//     boots short-circuit to the saved-pick path.
function _migrateBannerStyle() {
  const saved = DB.getSetting('bannerStyle', null);
  if (saved != null) return saved;
  // Legacy pageBanners=false → 'off' (respect explicit opt-out).
  // Anything else → 'animated' (preserve the existing-user experience).
  // New users completing the Wizard get 'gradient' written into their
  // settings batch by finish() — that's a 100%-reliable "this is a new
  // install" signal that doesn't require scraping localStorage. Mirrors
  // LiftTrace d24bed5.
  if (DB.getSetting('pageBanners', true) === false) return 'off';
  return 'animated';
}
export const bannerStyle = createSettingStore('bannerStyle', _migrateBannerStyle());
// pageBanners is now a legacy derived alias. Illustrated SVG banners were
// retired (mirrors LiftTrace's banner rebuild). Kept around as
// `bannerStyle !== 'off'` for any downstream code still importing it.
export const pageBanners = derived(bannerStyle, $s => $s !== 'off');
// bannerAnimation picks which CSS animation applies when bannerStyle is
// 'animated'. Four styles: 'shimmer' (default), 'drift', 'pulse', 'aurora'.
export const bannerAnimation = createSettingStore('bannerAnimation', 'shimmer');
export const startPage   = createSettingStore('startPage',   '/');
export const dateFormat  = regionalStore('dateFormat',  'US');
export const timeFormat  = regionalStore('timeFormat',  '12h');
export const timezone    = createSettingStore('timezone',    '');

// Cooking prefs
export const measurementSystem = regionalStore('measurementSystem', 'imperial');
export const defaultServings   = createSettingStore('defaultServings',   2);

// Recipes list sort. Mirrors NutriTrace's per-list sort settings (food /
// meal / recipe), but adapted to CookTrace's signals:
//   'fav-alpha' — favorites first, then alphabetical (default)
//   'alpha'     — straight alphabetical
//   'recent'    — last_cooked_at desc, never-cooked at the bottom alphabetical
//   'most'      — cook_count desc, ties alphabetical
//   'newest'    — created_at desc (most recently added first)
export const recipesSort = createSettingStore('recipesSort', 'fav-alpha');

// Pantry view mode — 'grid' = default photo-card grid, 'list' = compact
// row-per-item layout for users with very large catalogs who want to
// scan more density per screen.
export const pantryView = createSettingStore('pantryView', 'grid');
// The Diary view last picked with its switch (#120). A view opened by a
// link or a heatmap day doesn't change it.
export const diaryView = createSettingStore('diaryView', 'list');
export const shoppingGroupBy         = createSettingStore('shoppingGroupBy',         'aisle');
export const shoppingCheckedBehavior = createSettingStore('shoppingCheckedBehavior', 'bottom');
export const mixSharedIntoRecipes    = createSettingStore('mixSharedIntoRecipes',    false);

// Auto-create pantry rows when saving a recipe whose ingredients
// aren't already linked. Off by default — typing "flour" in a recipe
// editor shouldn't silently grow the pantry catalog with rows that
// don't carry brand / nutrition / stock. Users can flip this on if
// they want the catalog to grow organically as they cook.
export const autoCreatePantryFromRecipes = createSettingStore('autoCreatePantryFromRecipes', false);

// Energy unit is independent from measurementSystem. Most metric countries
// (UK / EU / Canada) still use kcal — AU + NZ are the kJ outliers. So both
// systems default to kcal and the user flips the kJ toggle if they want it.
// Stored nutrition values always stay in kcal; the unit is presentation-only.
export const energyUnit = regionalStore('energyUnit', 'kcal');
export const dietaryPrefs      = createSettingStore('dietaryPrefs',      []);
export const allergens         = createSettingStore('allergens',         []);
export const household         = createSettingStore('household',         []);
// Nutrition + units customization. visibleNutriments default = `null` so
// consumers fall back to DEFAULT_VISIBLE_NUTRIMENT_IDS — that lets us add
// new defaults later without users who never customized losing them.
export const visibleNutriments = createSettingStore('visibleNutriments', null);
export const customUnits       = createSettingStore('customUnits',       []);
export const customNutriments  = createSettingStore('customNutriments',  []);
// Right-hand column of the Nutrition Facts label: 'dv' (% Daily Value) or
// 'per100' (Per 100 g / 100 ml). Same key as NutriTrace, see lib/facts-column.js.
export const nutritionFactsColumn = createSettingStore('nutritionFactsColumn', FACTS_COLUMN_DEFAULT);

// NutriTrace federation (used in Phase 2)
export const ntInstanceUrl       = createSettingStore('ntInstanceUrl',       '');
export const ntInstanceToken     = createSettingStore('ntInstanceToken',     '');
export const ntFederationEnabled = createSettingStore('ntFederationEnabled', false);
// Persists across navigation so the green Connected pill in
// SettingsFederation survives leaving Settings and coming back. Set true
// on a successful /api/nt/test, cleared by any URL/token edit or a
// failed re-test. Mirrors aiKeyVerified in shape.
export const ntConnectionVerified = createSettingStore('ntConnectionVerified', false);

// AI Assistant ("Trace" persona)
export const aiEnabled       = createSettingStore('aiEnabled',       false);
// Server-driven env-lock state. Populated from /api/app-config/env-locks
// at app startup. Mirrors NutriTrace #36 fix so AI_ENABLED=true in env
// actually enables the assistant.
export const envLocks = writable({ smtp: false, ai: false, ai_enabled: false, off_local: false, off_local_only: false, oidc_provider_ids: [] });
export const aiEffectivelyEnabled = derived(
  [aiEnabled, envLocks],
  ([$aiEnabled, $envLocks]) => !!$aiEnabled || (!!$envLocks.ai && !!$envLocks.ai_enabled)
);
export const aiProvider      = createSettingStore('aiProvider',      'claude');
export const aiApiKey        = createSettingStore('aiApiKey',        '');
export const aiModel         = createSettingStore('aiModel',         '');
export const aiBaseUrl       = createSettingStore('aiBaseUrl',       '');
export const aiAssistantName = createSettingStore('aiAssistantName', 'Trace');
// True after a successful "Test" in Settings → Trace. The Trace FAB
// only shows when this flips on (or when the AI is env-locked, since
// the admin has already validated the key). Cleared whenever the user
// changes provider / api key / model / base URL so they can't sail
// past a stale "verified" status.
export const aiKeyVerified  = createSettingStore('aiKeyVerified',  false);
// Optional chef-hat flourish on the TraceFace mascot. Off by default;
// when on, every TraceFace render in CookTrace gets a chef hat layered
// on top while the underlying SVG stays identical to the cross-app
// shared face (NutriTrace + LiftTrace).
export const traceChefHat   = createSettingStore('traceChefHat',   false);
// Smart Log: hold-to-record on the FAB → AI parses spoken intent →
// runs tools (cook a recipe, add to pantry, log to diary, etc.).
// Defaults off; user enables explicitly in Settings → Trace.
export const smartLogEnabled = createSettingStore('smartLogEnabled', false);
// Language the Smart Log microphone listens for. 'auto' follows the device locale.
export const smartLogVoiceLang = createSettingStore('smartLogVoiceLang', 'auto');

// URL Import Engine — which parser tier the scrape route tries first.
// 'standard' = JSON-LD only (always works, ~85% of sites)
// 'enhanced' = recipe-scrapers Python tier (server only, ~99%)
// 'smart'    = AI fallback (cost in tokens, handles weird HTML)
export const urlImportEngine   = createSettingStore('urlImportEngine',   'standard');
export const urlImportFallback = createSettingStore('urlImportFallback', 'standard');

// Active kitchen — null/0 = personal scope, otherwise a kitchens.id.
// Lets users with multiple memberships pick which kitchen they're
// currently cooking out of (governs recipe / pantry / shopping
// visibility client-side; server still honours per-user grants).
export const currentKitchenId = createSettingStore('currentKitchenId', null);

// Notifications
export const notifLocalEnabled = createSettingStore('notifLocalEnabled', true);
export const notifPushService  = createSettingStore('notifPushService',  'none');
// Pantry expiration digest. daysBefore covers the window "expiring
// within N days" that gets rolled into one push per day. Off by
// default so a fresh install never spams. notifExpiryTime is a
// server-local HH:MM string (server has no reliable per-user timezone
// yet) picked by TimePicker in Settings.
export const notifExpiryEnabled     = createSettingStore('notifExpiryEnabled',     false);
export const notifExpiryDaysBefore  = createSettingStore('notifExpiryDaysBefore',  3);
export const notifExpiryTime        = createSettingStore('notifExpiryTime',        '09:00');
export const appriseUrl  = createSettingStore('appriseUrl',  '');
export const appriseTag  = createSettingStore('appriseTag',  '');
export const gotifyUrl   = createSettingStore('gotifyUrl',   '');
export const gotifyToken = createSettingStore('gotifyToken', '');
export const ntfyUrl     = createSettingStore('ntfyUrl',     'https://ntfy.sh');
export const ntfyTopic   = createSettingStore('ntfyTopic',   '');
export const ntfyToken   = createSettingStore('ntfyToken',   '');

// Open Food Facts integration (parity with NutriTrace's foods area).
// `offEnabled` gates the Refresh-from-OFF / Share-to-OFF buttons in
// the pantry editor + barcode-scanner search-bar in the pantry list.
export const offEnabled        = createSettingStore('offEnabled',        true);
export const offSearchLanguage = regionalStore('offSearchLanguage', 'en');
export const offSearchCountry  = regionalStore('offSearchCountry',  'World');
export const offUploadCountry  = createSettingStore('offUploadCountry',  'Auto');
export const offUsername       = createSettingStore('offUsername',       '');
export const offPassword       = createSettingStore('offPassword',       '');

// USDA FoodData Central — opt-in (requires a free API key).
export const usdaEnabled = createSettingStore('usdaEnabled', false);
export const usdaApiKey  = createSettingStore('usdaApiKey',  '');

// Which source chip the Pantry page opens on. Values: 'local' (My Pantry),
// 'all' (fan-out), 'off' (Open Food Facts), 'usda' (FoodData Central).
// Default 'local' preserves pre-#128-port behavior. Ported from NT #128.
export const pantryDefaultSource = createSettingStore('pantryDefaultSource', 'local');

// Barcode scanner — beep on detect (per-user preference), flashlight
// override (form-factor specific but kept on USER_PREFS to mirror NT).
export const barcodeBeep       = createSettingStore('barcodeBeep',       true);
export const barcodeFlashlight = createSettingStore('barcodeFlashlight', false);

// Hours between automatic update checks. 0 = manual only (Settings →
// Updates → Check now is the only way). Also gates the visibility-change
// re-check trigger in App.svelte. Mirrors NT's #updates-cadence-settable.
export const updateCheckInterval = createSettingStore('updateCheckInterval', 4);

// Local-mode scheduled backup. Per-device localStorage (no server in
// local mode). Tick runs JS-side via local-backup-scheduler.js while the
// app is open. Mirrors NutriTrace's same-named keys for TraceApps parity.
export const localBackupSchedule  = createSettingStore('localBackupSchedule',  'off');
export const localBackupTime      = createSettingStore('localBackupTime',      '03:00');
export const localBackupRetention = createSettingStore('localBackupRetention', 7);
export const localBackupLastRun   = createSettingStore('localBackupLastRun',   null);
export const localBackupLastError = createSettingStore('localBackupLastError', null);
// When the schedule or its time was last set: its first run comes at that time (TraceApps/notetrace#44).
export const localBackupSetAt     = createSettingStore('localBackupSetAt',     null);

// ── Apply helpers ──────────────────────────────────────────────────────────
let _lastAppliedAccent = null;
export function applyAccentColor(value) {
  if (value === _lastAppliedAccent) {
    accentColor.set(value);
    return;
  }
  _lastAppliedAccent = value;
  const isHex = /^#[0-9a-fA-F]{6}$/.test(value);
  ['--accent','--accent-2','--accent-dim','--accent-text'].forEach(v =>
    document.documentElement.style.removeProperty(v));
  if (value === 'mint') {
    document.documentElement.removeAttribute('data-accent');
  } else if (isHex) {
    document.documentElement.removeAttribute('data-accent');
    const r = parseInt(value.slice(1,3), 16);
    const g = parseInt(value.slice(3,5), 16);
    const b = parseInt(value.slice(5,7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    document.documentElement.style.setProperty('--accent',      value);
    document.documentElement.style.setProperty('--accent-2',    value);
    document.documentElement.style.setProperty('--accent-dim',  `rgba(${r},${g},${b},0.15)`);
    document.documentElement.style.setProperty('--accent-text', lum > 0.55 ? '#0A0B0F' : '#FFFFFF');
  } else {
    document.documentElement.setAttribute('data-accent', value);
  }
  // Tint the browser-chrome tab bar to match the accent. Chromium
  // reads <meta name="theme-color"> and paints the address-bar strip
  // (and the top of the focused tab on Android) with it, so multi-
  // instance self-hosters can spot which install a tab belongs to at
  // a glance. Favicon stays the branded CT logo.
  _applyThemeColor(value);
  accentColor.set(value);
}

/** Resolve any accent value (named, hex, or fallback) to a hex string.
 *  Names match ACCENT_COLORS in Settings.svelte's picker; both files
 *  must stay in sync when accents are added. */
function _accentToHex(value) {
  if (typeof value !== 'string') return null;
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value;
  const NAMED = {
    mint:   '#4FFFB0', blue:  '#4FC3F7', red:    '#FF7070',
    purple: '#CE93D8', orange:'#FFB547', teal:   '#4DD0E1',
    pink:   '#F48FB1', yellow:'#FFF176', indigo: '#9FA8DA',
    lime:   '#C5E1A5', rose:  '#FF80AB', cyan:   '#80DEEA',
  };
  return NAMED[value] || null;
}

function _applyThemeColor(accentValue) {
  const hex = _accentToHex(accentValue);
  if (!hex) return;
  const meta = document.getElementById('theme-color-meta');
  if (meta) meta.content = hex;
}

let _lastAppliedAppearance = null;
export function applyAppearance(value) {
  if (value === _lastAppliedAppearance) {
    appearance.set(value);
    return;
  }
  _lastAppliedAppearance = value;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = value === 'dark' || (value === 'system' && prefersDark);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  // Re-apply the accent-tinted browser-chrome color; falls back to the
  // bg-based color only when no accent is loaded yet (early boot).
  const accentHex = _accentToHex(_lastAppliedAccent);
  const meta = document.getElementById('theme-color-meta');
  if (meta) meta.content = accentHex || (dark ? '#0A0B0F' : '#F5F7FA');
  appearance.set(value);
}

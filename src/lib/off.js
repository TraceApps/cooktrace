/**
 * off.js — Open Food Facts client helpers, scoped to pantry items.
 *
 * Mirrors NutriTrace's lib/api.js OFF integration, but normalises to
 * the pantry shape (name, brand, barcode, serving_size, serving_unit,
 * nutrition) instead of NT's foods shape.
 *
 * Routing:
 *   - Web (PWA): hits OFF through CookTrace's `/api/proxy?url=` so the
 *     browser's CORS layer is happy (the proxy allowlist already
 *     includes openfoodfacts.org).
 *   - Native server-connected: same proxy path — let the server handle
 *     the outbound request so it can be cached, rate-limited, etc.
 *   - Native LOCAL mode: no server exists, so route through
 *     CapacitorHttp which bypasses the WebView's CORS and reaches
 *     openfoodfacts.org directly.
 */
import { askWithBrands, offBrandName } from './off-brands.js';
import { apiUrl, isNative, getServerUrl, getAuthToken, resolveAssetUrl } from './platform.js';
import { shareWithOff, OffShareError } from './off-contribute.js';
import { deriveSodiumSalt } from './nutriments.js';
import { settingPrefix, settingScope } from './setting-key.js';
import { cleanCodes } from './allergens.js';
import { regionalDefault } from './regional-defaults.js';
import { REGIONAL_OPTIONS } from '../../server/lib/regional-options.js';
import { barcodeOfCountry, ranksOwnBarcodes } from './gs1-country.js';

// A food search setting nobody chose: the server's default, else this
// device's locale (cooktrace#93). Same rule as the settings stores.
function _regional(key, fallback) {
  return regionalDefault(key, fallback, { scope: settingScope(), allowed: REGIONAL_OPTIONS[key].values });
}

const OFF_BASE = 'https://world.openfoodfacts.org';

// Read the user's saved OFF country-filter preference from localStorage.
// Returns the OFF countries_tags value (e.g. `en:norway`) or null when
// 'World' / unset. Store-free so this module doesn't take a settings dep.
function _getOffSearchCountry() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const setKey = settingPrefix() + 'offSearchCountry';
    const raw = localStorage.getItem(setKey);
    const country = raw ? JSON.parse(raw) : _regional('offSearchCountry', 'World');
    if (!country || country === 'World') return null;
    const slug = country.toLowerCase().replace(/\s+/g, '-');
    return slug.startsWith('en:') ? slug : `en:${slug}`;
  } catch { return null; }
}

// Read the user's saved OFF language preference. Barcode lookups send
// it as `lc=<code>`; name search sends it as `langs=` (offSearchLangs
// below). Defaults to 'en'.
function _getOffSearchLanguage() {
  try {
    if (typeof localStorage === 'undefined') return 'en';
    const setKey = settingPrefix() + 'offSearchLanguage';
    const raw = localStorage.getItem(setKey);
    const lang = raw ? JSON.parse(raw) : _regional('offSearchLanguage', 'en');
    if (!lang || typeof lang !== 'string') return 'en';
    return lang.slice(0, 2).toLowerCase();
  } catch { return 'en'; }
}

// The `langs=` value for a name search (nutritrace#320). search-a-licious
// ignores `lc=`, which is what this sent before, so the Search Language
// setting did nothing. English rides along with any other language: a
// product named only in English is still found, and langs=uk alone
// returned nothing on OFF's production index in 2026-11.
export function offSearchLangs(lang) {
  const l = typeof lang === 'string' && lang ? lang.slice(0, 2).toLowerCase() : 'en';
  return l === 'en' ? 'en' : `${l},en`;
}

// Re-rank OFF search results within the fetched page so higher-quality
// entries surface first among equally good matches. OFF's relevance is
// name-match based and doesn't consider completeness: a search for "yogurt"
// returns entries with 3 nutriment fields set alongside entries with 40
// filled in. Within matches of about the same relevance (`_score` within
// 10% of the best in its group, as in NutriTrace), sort by the country's own
// barcodes, image presence, completeness score, then Nutri-Score presence.
// A clearly better match keeps its place: "Milk" stays above "Chocolate
// Milk" whatever their barcodes. Missing fields degrade to 0; a page without
// scores is sorted by quality alone, as before.
//
// With a Search Country of the United States or Canada, that country's own
// barcodes (by GS1 prefix) come first, as in NutriTrace (nutritrace#363):
// a French bottle also tagged "sold in the US" no longer beats the US
// listing. Elsewhere imports are the norm and a local prefix says little.
const OFF_RELEVANCE_BAND = 0.9;
function _rankOFFResults(entries, country = null) {
  if (!Array.isArray(entries)) return [];
  if (entries.length < 2) return entries.map(e => e.item);
  const scored = entries.every(e => typeof e.score === 'number' && Number.isFinite(e.score));
  if (!scored) return _qualitySort(entries.map(e => e.item), country);
  const byScore = entries.slice().sort((a, b) => b.score - a.score);
  const out = [];
  let group = [];
  let top = null;
  const flush = () => { out.push(..._qualitySort(group, country)); group = []; };
  for (const e of byScore) {
    if (top === null || e.score < top * OFF_RELEVANCE_BAND) { flush(); top = e.score; }
    group.push(e.item);
  }
  flush();
  return out;
}
function _qualitySort(items, country) {
  const own = !!country && ranksOwnBarcodes(country);
  return items.slice().sort((a, b) => {
    if (own) {
      const d = (barcodeOfCountry(b.barcode, country) ? 1 : 0) - (barcodeOfCountry(a.barcode, country) ? 1 : 0);
      if (d) return d;
    }
    const aImg = a.img_url ? 1 : 0;
    const bImg = b.img_url ? 1 : 0;
    if (aImg !== bImg) return bImg - aImg;
    const aComp = a.completeness ?? 0;
    const bComp = b.completeness ?? 0;
    if (aComp !== bComp) return bComp - aComp;
    const aNs = a.nutriscore ? 1 : 0;
    const bNs = b.nutriscore ? 1 : 0;
    return bNs - aNs;
  });
}

// CapacitorHttp returns a different response shape than fetch — wrap
// it so callers can `.ok` / `.json()` it the same way.
function _wrapCapacitor(res) {
  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    async json() {
      if (typeof res.data === 'string') return JSON.parse(res.data);
      return res.data;
    },
  };
}

// `live`: ask Open Food Facts itself even when the server has a local mirror
// (Refresh from OFF); the server's proxy skips the mirror for it.
async function _extFetch(url, { live = false } = {}) {
  if (isNative && !getServerUrl()) {
    // Through lib/native-http.js: plain http:// only to a confirmed local server.
    const { NativeHttp } = await import('./native-http.js');
    const res = await askWithBrands(url, u => NativeHttp.get({
      url: u,
      headers: { 'Accept': 'application/json' },
      responseType: 'json',
    }));
    return _wrapCapacitor(res);
  }
  return fetch(apiUrl('/api/proxy?url=' + encodeURIComponent(url) + (live ? '&live=1' : '')));
}

/**
 * Normalize a barcode to its OFF canonical form. OFF stores 12-digit
 * UPC-A codes with a leading zero (canonical EAN-13 form), so a raw
 * 12-digit scan must be padded before lookup or it'll miss the product
 * even when OFF has it under EAN-13. Idempotent for codes that aren't
 * 12 digits (EAN-13, EAN-8, ITF-14, QR payloads pass through unchanged).
 * Ported from NutriTrace commit d338100 (#22 follow-up).
 */
export function canonicalizeBarcode(code) {
  const s = (code || '').toString().trim();
  return /^\d{12}$/.test(s) ? '0' + s : s;
}

/**
 * Look up a barcode on Open Food Facts. Returns a normalized object
 * shaped for the pantry editor, or null if no product / network error.
 */
export async function lookupBarcode(barcode, { live = false } = {}) {
  const code = canonicalizeBarcode(barcode);
  if (!code) return null;
  try {
    const lc = _getOffSearchLanguage();
    // v3 is the current canonical product endpoint. v0/v2 still work
    // (both deprecated per OFF's docs) but new integrations should target
    // v3. Product schema is unchanged between versions; only the envelope
    // status shape differs: v3 returns { status: "success" }, v0/v2 and
    // the local OFF mirror return { status: 1 } — accept both so a mirror
    // hit and a live v3 hit are treated the same. Parallel to NutriTrace
    // #133 migration.
    const url = `${OFF_BASE}/api/v3/product/${encodeURIComponent(code)}?lc=${encodeURIComponent(lc)}`;
    const res = await _extFetch(url, { live });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.status !== 1 && data.status !== 'success') return null;
    return _mapOFFProduct(data.product);
  } catch (e) {
    console.warn('[off] barcode lookup failed:', e);
    return null;
  }
}

// The index's country field: `countries`, filled from the products'
// countries_tags. `countries_tags` itself was dropped from it in 2026-11 and
// every search naming it was refused (TraceApps/nutritrace#355).
export const OFF_COUNTRY_FIELD = 'countries';

// Escape what the person typed for search-a-licious, as NutriTrace does
// (its off-map.js). Lucene reserves `+ - && || ! ( ) { } [ ] ^ " ~ * ? : \ /`:
// unescaped, a search like `12" pizza` or `brand:nestle` was refused as a
// bad query, and a stray quote could close the country filter's quotes.
export function luceneEscape(s) {
  return String(s || '')
    .replace(/[+\-!(){}\[\]^"~*?:\\\/]/g, '\\$&')
    .replace(/&&/g, '\\&\\&')
    .replace(/\|\|/g, '\\|\\|');
}

/** The search-a-licious URL. Lucene goes inline in q=, not a separate
 *  filter param: q=<text> +countries:"en:<slug>". */
export function offSearchUrl(q, { page = 1, country = null, lang = 'en' } = {}) {
  const escaped = luceneEscape(q);
  const qWithFilter = country ? `${escaped} +${OFF_COUNTRY_FIELD}:"${country}"` : escaped;
  return `https://search.openfoodfacts.org/search?q=${encodeURIComponent(qWithFilter)}&json=1&page_size=20&page=${page}&langs=${encodeURIComponent(offSearchLangs(lang))}`;
}

/** Whether a refused search is worth sending again without its country:
 *  Open Food Facts refusing the query itself (a 4xx), not a rate limit (429)
 *  or a server that can't be reached. */
export function offRetryWithoutCountry(status) {
  return status >= 400 && status < 500 && status !== 429;
}

/**
 * Search OFF by free-text product name. Returns up to 20 normalized
 * pantry-shape objects per page (no auth required). When Open Food Facts
 * refuses the country filter itself, the same search goes again without it
 * and the list says so (`countryDropped`). A search that gets no answer
 * throws, so the Pantry says it failed instead of showing no results.
 */
export async function searchByName(query, page = 1) {
  const q = (query || '').trim();
  if (!q) return [];
  const country = _getOffSearchCountry();
  const lang = _getOffSearchLanguage();
  let res = await _extFetch(offSearchUrl(q, { page, country, lang }));
  let countryDropped = false;
  if (!res.ok && country && offRetryWithoutCountry(res.status)) {
    res = await _extFetch(offSearchUrl(q, { page, country: null, lang }));
    countryDropped = res.ok;
  }
  if (!res.ok) throw Object.assign(new Error(`Open Food Facts answered ${res.status}`), { status: res.status });
  const data = await res.json();
  const items = _rankOFFResults((data.hits || [])
    .map(p => ({ item: _mapOFFProduct(p), score: p ? p._score : undefined }))
    .filter(e => e.item), country);
  // A local mirror file without countries searches every country and says so.
  if (countryDropped || (country && data.country_ignored)) items.countryDropped = true;
  return items;
}

/**
 * Submit a pantry item to Open Food Facts with the person's own OFF account
 * (offUsername / offPassword in Settings). There is no shared fallback
 * login: Open Food Facts refuses it (TraceApps/nutritrace#284).
 * Returns { ok: true, photo: null | 'sent' | 'failed' }; throws
 * OffShareError (kind: no_account | login | refused | unreachable).
 */
export async function contributeToOFF(item, settings) {
  const { name, brand, barcode } = item;
  if (!name || !barcode) throw new Error('Name and barcode required');

  const username = String((settings && settings.offUsername) || '').trim();
  const password = (settings && settings.offPassword) || '';
  // An air-gapped server (OFF_LOCAL_ONLY) refuses before the photo is read.
  try {
    const { get } = await import('svelte/store');
    const { envLocks } = await import('../stores/settings.js');
    if (get(envLocks)?.off_local_only) throw Object.assign(new Error('Air-gapped'), { kind: 'off_local_only' });
  } catch (e) {
    if (e?.kind === 'off_local_only') throw e;
  }
  if (!username || !password) throw new OffShareError('no_account');
  const uploadCountry = (settings && settings.offUploadCountry) || 'Auto';
  const lang = (typeof navigator !== 'undefined' && navigator.language || 'en').substring(0, 2).toLowerCase();

  const fields = {
    code: barcode, lang, app_name: 'CookTrace',
    ['product_name_' + lang]: name,
    nutrition_data_per: '100g',
  };
  if (brand) fields.brands = brand;
  // Pantry serving size + unit feed OFF's serving_size field. Skip the
  // 100g default since OFF infers that from nutrition_data_per.
  const portion = item.serving_size;
  const portionUnit = item.serving_unit || 'g';
  if (portion && (parseFloat(portion) !== 100 || portionUnit !== 'g')) {
    fields.serving_size = portion + ' ' + portionUnit;
  }
  if (uploadCountry && uploadCountry !== 'Auto') fields.countries = uploadCountry;
  // Map the nutrition keys OFF expects.
  const nutMap = {
    calories: 'energy-kcal', kilojoules: 'energy', fat: 'fat',
    'saturated-fat': 'saturated-fat', carbohydrates: 'carbohydrates',
    sugars: 'sugars', fiber: 'fiber', proteins: 'proteins',
    salt: 'salt', sodium: 'sodium',
  };
  const nut = item.nutrition || {};
  for (const [key, field] of Object.entries(nutMap)) {
    if (nut[key] !== undefined && nut[key] !== '' && !isNaN(parseFloat(nut[key]))) {
      fields['nutriment_' + field] = nut[key];
    }
  }
  // The item's photo goes up after the product, as a multipart POST.
  let image = item.img_url ? await _imageBlob(item.img_url) : null;
  // Over the server's 10 MB cap: the product goes without it.
  const photoTooBig = !!image && image.size > 10 * 1024 * 1024;
  if (photoTooBig) image = null;

  // The Android app with no server sends to Open Food Facts itself (it
  // allows any origin). Everything else goes through CookTrace's server,
  // which POSTs with the login in the body and names the app.
  if (isNative && !getServerUrl()) {
    const sent = await shareWithOff({ fetchImpl: fetch, userId: username, password, fields, image });
    return photoTooBig ? { ...sent, photo: 'failed' } : sent;
  }
  const fd = new FormData();
  fd.append('user_id', username);
  fd.append('password', password);
  fd.append('fields', JSON.stringify(fields));
  if (image) fd.append('image', image, 'front.jpg');
  const headers = {};
  if (isNative) {
    const token = getAuthToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } else {
    const csrf = typeof localStorage !== 'undefined' ? localStorage.getItem('ct:csrf') : null;
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  let res;
  try {
    res = await fetch(apiUrl('/api/off/contribute'), { method: 'POST', headers, body: fd, credentials: 'include', cache: 'no-store' });
  } catch {
    throw new Error('Could not reach the CookTrace server.');
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Air-gapped server (OFF_LOCAL_ONLY): its own message, not "unreachable".
    if (out.kind === 'off_local_only') throw Object.assign(new Error(out.error || 'Air-gapped'), { kind: 'off_local_only' });
    if (out.kind) throw new OffShareError(out.kind, out.detail || '');
    throw new Error(out.error || `API error ${res.status}`);
  }
  if (out.ok !== true) throw new OffShareError('unreachable');
  return photoTooBig ? { ...out, photo: 'failed' } : out;
}

/** Open Food Facts' answer in plain words (never a parse error), or null for
 *  an error that isn't Open Food Facts' (the caller words it). */
export function offShareMessage(e, t) {
  if (e?.kind === 'off_local_only') return t('off_share.air_gap');
  if (e?.kind === 'login') return t('off_share.login');
  if (e?.kind === 'refused') return e.detail ? t('off_share.refused', { values: { detail: e.detail } }) : t('off_share.refused_plain');
  if (e?.kind === 'unreachable') return t('off_share.unreachable');
  return null;
}

// The photo as a Blob for the upload, or null (it is optional).
async function _imageBlob(imgUrl) {
  try {
    const res = await fetch(resolveAssetUrl(imgUrl), { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob && blob.size && /^image\//.test(blob.type || 'image/') ? blob : null;
  } catch {
    return null;
  }
}

// ── Mapping ────────────────────────────────────────────────────────────
function _num(v, mult = 1) {
  if (v == null || v === '') return 0;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n * mult : 0;
}

// Read a nutriment value from OFF's payload, respecting the per-nutrient
// _modifier field. When OFF flags a nutriment with _modifier === '~' the
// value is an algorithmic estimate / contributor guess, not a label-
// derived fact — OFF's own product page hides it from the nutrition
// facts table. Returning 0 keeps our import in line with what the user
// would see on openfoodfacts.org. Other modifiers ('<', '>', '<=', '>=')
// pass through unchanged since those represent real measured boundaries.
// Ported from NutriTrace commit 881df67.
function _numNut(n, baseField, mult = 1) {
  const baseKey = baseField.replace(/_100g$/, '');
  if (n[baseKey + '_modifier'] === '~') return 0;
  return _num(n[baseField], mult);
}

// OFF keeps every amount in grams. These are the nutrients beyond the
// macros: [our id, OFF field, factor to the unit we track]. mg is x1000,
// mcg x1000000. Same table as NutriTrace. Only what OFF actually has is
// kept, so a missing value is not saved as a real 0.
const _OFF_MICROS = [
  ['starch', 'starch_100g', 1],
  ['caffeine', 'caffeine_100g', 1000],
  ['alcohol', 'alcohol_100g', 1],
  ['vitamin-d', 'vitamin-d_100g', 1000000],
  ['calcium', 'calcium_100g', 1000],
  ['iron', 'iron_100g', 1000],
  ['vitamin-a', 'vitamin-a_100g', 1000000],
  ['vitamin-c', 'vitamin-c_100g', 1000],
  ['vitamin-e', 'vitamin-e_100g', 1000],
  ['vitamin-k', 'vitamin-k_100g', 1000000],
  ['b1', 'vitamin-b1_100g', 1000],
  ['b2', 'vitamin-b2_100g', 1000],
  ['b3', 'vitamin-b3_100g', 1000],
  ['b6', 'vitamin-b6_100g', 1000],
  ['b9', 'vitamin-b9_100g', 1000000],
  ['b12', 'vitamin-b12_100g', 1000000],
  ['b5', 'pantothenic-acid_100g', 1000],
  ['phosphorus', 'phosphorus_100g', 1000],
  ['iodine', 'iodine_100g', 1000000],
  ['magnesium', 'magnesium_100g', 1000],
  ['zinc', 'zinc_100g', 1000],
  ['selenium', 'selenium_100g', 1000000],
  ['copper', 'copper_100g', 1000],
  ['manganese', 'manganese_100g', 1000],
  ['choline', 'choline_100g', 1000],
];

function _mapOFFProduct(p) {
  if (!p || !p.product_name) return null;
  const n = p.nutriments || {};
  const kcal = _numNut(n, 'energy-kcal_100g') || (n.energy_100g ? _numNut(n, 'energy_100g') / 4.184 : 0);

  // OFF data is per 100g unless the product specifies otherwise. We
  // store serving_size = 100, serving_unit = 'g' and trust OFF's
  // nutriment_*_100g fields. The user can change the serving on
  // their pantry item afterwards if they want to scale.
  const nutrition = deriveSodiumSalt({
    calories:        Math.round(kcal * 10) / 10,
    kilojoules:      _numNut(n, 'energy_100g'),
    fat:                   _numNut(n, 'fat_100g'),
    'saturated-fat':       _numNut(n, 'saturated-fat_100g'),
    'trans-fat':           _numNut(n, 'trans-fat_100g'),
    'polyunsaturated-fat': _numNut(n, 'polyunsaturated-fat_100g'),
    'monounsaturated-fat': _numNut(n, 'monounsaturated-fat_100g'),
    carbohydrates:         _numNut(n, 'carbohydrates_100g'),
    sugars:          _numNut(n, 'sugars_100g'),
    'added-sugars':  _numNut(n, 'added-sugars_100g'),
    fiber:           _numNut(n, 'fiber_100g'),
    proteins:        _numNut(n, 'proteins_100g'),
    salt:            _numNut(n, 'salt_100g'),
    sodium:          _numNut(n, 'sodium_100g', 1000),
    potassium:       _numNut(n, 'potassium_100g', 1000),
    cholesterol:     _numNut(n, 'cholesterol_100g', 1000),
  });
  for (const [id, field, mult] of _OFF_MICROS) {
    const raw = n[field];
    if (raw == null || raw === '' || n[field.replace(/_100g$/, '') + '_modifier'] === '~') continue;
    nutrition[id] = _num(raw, mult);
  }

  // Quality signals lifted from OFF for the pantry search UI. Used by
  // _rankOFFResults to sort within a fetched page and by the Pantry
  // page's completeness dot + Nutri-Score / NOVA / origin-flag
  // decorations. Any missing field degrades gracefully.
  const completeness = typeof p.completeness === 'number' ? p.completeness : null;
  const nutriscore   = (p.nutriscore_grade || p.nutrition_grades || '').toLowerCase() || null;
  const nova         = typeof p.nova_group === 'number' ? p.nova_group : null;
  // origins_tags is the real manufacturing origin per OFF's taxonomy;
  // fall back to manufacturing_places_tags. countries_tags (where sold)
  // is deliberately NOT used — flagging a US-sold French product with
  // a US flag would be misleading.
  const originTag = (Array.isArray(p.origins_tags) && p.origins_tags[0])
                 || (Array.isArray(p.manufacturing_places_tags) && p.manufacturing_places_tags[0])
                 || null;

  // Allergens from the label, as Open Food Facts codes (lib/allergens.js).
  // An empty list only means "none" when the ingredients were read;
  // otherwise nobody knows yet (null).
  const read = Array.isArray(p.allergens_tags) && (p.allergens_tags.length > 0 || !!p.ingredients_text || (Array.isArray(p.ingredients_tags) && p.ingredients_tags.length > 0));
  const allergens = read ? cleanCodes(p.allergens_tags) : null;
  const traces = Array.isArray(p.traces_tags) && (read || p.traces_tags.length) ? cleanCodes(p.traces_tags) : null;

  return {
    name:         (p.product_name || '').trim(),
    brand:        offBrandName(p.brands),
    barcode:      p.code || p._id || p.id || '',
    serving_size: 100,
    serving_unit: 'g',
    img_url:      p.image_front_display_url || p.image_front_url || p.image_url || p.image_front_small_url || '',
    nutrition,
    completeness,
    nutriscore,
    nova,
    originTag,
    allergens,
    traces:       allergens != null || traces?.length ? (traces || []) : null,
    allergens_source: allergens != null || traces?.length ? 'label' : null,
    _source:      'off',
  };
}

/**
 * Native: scan a barcode via @capacitor-mlkit/barcode-scanning if
 * available. Returns null on web or if the user cancels. Caller is
 * expected to handle the no-scanner case (the editor's scan icon
 * just no-ops on web in v1; full web-side scanner port is a follow-up).
 */
export async function scanBarcodeNative() {
  if (!isNative) return null;
  try {
    const mod = await import('@capacitor-mlkit/barcode-scanning');
    const { BarcodeScanner } = mod;
    const granted = await BarcodeScanner.requestPermissions();
    if (granted?.camera !== 'granted') return null;
    const result = await BarcodeScanner.scan({ formats: [] }); // any format
    const code = result?.barcodes?.[0]?.rawValue || result?.barcodes?.[0]?.displayValue;
    return code ? String(code).trim() : null;
  } catch {
    return null;
  }
}

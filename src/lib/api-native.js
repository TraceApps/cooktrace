/**
 * api-native.js — CookTrace API impl backed by local SQLite for native
 * standalone mode. Provides the same interface as NtApi in api.js, but
 * every read/write hits the on-device SQLite database created in
 * db-native.js instead of an HTTP server.
 *
 * Active when running on Capacitor AND no server URL is configured.
 * In server-connected native mode the cached impl (api-cached.js) wraps
 * the same local DB with a sync layer.
 *
 * Pattern lifted from /home/sam/Documents/claude_code/nutritrace/src/lib/api-native.js
 * and adapted to CookTrace's recipe domain. Single-user semantics
 * (LOCAL_USER_ID = 1) — multi-user / sharing / kitchens / federation
 * features are no-ops or throw "requires server" in local mode.
 */

import { getDb, LOCAL_USER_ID, dbMarkDisabledUnitsChanged } from './db-native.js';
import { resolveAssetUrl, storedAssetUrl } from './platform.js';
import { serverMediaSource } from './server-media.js';
import { cleanSmartFilter, matchesSmartFilter } from './smart-cookbook.js';
import { recipeContributions, mergeIntoList, parseSources, cooksOnList, onlyListed, withoutRecipe } from './shopping-plan.js';
import { ingredientKey } from './quantity.js';
import { allergenSummary, cleanCodes, cleanOverrides, knownCodes } from './allergens.js';
import { revisionOf, revOf, parseRevision, restoreValues } from './recipe-content.js';
import { usageCounts, recipesUsing } from './pantry-usage.js';
import { Filesystem, Directory } from '@capacitor/filesystem';

// ── Small utilities ──────────────────────────────────────────────────

const JSON_FIELDS_RECIPE = ['ingredients', 'steps', 'tags', 'tools', 'nutrition'];

function _slug(s) {
  return String(s || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'item';
}

function _parseJson(v, fallback) {
  if (v == null) return fallback;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return fallback; }
}

// A recipe's ingredients as groups, as the server reads them
// (normaliseIngredientGroups in server/lib/recipe-hydrate.js): a flat list
// (an old recipe, or one an AI agent made before #94) is one unnamed group.
function _ingredientGroups(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  if (raw.every(r => r && typeof r === 'object' && !Array.isArray(r.items))) return [{ name: '', items: raw }];
  return raw.map(g => ({ name: (g && g.name) || '', items: Array.isArray(g && g.items) ? g.items : [] }));
}
function _stableText(v) {
  if (Array.isArray(v)) return `[${v.map(_stableText).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${_stableText(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
function _sameIngredients(a, b) {
  return _stableText(_ingredientGroups(_parseJson(a, []))) === _stableText(_ingredientGroups(_parseJson(b, [])));
}

function _stringify(v) {
  if (v == null) return null;
  if (typeof v === 'string') return v;
  return JSON.stringify(v);
}

function _bool(v) { return v ? 1 : 0; }

// Calendar days: today by the phone's own clock, moved on the bare date in
// UTC (as the server's lib/calendar-day.js). The UTC date of "now" put a
// New York evening's cook on tomorrow.
function _localToday() { return new Date().toLocaleDateString('sv-SE'); }
function _shiftDay(date, n) { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// Title-case a shopping item name. Mirrors server/routes/shopping.js's
// _titleCaseName — Mealie food names arrive lowercase, and the shopping
// list should follow the project's caps rule regardless of source.
const _MINOR_WORDS = new Set([
  'a','an','and','as','at','but','by','for','if','in','nor','of','on','or','the','to','up','via',
]);
function _titleCaseName(raw) {
  if (raw == null) return raw;
  const s = String(raw).trim();
  if (!s) return s;
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return s;
  return s.split(/(\s+)/).map((tok, i, arr) => {
    if (!tok.trim()) return tok;
    return tok.split('-').map((seg, segIdx) => {
      const lower = seg.toLowerCase();
      const isFirstToken = arr.slice(0, i).every(t => !t.trim());
      const isFirstSeg   = segIdx === 0;
      if (_MINOR_WORDS.has(lower) && !(isFirstToken && isFirstSeg)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    }).join('-');
  }).join('');
}

async function _query(sql, params = []) {
  const db = await getDb();
  const r = await db.query(sql, params);
  return r?.values || [];
}
async function _run(sql, params = []) {
  const db = await getDb();
  return db.run(sql, params);
}
async function _runInsert(sql, params = []) {
  const db = await getDb();
  const r = await db.run(sql, params);
  return r?.changes?.lastId ?? r?.lastId ?? null;
}

// Convert a File / Blob to base64 (sans the data: URL prefix) so it
// can be handed to Filesystem.writeFile.
function _fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const r = String(reader.result || '');
      const i = r.indexOf(',');
      resolve(i >= 0 ? r.slice(i + 1) : r);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ── Row mappers (DB row → app object) ────────────────────────────────

function _recipeFromRow(row, catMap = null) {
  if (!row) return null;
  const out = { ...row };
  for (const f of JSON_FIELDS_RECIPE) {
    out[f] = _parseJson(out[f], f === 'nutrition' ? {} : []);
  }
  out.ingredients = _ingredientGroups(out.ingredients);
  out.imgUrl = resolveAssetUrl(out.img_url) || '';
  out.favorite = !!out.favorite;
  // The joined category, as the server sends it: the list's filter, the
  // recipe's label and Trace all read `recipe.category`.
  if (catMap) out.category = catMap.get(out.category_id) || null;
  return out;
}

async function _recipeCategoryMap() {
  const rows = await _query(
    `SELECT id, name, slug, color FROM recipe_categories
      WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  return new Map(rows.map(r => [r.id, r]));
}

async function _pantryCategoryMap() {
  const rows = await _query(
    `SELECT id, name, slug, icon, color FROM pantry_categories
      WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  const m = new Map();
  for (const r of rows) m.set(r.id, r);
  return m;
}

function _pantryFromRow(row, catMap = null) {
  if (!row) return null;
  const out = { ...row };
  out.nutrition = _parseJson(out.nutrition, null);
  out.imgUrl = resolveAssetUrl(out.img_url) || '';
  out.in_stock = !!out.in_stock;
  out.allergens = knownCodes(out.allergens);
  out.traces = knownCodes(out.traces);
  // Mirror the server's _hydrate: when the row carries a category_id,
  // attach the joined category object so downstream callers (the
  // sheet's pill, the list view) see the same shape as on PWA. Without
  // this, `item.category` would be the slug string and the pill would
  // fall back to the hardcoded PANTRY_CATEGORIES list — which differs
  // in casing from the live pantry_categories rows.
  if (out.category_id != null && catMap) {
    out.category = catMap.get(out.category_id) || null;
  }
  return out;
}

function _diaryFromRow(row) {
  if (!row) return null;
  const out = { ...row };
  if (out.photos) out.photos = _parseJson(out.photos, null);
  return out;
}

// A note on a list item, as the server keeps it (routes/shopping.js _note).
function _note(v) {
  const s = v == null ? '' : String(v).trim();
  return s ? s.slice(0, 500) : null;
}

function _shoppingFromRow(row) {
  if (!row) return null;
  const out = { ...row };
  out.checked = !!out.checked;
  out.sources = parseSources(out.sources);
  return out;
}

// Aisle auto-lookup mirror of server/routes/shopping.js's helper: linked
// pantry item → its category default_aisle → the category name → null.
// Pantry items that count as in stock, as the server counts them
// (server/lib/recipe-hydrate.js buildStockSet): in stock itself, or a
// generic item with a variant in stock.
async function _stockSet() {
  const all = await _query(
    `SELECT id, generic_parent_id, in_stock FROM pantry_items WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  const set = new Set();
  const parents = new Set();
  for (const r of all) {
    if (r.in_stock) {
      set.add(r.id);
      if (r.generic_parent_id != null) parents.add(r.generic_parent_id);
    }
  }
  for (const r of all) if (parents.has(r.id)) set.add(r.id);
  return set;
}

// Each pantry item's allergens and name, for recipe cards' allergens
// (server/lib/recipe-hydrate.js buildAllergenPantry).
async function _allergenPantry() {
  const rows = await _query(
    `SELECT id, name, allergens, traces, allergens_source FROM pantry_items WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  return new Map(rows.map(p => [p.id, p]));
}

// Allergens as stored: JSON text of codes, or null for "not known".
const _codesText = v => (v == null || v === '' ? null : JSON.stringify(cleanCodes(v)));
const _allergenSource = v => (v === 'label' || v === 'user' ? v : null);

// "You have 9 of 11": the recipe card's pantry match (matchSummary on the
// server), worked out here from the phone's own pantry, and what the
// recipe contains (lib/allergens.js), as the server adds to its cards.
function _withPantryMatch(recipe, stock, pantryById = null) {
  if (!recipe) return recipe;
  let have = 0, need = 0;
  for (const g of Array.isArray(recipe.ingredients) ? recipe.ingredients : []) {
    for (const it of (g?.items || [])) {
      need++;
      if (it?.pantry_item_id && stock.has(it.pantry_item_id)) have++;
    }
  }
  return { ...recipe, pantry_match: { have, need }, allergens: allergenSummary(recipe, pantryById) };
}

// The account's in-stock pantry items, by id.
async function _inStockIds() {
  return new Set(
    (await _query(`SELECT id FROM pantry_items WHERE user_id = ? AND in_stock = 1 AND deleted_at IS NULL`, [LOCAL_USER_ID]))
      .map(r => r.id)
  );
}

// The planned cooks with these ids that are still planned, scaled to their
// servings; `onlyMissing` leaves out what's in stock (as the server does).
async function _planContributions(ids, onlyMissing) {
  const list = [...ids].filter(Number.isFinite);
  if (!list.length) return [];
  const planned = await _query(
    `SELECT cd.id AS diary_id, cd.date, cd.servings AS planned_servings,
            r.id, r.servings, r.ingredients
       FROM cook_diary cd JOIN recipes r ON r.id = cd.recipe_id AND r.deleted_at IS NULL
      WHERE cd.user_id = ? AND cd.deleted_at IS NULL AND cd.kind = 'planned'
        AND cd.id IN (${list.map(() => '?').join(',')})`,
    [LOCAL_USER_ID, ...list]
  );
  const stock = await _inStockIds();
  const skip = it => onlyMissing && it.pantry_item_id && stock.has(it.pantry_item_id);
  return planned.flatMap(p => recipeContributions(p, {
    diaryId: p.diary_id, date: p.date, servings: p.planned_servings, skip,
  }));
}

async function _listSources() {
  return _query(`SELECT checked, sources FROM shopping_list WHERE user_id = ? AND deleted_at IS NULL`, [LOCAL_USER_ID]);
}

// A planned cook was changed, moved or deleted: when the list holds its
// share, the lines still on the list are worked out again (as the server
// does, #81). Returns what changed, or null.
async function _followPlan(diaryId) {
  try {
    const rows = await _listSources();
    const onList = cooksOnList(rows);
    if (!onList.has(diaryId)) return null;
    const contributions = onlyListed(await _planContributions(onList, true), rows, onList);
    const result = await _applyToList(contributions, { cooks: onList });
    return result.added + result.changed + result.removed > 0 ? result : null;
  } catch (e) {
    // The cook is saved either way; the list catches up on the next build.
    console.warn('[shopping] the list did not follow the plan:', e?.message);
    return null;
  }
}

// What a plan or a recipe adds, folded into the list as the server does
// (shopping-plan.js). Every row written goes up with the next sync.
async function _applyToList(contributions, opts) {
  const rows = await _query(
    `SELECT id, name, quantity, unit, checked, pantry_id, recipe_id, sources
       FROM shopping_list WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  const plan = mergeIntoList(rows, contributions, opts);
  for (const r of plan.inserts) {
    await _runInsert(
      `INSERT INTO shopping_list (user_id, name, quantity, unit, aisle, pantry_id, recipe_id, sources, checked, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'pending')`,
      [LOCAL_USER_ID, _titleCaseName(r.name), r.quantity, r.unit, await _aisleForPantry(r.pantry_id), r.pantry_id, r.recipe_id, r.sources]
    );
  }
  for (const r of plan.updates) {
    await _run(
      `UPDATE shopping_list SET quantity = ?, unit = ?, sources = ?, pantry_id = COALESCE(?, pantry_id),
              updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [r.quantity, r.unit, r.sources, r.pantry_id ?? null, r.id]
    );
  }
  for (const id of plan.deletes) {
    await _run(`UPDATE shopping_list SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`, [id]);
  }
  return {
    added: plan.inserts.length, updated: plan.updates.length, removed: plan.deletes.length,
    // Of the updates, the ones whose amount changed.
    changed: plan.updates.filter(r => r.amount).length,
  };
}

async function _aisleForPantry(pantryId) {
  if (!pantryId) return null;
  const rows = await _query(
    `SELECT c.default_aisle, c.name
       FROM pantry_items p
       LEFT JOIN pantry_categories c ON c.id = p.category_id
      WHERE p.id = ?`,
    [pantryId]
  );
  const cat = rows[0];
  if (!cat) return null;
  return (cat.default_aisle && String(cat.default_aisle).trim()) || cat.name || null;
}

function _cookbookFromRow(row) {
  if (!row) return null;
  const out = { ...row };
  out.is_smart = !!out.is_smart;
  out.smart_filter = _parseJson(out.smart_filter_json, null);
  out.coverImageUrl = resolveAssetUrl(out.cover_image_url) || '';
  return out;
}

// Note a row deleted outright here so the next sync deletes it on the
// server too. Only rows the server has (a server_id); one made here and
// never synced just goes.
async function _noteDelete(table, id) {
  const r = (await _query(`SELECT server_id FROM ${table} WHERE id = ?`, [id]))[0];
  if (r?.server_id) {
    await _run(`INSERT INTO sync_deletes (table_name, server_id) VALUES (?, ?)`, [table, r.server_id]);
  }
}

// A smart cookbook's recipes, newest first, by the same rules as the
// server (smart-cookbook.js), so it holds the same recipes offline.
async function _smartCookbookRecipes(filter, cols = '*') {
  if (!filter || typeof filter !== 'object') return [];
  const rows = await _query(
    `SELECT ${cols} FROM recipes
      WHERE user_id = ? AND deleted_at IS NULL
      ORDER BY updated_at DESC, id DESC`,
    [LOCAL_USER_ID]
  );
  return rows.filter(r => matchesSmartFilter(r, filter));
}

// How many recipes opening the cookbook shows: what a smart cookbook's
// filter matches, or the links to recipes that still exist (a deleted
// recipe keeps its link). `cache` keeps the recipes and the link counts
// across a list, so the whole list costs two queries.
async function _cookbookCount(cb, cache = {}) {
  if (cb.is_smart) {
    const filter = cb.smart_filter || {};
    if (typeof filter !== 'object') return 0;
    if (!cache.rows) cache.rows = await _smartCookbookRecipes({},
      'id, deleted_at, category_id, favorite, rating, prep_minutes, cook_minutes, tags');
    return cache.rows.filter(r => matchesSmartFilter(r, filter)).length;
  }
  if (!cache.links) {
    const rows = await _query(
      `SELECT l.cookbook_id, COUNT(*) AS n
         FROM recipe_cookbook_links l
         JOIN recipes r ON r.id = l.recipe_id AND r.deleted_at IS NULL
        GROUP BY l.cookbook_id`,
      []
    );
    cache.links = new Map(rows.map(r => [r.cookbook_id, r.n]));
  }
  return cache.links.get(cb.id) ?? 0;
}

// ── NtApi native implementation ──────────────────────────────────────

export const CtApiNative = {

  // ── Recipes ────────────────────────────────────────────────────────

  async getRecipes() {
    const rows = await _query(
      `SELECT * FROM recipes
        WHERE user_id = ? AND deleted_at IS NULL
        ORDER BY name COLLATE NOCASE ASC`,
      [LOCAL_USER_ID]
    );
    const stock = await _stockSet();
    const pantryById = await _allergenPantry();
    const catMap = await _recipeCategoryMap();
    return rows.map(r => _withPantryMatch(_recipeFromRow(r, catMap), stock, pantryById));
  },

  async getRecipe(id) {
    const rows = await _query(
      `SELECT * FROM recipes WHERE id = ? AND deleted_at IS NULL`,
      [id]
    );
    return _recipeFromRow(rows[0], await _recipeCategoryMap());
  },

  async createRecipe(data) {
    const d = data || {};
    const ingredients = _stringify(d.ingredients ?? []);
    const steps       = _stringify(d.steps ?? []);
    const tags        = _stringify(d.tags ?? []);
    const tools       = _stringify(d.tools ?? []);
    const nutrition   = _stringify(d.nutrition ?? {});
    const img         = d.img_url ?? d.imgUrl ?? null;

    const id = await _runInsert(
      `INSERT INTO recipes
         (user_id, name, description, img_url, servings, prep_minutes, cook_minutes, total_minutes, rest_minutes,
          ingredients, steps, tags, tools, source_url, video_url, notes, visibility,
          rating, yield_text, nutrition, favorite, category_id, sync_status)
       VALUES (?,?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?,?, ?,?,?,?,?, 'pending')`,
      [
        LOCAL_USER_ID,
        d.name || 'Untitled',
        d.description || null,
        img,
        d.servings ?? null,
        d.prep_minutes  ?? null,
        d.cook_minutes  ?? null,
        d.total_minutes ?? null,
        d.rest_minutes  ?? null,
        ingredients, steps, tags, tools,
        d.source_url || null,
        d.video_url || null,
        d.notes || null,
        d.visibility || 'private',
        d.rating ?? null,
        d.yield_text || null,
        nutrition,
        _bool(d.favorite),
        d.category_id ?? null,
      ]
    );
    await _recordRevision(id);
    return this.getRecipe(id);
  },

  async updateRecipe(id, data) {
    const existing = (await _query(`SELECT * FROM recipes WHERE id = ?`, [id]))[0];
    if (!existing) throw new Error('Recipe not found');
    const d = { ...existing, ...data };
    // Ingredients stored as a flat list come back as one group (#94). Given
    // back unchanged (a rating or a favorite saves the whole recipe), the
    // stored text stays, so sync doesn't count it as an edit and send this
    // copy over a newer one.
    const ingredientsText = _sameIngredients(d.ingredients, existing.ingredients)
      ? existing.ingredients : _stringify(d.ingredients ?? []);
    // The picture. d holds the stored row too, so d.img_url was always the
    // old one and a new or removed picture from the editor (imgUrl) was
    // lost. A save says img_url (imports, the stored row spread back) or
    // imgUrl, the address a screen showed; one that only shows the stored
    // picture again (a rating, a favorite, an offline copy) leaves it as it
    // is. An import with no picture (img_url null) keeps the recipe's, as
    // the server's Replace does.
    let img = existing.img_url;
    if (data && 'img_url' in data) { if (data.img_url) img = data.img_url; }
    else if (data && 'imgUrl' in data && data.imgUrl !== resolveAssetUrl(existing.img_url)) {
      const kept = storedAssetUrl(data.imgUrl);
      if (kept !== null && kept !== storedAssetUrl(existing.img_url)) img = kept;
    }
    // No picture is null, as the server keeps it: '' would read as a change.
    img = img || null;
    await _run(
      `UPDATE recipes SET
         name = ?, description = ?, img_url = ?, servings = ?,
         prep_minutes = ?, cook_minutes = ?, total_minutes = ?, rest_minutes = ?,
         ingredients = ?, steps = ?, tags = ?, tools = ?,
         source_url = ?, video_url = ?, notes = ?, visibility = ?,
         rating = ?, yield_text = ?, nutrition = ?, favorite = ?,
         category_id = ?, updated_at = datetime('now'), sync_status = 'pending'
       WHERE id = ?`,
      [
        d.name,
        d.description ?? null,
        img,
        // Not given (a rating, a favorite): left as it was, so no servings
        // stays none rather than becoming 2.
        d.servings ?? null,
        d.prep_minutes  ?? null,
        d.cook_minutes  ?? null,
        d.total_minutes ?? null,
        d.rest_minutes  ?? null,
        ingredientsText,
        _stringify(d.steps ?? []),
        _stringify(d.tags ?? []),
        _stringify(d.tools ?? []),
        d.source_url || null,
        d.video_url || null,
        d.notes || null,
        d.visibility || 'private',
        d.rating ?? null,
        d.yield_text || null,
        _stringify(d.nutrition ?? {}),
        _bool(d.favorite),
        d.category_id ?? null,
        id,
      ]
    );
    await _recordRevision(id);
    return this.getRecipe(id);
  },

  // The recipe's own allergen correction (routes/recipes.js PUT /:id/allergens).
  async setRecipeAllergens(id, fix) {
    const c = cleanOverrides(fix);
    const text = c.add.length || c.remove.length ? JSON.stringify(c) : null;
    await _run(
      `UPDATE recipes SET allergen_overrides = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [text, id]
    );
    return this.getRecipe(id);
  },

  async deleteRecipe(id) {
    await _run(
      `UPDATE recipes SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [id]
    );
    return { ok: true };
  },

  async backdateRecipe(id, createdAt) {
    if (!createdAt) return false;
    const ts = new Date(createdAt);
    if (Number.isNaN(ts.getTime())) return false;
    const newIso = ts.toISOString().replace('T', ' ').slice(0, 19);
    const rows = await _query(`SELECT created_at FROM recipes WHERE id = ? AND deleted_at IS NULL`, [id]);
    if (rows.length === 0) return false;
    const cur = rows[0].created_at || '';
    if (cur && cur <= newIso) return false;
    await _run(
      `UPDATE recipes SET created_at = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [newIso, id]
    );
    return true;
  },

  async markCooked(id, payload = {}) {
    const date = payload.date || _localToday();
    // The version it was made from: the one the page showed, else the current one.
    const recipeRev = _validRev(payload.recipe_rev) || await _recordRevision(id);
    const photos = payload.photos != null ? _stringify(payload.photos) : null;
    const photoUrl = photos && Array.isArray(payload.photos) && payload.photos.length
      ? payload.photos[0]
      : (payload.photo_url ?? null);
    await _runInsert(
      `INSERT INTO cook_diary
         (user_id, recipe_id, date, kind, servings, notes, photo_url, photos, meal_type, rating, recipe_rev, sync_status)
       VALUES (?, ?, ?, 'cooked', ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        LOCAL_USER_ID, id, date,
        payload.servings ?? null,
        payload.notes || null,
        photoUrl,
        photos,
        payload.meal_type || null,
        payload.rating ?? null,
        recipeRev,
      ]
    );
    await _recomputeCookAggregates(id);
    return this.getRecipe(id);
  },

  async getCooks(id) {
    const rows = await _query(
      `SELECT * FROM cook_diary
        WHERE recipe_id = ? AND deleted_at IS NULL
        ORDER BY date DESC, created_at DESC`,
      [id]
    );
    return rows.map(r => {
      const out = _diaryFromRow(r);
      if (out && out.photos == null && out.photo_url) out.photos = [out.photo_url];
      else if (out && !out.photos) out.photos = [];
      // Local mode is single-user; stamp a synthetic byline so the
      // UI byline path renders consistently with server mode.
      if (out) out.cooked_by_username = 'You';
      return out;
    });
  },

  async updateCook(_recipeId, cookId, d) {
    const fields = [];
    const params = [];
    if (d.date != null)      { fields.push('date = ?');      params.push(d.date); }
    if (d.notes !== undefined){ fields.push('notes = ?');    params.push(d.notes || null); }
    if (d.servings !== undefined) { fields.push('servings = ?'); params.push(d.servings ?? null); }
    if (d.meal_type !== undefined){ fields.push('meal_type = ?');params.push(d.meal_type || null); }
    if (d.rating !== undefined){ fields.push('rating = ?');   params.push(d.rating ?? null); }
    if (d.kind != null)      { fields.push('kind = ?');      params.push(d.kind); }
    // Which version it was made from (as the server does): said, else the
    // recipe's current one when it's being marked cooked; none while planned.
    const before = (await _query(`SELECT kind, recipe_id, recipe_rev FROM cook_diary WHERE id = ?`, [cookId]))[0];
    const wasPlanned = before?.kind === 'planned';
    const kindAfter = d.kind ?? before?.kind;
    if (kindAfter !== 'cooked') {
      if (before?.recipe_rev != null) fields.push('recipe_rev = NULL');
    } else if (d.recipe_rev !== undefined && _validRev(d.recipe_rev)) {
      fields.push('recipe_rev = ?'); params.push(d.recipe_rev);
    } else if (before && before.kind !== 'cooked' && !before.recipe_rev && before.recipe_id) {
      fields.push('recipe_rev = ?'); params.push(await _recordRevision(before.recipe_id));
    }
    // Cooked, or given a day, it's no longer "any day" (as the server does).
    if (d.kind === 'cooked') fields.push('any_day = 0');
    else if (d.any_day !== undefined) { fields.push('any_day = ?'); params.push(d.any_day ? 1 : 0); }
    if (d.photos !== undefined) {
      fields.push('photos = ?'); params.push(_stringify(d.photos));
      fields.push('photo_url = ?'); params.push(Array.isArray(d.photos) && d.photos.length ? d.photos[0] : null);
    } else if (d.photo_url !== undefined) {
      fields.push('photo_url = ?'); params.push(d.photo_url || null);
    }
    fields.push(`updated_at = datetime('now')`);
    fields.push(`sync_status = 'pending'`);
    params.push(cookId);
    await _run(`UPDATE cook_diary SET ${fields.join(', ')} WHERE id = ?`, params);
    const recipeRow = (await _query(`SELECT recipe_id FROM cook_diary WHERE id = ?`, [cookId]))[0];
    if (recipeRow?.recipe_id) await _recomputeCookAggregates(recipeRow.recipe_id);
    // A planned cook's share of the shopping list follows it (#81).
    const list = wasPlanned ? await _followPlan(cookId) : null;
    return list ? { ok: true, list } : { ok: true };
  },

  async deleteCook(_recipeId, cookId) {
    const row = (await _query(`SELECT recipe_id, kind, deleted_at FROM cook_diary WHERE id = ?`, [cookId]))[0];
    await _run(
      `UPDATE cook_diary SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [cookId]
    );
    if (row?.recipe_id) await _recomputeCookAggregates(row.recipe_id);
    const list = row?.kind === 'planned' && !row.deleted_at ? await _followPlan(cookId) : null;
    return list ? { ok: true, list } : { ok: true };
  },

  async scrapeRecipe(url) {
    // Local-mode URL import uses the full client-side scraper port
    // (src/lib/recipe-scraper-client.js) which mirrors the server's
    // recipe-scraper.js parsing logic: JSON-LD Recipe extraction,
    // @graph traversal, video sniffing from iframes/anchors/og tags,
    // ingredient line parser, step flattening. CapacitorHttp under
    // the hood bypasses WebView CORS so cross-origin recipe sites
    // return a 200 instead of being blocked.
    try {
      const { scrapeRecipeNative } = await import('./recipe-scraper-client.js');
      const recipe = await scrapeRecipeNative(url);
      return this.createRecipe(recipe);
    } catch (e) {
      throw new Error(e.message || String(e));
    }
  },

  // Local-mode recipe import — handles text paste (JSON / HTML) and
  // single-file paths. Bulk ZIP import goes through scanRecipeZip +
  // commitRecipeZip below.
  async importRecipe(opts = {}) {
    const { text, file, addToPantry = true, applyTags = false } = opts;
    const { importRecipeFromText } = await import('./recipe-importers-client.js');
    let recipe;
    if (text) {
      recipe = importRecipeFromText(text, opts.hint || null);
    } else if (file) {
      const blob = file;
      const name = file.name || '';
      // Paprika archives are zip-of-gzipped-json — distinct enough to
      // detect by extension and short-circuit the generic JSON parser.
      if (/\.paprikarecipes?$/i.test(name) || /\.zip$/i.test(name)) {
        const { importPaprikaArchive } = await import('./recipe-importers-client.js');
        try {
          const recipes = await importPaprikaArchive(blob);
          const created = [];
          const skipped = [];
          // Ids written earlier in this same batch — an archive that
          // itself holds several near-copies (Paprika user-made copies
          // share a name or source URL) must not dedup against itself.
          const createdIds = new Set();
          for (const r of recipes) {
            const saved = await _saveImportedRecipeLocal(this, r, { addToPantry, applyTags, excludeIds: createdIds });
            if (saved) { created.push(saved); createdIds.add(saved.id); }
            else if (r?.name) skipped.push({ name: r.name, existing_id: (await _findImportDuplicateLocal(r, createdIds))?.id || null });
          }
          return { recipes: created, count: created.length, skipped };
        } catch (e) {
          if (!/no \.paprikarecipe/i.test(e.message || '')) throw e;
          // Not a Paprika archive — fall through to generic ZIP scan.
          throw new Error('Use the Bulk Import flow (scan + commit) for non-Paprika ZIPs');
        }
      }
      const fileText = await blob.text();
      recipe = importRecipeFromText(fileText, name || null);
    } else {
      throw new Error('importRecipe requires `text` or `file`');
    }
    const saved = await _saveImportedRecipeLocal(this, recipe, { addToPantry, applyTags });
    if (!saved && recipe?.name) {
      // Same shape as the server's duplicate answer.
      const existing = await _findImportDuplicateLocal(recipe);
      return { skipped: true, reason: 'duplicate', existing_id: existing?.id || null, name: recipe.name };
    }
    return saved;
  },

  async scanRecipeZip(file) {
    const { scanRecipeZip } = await import('./recipe-importers-client.js');
    const entries = await scanRecipeZip(file);
    return {
      count: entries.length,
      recipes: entries.map((e, idx) => ({
        idx,
        name: e.recipe.name,
        source: e.source,
        ingredientCount: (e.recipe.ingredients?.[0]?.items || []).length,
        stepCount: e.recipe.steps?.length || 0,
        hasImage: !!e.imageEntryName,
        hasThumb: !!e.thumbEntryName,
        // The names the import screen reads, as the server sends them.
        source_url: e.recipe.source_url || null,
        ingredient_count: (e.recipe.ingredients || []).reduce((n, g) => n + (g.items?.length || 0), 0),
        step_count: e.recipe.steps?.length || 0,
        has_image_asset: !!e.imageEntryName || (typeof e.recipe.imgUrl === 'string' && e.recipe.imgUrl.startsWith('data:')),
        img_url: typeof e.recipe.imgUrl === 'string' && /^https?:/.test(e.recipe.imgUrl) ? e.recipe.imgUrl : null,
        timelineEventCount: (e.timelineEvents || []).length,
        // Keep the full payload so commit can re-use it without
        // re-parsing the ZIP. Caller doesn't need to ship this back
        // — it lives on the same JS heap.
        _entry: e,
      })),
    };
  },

  async commitRecipeZip(file, opts = {}) {
    // Accept both `selected` (UI) and `idxs` (legacy) for the index
    // array. Same option shape as the server endpoint so the UI
    // doesn't need to branch on platform.
    const indices = Array.isArray(opts.selected) ? opts.selected
                  : Array.isArray(opts.idxs)     ? opts.idxs
                  : null;
    const addToPantry    = opts.addToPantry !== false;
    const applyTags      = opts.applyTags === true || opts.applyTags === 'true';
    const importImages   = opts.importImages !== false;
    const importTimeline = opts.importTimeline !== false;
    const dedup          = typeof opts.dedup === 'string' ? opts.dedup : 'skip';

    const { scanRecipeZip, readImageFromLoadedZip, loadRecipeZip, mealieEventImagePaths } = await import('./recipe-importers-client.js');
    const zip = await loadRecipeZip(file);
    const entries = await scanRecipeZip(file);
    const picked = indices
      ? indices.map(i => entries[parseInt(i, 10)]).filter(Boolean)
      : entries;

    const imported = [];
    const failed = [];
    const skipped = [];
    let timelineImported = 0;
    // Rows written earlier in this same batch — near-copies inside one
    // archive (Paprika keeps user-made copies with the same name or
    // source URL as distinct recipes) are not duplicates of each other.
    const createdIds = new Set();

    for (const entry of picked) {
      try {
        if (importImages && entry.imageEntryName && !entry.recipe.imgUrl) {
          const img = await readImageFromLoadedZip(zip, entry.imageEntryName);
          if (img) {
            const blob = new Blob([img.bytes], { type: `image/${img.ext === 'jpg' ? 'jpeg' : img.ext}` });
            const fileName = (entry.recipe.name || 'recipe').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'recipe';
            const uploaded = await this.uploadImage(new File([blob], `${fileName}.${img.ext}`, { type: blob.type }));
            entry.recipe.imgUrl = uploaded;
          }
        } else if (!importImages) {
          // Same contract as the server's commit: "no images" drops the
          // picture the scan found, embedded or remote alike.
          entry.recipe.imgUrl = null;
        }
        // Save the recipe (or skip + look up the existing one). Either
        // way we end up with a target recipe_id to attach timeline
        // events to — re-imports should land cook history on the
        // existing recipe instead of being dropped alongside.
        const saved = await _saveImportedRecipeLocal(this, entry.recipe, { addToPantry, applyTags, dedup, excludeIds: createdIds });
        let targetRecipeId = saved?.id;
        if (!saved) {
          // Re-resolve the existing recipe so timeline events still
          // land on it, and so the summary can link to it.
          const existing = await _findImportDuplicateLocal(entry.recipe, createdIds);
          targetRecipeId = existing?.id || null;
          skipped.push({ name: entry.recipe?.name || '?', existing_id: targetRecipeId });
        } else {
          imported.push(saved);
          createdIds.add(saved.id);
        }

        if (importTimeline && targetRecipeId && Array.isArray(entry.timelineEvents) && entry.timelineEvents.length) {
          // Pre-scan for "Recipe Created" event to backdate this
          // recipe's created_at. Subject-based to dodge event_type
          // enum-encoding variance.
          let oldestCreatedTs = null;
          for (const ev of entry.timelineEvents) {
            const subj = String(ev.subject || '').trim();
            if (/^recipe created/i.test(subj)) {
              const ts = ev.timestamp || ev.created_at || ev.createdAt;
              if (ts && (!oldestCreatedTs || ts < oldestCreatedTs)) oldestCreatedTs = ts;
            }
          }
          if (oldestCreatedTs) {
            try { await this.backdateRecipe(targetRecipeId, oldestCreatedTs); } catch {}
          }

          const SYSTEM_SUBJECTS = /^(recipe created|recipe updated)\b/i;
          for (const ev of entry.timelineEvents) {
            if (SYSTEM_SUBJECTS.test(String(ev.subject || '').trim())) continue;
            const ts = ev.timestamp || ev.created_at || ev.createdAt;
            if (!ts) continue;
            const date = String(ts).slice(0, 10);
            const msg = ev.event_message ?? ev.eventMessage ?? null;
            const noteBits = [];
            // Mealie auto-subject "<user> made this..." → drop; the
            // byline surfaces the cook via cook_diary.user_id.
            const _AUTO_MADE = /\bmade this( as a side| for \w+)?\.?$/i;
            if (ev.subject && ev.subject !== 'Recipe Made' && !_AUTO_MADE.test(ev.subject)) {
              noteBits.push(ev.subject);
            }
            if (msg) noteBits.push(msg);
            const notes = noteBits.join('\n').trim() || null;
            // Dedup: if a cook_diary row for this recipe on this date
            // with matching notes already exists, skip. Same-day +
            // same-notes is a safe heuristic for re-imports — distinct
            // same-day cooks would have different notes, and Mealie
            // events with empty notes still collapse cleanly since
            // re-imports produce the same empty notes value.
            const dupExists = (await _query(
              `SELECT 1 FROM cook_diary
                WHERE user_id = ? AND deleted_at IS NULL AND kind = 'cooked'
                  AND recipe_id = ? AND date = ?
                  AND IFNULL(notes, '') = IFNULL(?, '')
                LIMIT 1`,
              [LOCAL_USER_ID, targetRecipeId, date, notes]
            )).length > 0;
            if (dupExists) continue;

            // Cook-event photo. Mealie bundles each event image in the
            // same zip under data/recipes/<recipe-uuid>/images/timeline/
            // <event-uuid>/<size>.webp. Try the full-size first, falling
            // back to the smaller variants, then upload via the local
            // image pipeline (Capacitor Filesystem).
            let photoUrl = null;
            const hasImage = typeof ev.image === 'string' && /has image/i.test(ev.image);
            if (importImages && hasImage && entry._mealieRecipeUuid && ev.id) {
              for (const p of mealieEventImagePaths(entry._mealieRecipeUuid, ev.id)) {
                const img = await readImageFromLoadedZip(zip, p);
                if (img?.bytes?.length) {
                  try {
                    const blob = new Blob([img.bytes], { type: 'image/webp' });
                    const f = new File([blob], `mealie-${ev.id}.webp`, { type: 'image/webp' });
                    photoUrl = await this.uploadImage(f);
                  } catch {}
                  if (photoUrl) break;
                }
              }
            }

            try {
              await this.createDiaryEntry({ recipe_id: targetRecipeId, date, kind: 'cooked', notes, photo_url: photoUrl });
              timelineImported++;
            } catch {}
          }
        }
      } catch (e) {
        failed.push({ name: entry.recipe?.name || '?', error: e.message || String(e) });
      }
    }
    // Response shape mirrors the server endpoint so the SettingsImport
    // dialog reads `res.count` and `res.failed` uniformly.
    return {
      count: imported.length,
      recipes: imported,
      failed,
      skipped,
      timelineImported,
    };
  },

  // ── Pantry ─────────────────────────────────────────────────────────

  async getPantry(opts = {}) {
    const args = [LOCAL_USER_ID];
    let sql = `SELECT * FROM pantry_items WHERE user_id = ? AND deleted_at IS NULL`;
    if (opts.in_stock) sql += ` AND in_stock = 1`;
    if (opts.q) { sql += ` AND LOWER(name) LIKE ?`; args.push(`%${String(opts.q).toLowerCase()}%`); }
    sql += ` ORDER BY name COLLATE NOCASE ASC`;
    const rows = await _query(sql, args);

    // Also compute the recipe-usage count for each item (pull from the
    // ingredients JSON across every recipe — same one-pass scan the
    // server does).
    const recipeRows = await _query(
      `SELECT id, ingredients FROM recipes WHERE user_id = ? AND deleted_at IS NULL`,
      [LOCAL_USER_ID]
    );
    const usage = usageCounts(recipeRows);

    const catMap = await _pantryCategoryMap();
    return rows.map(r => ({ ..._pantryFromRow(r, catMap), recipe_count: usage.get(r.id) || 0 }));
  },

  async getPantryItem(id) {
    const rows = await _query(`SELECT * FROM pantry_items WHERE id = ? AND deleted_at IS NULL`, [id]);
    const catMap = await _pantryCategoryMap();
    return _pantryFromRow(rows[0], catMap);
  },

  async getPantryItemByBarcode(code) {
    if (!code) return null;
    const rows = await _query(
      `SELECT * FROM pantry_items WHERE user_id = ? AND barcode = ? AND deleted_at IS NULL LIMIT 1`,
      [LOCAL_USER_ID, code]
    );
    const catMap = await _pantryCategoryMap();
    return _pantryFromRow(rows[0], catMap) || null;
  },

  // Same answer as GET /api/pantry/:id/recipes (lib/pantry-usage.js).
  // { family: true } adds the recipes that reach the item through its
  // generic or its variants, as { direct, through }.
  async getPantryItemRecipes(id, { family = false } = {}) {
    const rows = await _query(
      `SELECT id, name, img_url, ingredients FROM recipes
        WHERE user_id = ? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE ASC`,
      [LOCAL_USER_ID]
    );
    const shape = r => ({ id: r.id, name: r.name, imgUrl: resolveAssetUrl(r.img_url) || '', ...(r.via ? { via: r.via } : {}) });
    if (!family) return recipesUsing(rows, id).direct.map(shape);
    // The item, its generic and its variants in one read (each query is a
    // trip over the plugin bridge).
    const kin = await _query(
      `SELECT id, name, generic_parent_id FROM pantry_items
        WHERE deleted_at IS NULL AND (id = ? OR generic_parent_id = ?
          OR id = (SELECT generic_parent_id FROM pantry_items WHERE id = ?))`,
      [id, id, id]
    );
    const item = kin.find(k => k.id === id);
    const generic = item?.generic_parent_id != null ? kin.find(k => k.id === item.generic_parent_id) || null : null;
    const variants = generic ? [] : kin.filter(k => k.generic_parent_id === id);
    const { direct, through } = recipesUsing(rows, id, { generic, variants });
    return { direct: direct.map(shape), through: through.map(shape) };
  },

  async createPantryItem(data) {
    const d = data || {};
    const id = await _runInsert(
      `INSERT INTO pantry_items
         (user_id, name, brand, barcode, in_stock, quantity, unit, expires_on,
          img_url, notes, category, category_id, serving_size, serving_unit, serving_label,
          nutrition, g_per_cup, nt_food_id,
          generic_parent_id, nutrition_source_variant_id,
          allergens, traces, allergens_source, sync_status)
       VALUES (?,?,?,?,?,?,?,?, ?,?,?,?,?,?,?, ?,?,?, ?,?, ?,?,?, 'pending')`,
      [
        LOCAL_USER_ID,
        d.name,
        d.brand || null,
        d.barcode || null,
        _bool(d.in_stock ?? true),
        d.quantity ?? null,
        d.unit || null,
        d.expires_on || null,
        d.img_url ?? d.imgUrl ?? null,
        d.notes || null,
        d.category || null,
        d.category_id ?? null,
        d.serving_size ?? null,
        d.serving_unit || null,
        d.serving_label || null,
        _stringify(d.nutrition ?? null),
        d.g_per_cup ?? null,
        d.nt_food_id ?? null,
        d.generic_parent_id ?? null,
        d.nutrition_source_variant_id ?? null,
        _codesText(d.allergens),
        _codesText(d.traces),
        d.allergens != null || d.traces != null ? _allergenSource(d.allergens_source) : null,
      ]
    );
    return this.getPantryItem(id);
  },

  async updatePantryItem(id, d) {
    // Build the UPDATE from the keys ACTUALLY present in `d`. The prior
    // implementation wrote every column every time, using undefined
    // payload keys as NULL — which broke two things:
    //   1. Partial patches like quickToggle({quantity, in_stock})
    //      violated the NOT NULL constraint on `name` (d.name was
    //      undefined, coerced to NULL).
    //   2. Any partial update silently wiped generic_parent_id +
    //      nutrition_source_variant_id, which is why the variant
    //      relationship kept disappearing on mobile after any
    //      unrelated edit — the next sync push then propagated the
    //      NULLs up to the server.
    // The `img_url` payload key is accepted under either name for
    // backwards compat with call sites that used imgUrl.
    const fields = [];
    const params = [];
    const push = (col, val) => { fields.push(`${col} = ?`); params.push(val); };
    if ('name' in d)                        push('name', d.name);
    if ('brand' in d)                       push('brand', d.brand || null);
    if ('barcode' in d)                     push('barcode', d.barcode || null);
    if ('in_stock' in d)                    push('in_stock', _bool(d.in_stock));
    if ('quantity' in d)                    push('quantity', d.quantity ?? null);
    if ('unit' in d)                        push('unit', d.unit || null);
    if ('expires_on' in d)                  push('expires_on', d.expires_on || null);
    if ('img_url' in d || 'imgUrl' in d)    push('img_url', d.img_url ?? d.imgUrl ?? null);
    if ('notes' in d)                       push('notes', d.notes || null);
    if ('category' in d)                    push('category', d.category || null);
    if ('category_id' in d)                 push('category_id', d.category_id ?? null);
    if ('serving_size' in d)                push('serving_size', d.serving_size ?? null);
    if ('serving_unit' in d)                push('serving_unit', d.serving_unit || null);
    if ('serving_label' in d)               push('serving_label', d.serving_label || null);
    if ('nutrition' in d)                   push('nutrition', _stringify(d.nutrition ?? null));
    if ('g_per_cup' in d)                   push('g_per_cup', d.g_per_cup ?? null);
    if ('nt_food_id' in d)                  push('nt_food_id', d.nt_food_id ?? null);
    if ('generic_parent_id' in d)           push('generic_parent_id', d.generic_parent_id ?? null);
    if ('nutrition_source_variant_id' in d) push('nutrition_source_variant_id', d.nutrition_source_variant_id ?? null);
    if ('allergens' in d)                   push('allergens', _codesText(d.allergens));
    if ('traces' in d)                      push('traces', _codesText(d.traces));
    if ('allergens_source' in d)            push('allergens_source', _allergenSource(d.allergens_source));
    if (fields.length === 0) return this.getPantryItem(id);
    fields.push(`updated_at = datetime('now')`);
    fields.push(`sync_status = 'pending'`);
    params.push(id);
    await _run(`UPDATE pantry_items SET ${fields.join(', ')} WHERE id = ?`, params);
    return this.getPantryItem(id);
  },

  async toggleStock(id, in_stock) {
    await _run(
      `UPDATE pantry_items SET in_stock = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [_bool(in_stock), id]
    );
    return { ok: true, in_stock: !!in_stock };
  },

  async deletePantryItem(id, opts = {}) {
    // Variant handling mirrors the server route. When deleting a generic
    // that has variants, either cascade (soft-delete every child) or
    // promote them to standalone flat items (clear generic_parent_id).
    // Without this the children would orphan: the parent is hidden by
    // deleted_at filter but the children still have generic_parent_id
    // set, so they're excluded from the top-level list.
    const cascade = !!opts.cascade;
    const variantRows = await _query(
      `SELECT id FROM pantry_items WHERE generic_parent_id = ? AND deleted_at IS NULL`,
      [id]
    );
    if (variantRows.length) {
      const ids = variantRows.map(r => r.id);
      const placeholders = ids.map(() => '?').join(',');
      if (cascade) {
        await _run(
          `UPDATE pantry_items SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id IN (${placeholders})`,
          ids
        );
      } else {
        await _run(
          `UPDATE pantry_items SET generic_parent_id = NULL, sync_status = 'pending' WHERE id IN (${placeholders})`,
          ids
        );
      }
    }
    await _run(
      `UPDATE pantry_items SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [id]
    );
    return { ok: true };
  },

  // ── Cook diary ─────────────────────────────────────────────────────

  async getCookDiary(opts = {}) {
    const args = [LOCAL_USER_ID];
    let sql = `
      SELECT cd.*, r.name AS recipe_name, r.img_url AS recipe_img_url
        FROM cook_diary cd
   LEFT JOIN recipes r ON r.id = cd.recipe_id
       WHERE cd.user_id = ? AND cd.deleted_at IS NULL`;
    if (opts.from) { sql += ' AND cd.date >= ?'; args.push(opts.from); }
    if (opts.to)   { sql += ' AND cd.date <= ?'; args.push(opts.to); }
    if (opts.kind) { sql += ' AND cd.kind = ?';  args.push(opts.kind); }
    sql += ` ORDER BY cd.date DESC, cd.created_at DESC`;
    const rows = await _query(sql, args);
    return rows.map(_diaryFromRow);
  },

  async createDiaryEntry(data) {
    const d = data || {};
    const recipeRev = d.kind === 'cooked' && d.recipe_id
      ? (_validRev(d.recipe_rev) || await _recordRevision(d.recipe_id)) : null;
    const id = await _runInsert(
      `INSERT INTO cook_diary
         (user_id, recipe_id, date, kind, servings, notes, photo_url, photos, meal_type, rating, any_day, recipe_rev, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        LOCAL_USER_ID, d.recipe_id ?? null, d.date,
        d.kind === 'cooked' ? 'cooked' : 'planned',
        d.servings ?? null, d.notes || null,
        d.photo_url ?? null,
        d.photos != null ? _stringify(d.photos) : null,
        d.meal_type || null,
        d.rating ?? null,
        d.kind !== 'cooked' && d.any_day ? 1 : 0,
        recipeRev,
      ]
    );
    if (d.kind === 'cooked' && d.recipe_id) await _recomputeCookAggregates(d.recipe_id);
    const rows = await _query(`SELECT * FROM cook_diary WHERE id = ?`, [id]);
    return _diaryFromRow(rows[0]);
  },

  async updateDiaryEntry(id, d) {
    // Mirror updateCook — same table, same field set.
    return this.updateCook(null, id, d);
  },

  async deleteDiaryEntry(id) {
    return this.deleteCook(null, id);
  },

  async getCookDiaryStats() {
    const where = `WHERE user_id = ? AND deleted_at IS NULL AND kind = 'cooked'`;
    const wk = await _query(`SELECT COUNT(*) AS n FROM cook_diary ${where} AND date >= date('now','-6 days')`, [LOCAL_USER_ID]);
    const mo = await _query(`SELECT COUNT(*) AS n FROM cook_diary ${where} AND date >= date('now','-29 days')`, [LOCAL_USER_ID]);
    const total = await _query(`SELECT COUNT(*) AS n FROM cook_diary ${where}`, [LOCAL_USER_ID]);

    const top = (await _query(
      `SELECT cd.recipe_id, r.name, COUNT(*) AS n
         FROM cook_diary cd LEFT JOIN recipes r ON r.id = cd.recipe_id
        WHERE cd.user_id = ? AND cd.deleted_at IS NULL AND cd.kind = 'cooked'
          AND cd.date >= date('now','-29 days') AND cd.recipe_id IS NOT NULL
        GROUP BY cd.recipe_id ORDER BY n DESC, r.name COLLATE NOCASE ASC LIMIT 1`,
      [LOCAL_USER_ID]
    ))[0];
    const topRecipe = top ? { id: top.recipe_id, name: top.name || 'Recipe', count: top.n } : null;

    const dates = (await _query(
      `SELECT DISTINCT date AS d FROM cook_diary ${where} ORDER BY date DESC`,
      [LOCAL_USER_ID]
    )).map(r => r.d);
    // Calendar days, stepped in UTC from the phone's today (as the server).
    const shift = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const today = new Date().toLocaleDateString('sv-SE');
    const yest = shift(today, -1);
    const set = new Set(dates);

    let cur = 0;
    let cursor = set.has(today) ? today : (set.has(yest) ? yest : null);
    while (cursor && set.has(cursor)) {
      cur++;
      cursor = shift(cursor, -1);
    }
    const asc = [...dates].reverse();
    let longest = 0, run = 0, prev = null;
    for (const d of asc) {
      if (prev) {
        run = d === shift(prev, 1) ? run + 1 : 1;
      } else run = 1;
      if (run > longest) longest = run;
      prev = d;
    }

    return {
      cooks_this_week: wk[0]?.n || 0,
      cooks_this_month: mo[0]?.n || 0,
      total_cooks: total[0]?.n || 0,
      top_recipe: topRecipe,
      current_streak: cur,
      longest_streak: longest,
    };
  },

  async getCookDiaryHeatmap(days = 365) {
    const cap = Math.min(Math.max(parseInt(days, 10) || 365, 30), 730);
    const sinceIso = _shiftDay(_localToday(), -(cap - 1));
    return _query(
      `SELECT date, COUNT(*) AS count FROM cook_diary
        WHERE user_id = ? AND deleted_at IS NULL AND kind = 'cooked' AND date >= ?
        GROUP BY date ORDER BY date ASC`,
      [LOCAL_USER_ID, sinceIso]
    );
  },

  // ── Shopping list ──────────────────────────────────────────────────

  async getShoppingList() {
    const rows = await _query(
      `SELECT s.*, p.name AS pantry_name, p.img_url AS pantry_img_url,
              r.name AS recipe_name
         FROM shopping_list s
    LEFT JOIN pantry_items p ON p.id = s.pantry_id
    LEFT JOIN recipes      r ON r.id = s.recipe_id AND r.deleted_at IS NULL
        WHERE s.user_id = ? AND s.deleted_at IS NULL
        ORDER BY s.checked ASC,
                 COALESCE(s.aisle, 'zzz') ASC,
                 CASE WHEN s.sort_order IS NULL THEN 1 ELSE 0 END,
                 s.sort_order ASC,
                 s.name COLLATE NOCASE ASC`,
      [LOCAL_USER_ID]
    );
    return rows.map(_shoppingFromRow);
  },

  async addShoppingItem(data) {
    const d = data || {};
    let aisle = d.aisle && String(d.aisle).trim() ? String(d.aisle).trim() : null;
    if (aisle == null && d.pantry_id) aisle = await _aisleForPantry(d.pantry_id);
    const id = await _runInsert(
      `INSERT INTO shopping_list
         (user_id, name, quantity, unit, aisle, checked, pantry_id, recipe_id, notes, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        LOCAL_USER_ID, _titleCaseName(d.name), d.quantity ?? null, d.unit || null,
        aisle, _bool(d.checked), d.pantry_id ?? null, d.recipe_id ?? null, _note(d.notes),
      ]
    );
    const rows = await _query(`SELECT * FROM shopping_list WHERE id = ?`, [id]);
    return _shoppingFromRow(rows[0]);
  },

  async updateShoppingItem(id, d) {
    const existing = (await _query(`SELECT * FROM shopping_list WHERE id = ?`, [id]))[0];
    if (!existing) return { ok: false };
    const nextAisle = d.aisle !== undefined
      ? (d.aisle && String(d.aisle).trim() ? String(d.aisle).trim() : null)
      : existing.aisle;
    const nextSort = d.sort_order !== undefined
      ? (d.sort_order == null ? null : Number(d.sort_order))
      : existing.sort_order;
    await _run(
      `UPDATE shopping_list SET
         name = ?, quantity = ?, unit = ?, aisle = ?,
         checked = ?, pantry_id = ?, sort_order = ?, notes = ?,
         updated_at = datetime('now'), sync_status = 'pending'
       WHERE id = ?`,
      [
        d.name ?? existing.name,
        d.quantity !== undefined ? (d.quantity ?? null) : existing.quantity,
        d.unit !== undefined ? (d.unit || null) : existing.unit,
        nextAisle,
        d.checked !== undefined ? _bool(d.checked) : existing.checked,
        d.pantry_id !== undefined ? (d.pantry_id ?? null) : existing.pantry_id,
        nextSort,
        d.notes !== undefined ? _note(d.notes) : existing.notes,
        id,
      ]
    );
    return { ok: true };
  },

  async reorderShopping(items) {
    if (!Array.isArray(items) || !items.length) return { updated: 0 };
    let n = 0;
    for (const it of items) {
      const id = parseInt(it?.id, 10);
      if (!Number.isFinite(id)) continue;
      const existing = (await _query(`SELECT * FROM shopping_list WHERE id = ?`, [id]))[0];
      if (!existing) continue;
      const nextSort = it.sort_order == null ? null : Number(it.sort_order);
      const nextAisle = it.aisle !== undefined
        ? (it.aisle && String(it.aisle).trim() ? String(it.aisle).trim() : null)
        : existing.aisle;
      await _run(
        `UPDATE shopping_list
            SET sort_order = ?, aisle = ?,
                updated_at = datetime('now'), sync_status = 'pending'
          WHERE id = ?`,
        [nextSort, nextAisle, id]
      );
      n++;
    }
    return { updated: n };
  },

  async toggleShoppingChecked(id, checked) {
    await _run(
      `UPDATE shopping_list SET checked = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [_bool(checked), id]
    );
    return { ok: true, checked: !!checked };
  },

  async deleteShoppingItem(id) {
    await _run(
      `UPDATE shopping_list SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [id]
    );
    return { ok: true };
  },

  async clearCheckedShopping() {
    await _run(
      `UPDATE shopping_list SET deleted_at = datetime('now'), sync_status = 'pending'
        WHERE user_id = ? AND checked = 1 AND deleted_at IS NULL`,
      [LOCAL_USER_ID]
    );
    return { ok: true };
  },

  // Only that recipe's share, as the server does: an item another recipe
  // also wants stays (shopping-plan.js withoutRecipe).
  async clearShoppingByRecipe(recipeId) {
    const rows = await _query(
      `SELECT id, name, quantity, unit, checked, recipe_id, sources
         FROM shopping_list WHERE user_id = ? AND deleted_at IS NULL`,
      [LOCAL_USER_ID]
    );
    const plan = withoutRecipe(rows, recipeId);
    for (const r of plan.updates) {
      await _run(
        `UPDATE shopping_list SET quantity = ?, unit = ?, sources = ?, recipe_id = ?,
                updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
        [r.quantity, r.unit, r.sources, r.recipe_id, r.id]
      );
    }
    for (const id of plan.deletes) {
      await _run(`UPDATE shopping_list SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`, [id]);
    }
    return { removed: plan.deletes.length + plan.updates.length };
  },

  async shopFromRecipe(recipeId, opts = {}) {
    const recipe = (await _query(`SELECT * FROM recipes WHERE id = ? AND deleted_at IS NULL`, [recipeId]))[0];
    if (!recipe) return { added: 0, updated: 0, removed: 0 };
    const onlyMissing = opts.only_missing !== false;
    const stock = await _inStockIds();
    const servings = Number(opts.servings);
    const contributions = recipeContributions(recipe, {
      servings: Number.isFinite(servings) && servings > 0 ? servings : null,
      skip: it => onlyMissing && it.pantry_item_id && stock.has(it.pantry_item_id),
    });
    const result = await _applyToList(contributions, {});
    return { ...result, added: result.added + result.updated };
  },

  // The planned cooks of a date range onto the list, scaled to their
  // servings, the same way as the server (shopping-plan.js): building the
  // same range again replaces its cooks' share, and a cook no longer
  // planned takes its share out.
  async shopFromPlan(opts = {}) {
    const today = _localToday();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(opts.from) ? opts.from : today;
    let to = /^\d{4}-\d{2}-\d{2}$/.test(opts.to) ? opts.to : null;
    if (!to) to = _shiftDay(today, 7);
    const onlyMissing = opts.only_missing !== false;

    const inRange = (await _query(
      `SELECT id FROM cook_diary
        WHERE user_id = ? AND deleted_at IS NULL AND kind = 'planned' AND date >= ? AND date <= ?`,
      [LOCAL_USER_ID, from, to]
    )).map(r => r.id);
    // With the cooks the list holds from other weeks, so a cook moved to
    // another week isn't counted twice; their lines kept to the list's.
    const rows = await _listSources();
    const others = [...cooksOnList(rows)].filter(id => !inRange.includes(id));
    const cooks = new Set([...inRange, ...others]);
    const contributions = onlyListed(await _planContributions(cooks, onlyMissing), rows, others);
    const result = await _applyToList(contributions, { window: { from, to }, cooks });
    return { ...result, planned_cooks: inRange.length, from, to };
  },

  // ── Recipe categories ──────────────────────────────────────────────

  async getRecipeCategories() {
    const rows = await _query(
      `SELECT c.*,
              (SELECT COUNT(*) FROM recipes r
                WHERE r.category_id = c.id AND r.deleted_at IS NULL AND r.user_id = c.user_id) AS recipe_count
         FROM recipe_categories c
        WHERE c.user_id = ? AND c.deleted_at IS NULL
        ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC`,
      [LOCAL_USER_ID]
    );
    return rows;
  },
  async createRecipeCategory(d) {
    const max = (await _query(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM recipe_categories WHERE user_id = ?`, [LOCAL_USER_ID]))[0]?.m ?? -1;
    let slug = _slug(d.name); let n = 2;
    while ((await _query(`SELECT 1 FROM recipe_categories WHERE user_id = ? AND slug = ?`, [LOCAL_USER_ID, slug])).length) {
      slug = `${_slug(d.name)}-${n++}`;
    }
    const id = await _runInsert(
      `INSERT INTO recipe_categories (user_id, name, slug, color, sort_order, sync_status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [LOCAL_USER_ID, d.name, slug, d.color || null, max + 1]
    );
    return (await _query(`SELECT * FROM recipe_categories WHERE id = ?`, [id]))[0];
  },
  async updateRecipeCategory(id, d) {
    await _run(
      `UPDATE recipe_categories SET name = ?, color = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [d.name, d.color || null, id]
    );
    return (await _query(`SELECT * FROM recipe_categories WHERE id = ?`, [id]))[0];
  },
  async deleteRecipeCategory(id) {
    await _noteDelete('recipe_categories', id);
    await _run(`UPDATE recipes SET category_id = NULL WHERE category_id = ?`, [id]);
    await _run(`DELETE FROM recipe_categories WHERE id = ?`, [id]);
    return { ok: true };
  },
  async reorderRecipeCategories(ids) {
    for (let i = 0; i < ids.length; i++) {
      await _run(
        `UPDATE recipe_categories SET sort_order = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ? AND user_id = ?`,
        [i, ids[i], LOCAL_USER_ID]
      );
    }
    return { ok: true };
  },

  // ── Pantry categories ──────────────────────────────────────────────

  async getPantryCategories() {
    return _query(
      `SELECT c.*,
              (SELECT COUNT(*) FROM pantry_items p
                WHERE p.category_id = c.id AND p.deleted_at IS NULL AND p.user_id = c.user_id) AS pantry_count
         FROM pantry_categories c
        WHERE c.user_id = ? AND c.deleted_at IS NULL
        ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC`,
      [LOCAL_USER_ID]
    );
  },
  async createPantryCategory(d) {
    const max = (await _query(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM pantry_categories WHERE user_id = ?`, [LOCAL_USER_ID]))[0]?.m ?? -1;
    let slug = _slug(d.name); let n = 2;
    while ((await _query(`SELECT 1 FROM pantry_categories WHERE user_id = ? AND slug = ?`, [LOCAL_USER_ID, slug])).length) {
      slug = `${_slug(d.name)}-${n++}`;
    }
    const defaultAisle = d.default_aisle && String(d.default_aisle).trim()
      ? String(d.default_aisle).trim().slice(0, 40) : null;
    const id = await _runInsert(
      `INSERT INTO pantry_categories (user_id, name, slug, icon, color, sort_order, default_aisle, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [LOCAL_USER_ID, d.name, slug, d.icon || null, d.color || null, max + 1, defaultAisle]
    );
    return (await _query(`SELECT * FROM pantry_categories WHERE id = ?`, [id]))[0];
  },
  async updatePantryCategory(id, d) {
    const defaultAisle = d.default_aisle !== undefined
      ? (d.default_aisle && String(d.default_aisle).trim() ? String(d.default_aisle).trim().slice(0, 40) : null)
      : undefined;
    if (defaultAisle === undefined) {
      await _run(
        `UPDATE pantry_categories SET name = ?, icon = ?, color = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
        [d.name, d.icon || null, d.color || null, id]
      );
    } else {
      await _run(
        `UPDATE pantry_categories SET name = ?, icon = ?, color = ?, default_aisle = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
        [d.name, d.icon || null, d.color || null, defaultAisle, id]
      );
    }
    return (await _query(`SELECT * FROM pantry_categories WHERE id = ?`, [id]))[0];
  },
  async deletePantryCategory(id) {
    await _noteDelete('pantry_categories', id);
    await _run(`UPDATE pantry_items SET category_id = NULL WHERE category_id = ?`, [id]);
    await _run(`DELETE FROM pantry_categories WHERE id = ?`, [id]);
    return { ok: true };
  },
  async reorderPantryCategories(ids) {
    for (let i = 0; i < ids.length; i++) {
      await _run(
        `UPDATE pantry_categories SET sort_order = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ? AND user_id = ?`,
        [i, ids[i], LOCAL_USER_ID]
      );
    }
    return { ok: true };
  },

  // ── Units ──────────────────────────────────────────────────────────

  async getUnits() {
    const disabled = (await _query(`SELECT abbr FROM disabled_units WHERE user_id = ?`, [LOCAL_USER_ID])).map(r => r.abbr);
    const custom = await _query(
      `SELECT * FROM custom_units WHERE user_id = ? AND deleted_at IS NULL
        ORDER BY sort_order ASC, abbr ASC`,
      [LOCAL_USER_ID]
    );
    // Usage from recipe ingredient units.
    const recipeRows = await _query(`SELECT ingredients FROM recipes WHERE user_id = ? AND deleted_at IS NULL`, [LOCAL_USER_ID]);
    const usage = {};
    for (const r of recipeRows) {
      const groups = _ingredientGroups(_parseJson(r.ingredients, []));
      for (const g of groups) for (const it of (g.items || [])) {
        if (!it?.unit) continue;
        const k = String(it.unit).toLowerCase().trim();
        if (!k) continue;
        usage[k] = (usage[k] || 0) + 1;
      }
    }
    return { disabled, custom, usage };
  },
  async toggleBuiltinUnit(abbr, disabled) {
    // The set changes here: the next push sends it, and pulls leave it be
    // until then (db-native.js dbGetPendingChanges, dbApplyPull). Marked
    // first, so a pull between the two writes can't put the old set back.
    await dbMarkDisabledUnitsChanged();
    if (disabled) {
      await _run(`INSERT OR IGNORE INTO disabled_units (user_id, abbr) VALUES (?, ?)`, [LOCAL_USER_ID, abbr]);
    } else {
      await _run(`DELETE FROM disabled_units WHERE user_id = ? AND abbr = ?`, [LOCAL_USER_ID, abbr]);
    }
    return { ok: true, abbr, disabled: !!disabled };
  },
  async createCustomUnit(d) {
    const max = (await _query(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM custom_units WHERE user_id = ?`, [LOCAL_USER_ID]))[0]?.m ?? -1;
    const id = await _runInsert(
      `INSERT INTO custom_units (user_id, abbr, full_name, category, sort_order, sync_status)
       VALUES (?, ?, ?, ?, ?, 'pending')`,
      [LOCAL_USER_ID, d.abbr, d.full_name || d.abbr, d.category || null, max + 1]
    );
    return (await _query(`SELECT * FROM custom_units WHERE id = ?`, [id]))[0];
  },
  async updateCustomUnit(id, d) {
    await _run(
      `UPDATE custom_units SET abbr = ?, full_name = ?, category = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [d.abbr, d.full_name || d.abbr, d.category || null, id]
    );
    return (await _query(`SELECT * FROM custom_units WHERE id = ?`, [id]))[0];
  },
  async deleteCustomUnit(id) {
    await _noteDelete('custom_units', id);
    await _run(`DELETE FROM custom_units WHERE id = ?`, [id]);
    return { ok: true };
  },

  // ── Cookbooks ──────────────────────────────────────────────────────

  async getCookbooks() {
    const rows = await _query(
      `SELECT c.*
         FROM cookbooks c
        WHERE c.user_id = ? AND c.deleted_at IS NULL
        ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC`,
      [LOCAL_USER_ID]
    );
    const cache = {};
    const out = [];
    for (const row of rows) {
      const cb = _cookbookFromRow(row);
      cb.recipe_count = await _cookbookCount(cb, cache);
      out.push(cb);
    }
    return out;
  },
  async getCookbook(id) {
    const cb = (await _query(`SELECT * FROM cookbooks WHERE id = ? AND deleted_at IS NULL`, [id]))[0];
    if (!cb) return null;
    const out = _cookbookFromRow(cb);
    // A smart cookbook holds whatever its filter matches, worked out on
    // every read like the server does; its links are not used.
    const recipes = out.is_smart
      ? await _smartCookbookRecipes(out.smart_filter || {})
      : await _query(
        `SELECT r.*, l.sort_order AS link_sort
           FROM recipe_cookbook_links l
           JOIN recipes r ON r.id = l.recipe_id AND r.deleted_at IS NULL
          WHERE l.cookbook_id = ?
          ORDER BY l.sort_order ASC, r.name COLLATE NOCASE ASC`,
        [id]
      );
    const stock = await _stockSet();
    const pantryById = await _allergenPantry();
    const catMap = await _recipeCategoryMap();
    out.recipes = recipes.map(r => _withPantryMatch(_recipeFromRow(r, catMap), stock, pantryById));
    out.recipe_count = out.recipes.length;
    return out;
  },
  async createCookbook(d) {
    let slug = _slug(d.name); let n = 2;
    while ((await _query(`SELECT 1 FROM cookbooks WHERE user_id = ? AND slug = ?`, [LOCAL_USER_ID, slug])).length) {
      slug = `${_slug(d.name)}-${n++}`;
    }
    const max = (await _query(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM cookbooks WHERE user_id = ?`, [LOCAL_USER_ID]))[0]?.m ?? -1;
    const id = await _runInsert(
      `INSERT INTO cookbooks (user_id, name, slug, description, cover_image_url, is_smart, smart_filter_json, sort_order, sync_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      // The filter is kept as the server keeps it (smart-cookbook.js).
      [LOCAL_USER_ID, d.name, slug, d.description || null, d.cover_image_url || null, _bool(d.is_smart),
       d.is_smart && d.smart_filter && typeof d.smart_filter === 'object' ? JSON.stringify(cleanSmartFilter(d.smart_filter)) : null, max + 1]
    );
    const cb = _cookbookFromRow((await _query(`SELECT * FROM cookbooks WHERE id = ?`, [id]))[0]);
    cb.recipe_count = await _cookbookCount(cb);
    return cb;
  },
  async updateCookbook(id, d) {
    // Only what the caller sends changes, as on the server (PUT
    // /api/cookbooks/:id): a rename or a new cover must not turn a smart
    // cookbook into an empty plain one, or blank its name.
    const existing = (await _query(`SELECT * FROM cookbooks WHERE id = ? AND deleted_at IS NULL`, [id]))[0];
    if (!existing) return null;
    const name = d.name != null ? (String(d.name).trim() || existing.name) : existing.name;
    const description = d.description !== undefined ? (d.description ? String(d.description).trim() : null) : existing.description;
    const cover = d.cover_image_url !== undefined ? (d.cover_image_url || null) : existing.cover_image_url;
    const isSmart = d.is_smart !== undefined ? _bool(d.is_smart) : existing.is_smart;
    let filterJson = existing.smart_filter_json;
    if (isSmart && d.smart_filter && typeof d.smart_filter === 'object') filterJson = JSON.stringify(cleanSmartFilter(d.smart_filter));
    if (!isSmart) filterJson = null;
    await _run(
      `UPDATE cookbooks SET name = ?, description = ?, cover_image_url = ?, is_smart = ?, smart_filter_json = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [name, description, cover, isSmart, filterJson, id]
    );
    const cb = _cookbookFromRow((await _query(`SELECT * FROM cookbooks WHERE id = ?`, [id]))[0]);
    if (cb) cb.recipe_count = await _cookbookCount(cb);
    return cb;
  },
  async deleteCookbook(id) {
    await _run(`UPDATE cookbooks SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`, [id]);
    await _run(`DELETE FROM recipe_cookbook_links WHERE cookbook_id = ?`, [id]);
    return { ok: true };
  },
  async addRecipesToCookbook(id, recipeIds) {
    const max = (await _query(`SELECT COALESCE(MAX(sort_order), -1) AS m FROM recipe_cookbook_links WHERE cookbook_id = ?`, [id]))[0]?.m ?? -1;
    let added = 0;
    for (let i = 0; i < recipeIds.length; i++) {
      const r = await _run(
        `INSERT OR IGNORE INTO recipe_cookbook_links (cookbook_id, recipe_id, sort_order, sync_status)
         VALUES (?, ?, ?, 'pending')`,
        [id, recipeIds[i], max + 1 + i]
      );
      if ((r?.changes?.changes ?? r?.changes ?? 0) > 0) added++;
      // Put back before the removal went up: the removal is off.
      await _run(
        `DELETE FROM sync_deletes WHERE table_name = 'recipe_cookbook_links'
            AND server_id = (SELECT server_id FROM cookbooks WHERE id = ?)
            AND recipe_server_id = (SELECT server_id FROM recipes WHERE id = ?)`,
        [id, recipeIds[i]]
      );
    }
    return { ok: true, added };
  },
  async removeRecipeFromCookbook(id, recipeId) {
    // The server only hears of a removal through sync_deletes; a link
    // push only adds.
    const cb = (await _query(`SELECT server_id FROM cookbooks WHERE id = ?`, [id]))[0];
    const r = (await _query(`SELECT server_id FROM recipes WHERE id = ?`, [recipeId]))[0];
    if (cb?.server_id && r?.server_id) {
      await _run(
        `INSERT INTO sync_deletes (table_name, server_id, recipe_server_id) VALUES ('recipe_cookbook_links', ?, ?)`,
        [cb.server_id, r.server_id]
      );
    }
    await _run(`DELETE FROM recipe_cookbook_links WHERE cookbook_id = ? AND recipe_id = ?`, [id, recipeId]);
    return { ok: true };
  },
  async reorderCookbooks(ids) {
    for (let i = 0; i < ids.length; i++) {
      await _run(
        `UPDATE cookbooks SET sort_order = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ? AND user_id = ?`,
        [i, ids[i], LOCAL_USER_ID]
      );
    }
    return { ok: true };
  },
  async reorderCookbookRecipes(id, recipeIds) {
    for (let i = 0; i < recipeIds.length; i++) {
      await _run(
        `UPDATE recipe_cookbook_links SET sort_order = ?, sync_status = 'pending' WHERE cookbook_id = ? AND recipe_id = ?`,
        [i, id, recipeIds[i]]
      );
    }
    return { ok: true };
  },
  async getCookbooksForRecipe(recipeId) {
    return _query(
      `SELECT c.* FROM cookbooks c
        JOIN recipe_cookbook_links l ON l.cookbook_id = c.id
       WHERE l.recipe_id = ? AND c.deleted_at IS NULL
       ORDER BY c.name COLLATE NOCASE ASC`,
      [recipeId]
    );
  },

  // ── Tags + Tools enumeration (live-scan recipes) ───────────────────
  // Names mirror the app's call sites — earlier versions used
  // shorter getTags/renameTag which the HTTP impl doesn't expose.

  async getRecipeTags()  { return _enumerateField('tags'); },
  async getRecipeTools() { return _enumerateField('tools'); },
  async renameRecipeTag(oldName, newName)  { return _renameField('tags', oldName, newName); },
  async deleteRecipeTag(name)              { return _deleteField('tags', name); },
  async renameRecipeTool(oldName, newName) { return _renameField('tools', oldName, newName); },
  async deleteRecipeTool(name)             { return _deleteField('tools', name); },

  // ── Comments ───────────────────────────────────────────────────────
  // Local single-user mode: comments still work (notes-to-self).
  // Method names mirror the app's call sites (getRecipeComments etc.)
  // — earlier versions used the shorter getComments/addComment naming
  // which the HTTP impl in api.js doesn't use.

  async getRecipeComments(recipeId) {
    const rows = await _query(
      `SELECT * FROM recipe_comments WHERE recipe_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`,
      [recipeId]
    );
    // Local mode is single-user; stamp a synthetic byline so the
    // comment list renders consistently with server mode.
    return rows.map(r => ({ ...r, created_by_full_name: 'You' }));
  },
  async postRecipeComment(recipeId, body, parentId = null) {
    const id = await _runInsert(
      `INSERT INTO recipe_comments (user_id, recipe_id, parent_id, body, sync_status)
       VALUES (?, ?, ?, ?, 'pending')`,
      [LOCAL_USER_ID, recipeId, parentId, body]
    );
    const row = (await _query(`SELECT * FROM recipe_comments WHERE id = ?`, [id]))[0];
    if (row) row.created_by_full_name = 'You';
    return row;
  },
  async updateRecipeComment(_recipeId, cid, body) {
    await _run(
      `UPDATE recipe_comments SET body = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [body, cid]
    );
    return { ok: true };
  },
  async deleteRecipeComment(_recipeId, cid) {
    await _run(`UPDATE recipe_comments SET deleted_at = datetime('now'), sync_status = 'pending' WHERE id = ?`, [cid]);
    return { ok: true };
  },

  // ── AI chat history ────────────────────────────────────────────────

  async getAiChatHistory() {
    return _query(
      `SELECT * FROM ai_chat_history WHERE user_id = ? ORDER BY created_at ASC`,
      [LOCAL_USER_ID]
    );
  },
  async appendAiChat(role, content) {
    await _runInsert(
      `INSERT INTO ai_chat_history (user_id, role, content, sync_status) VALUES (?, ?, ?, 'pending')`,
      [LOCAL_USER_ID, role, content]
    );
    return { ok: true };
  },
  async clearAiChat() {
    await _run(
      `INSERT INTO sync_deletes (table_name, server_id)
       SELECT 'ai_chat_history', server_id FROM ai_chat_history WHERE user_id = ? AND server_id IS NOT NULL`,
      [LOCAL_USER_ID]
    );
    await _run(`DELETE FROM ai_chat_history WHERE user_id = ?`, [LOCAL_USER_ID]);
    return { ok: true };
  },

  // ── Multi-user / federation / sharing / kitchens stubs ─────────────
  // Local mode is inherently single-user — these endpoints either
  // return empty results so the UI guards collapse cleanly, or throw
  // a "requires server" error so the user sees a meaningful message.

  async getUsersList()             { return [{ id: LOCAL_USER_ID, username: 'local', role: 'admin' }]; },
  async getAppConfig()             { return { sharing_enabled: false, user_mgmt_active: false }; },
  async getSharePeers()            { return []; },
  async getRecipeShares()          { return []; },
  async shareRecipeWithUsers()     { return { added: 0 }; },
  async unshareRecipeWithUser()    { return { ok: true }; },
  async mintRecipeShareToken()     { throw new Error('Public share links require a server connection.'); },
  async revokeRecipeShareToken()   { return { ok: true }; },
  async getRecipesSharedWithMe()   { return []; },
  // Earlier versions come from syncing with a server; a phone on its own
  // has none.
  async getRecipeVersions()        { return []; },

  // ── History (#54): the versions of what a recipe has you cook ─────────
  // The same answers as the server's routes (routes/recipes.js /revisions),
  // from this phone's own copy, so they work offline and with no server.
  async getRecipeRevisions(id) {
    const recipe = (await _query(`SELECT * FROM recipes WHERE id = ?`, [id]))[0];
    if (!recipe) throw new Error('Recipe not found');
    const current = await _recordRevision(id);
    const rows = await _query(
      `SELECT id, rev, data, label, created_at, deleted_at FROM recipe_revisions WHERE recipe_id = ? ORDER BY created_at ASC, id ASC`, [id]);
    const cooks = await _query(
      `SELECT id, date, rating, notes, photo_url, photos, servings, recipe_rev, meal_type FROM cook_diary
        WHERE recipe_id = ? AND kind = 'cooked' AND deleted_at IS NULL ORDER BY date DESC, id DESC`, [id]);
    const used = new Set(cooks.map(c => c.recipe_rev).filter(Boolean));
    const revisions = [];
    rows.forEach((v, i) => {
      if (v.deleted_at) return;
      revisions.push({
        id: v.id, rev: v.rev, number: i + 1, label: v.label || null, created_at: v.created_at, created_by_name: null,
        current: v.rev === current, used: used.has(v.rev), data: parseRevision(v.data),
        cooks: cooks.filter(c => c.recipe_rev === v.rev),
      });
    });
    return { current, revisions, unversioned: cooks.filter(c => !c.recipe_rev || !revisions.some(v => v.rev === c.recipe_rev)) };
  },
  async getRecipeRevision(id, rev) {
    const all = await this.getRecipeRevisions(id);
    const v = all.revisions.find(x => x.rev === rev);
    if (!v) throw new Error('Not found');
    const { cooks, used, ...one } = v;
    return one;
  },
  async restoreRecipeRevision(id, rev) {
    const recipe = (await _query(`SELECT * FROM recipes WHERE id = ?`, [id]))[0];
    const v = (await _query(`SELECT data FROM recipe_revisions WHERE recipe_id = ? AND rev = ? AND deleted_at IS NULL`, [id, rev]))[0];
    if (!recipe || !v) throw new Error('Not found');
    const vals = restoreValues(recipe, parseRevision(v.data));
    const cols = Object.keys(vals);
    await _run(
      `UPDATE recipes SET ${cols.map(c => `${c} = ?`).join(', ')}, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
      [...cols.map(c => vals[c]), id]
    );
    await _recordRevision(id);
    return this.getRecipe(id);
  },
  // A version's name (routes/recipes.js PUT /:id/revisions/:rev).
  async setRecipeRevisionLabel(id, rev, label) {
    const s = label == null ? '' : String(label).replace(/\s+/g, ' ').trim();
    await _run(
      `UPDATE recipe_revisions SET label = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE recipe_id = ? AND rev = ? AND deleted_at IS NULL`,
      [s ? s.slice(0, 60) : null, id, rev]
    );
    return this.getRecipeRevision(id, rev);
  },
  async deleteRecipeRevision(id, rev) {
    const current = await _recordRevision(id);
    if (rev === current) throw Object.assign(new Error("This is the recipe's current version."), { code: 'current' });
    const used = (await _query(`SELECT 1 FROM cook_diary WHERE recipe_id = ? AND recipe_rev = ? AND deleted_at IS NULL LIMIT 1`, [id, rev]))[0];
    if (used) throw Object.assign(new Error('A cook was made from this version, so it stays.'), { code: 'used' });
    await _run(`UPDATE recipe_revisions SET deleted_at = datetime('now'), updated_at = datetime('now'), sync_status = 'pending' WHERE recipe_id = ? AND rev = ?`, [id, rev]);
    return { ok: true };
  },
  async markRecipeVersionsSeen()   { return { ok: true }; },
  async restoreRecipeVersion()     { throw new Error('Earlier versions require a server connection.'); },

  // Kitchens (household / group sharing) — single-user local mode has
  // no concept of kitchens. Returns empty / no-op shapes that match
  // the HTTP impl so the Settings UI doesn't blow up.
  async getKitchens()              { return []; },
  async getKitchenMembers()        { return []; },
  async createKitchen()            { throw new Error('Kitchens require a server connection.'); },
  async deleteKitchen()            { return { ok: true }; },
  async setKitchenMemberRole()     { throw new Error('Kitchens require a server connection.'); },
  async transferKitchen()          { throw new Error('Kitchens require a server connection.'); },
  async addKitchenMember()         { throw new Error('Kitchens require a server connection.'); },
  async removeKitchenMember()      { return { ok: true }; },
  async shareRecipeWithKitchen()   { return { added: 0 }; },
  async setKitchenAutoShare()      { return { enabled: false, recipes: 0, added: 0 }; },
  async shareCookbookWithKitchen() { return { added: 0 }; },
  async getCookbooksSharedWithMe() { return []; },
  async getCookbookShares()        { return []; },
  async shareCookbookWithUsers()   { return { added: 0 }; },
  async unshareCookbookWithUser()  { return { ok: true }; },

  // Low-level helpers used by Settings sub-components for endpoints
  // that don't have a dedicated wrapper (e.g. /api/health). In local
  // mode they refuse politely instead of bombing with "not a function".
  async get(path)   { throw new Error(`Local mode: ${path} is server-only`); },
  async post(path)  { throw new Error(`Local mode: ${path} is server-only`); },
  async del(path)   { throw new Error(`Local mode: ${path} is server-only`); },

  // ── Image upload via Filesystem ────────────────────────────────────

  async uploadImage(file) {
    const base64 = await _fileToBase64(file);
    const safe = String(file?.name || 'image').replace(/[^a-zA-Z0-9.]/g, '_');
    const fileName = `img_${Date.now()}_${safe}`;
    await Filesystem.writeFile({
      path: `uploads/${fileName}`,
      data: base64,
      directory: Directory.Data,
      recursive: true,
    });
    const { uri } = await Filesystem.getUri({
      path: `uploads/${fileName}`,
      directory: Directory.Data,
    });
    // Store the WebView-safe URL rather than the raw file:// URI. Android
    // WebView blocks file:// even after resolveAssetUrl's convertFileSrc
    // pass under some scheme configurations (previously-uploaded photos
    // stayed rendered because their URIs came from image-cache's
    // already-converted mapping; freshly uploaded ones hit an unconverted
    // path and 404'd). Converting at upload time means the stored value is
    // https://localhost/_capacitor_file_/... and every render site works
    // without depending on the runtime pass.
    const { Capacitor: CapCore } = await import('@capacitor/core');
    return (CapCore && typeof CapCore.convertFileSrc === 'function')
      ? CapCore.convertFileSrc(uri)
      : uri;
  },
};

// Alias for code that's already migrated to the CookTrace naming.
export const NtApiNative = CtApiNative;

// ── Internal helpers ──────────────────────────────────────────────────

/**
 * Persist an imported recipe to the local DB with dedup.
 *
 * @param {object} api      reference to CtApiNative (`this` inside the
 *                          import methods)
 * @param {object} r        normalised recipe shape (importers output)
 * @param {object} opts
 *   addToPantry  pull recipe ingredient names into pantry_items
 *   applyTags    keep r.tags (currently always true; placeholder)
 *   dedup        'skip' (default) | 'force' | 'replace'
 * @returns {object|null}   the saved recipe row, or null when skipped
 */
async function _findImportDuplicateLocal(r, excludeIds) {
  // The recipe an import would duplicate: case-insensitive name first,
  // then source_url. Mirrors the server's _findImportDuplicate, including
  // its excludeIds: ids written earlier in the same import batch match by
  // name only, never by source_url (Paprika's "[copy]" entries and
  // different recipes from one page share a link).
  const lower = String(r?.name || '').toLowerCase().trim();
  let existing = lower ? (await _query(
    `SELECT id, name, source_url FROM recipes
      WHERE user_id = ? AND deleted_at IS NULL AND LOWER(name) = ? LIMIT 1`,
    [LOCAL_USER_ID, lower]
  ))[0] : null;
  if (!existing && r?.source_url) {
    // Filtered here, not in the query: a big archive's ids would pass the
    // database's limit on query parameters (999 on some phones).
    existing = (await _query(
      `SELECT id, name, source_url FROM recipes
        WHERE user_id = ? AND deleted_at IS NULL AND source_url = ? ORDER BY id`,
      [LOCAL_USER_ID, r.source_url]
    )).find(x => !excludeIds?.has(x.id)) || null;
  }
  return existing || null;
}

// A data: image the importer embedded (Paprika ships photos inside the
// recipe JSON) becomes a real file — the same path every other
// local-mode picture takes — instead of a multi-megabyte base64 string
// in the recipes table.
async function _localizeImportedImage(api, url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/')) return url;
  try {
    const comma = url.indexOf(',');
    const bytes = Uint8Array.from(atob(url.slice(comma + 1)), c => c.charCodeAt(0));
    // As the server's localizeDataUrl: at most 12 MB, and a real picture
    // by its first bytes (JPEG, PNG, GIF, WebP), whatever the label says.
    if (bytes.length > 12 * 1024 * 1024) return null;
    const b = i => bytes[i];
    const type = b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff ? 'jpeg'
      : b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47 ? 'png'
      : b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46 ? 'gif'
      : b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50 ? 'webp'
      : null;
    if (!type) return null;
    const ext = type === 'jpeg' ? 'jpg' : type;
    return await api.uploadImage(new File([bytes], `imported.${ext}`, { type: `image/${type}` }));
  } catch {
    return null;
  }
}

// The importer's normalised shape as a create/update payload, with any
// embedded photo turned into a stored file first.
async function _importedPayloadWithImage(api, r) {
  return _importedToRecipePayload({ ...r, imgUrl: await _localizeImportedImage(api, r.imgUrl) });
}

async function _saveImportedRecipeLocal(api, r, opts = {}) {
  const { addToPantry = true, dedup = 'skip', excludeIds = null } = opts;
  if (!r?.name) return null;

  // Dedup pass — match by case-insensitive name first, then by
  // source_url. If a match exists and dedup === 'skip', leave the
  // existing recipe alone. 'replace' updates the existing row.
  // 'force' creates a duplicate (the pre-dedup behaviour).
  if (dedup !== 'force') {
    const existing = await _findImportDuplicateLocal(r, excludeIds);
    if (existing) {
      if (dedup === 'skip') return null;
      if (dedup === 'replace') {
        return api.updateRecipe(existing.id, await _importedPayloadWithImage(api, r));
      }
    }
  }

  const saved = await api.createRecipe(await _importedPayloadWithImage(api, r));
  // Backdate to the source app's original creation timestamp if the
  // importer captured one. backdateRecipe only pulls the date back,
  // never forward, so this is safe to call unconditionally.
  if (saved?.id && r.imported_created_at) {
    try { await api.backdateRecipe(saved.id, r.imported_created_at); } catch {}
  }
  // Each ingredient links to its pantry item, made (out of stock) when
  // there isn't one, as the server's ensurePantryItems does: a name that
  // differs only by plural or case ("tomato", "Tomatoes") is the same item.
  if (addToPantry && Array.isArray(saved?.ingredients)) {
    const rows = await _query(
      `SELECT id, name FROM pantry_items WHERE user_id = ? AND deleted_at IS NULL AND generic_parent_id IS NULL ORDER BY id`,
      [LOCAL_USER_ID]
    );
    const byName = new Map();
    const byKey = new Map();
    const remember = (name, id) => {
      const lower = String(name || '').toLowerCase().trim();
      if (lower && !byName.has(lower)) byName.set(lower, id);
      const k = ingredientKey(name);
      if (k && !byKey.has(k)) byKey.set(k, id);
    };
    for (const r of rows) remember(r.name, r.id);
    let linked = false;
    for (const group of saved.ingredients) {
      for (const it of (group.items || [])) {
        const name = (it?.name || '').trim();
        if (!name || it.pantry_item_id != null) continue;
        let id = byName.get(name.toLowerCase()) ?? byKey.get(ingredientKey(name));
        if (id == null) {
          try {
            const made = await api.createPantryItem({ name: name.charAt(0).toUpperCase() + name.slice(1), in_stock: false });
            id = made?.id;
          } catch { id = null; }
          if (id != null) remember(name, id);
        }
        if (id != null) { it.pantry_item_id = id; linked = true; }
      }
    }
    if (linked) return api.updateRecipe(saved.id, { ingredients: saved.ingredients });
  }
  return saved;
}

function _importedToRecipePayload(r) {
  return {
    name: r.name,
    description: r.description ?? null,
    img_url: serverMediaSource(r.imgUrl ?? r.img_url ?? null),
    servings: r.servings ?? null,
    yield_text: r.yield_text ?? null,
    prep_minutes:  r.prep_minutes  ?? null,
    cook_minutes:  r.cook_minutes  ?? null,
    total_minutes: r.total_minutes ?? null,
    rest_minutes:  r.rest_minutes  ?? null,
    ingredients: r.ingredients ?? [],
    steps: r.steps ?? [],
    tags: r.tags ?? [],
    tools: r.tools ?? [],
    nutrition: r.nutrition ?? {},
    source_url: r.source_url ?? null,
    video_url: r.video_url ?? null,
    notes: r.notes ?? null,
    // A rating the source kept (Paprika's stars, #97), as the server takes
    // it. Only when there is one: a Replace keeps the stars you gave.
    ...(r.rating != null ? { rating: r.rating } : {}),
  };
}

// ── Recipe history (#54), as the server keeps it (lib/recipe-history.js) ──
const _REV_RX = /^v[0-9a-f]{14}$/;
const _validRev = v => (typeof v === 'string' && _REV_RX.test(v) ? v : null);

// The recipe's content as a version: added when new, brought back when it
// was deleted. Returns its key (the recipe's current version).
async function _recordRevision(recipeId) {
  const r = (await _query(`SELECT * FROM recipes WHERE id = ?`, [recipeId]))[0];
  if (!r) return null;
  const { rev, data } = revisionOf(r);
  let v = (await _query(`SELECT id, deleted_at FROM recipe_revisions WHERE recipe_id = ? AND rev = ?`, [recipeId, rev]))[0];
  // The same content here under a key from before amounts were exact (a
  // server not updated yet sent it so): that's this version, given its key.
  if (!v) {
    for (const x of await _query(`SELECT id, rev, data, deleted_at FROM recipe_revisions WHERE recipe_id = ?`, [recipeId])) {
      let same = false;
      try { same = revOf(parseRevision(x.data)) === rev; } catch { /* unreadable */ }
      if (!same) continue;
      await _run(`UPDATE recipe_revisions SET rev = ? WHERE id = ?`, [rev, x.id]);
      await _run(`UPDATE cook_diary SET recipe_rev = ? WHERE recipe_id = ? AND recipe_rev = ?`, [rev, recipeId, x.rev]);
      v = x;
      break;
    }
  }
  if (!v) {
    await _runInsert(
      `INSERT INTO recipe_revisions (user_id, recipe_id, rev, data, created_at, updated_at, sync_status)
       VALUES (?, ?, ?, ?, datetime('now'), datetime('now'), 'pending')`,
      [r.user_id ?? LOCAL_USER_ID, recipeId, rev, JSON.stringify(data)]
    );
  } else if (v.deleted_at) {
    await _run(`UPDATE recipe_revisions SET deleted_at = NULL, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`, [v.id]);
  }
  return rev;
}

async function _recomputeCookAggregates(recipeId) {
  if (!recipeId) return;
  // cook_diary.date is YYYY-MM-DD. MAX(date) is the latest cook day;
  // store as a date-only string. The earlier composite of date +
  // created_at produced malformed timestamps.
  const stats = (await _query(
    `SELECT COUNT(*) AS n, MAX(date) AS last
       FROM cook_diary
      WHERE recipe_id = ? AND deleted_at IS NULL AND kind = 'cooked'`,
    [recipeId]
  ))[0];
  await _run(
    `UPDATE recipes SET cook_count = ?, last_cooked_at = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
    [stats?.n || 0, stats?.last || null, recipeId]
  );
}

async function _enumerateField(field) {
  const rows = await _query(
    `SELECT ${field} AS j FROM recipes WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  const counts = new Map();
  for (const r of rows) {
    const arr = _parseJson(r.j, []);
    for (const t of arr) {
      if (!t) continue;
      const key = String(t).toLowerCase();
      const display = String(t);
      const cur = counts.get(key);
      if (!cur) counts.set(key, { name: display, count: 1 });
      else cur.count++;
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

async function _renameField(field, oldName, newName) {
  const rows = await _query(
    `SELECT id, ${field} AS j FROM recipes WHERE user_id = ? AND deleted_at IS NULL`,
    [LOCAL_USER_ID]
  );
  const lower = String(oldName).toLowerCase();
  for (const r of rows) {
    const arr = _parseJson(r.j, []);
    let changed = false;
    const next = [];
    for (const t of arr) {
      if (String(t).toLowerCase() === lower) {
        if (newName) next.push(newName);
        changed = true;
      } else next.push(t);
    }
    if (changed) {
      await _run(
        `UPDATE recipes SET ${field} = ?, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`,
        [JSON.stringify(next), r.id]
      );
    }
  }
  return { ok: true };
}
async function _deleteField(field, name) { return _renameField(field, name, null); }

// ── Minimal JSON-LD Recipe extractor for local-mode URL scrape ───────
// Walks <script type="application/ld+json"> blocks looking for a
// schema.org Recipe node. Picks the first match. Returns a shape the
// rest of CookTrace expects (name, ingredients, steps, etc.).
function _parseRecipeJsonLd(html, sourceUrl) {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of blocks) {
    let data;
    try { data = JSON.parse(m[1].trim().replace(/^﻿/, '')); } catch { continue; }
    const recipe = _findRecipeNode(data);
    if (recipe) return _normalizeJsonLdRecipe(recipe, sourceUrl);
  }
  return null;
}
function _findRecipeNode(node) {
  if (!node) return null;
  if (Array.isArray(node)) { for (const x of node) { const r = _findRecipeNode(x); if (r) return r; } return null; }
  if (typeof node !== 'object') return null;
  const type = node['@type'];
  if (type === 'Recipe' || (Array.isArray(type) && type.includes('Recipe'))) return node;
  if (Array.isArray(node['@graph'])) return _findRecipeNode(node['@graph']);
  return null;
}
function _normalizeJsonLdRecipe(r, sourceUrl) {
  const name = r.name || 'Imported recipe';
  const description = r.description || null;
  const img = Array.isArray(r.image) ? (r.image[0]?.url || r.image[0]) : (r.image?.url || r.image || null);
  const servings = parseInt(String(r.recipeYield || r.yield || '').match(/\d+/)?.[0] || '0', 10) || null;
  const ingredients = (r.recipeIngredient || []).map(s => ({ name: String(s).trim() }));
  const steps = (Array.isArray(r.recipeInstructions) ? r.recipeInstructions : (r.recipeInstructions ? [r.recipeInstructions] : [])).map(s => {
    if (typeof s === 'string') return { text: s };
    if (s.text) return { text: s.text };
    return { text: String(s) };
  });
  const prep = _parseDuration(r.prepTime);
  const cook = _parseDuration(r.cookTime);
  return {
    name,
    description,
    img_url: img,
    servings,
    prep_minutes: prep,
    cook_minutes: cook,
    ingredients: [{ name: '', items: ingredients }],
    steps,
    tags: Array.isArray(r.keywords) ? r.keywords : (typeof r.keywords === 'string' ? r.keywords.split(',').map(s => s.trim()).filter(Boolean) : []),
    source_url: sourceUrl,
  };
}
function _parseDuration(iso) {
  if (!iso) return null;
  const m = String(iso).match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
  if (!m) return null;
  return (parseInt(m[1] || 0, 10) * 60) + parseInt(m[2] || 0, 10) || null;
}

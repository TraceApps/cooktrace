/**
 * data-import.js: an exported JSON file (Settings > Backup > Export JSON)
 * added to what an account already has.
 *
 * Two identical copies: src/lib/data-import.js (Android's Local mode) and
 * server/lib/data-import.js (the server image has no src/). A test checks
 * they match, so edit one and copy it over.
 *
 * Nothing here reads or writes a database. planImport() is given the file
 * and the account's rows, and says which rows to add, with their ids and
 * the ids they point at already worked out: the ids in the file belong to
 * wherever it was made. What's already here is left exactly as it is, so
 * importing a file twice, or into the account it came from, doubles nothing.
 */
import { revisionOf, parseRevision } from './recipe-content.js';
import { mapSourceIds } from './shopping-plan.js';

const text = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);
const num = v => (v == null || v === '' || typeof v === 'object' || !Number.isFinite(Number(v)) ? null : Number(v));
const whole = v => { const n = num(v); return n == null ? null : Math.round(n); };
const flag = v => (v == null ? null : v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const rating = v => { const n = whole(v); return n == null ? null : Math.max(0, Math.min(5, n)); };
const parsed = v => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return undefined; } };
const list = v => { const p = parsed(v); return Array.isArray(p) ? JSON.stringify(p) : null; };
const object = v => { const p = parsed(v); return p && typeof p === 'object' && !Array.isArray(p) ? JSON.stringify(p) : null; };
// JSON of either kind, or plain text, as it came.
const loose = v => (v == null ? null : typeof v === 'object' ? JSON.stringify(v) : text(v));
const id = v => { const n = num(v); return Number.isInteger(n) ? n : null; };

/**
 * The columns taken from a file, per table, and how each is read. Anything
 * else in it (whose row it was, public links, sync bookkeeping) is ignored.
 */
export const IMPORT_COLUMNS = {
  recipe_categories: { name: text, slug: text, color: text, sort_order: whole },
  pantry_categories: { name: text, slug: text, icon: text, color: text, sort_order: whole, default_aisle: text },
  custom_units: { abbr: text, full_name: text, category: text, sort_order: whole },
  disabled_units: { abbr: text },
  pantry_items: {
    name: text, brand: text, barcode: text, in_stock: flag, quantity: num, unit: text, expires_on: text,
    nt_food_id: id, img_url: text, notes: text, category: text, category_id: id,
    serving_size: num, serving_unit: text, serving_label: text, nutrition: loose, g_per_cup: num,
    generic_parent_id: id, nutrition_source_variant_id: id, allergens: loose, traces: loose, allergens_source: text,
  },
  recipes: {
    name: text, description: text, img_url: text, servings: whole, prep_minutes: whole, cook_minutes: whole,
    total_minutes: whole, rest_minutes: whole, ingredients: list, steps: list, tags: list, tools: list,
    source_url: text, video_url: text, notes: text, visibility: v => (v === 'group' ? 'group' : 'private'),
    rating, yield_text: text, last_cooked_at: text, cook_count: whole, nutrition: object, favorite: flag,
    category_id: id, allergen_overrides: loose,
  },
  recipe_revisions: { recipe_id: id, data: loose, label: text },
  cookbooks: { name: text, slug: text, description: text, cover_image_url: text, is_smart: flag, smart_filter_json: loose, sort_order: whole },
  recipe_cookbook_links: { cookbook_id: id, recipe_id: id, sort_order: whole },
  cook_diary: {
    recipe_id: id, date: text, kind: v => (v === 'planned' ? 'planned' : 'cooked'), servings: whole, notes: text,
    photo_url: text, photos: loose, meal_type: text, rating, any_day: flag, recipe_rev: text,
  },
  shopping_list: {
    name: text, quantity: num, unit: text, aisle: text, checked: flag, pantry_id: id, recipe_id: id,
    sort_order: whole, sources: loose, notes: text,
  },
  recipe_comments: { recipe_id: id, parent_id: id, body: text },
  ai_chat_history: { role: v => (v === 'user' || v === 'assistant' ? v : null), content: loose },
};
/** Every table a file can bring, parents before the rows that point at them. */
export const IMPORT_TABLES = Object.keys(IMPORT_COLUMNS);

// A row without one of these isn't one.
const REQUIRED = {
  recipe_categories: ['name', 'slug'], pantry_categories: ['name', 'slug'], custom_units: ['abbr'], disabled_units: ['abbr'],
  pantry_items: ['name'], recipes: ['name'], cookbooks: ['name', 'slug'], cook_diary: ['date'], shopping_list: ['name'],
  recipe_comments: ['recipe_id', 'body'], ai_chat_history: ['role', 'content'],
  recipe_cookbook_links: ['cookbook_id', 'recipe_id'], recipe_revisions: ['recipe_id', 'data'],
};
// One per account, deleted ones included: a deleted one comes back.
const NATURAL = { recipe_categories: 'slug', pantry_categories: 'slug', custom_units: 'abbr', disabled_units: 'abbr', cookbooks: 'slug' };
const NO_ID = new Set(['disabled_units', 'recipe_cookbook_links']);
const NO_DATES = new Set(['disabled_units', 'recipe_cookbook_links']);

const _date = v => (typeof v === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(v) && Number.isFinite(Date.parse(v.replace(' ', 'T'))) ? v : null);
const _plain = v => String(v ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The tables in an exported file: { table: rows }, or null when it isn't a
 * CookTrace export. Takes a server's export, the Android app's own file,
 * and the web app's older ones (which held only settings).
 */
export function exportTables(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const from = data.format === 'cooktrace-local-snapshot' ? data.tables : data;
  if (!from || typeof from !== 'object') return null;
  const out = {};
  for (const t of IMPORT_TABLES) if (Array.isArray(from[t])) out[t] = from[t].filter(r => r && typeof r === 'object' && !Array.isArray(r));
  const settings = data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings);
  return Object.keys(out).length || settings ? out : null;
}

// A recipe's ingredients with their pantry links through `map`; a link to
// something that isn't here is taken out.
function _ingredientLinks(json, map) {
  const groups = parsed(json);
  if (!Array.isArray(groups)) return json;
  const fix = it => {
    if (!it || typeof it !== 'object' || it.pantry_item_id == null) return it;
    const { pantry_item_id, ...rest } = it;
    const to = map(pantry_item_id);
    return to == null ? rest : { ...rest, pantry_item_id: to };
  };
  return JSON.stringify(groups.map(g => (g && Array.isArray(g.items) ? { ...g, items: g.items.map(fix) } : fix(g))));
}

/** An exported table's rows with only what an import takes, and no more. */
export function exportedRows(t, rows) {
  const cols = ['id', ...Object.keys(IMPORT_COLUMNS[t]), ...(t === 'recipe_revisions' ? ['rev'] : []), 'created_at', 'updated_at'];
  return rows.filter(r => r.deleted_at == null).map(r => Object.fromEntries(cols.filter(c => r[c] != null).map(c => [c, r[c]])));
}

function _filterCategory(json, map) {
  const f = parsed(json);
  if (!f || typeof f !== 'object' || f.category_id == null) return json;
  const { category_id, ...rest } = f;
  const to = map(category_id);
  return JSON.stringify(to == null ? rest : { ...rest, category_id: to });
}

// Steps carry pictures of their own.
function _stepPictures(steps, picture) {
  return steps.map(s => {
    if (!s || typeof s !== 'object' || !s.imgUrl) return s;
    const { imgUrl, ...rest } = s;
    const to = picture(imgUrl);
    return to ? { ...rest, imgUrl: to } : rest;
  });
}

/**
 * What importing `file` ({ table: rows }, from exportTables) adds.
 *   existing: { table: the account's rows, deleted ones included }
 *   nextId:   { table: the first unused id }
 *   picture:  a picture's address in the file, as it should be kept here,
 *             or null when it can't be (the file holds no pictures)
 * Returns { inserts: [{ table, row }], revive: [{ table, id }], recount:
 * [ids of recipes that got cooks], added, already, skipped }, the last three
 * as { table: how many }.
 */
export function planImport(file, { existing = {}, nextId = {}, picture = v => v } = {}) {
  const inserts = [], revive = [];
  const added = {}, already = {}, skipped = {};
  const recount = new Set();
  const next = { ...nextId };
  const ids = Object.fromEntries(IMPORT_TABLES.map(t => [t, new Map()]));
  const here = (t, v) => (v == null ? null : ids[t].get(Number(v)) ?? null);
  const count = (o, t) => { o[t] = (o[t] || 0) + 1; };
  const live = t => (existing[t] || []).filter(r => r.deleted_at == null);
  // A cook of a recipe someone shared: the recipe isn't in the file, so
  // the cook comes without it, and is still the one that's here.
  const own = new Set((existing.recipes || []).map(r => r.id));

  const _cooked = r => [r.recipe_id == null || (r.id != null && !own.has(r.recipe_id)) ? '' : r.recipe_id, r.date, r.meal_type || ''].join('|');

  // What makes a row of the file the same as one here, best sign first.
  const keys = {
    pantry_items: [r => [_plain(r.name), _plain(r.brand), _plain(r.barcode)]],
    // The same recipe, edited since or not; or one that cooks the same but
    // got a new date on its way through a sync.
    // The same recipe as it is, else edited since, else one that cooks the
    // same but got a new date on its way through a sync.
    recipes: [
      r => [_plain(r.name), r.created_at || '', revisionOf(r).rev],
      r => [_plain(r.name), r.created_at || ''],
      r => [_plain(r.name), revisionOf(r).rev],
    ],
    // A plan in the file may have been cooked here since. A cook in the file
    // is never the same as a plan here.
    cook_diary: [
      r => [_cooked(r), r.kind || 'cooked'],
      (r, inFile) => (r.kind === 'planned') === !!inFile && [_cooked(r)],
    ],
    shopping_list: [r => [_plain(r.name), _plain(r.unit)]],
    recipe_comments: [r => [r.recipe_id, _plain(r.body)]],
    ai_chat_history: [r => [r.role, String(r.content)]],
    recipe_cookbook_links: [r => [r.cookbook_id, r.recipe_id]],
  };
  for (const [t, col] of Object.entries(NATURAL)) keys[t] = [r => [String(r[col])]];

  // Each row here stands for one row of the file, so with two alike in the
  // file and one here, the other is added. A name there can be only one of
  // stands for all of them.
  function matcher(t) {
    const seen = keys[t].map(() => new Map());
    const used = new Set();
    const keep = r => keys[t].forEach((key, i) => {
      const k = key(r, false);
      if (!k) return;
      const at = JSON.stringify(k);
      if (!seen[i].has(at)) seen[i].set(at, { rows: [], from: 0 });
      seen[i].get(at).rows.push(r);
    });
    (NATURAL[t] ? existing[t] || [] : live(t)).forEach(keep);
    const find = (row, i) => {
      const k = keys[t][i](row, true);
      const held = k && seen[i].get(JSON.stringify(k));
      if (!held) return null;
      while (held.from < held.rows.length && used.has(held.rows[held.from])) held.from++;
      const hit = held.rows[held.from] || null;
      if (hit && !NATURAL[t]) used.add(hit);
      return hit;
    };
    return { find, keep };
  }

  function read(t, raw) {
    const row = {};
    for (const [c, as] of Object.entries(IMPORT_COLUMNS[t])) {
      const v = raw[c] == null ? null : as(raw[c]);
      if (v != null) row[c] = v; // left out, a column takes its default
    }
    if (REQUIRED[t].some(c => row[c] == null || String(row[c]).trim() === '')) return null;
    if (t === 'cook_diary' && !/^\d{4}-\d\d-\d\d$/.test(row.date)) return null;
    if (!NO_DATES.has(t)) {
      const made = _date(raw.created_at), edited = _date(raw.updated_at);
      if (made) row.created_at = made;
      if (edited || made) row.updated_at = edited || made;
    }
    return row;
  }

  function put(t, row) {
    if (!NO_ID.has(t)) { row.id = next[t] ?? 1; next[t] = row.id + 1; }
    inserts.push({ table: t, row });
    return row;
  }
  const point = (row, c, t) => { if (row[c] == null) return; const to = here(t, row[c]); if (to == null) delete row[c]; else row[c] = to; };
  const shown = (row, c) => { if (row[c] == null) return; const to = picture(row[c]); if (to) row[c] = to; else delete row[c]; };

  // Every row of a table in the file: `link` points it at this account's
  // rows (false: what it belongs to isn't here), `made` finishes a new one.
  function each(t, { link, made } = {}) {
    const match = matcher(t);
    const back = new Set();
    const rows = [];
    for (const raw of file[t] || []) {
      if (raw.deleted_at != null) continue;
      const row = read(t, raw);
      if (!row || link?.(row) === false) count(skipped, t);
      else rows.push({ raw, row, same: null });
    }
    // The best sign for every row before the next best for any.
    keys[t].forEach((_, i) => { for (const r of rows) r.same ??= match.find(r.row, i); });
    for (const { raw, same } of rows) if (raw.id != null && same?.id != null) ids[t].set(Number(raw.id), same.id);
    for (const { raw, row, same: found } of rows) {
      const same = found || (NATURAL[t] && match.find(row, 0));
      if (same) {
        if (raw.id != null && same.id != null) ids[t].set(Number(raw.id), same.id);
        if (same.deleted_at != null && !back.has(same)) {
          back.add(same);
          revive.push({ table: t, id: same.id });
          count(added, t);
        } else count(already, t);
        continue;
      }
      made?.(row, raw);
      put(t, row);
      if (raw.id != null && row.id != null) ids[t].set(Number(raw.id), row.id);
      if (NATURAL[t]) match.keep(row);
      count(added, t);
    }
  }

  for (const t of ['recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units']) each(t);

  // Variants point at other pantry items, which may come later in the file.
  const variants = [];
  each('pantry_items', {
    link: row => point(row, 'category_id', 'pantry_categories'),
    made: row => { shown(row, 'img_url'); variants.push(row); },
  });
  const nested = new Set([...live('pantry_items'), ...variants].filter(r => r.generic_parent_id != null).map(r => r.id));
  for (const row of variants) {
    point(row, 'generic_parent_id', 'pantry_items');
    // One level only: a variant of a variant stands on its own.
    if (row.generic_parent_id === row.id || nested.has(row.generic_parent_id)) delete row.generic_parent_id;
  }
  // A generic takes its nutrition only from a variant of its own.
  const parentOf = new Map([...live('pantry_items'), ...variants].map(r => [r.id, r.generic_parent_id ?? null]));
  for (const row of variants) {
    point(row, 'nutrition_source_variant_id', 'pantry_items');
    if (parentOf.get(row.nutrition_source_variant_id) !== row.id) delete row.nutrition_source_variant_id;
  }

  const fresh = [];
  each('recipes', {
    link: row => {
      point(row, 'category_id', 'recipe_categories');
      if (row.ingredients) row.ingredients = _ingredientLinks(row.ingredients, v => here('pantry_items', v));
    },
    made: row => {
      shown(row, 'img_url');
      if (row.steps) row.steps = JSON.stringify(_stepPictures(JSON.parse(row.steps), picture));
      if (row.servings != null && row.servings < 1) row.servings = 1;
      fresh.push(row);
    },
  });

  // The recipes' versions, each known by what it holds, never by what the
  // file calls it. A new recipe's current one is always there.
  const versions = new Map(); // recipe id -> its versions' keys
  const gone = new Map(); // a deleted one, by recipe and key
  const called = new Map(); // the file's key for one -> its key here
  for (const v of existing.recipe_revisions || []) {
    if (v.deleted_at == null) versions.set(v.recipe_id, (versions.get(v.recipe_id) || new Set()).add(v.rev));
    else gone.set(`${v.recipe_id}|${v.rev}`, v.id);
  }
  const isFresh = new Set(fresh.map(r => r.id));
  for (const raw of file.recipe_revisions || []) {
    const row = raw.deleted_at == null ? read('recipe_revisions', raw) : null;
    const recipe = row && here('recipes', row.recipe_id);
    if (!recipe) continue;
    let v;
    try { v = revisionOf(parseRevision(row.data)); } catch { continue; }
    called.set(`${recipe}|${raw.rev}`, v.rev);
    const has = versions.get(recipe) || new Set();
    if (has.has(v.rev)) continue;
    versions.set(recipe, has.add(v.rev));
    if (!isFresh.has(recipe)) count(added, 'recipe_revisions');
    const was = gone.get(`${recipe}|${v.rev}`);
    if (was != null) { revive.push({ table: 'recipe_revisions', id: was }); continue; }
    put('recipe_revisions', { ...row, recipe_id: recipe, rev: v.rev, data: JSON.stringify({ ...v.data, steps: _stepPictures(v.data.steps, picture) }) });
  }
  for (const r of fresh) {
    const { rev, data } = revisionOf(r);
    r.rev = rev;
    const has = versions.get(r.id) || new Set();
    if (has.has(rev)) continue;
    versions.set(r.id, has.add(rev));
    const at = r.updated_at || r.created_at;
    put('recipe_revisions', { recipe_id: r.id, rev, data: JSON.stringify(data), ...(at ? { created_at: at, updated_at: at } : {}) });
  }

  each('cookbooks', {
    made: row => {
      shown(row, 'cover_image_url');
      if (row.smart_filter_json) row.smart_filter_json = _filterCategory(row.smart_filter_json, v => here('recipe_categories', v));
    },
  });
  each('recipe_cookbook_links', {
    link: row => {
      row.cookbook_id = here('cookbooks', row.cookbook_id);
      row.recipe_id = here('recipes', row.recipe_id);
      return row.cookbook_id != null && row.recipe_id != null;
    },
  });

  each('cook_diary', {
    link: row => {
      point(row, 'recipe_id', 'recipes');
      const rev = called.get(`${row.recipe_id}|${row.recipe_rev}`) || row.recipe_rev;
      if (rev && versions.get(row.recipe_id)?.has(rev)) row.recipe_rev = rev; else delete row.recipe_rev;
    },
    made: row => {
      shown(row, 'photo_url');
      const photos = parsed(row.photos);
      if (Array.isArray(photos)) row.photos = JSON.stringify(photos.filter(p => typeof p === 'string').map(picture).filter(Boolean));
      else delete row.photos;
      if (row.recipe_id != null) recount.add(row.recipe_id);
    },
  });
  each('shopping_list', {
    link: row => {
      point(row, 'pantry_id', 'pantry_items');
      point(row, 'recipe_id', 'recipes');
      if (row.sources) row.sources = mapSourceIds(row.sources, v => here('recipes', v), v => here('cook_diary', v)).json;
    },
  });
  each('recipe_comments', {
    link: row => {
      row.recipe_id = here('recipes', row.recipe_id);
      return row.recipe_id != null;
    },
    made: row => point(row, 'parent_id', 'recipe_comments'),
  });
  each('ai_chat_history');

  return { inserts, revive, recount: [...recount], added, already, skipped };
}

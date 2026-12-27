/**
 * Export JSON and Import JSON (Settings > Backup), on a real server and on
 * the phone's own database: the file holds everything of the account's and
 * none of its secrets, and an import adds it, linked up as it was, without
 * doubling, changing or removing anything.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { exportTables, planImport, IMPORT_COLUMNS, IMPORT_TABLES } from '../src/lib/data-import.js';
import { SYNC_FIELDS } from '../server/lib/sync-fields.js';
import { ENCRYPTED_SETTINGS, WRITE_ONLY_SETTINGS } from '../server/lib/secret-setting-keys.js';
import { parseRevision, revisionOf } from '../src/lib/recipe-content.js';
import { server, skip } from './backup-server.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the server and the app use the same data-import.js', () => {
  assert.equal(read('server/lib/data-import.js'), read('src/lib/data-import.js'));
});

test('every field that syncs is imported too', () => {
  for (const [t, fields] of Object.entries(SYNC_FIELDS)) {
    for (const f of fields) {
      if (f === 'deleted_at' || (t === 'recipe_revisions' && f === 'rev')) continue; // only live rows; worked out from the content
      assert.ok(IMPORT_COLUMNS[t]?.[f], `${t}.${f} isn't in lib/data-import.js`);
    }
  }
});

test('no secret the server knows goes into the file', () => {
  const list = read('src/lib/portable-json.js').match(/NOT_EXPORTED = new Set\(\[([^\]]+)\]/)[1];
  for (const k of [...ENCRYPTED_SETTINGS, ...WRITE_ONLY_SETTINGS]) assert.ok(list.includes(`'${k}'`), k);
});

test("a file that isn't a CookTrace export is told apart", () => {
  for (const v of [null, 5, 'x', [], {}, { hello: 1 }, { recipes: 'no' }]) assert.equal(exportTables(v), null, JSON.stringify(v));
  // The web app's exports before this one: settings, and empty lists.
  assert.deepEqual(exportTables({ recipes: [], pantry: [], cookDiary: [], shoppingList: [], settings: { language: 'en' } }), { recipes: [] });
});

test('two alike in the file and one here adds the other', () => {
  const file = { shopping_list: [{ id: 1, name: 'Milk' }, { id: 2, name: 'milk ' }] };
  const plan = planImport(file, { existing: { shopping_list: [{ id: 9, name: 'Milk', deleted_at: null }] }, nextId: { shopping_list: 10 } });
  assert.deepEqual([plan.added.shopping_list, plan.already.shopping_list, plan.inserts.length], [1, 1, 1]);
});

test('damaged rows are left out, and the rest still comes in', () => {
  const plan = planImport({
    recipes: [{ id: 1, name: '' }, { id: 2, name: 'Soup', steps: '{}', ingredients: 'not json', servings: 'four', rating: 99 }, { id: 3, name: { a: 1 } }],
    cook_diary: [{ id: 1, date: 'yesterday' }, { id: 2, date: '2026-01-02', recipe_id: 77 }],
    recipe_comments: [{ id: 1, recipe_id: 77, body: 'whose?' }],
    ai_chat_history: [{ id: 1, role: 'system', content: 'x' }],
  });
  const soup = plan.inserts.find(i => i.table === 'recipes').row;
  assert.equal(soup.rating, 5);
  assert.ok(!('steps' in soup) && !('servings' in soup) && !('ingredients' in soup));
  assert.equal(plan.inserts.find(i => i.table === 'cook_diary').row.recipe_id, undefined);
  assert.deepEqual(plan.skipped, { recipes: 2, cook_diary: 1, recipe_comments: 1, ai_chat_history: 1 });
});

const BREAD = qty => ({ ingredients: JSON.stringify([{ name: '', items: [{ qty, unit: 'cup', name: 'flour' }] }]), steps: '["Bake"]' });
const revOf = r => revisionOf(r).rev;

test('a cook keeps the version it was made from, when the recipe here is at another', () => {
  const at = '2026-01-01 10:00:00', v1 = { name: 'Bread', created_at: at, ...BREAD('1') }, v2 = { name: 'Bread', created_at: at, ...BREAD('2') };
  const existing = { recipes: [{ id: 5, ...v1 }], recipe_revisions: [{ id: 8, recipe_id: 5, rev: revOf(v1), deleted_at: null }] };
  const file = { recipes: [{ id: 1, ...v2 }], recipe_revisions: [{ id: 1, recipe_id: 1, rev: 'theirs', data: JSON.stringify(revisionOf(v2).data) }], cook_diary: [{ id: 1, recipe_id: 1, date: '2026-01-02', kind: 'cooked', recipe_rev: 'theirs' }] };
  const row = (plan, t) => plan.inserts.find(i => i.table === t)?.row;
  let plan = planImport(file, { existing });
  assert.equal(row(plan, 'recipes'), undefined);
  assert.equal(row(plan, 'recipe_revisions').rev, revOf(v2));
  assert.equal(row(plan, 'cook_diary').recipe_rev, revOf(v2));
  // One deleted here comes back rather than being made twice.
  existing.recipe_revisions.push({ id: 9, recipe_id: 5, rev: revOf(v2), deleted_at: at });
  plan = planImport(file, { existing });
  assert.deepEqual(plan.revive, [{ table: 'recipe_revisions', id: 9 }]);
  assert.equal(row(plan, 'recipe_revisions'), undefined);
});

test('a cook is not taken for a plan here, and a plan cooked since is not planned again', () => {
  const day = (id, kind) => ({ id, date: '2026-03-01', meal_type: 'dinner', kind });
  const kinds = (file, here) => planImport({ cook_diary: file }, { existing: { cook_diary: here } }).inserts.map(i => i.row.kind);
  assert.deepEqual(kinds([day(1, 'cooked')], [day(7, 'planned')]), ['cooked']);
  assert.deepEqual(kinds([day(1, 'planned')], [day(7, 'cooked')]), []);
  assert.deepEqual(kinds([day(1, 'planned'), day(2, 'cooked')], [day(7, 'cooked')]), ['planned']);
});

test('two recipes of one name made in the same second are told apart', () => {
  const made = { name: 'Pie', created_at: '2026-01-01 10:00:00' };
  const plan = planImport({ recipes: [{ id: 1, ...made, ...BREAD('1') }, { id: 2, ...made, ...BREAD('2') }] }, { existing: { recipes: [{ id: 5, ...made, ...BREAD('2') }] } });
  assert.deepEqual(plan.inserts.filter(i => i.table === 'recipes').map(i => revOf(i.row)), [revOf(BREAD('1'))]);
});

test("a generic takes its nutrition only from a variant of its own", () => {
  const file = { pantry_items: [{ id: 1, name: 'Milk', nutrition_source_variant_id: 2 }, { id: 2, name: 'Milk', brand: 'Oat', generic_parent_id: 1 }] };
  assert.equal(planImport(file, { existing: { pantry_items: [{ id: 9, name: 'Milk', brand: 'Oat', generic_parent_id: null }] }, nextId: { pantry_items: 10 } }).inserts[0].row.nutrition_source_variant_id, undefined);
  assert.equal(planImport(file).inserts[0].row.nutrition_source_variant_id, 2);
});

test('thousands of identical rows are matched quickly', () => {
  const rows = Array.from({ length: 40000 }, (_, i) => ({ id: i + 1, name: 'Milk' }));
  const from = Date.now();
  assert.equal(planImport({ shopping_list: rows }, { existing: { shopping_list: rows } }).already.shopping_list, 40000);
  assert.ok(Date.now() - from < 5000, `took ${Date.now() - from} ms`);
});

test("a file's pictures only ever go into uploads, and an address in it never gets a token kept here", () => {
  const backup = read('src/lib/local-backup.js');
  const rule = new RegExp(backup.match(/!\/(\^uploads.+?)\/\.test\(path\)/)[1]);
  for (const p of ['uploads/a.jpg', 'uploads/img_1_x.png']) assert.ok(rule.test(p), p);
  for (const p of ['../databases/x', 'uploads/../../x', '/uploads/a', 'uploads/a/b', 'uploads\\..\\x']) assert.ok(!rule.test(p), p);
  const json = read('src/lib/portable-json.js');
  for (const k of ['gotifyUrl', 'ntfyUrl', 'ntInstanceUrl', 'aiBaseUrl']) assert.ok(json.includes(`['${k}'`), k);
});

// One of everything, linked to each other, as the user `u`.
function fill(d, u) {
  const ins = (t, row) => { const c = Object.keys(row); return Number(d.prepare(`INSERT INTO ${t} (${c.join(', ')}) VALUES (${c.map(() => '?').join(', ')})`).run(...c.map(k => row[k])).lastInsertRowid); };
  const at = '2026-02-03 04:05:06';
  const rc = ins('recipe_categories', { user_id: u, name: 'Mains', slug: 'mains', color: '#ff0000' });
  const pc = ins('pantry_categories', { user_id: u, name: 'Home Baking', slug: 'home-baking', default_aisle: 'Aisle 4' });
  ins('custom_units', { user_id: u, abbr: 'glug', full_name: 'Glug' });
  ins('disabled_units', { user_id: u, abbr: 'gill' });
  const generic = ins('pantry_items', { user_id: u, name: 'Flour', category_id: pc, nutrition: '{"calories":364}', allergens: '["gluten"]', created_at: at });
  const variant = ins('pantry_items', { user_id: u, name: 'Flour', brand: 'Millstone', barcode: '4006381333931', generic_parent_id: generic, img_url: '/uploads/here.png', created_at: at });
  d.prepare('UPDATE pantry_items SET nutrition_source_variant_id = ? WHERE id = ?').run(variant, generic);
  const recipe = ins('recipes', {
    user_id: u, name: 'Pancakes', category_id: rc, img_url: '/uploads/gone.png', servings: 4, rating: 5, favorite: 1, cook_count: 1, last_cooked_at: '2026-02-04', share_token: 'secret-link', created_at: at, updated_at: at,
    ingredients: JSON.stringify([{ name: '', items: [{ id: 'a', qty: '2', unit: 'cup', name: 'flour', pantry_item_id: generic }] }]),
    steps: JSON.stringify([{ title: '', text: 'Mix', refIds: ['a'], imgUrl: '/uploads/here.png' }]), tags: '["quick"]',
  });
  const old = { ingredients: [{ name: '', items: [{ qty: '3', unit: 'cup', name: 'flour', note: '' }] }], steps: [{ title: '', text: 'Mix' }], servings: 4 };
  ins('recipe_revisions', { user_id: u, recipe_id: recipe, rev: revisionOf(old).rev, data: JSON.stringify(revisionOf(old).data), label: 'More flour', created_at: at });
  const book = ins('cookbooks', { user_id: u, name: 'Weekend', slug: 'weekend' });
  ins('cookbooks', { user_id: u, name: 'Smart Mains', slug: 'smart-mains', is_smart: 1, smart_filter_json: JSON.stringify({ category_id: rc, min_rating: 4 }) });
  ins('recipe_cookbook_links', { cookbook_id: book, recipe_id: recipe, sort_order: 3 });
  const cook = ins('cook_diary', { user_id: u, recipe_id: recipe, date: '2026-02-04', kind: 'cooked', rating: 4, notes: 'good', photos: '["/uploads/here.png","/uploads/gone.png"]', meal_type: 'breakfast' });
  const plan = ins('cook_diary', { user_id: u, recipe_id: recipe, date: '2026-02-09', kind: 'planned', any_day: 1 });
  ins('shopping_list', { user_id: u, name: 'Flour', quantity: 2, unit: 'cup', pantry_id: generic, recipe_id: recipe, notes: 'the big bag', sources: JSON.stringify([{ recipe_id: recipe, diary_id: plan, quantity: 2, unit: 'cup' }]) });
  const note = ins('recipe_comments', { user_id: u, recipe_id: recipe, body: 'Tasty' });
  ins('recipe_comments', { user_id: u, recipe_id: recipe, parent_id: note, body: 'Agreed' });
  ins('ai_chat_history', { user_id: u, role: 'user', content: 'Hello', created_at: at });
  ins('recipes', { user_id: u, name: 'Thrown Out', deleted_at: at });
  return { cook };
}

// An account's rows with ids said as names, so two accounts compare.
const NAMED = {
  category_id: t => (t === 'recipes' ? ['recipe_categories', 'slug'] : ['pantry_categories', 'slug']),
  generic_parent_id: () => ['pantry_items', 'brand'], nutrition_source_variant_id: () => ['pantry_items', 'brand'], pantry_id: () => ['pantry_items', 'name'],
  recipe_id: () => ['recipes', 'name'], cookbook_id: () => ['cookbooks', 'slug'], parent_id: () => ['recipe_comments', 'body'],
};
const IGNORE = ['id', 'user_id', 'synced_at', 'field_stamps', 'client_key', 'server_id', 'sync_status', 'updated_at', 'added_at', 'created_by', 'created_by_username', 'last_edited_by', 'share_token', 'server_base', 'server_synced_at', 'edit_clock', 'nt_meal_id'];
function account(all, u) {
  const out = {};
  for (const t of IMPORT_TABLES) {
    const name = (table, id, col) => { const r = all[table].find(x => x.id === id); return r ? `${table}:${r[col] ?? ''}` : id == null ? null : `lost ${table} ${id}`; };
    let mine = t === 'recipe_cookbook_links' ? all[t].filter(l => all.cookbooks.some(c => c.id === l.cookbook_id && c.user_id === u)) : all[t].filter(r => r.user_id === u && r.deleted_at == null);
    // A version is known by what it holds; a deleted recipe's go with it.
    if (t === 'recipe_revisions') mine = mine.filter(v => all.recipes.some(r => r.id === v.recipe_id && r.deleted_at == null)).map(v => { const { rev, data } = revisionOf(parseRevision(v.data)); return { ...v, rev, data: JSON.stringify(data) }; });
    out[t] = mine.map(r => {
      const x = Object.fromEntries(Object.entries(r).filter(([k]) => !IGNORE.includes(k)));
      for (const [c, of] of Object.entries(NAMED)) if (c in x) x[c] = name(of(t)[0], x[c], of(t)[1]);
      if (x.ingredients) x.ingredients = JSON.parse(x.ingredients).map(g => ({ ...g, items: g.items.map(i => ({ ...i, ...(i.pantry_item_id ? { pantry_item_id: name('pantry_items', i.pantry_item_id, 'name') } : {}) })) }));
      if (x.sources) x.sources = JSON.parse(x.sources).map(s => ({ ...s, recipe_id: name('recipes', s.recipe_id, 'name'), diary_id: name('cook_diary', s.diary_id, 'date') }));
      if (x.smart_filter_json) { const f = JSON.parse(x.smart_filter_json); x.smart_filter_json = { ...f, category_id: name('recipe_categories', f.category_id, 'slug') }; }
      return x;
    }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return out;
}
const everything = S => S.sql(d => Object.fromEntries(IMPORT_TABLES.map(t => [t, d.prepare(`SELECT * FROM ${t}`).all()])));
const noPicture = v => JSON.parse(JSON.stringify(v).replaceAll(',\\"/uploads/gone.png\\"', '').replaceAll('"/uploads/gone.png"', 'null'));

let S, file, tmp;
test.before(async () => {
  if (skip) return;
  tmp = mkdtempSync(join(tmpdir(), 'ct-import-'));
  S = server();
  await S.setup();
  mkdirSync(join(S.dir, 'uploads'), { recursive: true });
  writeFileSync(join(S.dir, 'uploads', 'here.png'), 'picture');
  S.sql(d => fill(d, S.ids.cook));
  await S.ok('cook', 'PUT', '/api/settings', { key: 'aiApiKey', value: 'sk-very-secret' });
  await S.ok('cook', 'PUT', '/api/settings', { key: 'timeFormat', value: '24h' });
  await S.stop(); await S.boot(); // its recipes get their versions, as at any start
  S.sql(d => d.prepare(`UPDATE cook_diary SET recipe_rev = (SELECT rev FROM recipes WHERE id = recipe_id) WHERE kind = 'cooked'`).run());
  // Ids in the file must not happen to fit the account it goes into.
  S.sql(d => { for (const t of ['recipes', 'pantry_items', 'recipe_categories', 'cook_diary', 'cookbooks']) d.prepare('UPDATE sqlite_sequence SET seq = seq + 40 WHERE name = ?').run(t); });
  file = await S.ok('cook', 'GET', '/api/data/export');
  // What the file calls a version counts for nothing.
  file.recipe_revisions.find(v => v.label === 'More flour').rev = 'as-named-there';
});
test.after(async () => { await S?.close(); if (tmp) rmSync(tmp, { recursive: true, force: true }); });

test('the file holds all of the account, none of its secrets and nothing deleted', { skip }, () => {
  for (const t of IMPORT_TABLES) assert.ok(file[t]?.length, `${t} is in the file`);
  assert.ok(!JSON.stringify(file).includes('sk-very-secret'));
  assert.ok(!JSON.stringify(file).includes('secret-link'), 'no public link');
  assert.ok(!file.user_settings.some(r => r.key === 'aiApiKey'));
  assert.ok(file.user_settings.some(r => r.key === 'timeFormat'));
  assert.ok(!file.recipes.some(r => r.name === 'Thrown Out'));
});

test('importing into the account it came from adds nothing and changes nothing', { skip }, async () => {
  const before = everything(S);
  const r = await S.ok('cook', 'POST', '/api/data/import', file);
  assert.deepEqual(r.added, {});
  assert.deepEqual(everything(S), before);
});

test('importing into another account brings everything, linked as it was, once', { skip }, async () => {
  const cookBefore = account(everything(S), S.ids.cook);
  const first = await S.ok('admin', 'POST', '/api/data/import', file);
  assert.deepEqual(first.skipped, {});
  const all = everything(S);
  const want = noPicture(cookBefore), got = JSON.parse(JSON.stringify(account(all, 1)));
  // The first account starts with a few categories of its own.
  for (const t of ['recipe_categories', 'pantry_categories']) got[t] = got[t].filter(r => want[t].some(w => w.slug === r.slug));
  for (const t of IMPORT_TABLES) assert.deepEqual(got[t], want[t], t);
  assert.ok(!all.recipes.some(r => r.user_id === 1 && r.share_token), "a public link isn't copied");
  assert.deepEqual(account(all, S.ids.cook), cookBefore, "the other account's rows are untouched");
  assert.equal(S.sql(d => d.pragma('foreign_key_check').length), 0);

  const again = await S.ok('admin', 'POST', '/api/data/import', file);
  assert.deepEqual(again.added, {});
  assert.deepEqual(everything(S), all);
  // It goes out to phones like anything else.
  const pull = await S.ok('admin', 'GET', '/api/sync/pull?schema=2&synced_at=1');
  assert.ok(pull.tables.recipes.some(r => r.name === 'Pancakes'));
});

test('what was deleted since comes back; what was edited since stays edited', { skip }, async () => {
  const [recipe] = S.sql(d => d.prepare(`SELECT id FROM recipes WHERE user_id = 1 AND deleted_at IS NULL`).all());
  S.sql(d => {
    d.prepare(`UPDATE recipes SET notes = 'mine now', steps = '[{"title":"","text":"Whisk"}]' WHERE id = ?`).run(recipe.id);
    d.prepare(`UPDATE cookbooks SET deleted_at = datetime('now') WHERE user_id = 1 AND slug = 'weekend'`).run();
    d.prepare(`UPDATE shopping_list SET deleted_at = datetime('now') WHERE user_id = 1`).run();
  });
  const r = await S.ok('admin', 'POST', '/api/data/import', file);
  assert.deepEqual(r.added, { cookbooks: 1, shopping_list: 1 });
  S.sql(d => {
    assert.equal(d.prepare('SELECT notes FROM recipes WHERE id = ?').get(recipe.id).notes, 'mine now');
    assert.equal(d.prepare(`SELECT COUNT(*) AS n FROM cookbooks WHERE user_id = 1 AND slug = 'weekend' AND deleted_at IS NULL`).get().n, 1);
  });
});

test("a file that isn't an export, or a request that isn't signed in, does nothing", { skip }, async () => {
  assert.equal((await S.call('cook', 'POST', '/api/data/import', { hello: 1 })).status, 400);
  assert.ok((await S.call(null, 'POST', '/api/data/import', file)).status >= 401);
});

function onPhone(code, server = '') {
  writeFileSync(join(tmp, 'server.json'), JSON.stringify(file));
  const r = spawnSync(process.execPath, ['--import', './scripts/android-sync/register.mjs', '--input-type=module', '-e', `
    globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.dispatchEvent ??= () => true;
    const store = new Map();
    Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } }, configurable: true });
    const { readFileSync } = await import('node:fs');
    const file = JSON.parse(readFileSync(${JSON.stringify(join(tmp, 'server.json'))}, 'utf8'));
    const dbn = await import('./src/lib/db-native.js');
    await dbn.dbInit();
    const db = await dbn.getDb();
    const { importIntoLocal, exportLocalSnapshot } = await import('./src/lib/local-backup.js');
    const { CtApiNative: api } = await import('./src/lib/api-native.js');
    const rows = async () => { const out = {}; for (const t of ${JSON.stringify(IMPORT_TABLES)}) out[t] = (await db.query('SELECT * FROM ' + t, [])).values; return out; };
    ${code}
  `], { cwd: new URL('../', import.meta.url), encoding: 'utf8', env: { ...process.env, CT_SERVER: server }, maxBuffer: 1 << 26 });
  const line = (r.stdout || '').split('\n').find(l => l.startsWith('RESULT '));
  if (!line) throw new Error(`phone run failed:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(line.slice(7));
}

test("a phone in Local mode takes a server's file, keeps what it had, and doubles nothing", { skip }, () => {
  const r = onPhone(`
    await api.createRecipe({ name: 'On This Phone', ingredients: [], steps: [] });
    await api.createPantryItem({ name: 'Rice' });
    const first = await importIntoLocal(file);
    const after = await rows();
    const again = await importIntoLocal(file);
    const snapshot = await exportLocalSnapshot();
    const own = await importIntoLocal(snapshot);
    console.log('RESULT ' + JSON.stringify({ first, again, own, after, last: await rows(), not: await importIntoLocal({ hello: 1 }), snapshot }));
  `);
  assert.ok(r.after.recipes.some(x => x.name === 'On This Phone'));
  assert.ok(r.after.recipes.every(x => x.sync_status === 'pending'));
  assert.deepEqual([r.again.added, r.own.added, r.not], [{}, {}, null]);
  assert.deepEqual(r.last, r.after);
  const phone = account(r.after, 1);
  const want = noPicture(account(everything(S), S.ids.cook));
  const only = (rows, t) => rows.filter(x => !['On This Phone', 'Rice'].includes(x.name) && x.recipe_id !== 'recipes:On This Phone')
    .map(x => Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== 'rev' && !/img|photo|steps|data/.test(k) && v != null && !(t === 'pantry_items' && k === 'in_stock'))));
  for (const t of IMPORT_TABLES) assert.deepEqual(only(phone[t], t).map(x => JSON.stringify(x, Object.keys(x).sort())).sort(), only(want[t], t).map(x => JSON.stringify(x, Object.keys(x).sort())).sort(), t);
  file.fromPhone = r.snapshot;
});

test("a phone's file from before this version brings its settings as they were", { skip }, () => {
  const r = onPhone(`
    const { applyImport } = await import('./src/lib/portable-json.js');
    const { DB } = await import('./src/lib/db.js');
    DB.setSetting('ntfyToken', 'real');
    await applyImport({ format: 'cooktrace-local-snapshot', version: 1, tables: {}, settings: { language: '"de"', aiEnabled: 'false', aiAssistantName: 'plain', ntfyToken: '"\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"' } });
    console.log('RESULT ' + JSON.stringify(['language', 'aiEnabled', 'aiAssistantName', 'ntfyToken'].map(k => DB.getSetting(k, null))));
    process.exit(0);
  `);
  assert.deepEqual(r, ['de', false, 'plain', 'real']);
});

test("a server takes a phone's file", { skip }, async () => {
  const cass = (await S.ok('admin', 'POST', '/api/auth/register', { username: 'third', password: 'Str0ng-Pass-77!y', full_name: 'Third Cook', role: 'user' })).user;
  S.tok.third = S.sign(cass.id, 'third', cass.role);
  const snapshot = file.fromPhone;
  const r = await S.ok('third', 'POST', '/api/data/import', snapshot);
  assert.equal(r.added.recipes, 2);
  assert.equal(r.added.cook_diary, 2);
  assert.ok(!JSON.stringify(everything(S).recipes.filter(x => x.user_id === cass.id)).includes('_capacitor_file_'));
  assert.deepEqual((await S.ok('third', 'POST', '/api/data/import', snapshot)).added, {});
});

test("a picture that isn't there is not found, one that is still shows", { skip }, async () => {
  assert.equal((await fetch(S.base + '/uploads/none.jpg')).status, 404);
  assert.equal((await fetch(S.base + '/uploads/here.png')).status, 200);
});

test("a connected phone's export holds what it hasn't sent yet, and works without the server", { skip }, () => {
  const r = onPhone(`
    const { buildExport } = await import('./src/lib/portable-json.js');
    await db.run("INSERT INTO recipes (name, sync_status) VALUES ('Not Sent', 'pending')");
    let asked = 0, status = null;
    globalThis.fetch = async (url) => {
      if (!String(url).endsWith('/api/data/export')) throw new TypeError('no network');
      asked++;
      if (!status) throw new TypeError('no network');
      return new Response(JSON.stringify({ format: 'cooktrace-export', version: 1, recipes: [{ id: 1, name: 'From The Server' }] }), { status, headers: { 'Content-Type': 'application/json' } });
    };
    const names = async () => { const f = await buildExport(); return [f.format, (f.tables || f).recipes.map(x => x.name)]; };
    const ahead = await names(), askedAhead = asked;
    await db.run("UPDATE recipes SET sync_status = 'synced'");
    const away = await names();
    status = 200; const there = await names();
    status = 500; const failed = await names().catch(e => e.status);
    console.log('RESULT ' + JSON.stringify({ ahead, askedAhead, away, there, failed }));
    process.exit(0); // the sync's timers would keep it running
  `, 'http://127.0.0.1:9');
  assert.deepEqual(r, {
    ahead: ['cooktrace-local-snapshot', ['Not Sent']], askedAhead: 0, away: ['cooktrace-local-snapshot', ['Not Sent']],
    there: ['cooktrace-export', ['From The Server']], failed: 500,
  });
});

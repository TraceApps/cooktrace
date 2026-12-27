/**
 * The Android app's own backup, without a server: everything it keeps comes
 * back, through the app's real code (local-backup.js, db-native.js) on the
 * SQLite shim from scripts/android-sync.
 *
 * - A round trip brings back every row, setting and picture; twice adds nothing.
 * - An older backup restores; one that can't be read changes nothing.
 * - No key or password is in the file.
 * - Clear All Data and Clear All Settings clear this phone, with no server to ask.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';

let sqliteOk = true;
try { new (createRequire(new URL('../server/package.json', import.meta.url))('better-sqlite3'))(':memory:').close(); } catch { sqliteOk = false; }
const skip = !sqliteOk && 'server packages missing';

const page = readFileSync(new URL('../src/components/settings/SettingsBackup.svelte', import.meta.url), 'utf8');

const HEAD = `
  const store = new Map();
  globalThis.window = globalThis;
  globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.dispatchEvent = () => true;
  globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
  globalThis.location = { origin: 'http://localhost', href: 'http://localhost/' };
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } }, configurable: true });
  const { Filesystem } = await import('@capacitor/filesystem');
  const files = new Map();
  Filesystem.readdir = async ({ path }) => ({ files: [...files.keys()].filter(f => f.startsWith(path + '/')).map(f => ({ name: f.slice(path.length + 1), type: 'file' })) });
  Filesystem.readFile = async ({ path }) => { if (globalThis.unreadable === path) throw new Error('io'); return { data: files.get(path) }; };
  Filesystem.writeFile = async ({ path, data }) => { if (globalThis.full) throw new Error('No space left'); files.set(path, data); return { uri: 'file:///' + path }; };
  Filesystem.deleteFile = async ({ path }) => { files.delete(path); };
  const dbn = await import('./src/lib/db-native.js');
  const backup = await import('./src/lib/local-backup.js');
  const { DB } = await import('./src/lib/db.js');
  await dbn.dbInit();
  const db = await dbn.getDb();
  const q = async (sql, p = []) => (await db.query(sql, p)).values;
  const TABLES = ['recipes', 'pantry_items', 'cook_diary', 'shopping_list', 'recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units', 'cookbooks', 'recipe_cookbook_links', 'recipe_comments', 'user_settings', 'ai_chat_history', 'recipe_revisions'];
  const wipe = async () => { for (const t of TABLES) await db.run('DELETE FROM ' + t); };
  const all = async () => { const o = {}; for (const t of TABLES) o[t] = (await q('SELECT * FROM ' + t)).map(r => { if (t === 'user_settings') delete r.id; return r; }).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)); return o; };
  const out = {};
`;
function phone(body) {
  const text = execFileSync(process.execPath, ['--import', './scripts/android-sync/register.mjs', '--input-type=module', '-e', `${HEAD}\n${body}\nconsole.log(JSON.stringify(out)); process.exit(0);`],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8', env: { ...process.env, CT_SERVER: '', CT_TOKEN: '' } });
  return JSON.parse(text.trim().split('\n').pop());
}

// Two rows in every table, every column filled.
const FILL = `
  for (const t of TABLES) {
    const cols = await q('PRAGMA table_info(' + t + ')');
    for (const n of [1, 2]) await db.run('INSERT INTO ' + t + ' (' + cols.map(c => c.name) + ') VALUES (' + cols.map(() => '?') + ')',
      cols.map(c => (c.name === 'deleted_at' ? null : c.name === 'sync_status' && t === 'recipe_cookbook_links' ? 'pending' : c.name === 'sync_status' ? 'synced' : /INT|REAL/i.test(c.type) ? n : c.name + n)));
  }
  await db.run("DELETE FROM user_settings");
`;

test('a backup brings back everything the phone had, or changes nothing', { skip }, () => {
  const out = phone(`${FILL}
    const put = (k, v) => dbn.dbUpsertSetting(k, v);
    await put('energyUnit', 'kJ'); await put('aiApiKey', 'SECRET-1');
    DB.setSetting('energyUnit', 'kJ'); DB.setSetting('recipesSort', 'name'); DB.setSetting('allergens', ['milk']);
    DB.setSetting('aiApiKey', 'SECRET-1'); DB.setSetting('ntfyToken', 'SECRET-2'); DB.setSetting('localBackupSchedule', 'daily');
    localStorage.setItem('wl_u3@other.example_offPassword', '"SECRET-3"');
    files.set('uploads/a.jpg', 'QUJD');
    const had = JSON.stringify(await all());
    const { blob, missing } = await backup.exportLocalZip();
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const json = await zip.file('database.json').async('string');
    out.secrets = /SECRET|localBackup|aiApiKey|wl_u3|offPassword/.test(json);
    out.counts = Object.values(JSON.parse(had)).map(r => r.length);
    out.missing = missing;

    // Changed since.
    await db.run('DELETE FROM recipes'); await db.run("INSERT INTO recipes (name) VALUES ('New')");
    await db.run("DELETE FROM recipe_comments"); await db.run('DELETE FROM disabled_units');
    DB.setSetting('energyUnit', 'kcal'); DB.setSetting('diaryView', 'week'); DB.setSetting('localBackupSchedule', 'weekly'); DB.setSetting('allergens', []);
    files.clear();
    const bytes = await blob.arrayBuffer();
    await backup.importLocalZip(bytes);
    out.back = JSON.stringify(await all()) === had;
    out.file = files.get('uploads/a.jpg');
    out.settings = ['energyUnit', 'recipesSort', 'allergens', 'diaryView', 'aiApiKey', 'localBackupSchedule'].map(k => DB.getSetting(k, null));
    out.other = localStorage.getItem('wl_u3@other.example_offPassword');
    await backup.importLocalZip(bytes);
    // A new phone, a key saved there first, and what's kept as plain text.
    const before = await all();
    await wipe();
    const taken = JSON.parse(json).tables.user_settings.find(r => r.key === 'energyUnit').id;
    await db.run("INSERT INTO user_settings (id, user_id, key, value) VALUES (?, 1, 'aiApiKey', ?)", [taken, JSON.stringify('NEW')]);
    localStorage.setItem('wl_scanEngine', 'mlkit'); localStorage.setItem('wl_updates_channel', 'dev');
    await backup.importLocalZip(bytes);
    out.fresh = [(await q("SELECT value FROM user_settings WHERE key = 'aiApiKey'"))[0].value, (await q("SELECT value FROM user_settings WHERE key = 'energyUnit'"))[0].value, (await q('SELECT COUNT(*) AS n FROM recipes'))[0].n];
    const plain = await backup.exportLocalSnapshot();
    await backup.importLocalSnapshot(plain);
    out.plain = [localStorage.getItem('wl_scanEngine'), localStorage.getItem('wl_updates_channel')];
    await wipe();
    for (const r of before.user_settings) await db.run('INSERT INTO user_settings (' + Object.keys(r) + ') VALUES (' + Object.keys(r).map(() => '?') + ')', Object.values(r));
    await backup.importLocalZip(bytes);
    out.twice = JSON.stringify(await all()) === had;

    // Not a backup, one with a row that can't be stored, a full phone.
    const refused = async (fn) => { try { await fn(); return 'restored'; } catch (e) { return e.code === 'NOT_A_BACKUP' ? e.code : 'error'; } };
    const other = new JSZip(); other.file('database.json', '{"users":[],"foods":[]}');
    const bad = JSON.parse(json); bad.tables.cook_diary[1].date = null;
    out.refused = [
      await refused(() => backup.importLocalZip(new TextEncoder().encode('not a zip'))),
      await refused(async () => backup.importLocalZip(await other.generateAsync({ type: 'uint8array' }))),
      await refused(() => backup.importLocalSnapshot({ format: 'cooktrace-local-snapshot', tables: {} })),
      await refused(() => backup.importLocalSnapshot(bad)),
    ];
    globalThis.full = true; out.refused.push(await refused(() => backup.importLocalZip(bytes))); globalThis.full = false;
    out.kept = JSON.stringify(await all()) === had;

    // From before the recipe history, with a key in it, and a column this
    // version doesn't have; its settings are only in the table, as text.
    const old = JSON.parse(json); old.version = 1; old.settings = { energyUnit: '"kcal"' };
    delete old.tables.recipe_revisions; delete old.tables.recipe_comments;
    old.tables.recipes[0].from_the_future = 1;
    old.tables.user_settings = [{ id: 9, user_id: 1, key: 'energyUnit', value: '"kcal"' }, { id: 10, user_id: 1, key: 'offPassword', value: '"SECRET-OLD"' }];
    await backup.importLocalSnapshot(old);
    const now = await all();
    out.old = [now.recipes.length, now.recipe_revisions.length, now.recipe_comments.length, DB.getSetting('energyUnit'), DB.getSetting('offPassword', null), now.user_settings.map(r => r.key).sort()];

    globalThis.unreadable = 'uploads/a.jpg';
    out.unreadable = (await backup.exportLocalZip()).missing;
    // A table that can't be read is an error, not a backup without it.
    await db.run('ALTER TABLE recipe_comments RENAME TO gone');
    out.table = await refused(() => backup.exportLocalZip());
  `);
  assert.equal(out.secrets, false, "no key, password, schedule or other account's setting in the file");
  assert.ok(out.counts.every((n) => n >= 2), 'every table had rows');
  assert.equal(out.back, true, 'every row came back as it was');
  assert.equal(out.file, 'QUJD', 'and the picture');
  assert.deepEqual(out.settings, ['kJ', 'name', ['milk'], null, 'SECRET-1', 'weekly'], 'settings as they were; the keys and schedule on this phone stay');
  assert.equal(out.other, '"SECRET-3"', "another account's settings stay");
  assert.equal(out.twice, true, 'a second restore adds nothing');
  assert.deepEqual(out.fresh, ['"NEW"', '"kJ"', 2], 'a new phone with a key saved takes the backup');
  assert.deepEqual(out.plain, ['mlkit', 'dev'], 'what is kept as plain text stays so');
  assert.deepEqual(out.refused, ['NOT_A_BACKUP', 'NOT_A_BACKUP', 'NOT_A_BACKUP', 'error', 'error']);
  assert.equal(out.kept, true, 'a restore that fails changes nothing');
  assert.deepEqual(out.old, [2, 0, 0, 'kcal', null, ['aiApiKey', 'energyUnit']], 'an older backup restores, without its passwords');
  assert.deepEqual([out.missing, out.unreadable], [0, 1], 'a picture that could not be read is counted');
  assert.equal(out.table, 'error');
});

test('a phone without a server can make a backup and restore one, and is asked first', () => {
  assert.match(page, /await exportLocalZip\(\)/);
  const restore = page.slice(page.indexOf('async function onImportZipFile'), page.indexOf('async function onImportJsonFile'));
  assert.ok(restore.indexOf('confirmDialog(') > -1 && restore.indexOf('confirmDialog(') < restore.indexOf('importLocalZip(file)'), 'asks before it replaces everything');
});

test('Clear All Data and Clear All Settings clear the phone', { skip }, () => {
  const out = phone(`${FILL}
    await dbn.dbUpsertSetting('energyUnit', 'kJ');
    DB.setSetting('energyUnit', 'kJ'); localStorage.setItem('wl_u3_energyUnit', '"kcal"');
    files.set('uploads/cake.jpg', 'QUJD'); files.set('uploads/me.jpg', 'QUJD'); DB.setSetting('localUserAvatar', 'https://app.example/files/uploads/me.jpg');
    await dbn.dbClearContent(); await backup.clearPictures();
    out.files = [...files.keys()];
    out.left = Object.fromEntries(Object.entries(await all()).map(([t, r]) => [t, r.length]));
    await dbn.dbClearSettings(); DB.clearSettings();
    out.settings = [(await all()).user_settings.length, DB.getSetting('energyUnit', null), localStorage.getItem('wl_u3_energyUnit')];
  `);
  const kept = { recipe_categories: 2, pantry_categories: 2, custom_units: 2, disabled_units: 2, user_settings: 1 };
  for (const [t, n] of Object.entries(out.left)) assert.equal(n, kept[t] || 0, t);
  assert.deepEqual(out.files, ['uploads/me.jpg'], 'the pictures go, the profile picture stays');
  assert.deepEqual(out.settings, [0, null, '"kcal"'], "this account's settings only");
  // The page asks the server only when there is one.
  const clear = page.slice(page.indexOf('async function clearAllData'), page.indexOf('async function _confirmClearAllData'));
  assert.match(clear, /if \(!phoneOnly\) \{[\s\S]*?_delete\('\/api\/data'\)[\s\S]*?\}\s+if \(isNative && all\) \{\s+await [^\n]*dbClearContent\(\);\s+await [^\n]*clearPictures\(\);/);
  assert.match(clear, /if \(!phoneOnly\) await _delete\('\/api\/settings'\);\s+if \(isNative\) await [^\n]*dbClearSettings\(\)/);
});

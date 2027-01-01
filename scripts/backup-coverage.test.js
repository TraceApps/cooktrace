/**
 * Everything that can be backed up is, and comes back as it was.
 *
 * - Every table of the server and of the phone is in the backup, or listed
 *   here with why not: a table added later fails until someone decides.
 * - A full backup of a server with something in every column of every
 *   table, restored into an empty server, gives the same rows. Restoring it
 *   twice doubles nothing.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { revisionOf } from '../src/lib/recipe-content.js';
import { IMPORT_TABLES } from '../src/lib/data-import.js';
import { server, skip } from './backup-server.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const tablesIn = sql => [...new Set([...sql.replace(/^\s*(--|\/\/).*$/gm, '').matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([a-z_]+)/g)].map(m => m[1]))];

// Not all of them are made in db.js.
const serverTables = () => [...new Set(['server/db.js', ...readdirSync(new URL('../server/lib', import.meta.url)).filter(f => f.endsWith('.js')).map(f => `server/lib/${f}`)].flatMap(p => tablesIn(read(p))))];

const SERVER_SKIP = {
  oauth_state: 'a sign-in in flight, worthless minutes later',
  password_reset_tokens: 'single use, expire quickly',
  notification_log: 'restoring it would send or silence notifications',
  oidc_link_grants: 'a link in flight, good for minutes',
  ended_sessions: 'which sessions Sign Out ended: throwaway, gone once they would have run out',
  create_keys: 'moved into the rows themselves',
  sync_deletions: 'what devices are told is gone: kept through a restore, not taken from the backup',
};
const PHONE_SKIP = {
  sync_deletes: 'what this phone still has to tell the server',
  sync_echoes: "this phone's own sync bookkeeping",
  sync_meta: "this phone's own sync bookkeeping",
  sync_log: "this phone's own sync bookkeeping",
  edit_times: "this phone's own sync bookkeeping",
};
const PORTABLE_SKIP = {
  users: 'accounts', app_config: "the server's own settings", oidc_providers: "the server's own settings",
  user_oidc_links: 'accounts', user_two_step: 'accounts', user_two_step_recovery: 'accounts', user_email_changes: 'accounts',
  invite_tokens: 'accounts', api_tokens: 'secrets', webhooks: 'hold a secret, and send to one place',
};

test("the server's backup holds every table, or says why not", () => {
  const backup = read('server/routes/full-backup.js');
  const dump = backup.slice(backup.indexOf('function dumpDatabase'), backup.indexOf('function _selectIfExists'));
  const tables = serverTables();
  assert.ok(tables.length > 25, 'read the schema');
  for (const t of tables) {
    const held = new RegExp(`^\\s+${t}:\\s`, 'm').test(dump);
    assert.equal(held, !SERVER_SKIP[t], SERVER_SKIP[t] ? `${t} is left out on purpose` : `${t} isn't in the backup: add it to dumpDatabase() and restoreFromZip(), or to SERVER_SKIP with why`);
  }
});

test("the phone's backup holds every table, or says why not", () => {
  const list = read('src/lib/local-backup.js').match(/const TABLES = \[([^\]]+)\]/)[1];
  const held = new Set([...list.matchAll(/'([a-z_]+)'/g)].map(m => m[1]));
  const tables = tablesIn(read('src/lib/db-native.js'));
  assert.ok(tables.length > 14, 'read the schema');
  for (const t of tables) assert.equal(held.has(t), !PHONE_SKIP[t], PHONE_SKIP[t] ? `${t} is left out on purpose` : `${t} isn't in the phone's backup: add it to TABLES, or to PHONE_SKIP with why`);
});

test("the JSON export holds every table that's a person's own, or says why not", () => {
  const route = read('server/routes/data.js');
  for (const t of serverTables()) {
    if (SERVER_SKIP[t] || PORTABLE_SKIP[t]) continue;
    assert.ok(route.includes(`'${t}'`) || route.includes(`out.${t}`), `${t} isn't in the JSON export`);
  }
});

test('Clear All Data takes everything an import could bring, or keeps it as it says', () => {
  const KEPT = ['recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units'];
  const route = read('server/routes/data.js').match(/router\.delete\('\/'[\s\S]*?\n\}\)\);/)[0];
  const phone = read('src/lib/db-native.js').match(/const _CONTENT_TABLES = \[([^\]]+)\]/)[1];
  for (const t of IMPORT_TABLES) {
    if (KEPT.includes(t)) continue;
    assert.ok(route.includes(t), `${t} is left on the server`);
    assert.ok(phone.includes(`'${t}'`), `${t} is left on the phone`);
  }
});

// What a text column must hold for the row to be left as it is.
const VALUES = {
  'recipes.ingredients': '[{"name":"","items":[{"qty":"2","unit":"cup","name":"flour"}]}]',
  'recipes.steps': '[{"title":"","text":"Mix"}]', 'recipes.tags': '["quick"]', 'recipes.tools': '["whisk"]',
  'recipes.nutrition': '{"calories":100}', 'recipes.img_url': '/uploads/one.png', 'recipes.visibility': 'group',
  'cook_diary.photos': '["/uploads/one.png"]', 'cook_diary.date': '2026-03-04', 'cook_diary.kind': 'cooked',
  'shopping_list.sources': '[]', 'users.role': 'user', 'users.password_hash': 'x',
  'user_settings.value': '"24h"', 'user_settings.key': 'timeFormat', 'app_config.value': '1',
  'kitchen_members.role': 'sous', 'ai_chat_history.role': 'user', 'oidc_providers.redirect_uris': '[]',
  'webhooks.events': '["recipe.created"]',
};
function fillEveryColumn(d) {
  d.pragma('foreign_keys = OFF');
  const tables = d.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all().map(r => r.name).filter(t => !SERVER_SKIP[t]);
  const ids = {};
  for (const t of tables) if (t !== 'users') ids[t] = 501;
  const cook = d.prepare(`SELECT id FROM users WHERE username = 'cook'`).get().id;
  for (const t of tables) {
    if (t === 'users') { continue; }
    const fks = Object.fromEntries(d.prepare(`PRAGMA foreign_key_list(${t})`).all().map(f => [f.from, f.table]));
    const cols = d.prepare(`PRAGMA table_info(${t})`).all().filter(c => !['synced_at', 'field_stamps'].includes(c.name));
    const row = {};
    for (const c of cols) {
      const at = `${t}.${c.name}`;
      if (at in VALUES) row[c.name] = VALUES[at];
      else if (c.name === 'deleted_at') continue;
      else if (fks[c.name] === 'users' || c.name === 'user_id') row[c.name] = cook;
      else if (fks[c.name]) row[c.name] = ids[fks[c.name]];
      else if (c.name === 'id') row.id = 501;
      else if (/_at$|_on$/.test(c.name)) row[c.name] = '2027-03-04 05:06:07';
      else if (/INT/i.test(c.type)) row[c.name] = 1;
      else if (/REAL/i.test(c.type)) row[c.name] = 1.5;
      else row[c.name] = `${t} ${c.name}`;
    }
    const names = Object.keys(row);
    d.prepare(`INSERT INTO ${t} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map(n => row[n]));
  }
  // The recipe's version is what it holds, or a restore works it out again.
  const { rev, data } = revisionOf(d.prepare('SELECT * FROM recipes WHERE id = 501').get());
  d.prepare('UPDATE recipes SET rev = ?').run(rev);
  d.prepare('UPDATE cook_diary SET recipe_rev = ?').run(rev);
  d.prepare('UPDATE recipe_revisions SET rev = ?, data = ?').run(rev, JSON.stringify(data));
  return tables;
}
// Sync stamps are this server's own: when a row was written here.
const SERVERS_OWN = { '*': ['synced_at'], users: ['session_version'] };
const rowsOf = (S, tables) => S.sql(d => Object.fromEntries(tables.map(t => [t, d.prepare(`SELECT * FROM ${t}`).all()
  .map(r => { for (const c of [...SERVERS_OWN['*'], ...(SERVERS_OWN[t] || [])]) delete r[c]; return JSON.stringify(r); }).sort()])));

test('a full backup of every column of every table comes back the same on an empty server', { skip }, async () => {
  const from = server(), to = server();
  try {
    await from.setup();
    mkdirSync(join(from.dir, 'uploads'), { recursive: true });
    writeFileSync(join(from.dir, 'uploads', 'one.png'), 'picture');
    const tables = from.sql(fillEveryColumn);
    // Started again on them, so what a start tidies is tidied before.
    await from.stop(); await from.boot();
    const filename = await from.backup();
    const want = rowsOf(from, tables);
    // A table made anywhere at all counts, not only ones the code names.
    for (const t of tables) assert.ok(want[t].length, `${t} has a row`);

    await to.setup();
    const zip = join(from.dir, 'backups', filename);
    for (const time of ['once', 'twice']) {
      await to.uploadRestore(zip);
      to.tok.admin = to.sign(1, 'admin', 'admin');
      const got = rowsOf(to, tables);
      for (const t of tables) assert.deepEqual(got[t], want[t], `${t}, restored ${time}`);
    }
    assert.ok(existsSync(join(to.dir, 'uploads', 'one.png')), 'the picture is there');
  } finally { await from.close(); await to.close(); }
});

test('the backup looks for pictures where the app keeps them, with UPLOADS_PATH set or not', () => {
  for (const f of ['server/index.js', 'server/routes/upload.js', 'server/routes/full-backup.js']) {
    assert.match(read(f), /= (?:path\.resolve\()?process\.env\.UPLOADS_PATH \|\| '\.\/uploads'\)?;/, f);
  }
});

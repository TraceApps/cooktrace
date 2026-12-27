/**
 * Clear All Data and Clear All Settings against the real server on a scratch
 * database, with accounts and without (where every row has no owner): nothing
 * of the account's is left, nobody else's rows change, and the server stops
 * using the cleared settings.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { revisionOf } from '../server/lib/recipe-content.js';

const serverRequire = createRequire(new URL('../server/package.json', import.meta.url));
let ready = false;
try { const D = serverRequire('better-sqlite3'); new D(':memory:').close(); ready = true; } catch { /* server packages missing: skip */ }
const skip = !ready && 'server packages missing';

const JWT_SECRET = 'import-clear-test-0123456789abcdef0123456';
const freePort = () => new Promise((res) => { const s = netServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

async function server({ accounts }) {
  const dir = mkdtempSync(join(tmpdir(), 'ct-import-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const keep = Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'LANG'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  const proc = spawn(process.execPath, ['index.js'], {
    cwd: fileURLToPath(new URL('../server/', import.meta.url)), stdio: ['ignore', 'ignore', process.env.SRV_LOG ? 'inherit' : 'ignore'],
    env: { ...keep, PORT: String(port), DB_PATH: join(dir, 'ct.db'), UPLOADS_PATH: join(dir, 'uploads'), BACKUPS_PATH: join(dir, 'backups'), JWT_SECRET, INSECURE_COOKIES: '1', NODE_ENV: 'test', LOG_LEVEL: 'error', UPDATE_CHECK: 'off' },
  });
  for (let i = 0; ; i++) {
    try { if ((await fetch(base + '/api/auth/status')).ok) break; } catch { /* not up yet */ }
    if (i > 300) throw new Error('server did not start');
    await new Promise((r) => setTimeout(r, 100));
  }
  const s = { u: null, other: null };
  s.sql = (fn) => { const d = new (serverRequire('better-sqlite3'))(join(dir, 'ct.db')); try { return fn(d); } finally { d.close(); } };
  let token = null;
  if (!accounts) s.sql((d) => d.prepare(`INSERT OR REPLACE INTO app_config (key, value) VALUES ('single_user_mode', '1')`).run());
  else {
    const add = (name, role) => s.sql((d) => d.prepare(`INSERT INTO users (username, password_hash, role) VALUES (?, 'x', ?)`).run(name, role).lastInsertRowid);
    s.other = add('admin', 'admin'); s.u = add('cook', 'user');
    token = serverRequire('jsonwebtoken').sign({ id: s.u, username: 'cook', role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
  }
  s.call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json() };
  };
  s.ok = async (...a) => { const r = await s.call(...a); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
  s.close = async () => { await new Promise((r) => { proc.once('exit', r); proc.kill(); }); rmSync(dir, { recursive: true, force: true }); };
  return s;
}

/** One of everything, for `u`. */
function fill(d, u, tag) {
  const ins = (t, row) => { const c = Object.keys(row); return d.prepare(`INSERT INTO ${t} (${c}) VALUES (${c.map(() => '?')})`).run(...Object.values(row)).lastInsertRowid; };
  const at = { created_at: '2026-04-01 10:00:00', updated_at: '2026-04-01 10:00:00' };
  const cat = ins('recipe_categories', { user_id: u, name: `Cat ${tag}`, slug: `cat-${tag}` });
  const aisle = ins('pantry_categories', { user_id: u, name: `Aisle ${tag}`, slug: `aisle-${tag}` });
  ins('custom_units', { user_id: u, abbr: `u${tag}`, full_name: `Unit ${tag}` });
  ins('disabled_units', { user_id: u, abbr: `off${tag}` });
  const milk = ins('pantry_items', { user_id: u, name: `Milk ${tag}`, category_id: aisle, ...at });
  const oat = ins('pantry_items', { user_id: u, name: `Oat Milk ${tag}`, generic_parent_id: milk, ...at });
  d.prepare('UPDATE pantry_items SET nutrition_source_variant_id = ? WHERE id = ?').run(oat, milk);
  const recipe = ins('recipes', { user_id: u, name: `Porridge ${tag}`, category_id: cat, share_token: `tok-${tag}`, ingredients: JSON.stringify([{ name: '', items: [{ name: 'milk', pantry_item_id: milk }] }]), steps: '["Stir"]', ...at });
  const { rev, data } = revisionOf({ steps: [`Old ${tag}`], ingredients: [] });
  ins('recipe_revisions', { user_id: u, recipe_id: recipe, rev, data: JSON.stringify(data), label: 'First', created_at: at.created_at });
  const now = revisionOf(d.prepare('SELECT * FROM recipes WHERE id = ?').get(recipe));
  ins('recipe_revisions', { user_id: u, recipe_id: recipe, rev: now.rev, data: JSON.stringify(now.data), created_at: at.created_at });
  d.prepare('UPDATE recipes SET rev = ? WHERE id = ?').run(now.rev, recipe);
  ins('recipe_versions', { user_id: u, recipe_id: recipe, data: JSON.stringify({ name: `Kept ${tag}` }), created_at: at.created_at });
  const cook = ins('cook_diary', { user_id: u, recipe_id: recipe, date: '2026-04-02', notes: `Good ${tag}`, recipe_rev: rev, ...at });
  ins('shopping_list', { user_id: u, name: `Milk ${tag}`, pantry_id: milk, recipe_id: recipe, sources: JSON.stringify([{ recipe_id: recipe, diary_id: cook, quantity: 1 }]), ...at });
  const book = ins('cookbooks', { user_id: u, name: `Book ${tag}`, slug: `book-${tag}`, ...at });
  ins('cookbooks', { user_id: u, name: `Smart ${tag}`, slug: `smart-${tag}`, is_smart: 1, smart_filter_json: JSON.stringify({ category_id: cat }), ...at });
  ins('recipe_cookbook_links', { cookbook_id: book, recipe_id: recipe });
  const c = ins('recipe_comments', { user_id: u, recipe_id: recipe, body: `Nice ${tag}`, ...at });
  ins('recipe_comments', { user_id: u, recipe_id: recipe, parent_id: c, body: `Reply ${tag}`, ...at });
  ins('ai_chat_history', { user_id: u, role: 'user', content: `Hi ${tag}`, ...at });
  return { recipe, book };
}
const CONTENT = ['recipes', 'pantry_items', 'cook_diary', 'shopping_list', 'cookbooks', 'recipe_comments', 'recipe_revisions', 'recipe_versions', 'ai_chat_history', 'recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units'];
const GONE = new Set(['recipes', 'pantry_items', 'cook_diary', 'shopping_list', 'cookbooks', 'recipe_comments', 'recipe_revisions']);
const counts = (d, u) => Object.fromEntries(CONTENT.map((t) => [t, d.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id IS ?${GONE.has(t) ? ' AND deleted_at IS NULL' : ''}`).get(u).n]));

for (const accounts of [true, false]) {
  const kind = accounts ? 'with accounts' : 'without accounts';
  test(`Clear All Data leaves nothing behind, ${kind}`, { skip }, async () => {
    const s = await server({ accounts });
    try {
      const mine = s.sql((d) => {
        const m = fill(d, s.u, 'M');
        if (accounts) {
          const x = fill(d, s.other, 'X');
          const c = d.prepare('INSERT INTO recipe_comments (user_id, recipe_id, body) VALUES (?, ?, ?)');
          c.run(s.other, m.recipe, 'theirs on mine'); c.run(s.u, x.recipe, 'mine on theirs');
          d.prepare('INSERT INTO recipe_shares (recipe_id, grantee_id, granted_by) VALUES (?, ?, ?)').run(m.recipe, s.other, s.u);
          d.prepare('INSERT INTO recipe_shares (recipe_id, grantee_id, granted_by) VALUES (?, ?, ?)').run(x.recipe, s.u, s.other);
          d.prepare('INSERT INTO cookbook_shares (cookbook_id, grantee_id, granted_by) VALUES (?, ?, ?)').run(m.book, s.other, s.u);
          const put = d.prepare('INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)');
          put.run(s.u, 'energyUnit', '"kJ"'); put.run(s.u, 'ntfyToken', '"SECRET-2"'); put.run(s.other, 'energyUnit', '"kJ"');
        }
        return m;
      });
      const others = accounts && s.sql((d) => counts(d, s.other));
      await s.ok('DELETE', '/api/data');
      const left = s.sql((d) => counts(d, s.u));
      for (const t of CONTENT) assert.equal(left[t], ['recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units'].includes(t) && left[t] ? left[t] : 0, `${t}: ${left[t]} left`);
      assert.ok(left.recipe_categories && left.custom_units, 'categories and units stay, as it says');
      s.sql((d) => {
        assert.equal(d.prepare('SELECT COUNT(*) AS n FROM recipe_cookbook_links WHERE recipe_id = ?').get(mine.recipe).n, 0);
        assert.equal(d.prepare('SELECT COUNT(*) AS n FROM recipe_comments WHERE recipe_id = ? AND deleted_at IS NULL').get(mine.recipe).n, 0);
        assert.equal(d.prepare('SELECT COUNT(*) AS n FROM recipe_shares WHERE recipe_id = ?').get(mine.recipe).n, 0);
      });
      if (!accounts) return;
      s.sql((d) => {
        assert.deepEqual({ ...counts(d, s.other), recipe_comments: 2 }, { ...others, recipe_comments: 2 }, "the other account's rows are as they were");
        assert.equal(d.prepare('SELECT COUNT(*) AS n FROM recipe_shares WHERE grantee_id = ?').get(s.u).n, 1, 'what others share stays');
      });
      // Its phone hears of every row, in one sync.
      const pull = (await s.ok('GET', '/api/sync/pull?since=1970-01-01&synced_at=1&schema=2')).tables;
      for (const t of GONE) assert.ok((pull[t] || []).filter((r) => t !== 'recipe_comments' || r.recipe_id === mine.recipe).every((r) => r.deleted_at), t);
      await s.ok('DELETE', '/api/settings');
      s.sql((d) => {
        assert.deepEqual(d.prepare('SELECT key FROM user_settings WHERE user_id = ? AND value IS NOT NULL').all(s.u), [], 'nothing left for a reminder to use');
        assert.equal(d.prepare('SELECT value FROM user_settings WHERE user_id = ?').get(s.other).value, '"kJ"');
      });
    } finally { await s.close(); }
  });
}

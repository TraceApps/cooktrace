/**
 * The phone's own cook diary statistics run as real SQL. The recipe cooked
 * most joined cook_diary to recipes with a bare user_id, which both have, so
 * SQLite refused it ("ambiguous column name") and the whole card stayed empty
 * without a server, and offline.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import initSqlJs from 'sql.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const native = read('../src/lib/api-native.js');
const from = native.indexOf('  async getCookDiaryStats() {');
const method = native.slice(from, native.indexOf('\n  },\n', from) + 4);
const schema = read('../src/lib/db-native.js');
const tableOf = name => schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n  \\);`))[0];

test('cook diary statistics on the phone name the recipe cooked most', async () => {
  const db = new (await initSqlJs()).Database();
  db.exec(tableOf('recipes'));
  db.exec(tableOf('cook_diary'));
  db.exec(`INSERT INTO recipes (id, user_id, name) VALUES (1, 1, 'Soup'), (2, 1, 'Bread');
    INSERT INTO cook_diary (user_id, recipe_id, date, kind) VALUES
      (1, 1, date('now', '-1 days'), 'cooked'), (1, 2, date('now', '-2 days'), 'cooked'), (1, 2, date('now', '-3 days'), 'cooked'),
      (1, 1, date('now'), 'planned'), (1, 1, date('now', '-90 days'), 'cooked'), (1, 1, date('now', '-91 days'), 'cooked');
    INSERT INTO cook_diary (user_id, recipe_id, date, kind, deleted_at) VALUES (1, 1, date('now', '-4 days'), 'cooked', 'x'), (1, 1, date('now', '-5 days'), 'cooked', 'x')`);
  const query = async (sql, params = []) => {
    const s = db.prepare(sql); s.bind(params);
    const rows = []; while (s.step()) rows.push(s.getAsObject());
    s.free(); return rows;
  };
  const api = new Function('_query', 'LOCAL_USER_ID', `return {\n${method}\n};`)(query, 1);
  const stats = await api.getCookDiaryStats();
  assert.deepEqual(stats.top_recipe, { id: 2, name: 'Bread', count: 2 });
  assert.equal(stats.total_cooks, 5);
  assert.equal(stats.cooks_this_week, 3);
});

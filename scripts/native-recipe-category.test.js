/**
 * The Android app's own database hands each recipe its category, as the
 * server does. Without it the Recipes filter found nothing and the recipe
 * page had no category label.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/lib/api-native.js', import.meta.url), 'utf8');

test('the recipe mapper attaches the category', () => {
  const body = /function _recipeFromRow\(row, catMap = null\) \{([\s\S]*?)\n\}/.exec(src)[1];
  const fn = new Function('row', 'catMap', 'JSON_FIELDS_RECIPE', '_parseJson', '_ingredientGroups', 'resolveAssetUrl', body);
  const run = (row, map) => fn(row, map, [], (v) => v, (v) => v, (v) => v);
  const cats = new Map([[3, { id: 3, name: 'Dinner', slug: 'dinner' }]]);
  assert.equal(run({ category_id: 3 }, cats).category.slug, 'dinner');
  assert.equal(run({ category_id: null }, cats).category, null);
  assert.equal(run({ category_id: 9 }, cats).category, null, 'a deleted category');
});

test('every recipe read passes the categories', () => {
  const calls = [...src.matchAll(/(?<!function )_recipeFromRow\(([^\n]*)/g)].map((m) => m[1]);
  assert.equal(calls.length, 3);
  for (const c of calls) assert.match(c, /catMap|_recipeCategoryMap\(\)/);
});

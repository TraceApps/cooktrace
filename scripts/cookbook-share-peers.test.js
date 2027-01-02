/**
 * #134: The cookbook share dialog reads the peer list returned by
 * GET /api/recipes/peers, whose entries are { id, name, username }.
 * It must key, check and toggle by id and show name, like the recipe dialog.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const recipes = read('../src/routes/Recipes.svelte');
const serverRecipes = read('../server/routes/recipes.js');

const between = (text, start, end) => {
  const i = text.indexOf(start);
  assert.notEqual(i, -1, `missing ${start}`);
  const j = text.indexOf(end, i);
  assert.notEqual(j, -1, `missing ${end}`);
  return text.slice(i, j);
};

test('GET /api/recipes/peers returns id, name and username', () => {
  const route = between(serverRecipes, "router.get('/peers'", '\n}));');
  assert.match(route, /res\.json\(peers\.map\(p => \(\{ id: p\.id, name: p\.full_name \|\| p\.username, username: p\.username \}\)\)\)/);
});

test('the cookbook share dialog uses the peer id and display name from that response', () => {
  const list = between(recipes, '{#each cookbookSharePeers as p', '</ul>');
  assert.match(list, /\{#each cookbookSharePeers as p \(p\.id\)\}/);
  assert.match(list, /checked=\{cookbookShareGrants\.has\(p\.id\)\}/);
  assert.match(list, /on:change=\{\(\) => toggleCookbookShareUser\(p\.id\)\}/);
  assert.match(list, /\{p\.name \|\| p\.username\}/);
  assert.doesNotMatch(list, /\bp\.(?:user_id|full_name)\b/, 'peers do not carry user_id or full_name');
});

test('existing cookbook grants still map by the grant response user_id', () => {
  const open = between(recipes, 'async function openCookbookShareDialog', 'async function toggleCookbookShareUser');
  assert.match(open, /cookbookShareGrants = new Set\(\(grants \|\| \[\]\)\.map\(g => g\.user_id\)\)/);
});

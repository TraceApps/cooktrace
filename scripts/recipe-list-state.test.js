/**
 * The Recipes list keeps its search, filters and tab while a recipe (or
 * another page under Recipes) is open, and forgets them on leaving Recipes,
 * tapping a recipe's category label or changing account (cooktrace#130).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keep, restore, forget, isRecipesSection, listUrl, returnUrl, clearListAddress } from '../src/lib/recipe-list-state.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('keeps the state as given until it is forgotten', () => {
  assert.equal(restore(), null);
  const state = { query: '', favoritesOnly: true, safeOnly: false, view: 'shared', category: '', sharedCategory: 'dinner' };
  keep(state);
  assert.deepEqual(restore(), state);
  restore().query = 'changed';
  assert.deepEqual(restore(), state);
  forget();
  assert.equal(restore(), null);
});

test('isRecipesSection is Recipes and its pages only', () => {
  for (const loc of ['/', '/recipes', '/recipes?category=dinner', '/recipes/12']) assert.equal(isRecipesSection(loc), true, loc);
  for (const loc of ['/pantry', '/diary', '/cookbooks/3', '/recipes-old']) assert.equal(isRecipesSection(loc), false, loc);
});

test('the address names the tab and the category', () => {
  assert.equal(listUrl(), '#/recipes');
  assert.equal(listUrl({ view: 'recipes', category: '' }), '#/recipes');
  assert.equal(listUrl({ view: 'shared' }), '#/recipes?view=shared');
  assert.equal(listUrl({ view: 'recipes', category: 'dinner' }), '#/recipes?category=dinner');
});

test('a bare address takes the kept tab and category; one that names its own wins', () => {
  const state = { view: 'shared', category: 'dinner' };
  for (const h of ['', '#/', '#/recipes', '#/recipes/']) assert.equal(returnUrl(h, state), '#/recipes?view=shared&category=dinner', h);
  assert.equal(returnUrl('#/recipes?category=soup', state), null);
  assert.equal(returnUrl('#/recipes?view=cookbooks', state), null);
  assert.equal(returnUrl('#/recipes', null), null);
  assert.equal(returnUrl('#/recipes', { view: 'recipes', category: '' }), null);
});

test('signing in drops the last person\'s tab and category from the address only', () => {
  const run = (hash) => {
    const win = { location: { hash }, history: { state: null, replaceState(_s, _t, url) { win.location.hash = url; } } };
    clearListAddress(win);
    return win.location.hash;
  };
  for (const h of ['#/recipes?category=dinner', '#/recipes?view=shared&category=dinner', '#/?view=cookbooks']) assert.equal(run(h), '#/recipes', h);
  for (const h of ['', '#/', '#/recipes', '#/?new=pantry', '#/recipes/4', '#/reset-password?token=x']) assert.equal(run(h), h, h);
  assert.match(read('../src/routes/Login.svelte'), /onMount\(\(\) => clearListAddress\(\)\)/);
});

test('the pages keep, put back and forget it', () => {
  const list = read('../src/routes/Recipes.svelte');
  for (const name of ['query', 'favoritesOnly', 'safeOnly', 'viewMode', 'activeCategorySlug', 'sharedCategorySlug']) {
    assert.match(list, new RegExp(`keepList\\(\\{[^}]*\\b${name}\\b`), name);
  }
  assert.match(read('../src/routes/RecipeView.svelte'), /forgetRecipeList\(\)[\s\S]{0,40}push\(/);
  const app = read('../src/App.svelte');
  assert.match(app, /isRecipesSection\([^\n]*forgetRecipeList\(\)/);
  assert.match(app, /_settingsFor,[^\n]*forgetRecipeList\(\)/);
});

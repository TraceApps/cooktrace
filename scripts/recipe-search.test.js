/**
 * The Recipes search stays while a recipe (or another page under Recipes) is
 * open, and is forgotten when leaving Recipes, tapping a recipe's category
 * label, adding a recipe or changing account. Runs lib/recipe-search.js
 * directly, then checks the pages call it in the right places.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keep, restore, forget, clear, onClear, isRecipesSection } from '../src/lib/recipe-search.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('keeps the query and view; an empty search is forgotten', () => {
  forget();
  keep({ query: 'soup', category: 'dinner', view: 'shared' });
  assert.deepEqual(restore(), { query: 'soup', view: 'shared' });
  keep({ query: '   ', view: 'shared' });
  assert.equal(restore(), null);
  keep({ query: 'pie' });
  assert.equal(restore().view, 'recipes');
  forget();
  assert.equal(restore(), null);
});

test("isRecipesSection is Recipes and its pages only", () => {
  for (const loc of ['/', '/recipes', '/recipes?category=dinner', '/recipes/12']) {
    assert.equal(isRecipesSection(loc), true, loc);
  }
  for (const loc of ['/pantry', '/diary', '/recipes-old']) {
    assert.equal(isRecipesSection(loc), false, loc);
  }
});

test('Recipes saves and restores the search and writes view=shared', () => {
  const src = read('../src/routes/Recipes.svelte');
  assert.match(src, /from '\.\.\/lib\/recipe-search\.js'/);
  assert.match(src, /keepSearch\(/);
  assert.match(src, /restoreSearch\(/);
  assert.match(src, /params\.set\('view',\s*'shared'\)/);
  assert.match(src, /#\/recipes\?view=shared/);
});

test('a Shared view with no shared recipes falls back to Recipes', () => {
  const src = read('../src/routes/Recipes.svelte');
  assert.match(src, /viewMode === 'shared' && sharedRecipes\.length === 0/);
  assert.match(src, /viewMode = 'recipes';[\s\S]{0,40}_writeUrl\(\)/);
});

test('RecipeView forgets the search before filtering by category', () => {
  const src = read('../src/routes/RecipeView.svelte');
  assert.match(src, /from '\.\.\/lib\/recipe-search\.js'/);
  assert.match(src, /forgetRecipeSearch\(\)[\s\S]{0,40}push\(/);
});

test('App forgets the search off Recipes and when the account changes', () => {
  const app = read('../src/App.svelte');
  assert.match(app, /from '\.\/lib\/recipe-search\.js'/);
  assert.match(app, /isRecipesSection\([^\n]*forgetRecipeSearch\(\)/);
  assert.match(app, /_settingsFor,[^\n]*forgetRecipeSearch\(\)/);
});

test('clear forgets the search and tells an open list to empty its box', () => {
  forget();
  keep({ query: 'soup' });
  let emptied = 0;
  const stop = onClear(() => { emptied++; });
  clear();
  stop();
  clear();
  assert.equal(restore(), null);
  assert.equal(emptied, 1);
});

test('adding a recipe clears the search on every add path, but not edits', () => {
  const editor = read('../src/routes/RecipeEditor.svelte');
  assert.match(editor, /if \(!isEdit\) clearRecipeSearch\(\)/);
  const recipes = read('../src/routes/Recipes.svelte');
  assert.match(recipes, /onRecipeSearchClear\(/);
  assert.match(recipes, /count > 0\) clearRecipeSearch\(\)/);
  for (const file of [
    '../src/components/recipe/ImportUrlDialog.svelte',
    '../src/components/recipe/FileImportDialog.svelte',
    '../src/components/recipe/BulkFileImportDialog.svelte',
    '../src/components/ai/Trace.svelte',
  ]) assert.match(read(file), /clearRecipeSearch\(/, file);
  // /bulk-commit lists a skipped duplicate with no recipe row.
  for (const file of ['ImportUrlDialog', 'BulkFileImportDialog']) {
    assert.match(read(`../src/components/recipe/${file}.svelte`), /some\(r => r\.recipe\)\) clearRecipeSearch\(\)/, file);
  }
});

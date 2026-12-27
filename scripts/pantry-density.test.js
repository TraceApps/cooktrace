/**
 * #111: an item's density (grams per cup) couldn't be set from the pantry
 * sheet, the only editor the app opens, so a recipe's tsp, tbsp and cups
 * of it never counted toward its nutrition. The sheet has the field now,
 * with Look It Up; a recipe's note for a missing density opens the item at
 * that field; and the old full-page editor, which nothing linked to, is
 * gone (its address opens the item's sheet).
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { computeRecipeNutrition, computeRecipeMass } from '../src/lib/recipe-nutrition.js';
import { amountKey, sumAmounts, unitFamily } from '../src/lib/quantity.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

test('a missing density names the pantry item, so the recipe can open it there', () => {
  const pantry = [
    { id: 7, name: 'Garlic Powder', serving_size: 100, serving_unit: 'g', nutrition: { calories: 331 } },
    { id: 8, name: 'Olive Oil', serving_size: 100, serving_unit: 'g', g_per_cup: 216, nutrition: { calories: 884 } },
  ];
  const items = [
    { name: 'garlic powder', qty: '1', unit: 'tsp', pantry_item_id: 7 },
    { name: 'olive oil', qty: '1', unit: 'tbsp', pantry_item_id: 8 },
  ];
  const r = computeRecipeNutrition([{ items }], new Map(pantry.map(p => [p.id, p])));
  assert.equal(r.used, 1, 'the oil, with its density, counts');
  assert.equal(r.skipped.length, 1);
  assert.equal(r.skipped[0].pantry_id, 7, 'the item to open, even when its name differs from the recipe line');
  assert.equal(r.skipped[0].needs_density, true);
  // Once it has a density, it counts.
  pantry[0].g_per_cup = 110;
  const again = computeRecipeNutrition([{ items }], new Map(pantry.map(p => [p.id, p])));
  assert.equal(again.used, 2);
});

test('a plain unit mismatch is not called a missing density', () => {
  const pantry = [{ id: 9, name: 'Eggs', serving_size: 1, serving_unit: 'each', nutrition: { calories: 70 } }];
  const r = computeRecipeNutrition([{ items: [{ name: 'eggs', qty: '100', unit: 'g', pantry_item_id: 9 }] }], new Map([[9, pantry[0]]]));
  if (r.skipped.length) assert.equal(r.skipped[0].needs_density, false);
});

test('a pinch or a dash counts once its item has a density (#113)', () => {
  const flour = { id: 1, serving_size: 100, serving_unit: 'g', nutrition: { calories: 364 } };
  const salt = { id: 2, serving_size: 100, serving_unit: 'g', nutrition: { sodium: 38700 } };
  const pantry = new Map([[1, flour], [2, salt]]);
  const ingredients = unit => [{ items: [
    { name: 'flour', qty: '200', unit: 'g', pantry_item_id: 1 },
    { name: 'salt', qty: '1', unit, pantry_item_id: 2 },
  ] }];
  const none = computeRecipeNutrition(ingredients('pinch'), pantry);
  assert.equal(none.used, 1);
  assert.equal(none.skipped[0].needs_density, true, 'the density is what it needs, so the button for it helps');
  // Without one it adds no weight; it was a whole 100 g serving.
  assert.deepEqual(computeRecipeMass({ servings: 1, ingredients: ingredients('pinch') }, pantry), { perServingG: 200, exactG: 200, complete: true });
  salt.g_per_cup = 273;
  const pinch = computeRecipeNutrition(ingredients('pinches'), pantry);
  const dash = computeRecipeNutrition(ingredients('dash'), pantry);
  assert.equal(pinch.used, 2);
  assert.ok(Math.abs(pinch.nutrition.sodium - 137.6) < 0.5, String(pinch.nutrition.sodium));
  assert.ok(Math.abs(dash.nutrition.sodium - 275.1) < 0.5, String(dash.nutrition.sodium));
  assert.equal(computeRecipeMass({ servings: 1, ingredients: ingredients('dash') }, pantry).perServingG, 201);
});

test('a pinch stays a count unit for the shopping list (#113)', () => {
  assert.equal(unitFamily('pinch'), 'count');
  assert.notEqual(amountKey('pinch'), amountKey('tsp'));
  assert.deepEqual(sumAmounts([{ qty: 1, unit: 'pinch' }, { qty: 2, unit: 'pinch' }]), { qty: 3, unit: 'pinch' });
});

test("a recipe's Set density button shows only when a density is what's missing", () => {
  const view = read('../src/routes/RecipeView.svelte');
  assert.match(view, /row\.pantry_id && row\.needs_density && row\.suggested_density/);
  assert.doesNotMatch(view, /recomputeResult = null;\s*showSuccess\([^\n]*recomputeResult/, 'the counts are read before they are cleared');
});

test('the pantry sheet sets, looks up and saves the density', () => {
  const sheet = read('../src/components/pantry/PantryItemSheet.svelte');
  assert.match(sheet, /bind:this=\{densityEl\} bind:value=\{draft\.g_per_cup\}/);
  assert.match(sheet, /on:click=\{lookupDensity\}/);
  assert.match(sheet, /g_per_cup: dens,/, 'saved with the rest');
  assert.match(sheet, /g_per_cup: item\.g_per_cup \?\? '',/, 'filled in from the item');
  assert.match(sheet, /if \(dens === undefined\) \{ showError\(\$_\('pantry_sheet_extra\.toast\.density_range'\)\); return; \}/);
  assert.match(sheet, /if \(focus === 'density' && item\) _showDensity\(\);/);
});

test("a recipe's missing density opens the item at that field", () => {
  const view = read('../src/routes/RecipeView.svelte');
  assert.match(view, /push\(`\/pantry\?open=\$\{row\.pantry_id\}&focus=density`\)/);
  const pantry = read('../src/routes/Pantry.svelte');
  assert.match(pantry, /sheetStartInEdit = focus === 'density';/);
  assert.match(pantry, /focus === 'used-in' \|\| focus === 'density' \? focus : null/);
});

test('the old full-page editor is gone, and its address opens the sheet', () => {
  assert.equal(existsSync(new URL('../src/routes/PantryEditor.svelte', import.meta.url)), false);
  const app = read('../src/App.svelte');
  assert.match(app, /'\/pantry\/edit':\s+PantryItemLink,/);
  assert.match(app, /'\/pantry\/edit\/:id':\s+PantryItemLink,/);
  assert.doesNotMatch(app, /PantryEditor/);
});

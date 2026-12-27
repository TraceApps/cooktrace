/**
 * Recipe prep/cook/rest/total times in Russian words ("1 ч 30 мин",
 * "45 минут", "1,5 часа") must import as written, not read as 1 minute
 * because only the first number was taken.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRecipeText } from '../server/lib/heuristic-recipe-parser.js';
import { importRecipeFromText } from '../server/lib/recipe-importers.js';

test('Russian times parse in a pasted recipe', () => {
  const text = [
    'Банановый хлеб',
    '',
    'Prep time: 1 ч 30 мин',
    'Cook time: 45 минут',
    'Total time: 1,5 часа',
    '',
    'Ingredients',
    '- 2 стакана муки',
    '- 1 ч. л. соли',
    '',
    'Instructions',
    '1. Смешайте и выпекайте 20 минут.',
  ].join('\n');
  const { recipe } = parseRecipeText(text);
  assert.equal(recipe.prep_minutes, 90);
  assert.equal(recipe.cook_minutes, 45);
  assert.equal(recipe.total_minutes, 90);
});

test('Russian times parse in an imported JSON recipe', () => {
  const r = importRecipeFromText(JSON.stringify({
    name: 'Тесто',
    directions: ['Смешать.'],
    prep_time: '1 ч 30 мин',
    cook_time: '45 минут',
    total_time: '1,5 часа',
  }));
  assert.equal(r.prep_minutes, 90);
  assert.equal(r.cook_minutes, 45);
  assert.equal(r.total_minutes, 90);
});

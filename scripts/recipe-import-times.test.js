/**
 * Recipe prep/cook/rest/total times in Russian words ("1 ч 30 мин",
 * "45 минут", "1,5 часа") must import as written, not read as 1 minute
 * because only the first number was taken. The words of the other languages
 * keep working: every time below goes through both importers and the parser
 * for pasted text.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

const TIMES = {
  '1 hour 30 minutes': 90, '45 min': 45, '1h 30m': 90, '1h30': 90, '1h': 60, '90': 90,
  '1.5 hours': 90, '1 hora 30 minutos': 90, '2 horas': 120, '1 heure 30 minutes': 90,
  '2 heures': 120, '45 Minuten': 45, '45 minuti': 45, '30 minuter': 30,
  '1 ч 30 мин': 90, '1,5 часа': 90, '45 минут': 45, '1 минута': 1,
};

for (const file of ['../server/lib/recipe-importers.js', '../src/lib/recipe-importers-client.js', '../server/lib/heuristic-recipe-parser.js']) {
  test(`times in every language, ${file.slice(3)}`, () => {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const at = src.indexOf('function _parseMinutes(s) {');
    assert.ok(at > 0);
    const parse = new Function('return ' + src.slice(at, src.indexOf('\n}\n', at) + 2))();
    for (const [text, minutes] of Object.entries(TIMES)) assert.equal(parse(text), minutes, text);
  });
}

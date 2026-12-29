/**
 * Pasting an ingredient list, a method or a whole recipe into the recipe
 * editor (cooktrace#128): sections, ingredients and steps come out where they
 * belong, whatever way the text was copied.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePastedRecipe, groupRows } from '../src/lib/paste-recipe.js';
import { parseIngredientLine } from '../src/lib/ingredient-line.js';

const groups = (text, o) => groupRows(parsePastedRecipe(text, o).rows);
const shape = (text, o) => groups(text, o).map((g) => [g.name, g.items.map((i) => i.name)]);
const steps = (text) => parsePastedRecipe(text, { start: 'steps' }).steps;

const LIST = `🛒 Ingredients

Ragù

- 240 g beef, coarsely ground (a skirt-style cut)
- 60 g onion, finely chopped (about ½)
- 3 tbsp extra virgin olive oil, divided
- Meat broth, only if needed
- Salt, to taste
- Nutmeg, freshly grated, a small pinch (optional)

To Serve

- 600 g fresh tagliatelle
- Red onion and salt (optional, traditional)`;
const TOOLS = '🧰 Tools\n\n- Large pot\n- Wooden spoon';
const METHOD = `👩‍🍳 Instructions

Step 1: Start the Soffritto
In a large pot over medium heat, add most of the oil. Cook for about 10 minutes until soft.

Step 2: Brown the Pork
Heat a separate pan over high heat.

Step 4: Brown the Beef
Repeat Steps 2 and 3 with the beef.`;
const WANT = [
  ['Ragù', ['beef', 'onion', 'extra virgin olive oil', 'Meat broth', 'Salt', 'Nutmeg']],
  ['To Serve', ['fresh tagliatelle', 'Red onion and salt']],
];

test('a list with bullets: sections, amounts, units and notes', () => {
  assert.deepEqual(shape(LIST), WANT);
  const [beef, onion] = groups(LIST)[0].items;
  assert.deepEqual(beef, { qty: '240', unit: 'g', name: 'beef', note: 'a skirt-style cut; coarsely ground' });
  assert.equal(onion.note, 'about ½; finely chopped');
});

test('the same list copied without its bullets', () => {
  assert.deepEqual(shape(LIST.replace(/^- /gm, '')), WANT);
});

test('a whole recipe: each part in its place, the rest named as left out', () => {
  for (const start of ['ingredients', 'steps']) {
    const r = parsePastedRecipe(`Ragù alla Bolognese\n\nA slow sauce.\n\n${LIST}\n\n${TOOLS}\n\n${METHOD}`, { start });
    assert.deepEqual(groupRows(r.rows).map((g) => [g.name, g.items.map((i) => i.name)]), WANT, start);
    assert.deepEqual(r.steps.map((s) => s.title), ['Start the Soffritto', 'Brown the Pork', 'Brown the Beef'], start);
    assert.deepEqual(r.skipped, ['Ragù alla Bolognese…', 'Tools'], 'what is above is named too');
  }
});

test('"Step 1: Title" with its text below', () => {
  const s = steps(METHOD);
  assert.equal(s.length, 3);
  assert.equal(s[0].text, 'In a large pot over medium heat, add most of the oil. Cook for about 10 minutes until soft.');
  assert.equal(s[2].text, 'Repeat Steps 2 and 3 with the beef.');
  assert.equal(parsePastedRecipe(METHOD).steps.length, 3, 'also from the ingredients button');
});

test('other ways steps are written', () => {
  const two = [{ title: '', text: 'Mix the flour.' }, { title: '', text: 'Bake for 20 minutes.' }];
  for (const t of [
    '1. Mix the flour.\n2. Bake for 20 minutes.',
    '1) Mix the flour.\n\n2) Bake for 20 minutes.',
    '- Mix the flour.\n- Bake for 20 minutes.',
    'Mix the flour.\nBake for 20 minutes.',
    'Mix the flour.\n\nBake for 20 minutes.',
    'Step 1\nMix the flour.\nStep 2\nBake for 20 minutes.',
    'Schritt 1: Mix the flour.\nSchritt 2: Bake for 20 minutes.',
    '1\nMix the flour.\n2\nBake for 20 minutes.',
    'Mix the\nflour.\nBake for 20 minutes.',
  ]) assert.deepEqual(steps(t), two, JSON.stringify(t));
});

test('a title above a paragraph, or in bold before it, names the step', () => {
  const want = [{ title: 'Make the Dough', text: 'Mix the flour.' }, { title: 'Bake', text: 'Bake for 20 minutes.' }];
  for (const t of [
    'Make the Dough\n\nMix the flour.\n\nBake\n\nBake for 20 minutes.',
    'Make the Dough\nMix the flour.\n\nBake\nBake for 20 minutes.',
    '1. **Make the Dough:** Mix the flour.\n2. **Bake.** Bake for 20 minutes.',
    '## Make the Dough\nMix the flour.\n## Bake\nBake for 20 minutes.',
  ]) assert.deepEqual(steps(t), want, JSON.stringify(t));
});

test('points under a numbered step stay in it', () => {
  assert.deepEqual(steps('1. Prepare:\n   - Chop the onion.\n   - Peel the carrot.\n2. Cook.'), [
    { title: '', text: 'Prepare:\n- Chop the onion.\n- Peel the carrot.' }, { title: '', text: 'Cook.' },
  ]);
});

test('sections named with a colon, a heading or bold', () => {
  for (const t of ['For the sauce:\n2 tomatoes\nsalt\nFor the pasta:\n200 g flour', '## For the sauce\n2 tomatoes\nsalt\n\n## For the pasta\n200 g flour', '**For the sauce**\n- 2 tomatoes\n- salt\n\n**For the pasta**\n- 200 g flour'])
    assert.deepEqual(shape(t), [['For the sauce', ['tomatoes', 'salt']], ['For the pasta', ['flour']]], JSON.stringify(t));
});

test('a plain list stays one list', () => {
  assert.deepEqual(shape('2 eggs\nSalt\nPepper\nOlive oil'), [['', ['eggs', 'Salt', 'Pepper', 'Olive oil']]]);
  assert.deepEqual(shape('Salt\n200 g flour\n\nFor the top:\n2 eggs'), [['', ['Salt', 'flour']], ['For the top', ['eggs']]]);
  assert.deepEqual(shape('2 eggs\n\nSalt\n\nPepper\n\n200 g flour'), [['', ['eggs', 'Salt', 'Pepper', 'flour']]], 'a blank line after each');
});

test('one tap turns a section into an ingredient and back', () => {
  const text = 'Salt\n200 g flour\n2 eggs';
  const rows = parsePastedRecipe(text).rows;
  assert.equal(rows[0].section, true);
  const flips = new Set([rows[0].key]);
  assert.deepEqual(shape(text, { flips }), [['', ['Salt', 'flour', 'eggs']]]);
});

test('other languages, checkboxes, facts and site buttons', () => {
  const r = parsePastedRecipe('Zutaten\nPortionen\n\n☐ 500 g Kartoffeln\n☐ 1,5 l Brühe\n\nZubereitung\n\n1. Kartoffeln schälen.\n2. Kochen.');
  assert.deepEqual(groupRows(r.rows)[0].items.map((i) => [i.qty, i.unit, i.name]), [['500', 'g', 'Kartoffeln'], ['1.5', 'l', 'Brühe']]);
  assert.equal(r.steps.length, 2);
  assert.deepEqual(shape('Prep time: 10 min\nServes 4\n1x 2x 3x\n1 cup rice'), [['', ['rice']]]);
});

test('headings with servings, colons and longer names', () => {
  for (const [ing, method] of [['Ingredients (serves 4):', 'Instructions:'], ['Zutaten für 4 Personen', 'Zubereitung'], ['Ingredients for 4 people', 'Preparation Steps'],
    ['INGREDIENTI PER 4 PERSONE', 'Preparazione'], ['Ingredientes', 'Elaboración paso a paso'], ['Ingredients', 'How to Make Pancakes'], ['Ingredients', 'Cooking Instructions']])
    for (const start of ['ingredients', 'steps']) {
      const r = parsePastedRecipe(`${ing}\n- 2 eggs\n\n${method}\n\n1. Mix.\n2. Fry.`, { start });
      assert.deepEqual([groupRows(r.rows).map((g) => g.items.length), r.steps.length, r.skipped], [[1], 2, []], `${ing} / ${method} / ${start}`);
    }
  const r = parsePastedRecipe('Pancakes\n2 eggs\nSalt\n\nMethod\nMix.', { start: 'steps' });
  assert.deepEqual([groupRows(r.rows)[0].items.length, r.steps.length], [2, 1], 'no heading above the ingredients');
});

test('plain lines are steps, with a blank line somewhere or everywhere', () => {
  assert.equal(steps('Preheat the oven.\nBrown the beef.\nAdd the onions.\nBake for 20 minutes.\n\nServe with rice.').length, 5);
  assert.deepEqual(steps('Preheat the oven to 200C\nBrown the beef in a pan\nBake for 20 minutes\n\nServe with rice').map((s) => s.title), ['', '', '', '']);
  assert.deepEqual(steps('Brown the beef\n\nBake for 20 minutes.').map((s) => s.text), ['Brown the beef', 'Bake for 20 minutes.']);
});

test('a bold word in a sentence stays in the sentence', () => {
  assert.deepEqual(steps('1. **Preheat** the oven to 180C.\n2. **Cook** for 10 minutes.\n3. **Rest the meat:** 5 minutes.'), [
    { title: '', text: '**Preheat** the oven to 180C.' }, { title: '', text: '**Cook** for 10 minutes.' }, { title: 'Rest the meat', text: '5 minutes.' }]);
});

test('lines a PDF broke in two', () => {
  assert.deepEqual(shape('• 200 g flour, plus extra for\ndusting\n• 2 eggs'), [['', ['flour', 'eggs']]]);
  assert.deepEqual(steps('Den Ofen vorheizen und die\nKartoffeln schälen.\nAlles kochen.').map((s) => s.text), ['Den Ofen vorheizen und die Kartoffeln schälen.', 'Alles kochen.']);
  assert.deepEqual(steps('Heat the oven and grease a\n20 cm tin.\nBake.').map((s) => s.text), ['Heat the oven and grease a 20 cm tin.', 'Bake.']);
  assert.deepEqual(steps('STEP 1\nBake for\n20\nminutes.\nSTEP 2\nServe.').map((s) => s.text), ['Bake for 20 minutes.', 'Serve.']);
  assert.deepEqual(shape('•\n2 eggs\n•\nsalt'), [['', ['eggs', 'salt']]]);
});

test('bullets and numbers without a space, and keycaps', () => {
  assert.deepEqual(groups('•2 eggs\n•200g flour\n•salt')[0].items.map((i) => [i.qty, i.unit, i.name]), [['2', '', 'eggs'], ['200', 'g', 'flour'], ['', '', 'salt']]);
  assert.deepEqual(groups('-2 eggs\n-1.5 cups milk')[0].items.map((i) => i.qty), ['2', '1.5']);
  assert.equal(groups('1.5 cups milk\n2 eggs')[0].items[0].qty, '1.5');
  for (const t of ['1.Mix the flour.\n2.Bake.', '1\uFE0F\u20E3 Mix the flour.\n2\uFE0F\u20E3 Bake.', '1.\nMix the flour.\n2.\nBake.'])
    assert.deepEqual(steps(t).map((s) => s.text), ['Mix the flour.', 'Bake.'], JSON.stringify(t));
});

test('nothing, or only a heading, gives nothing', () => {
  for (const t of ['', '  \n\n', null, 'Ingredients', '---']) {
    const r = parsePastedRecipe(t);
    assert.deepEqual([groupRows(r.rows), r.steps], [[], []]);
  }
});

test('a decimal comma is a decimal, thousands are left alone', () => {
  assert.deepEqual(parseIngredientLine('1,5 kg farina'), { qty: '1.5', unit: 'kg', name: 'farina', note: '' });
  for (const l of ['1,5 - 2,5 kg Mehl', '1,5-2,5 kg Mehl']) assert.deepEqual(parseIngredientLine(l), { qty: '1.5-2.5', unit: 'kg', name: 'Mehl', note: '' }, l);
  assert.equal(parseIngredientLine('1,000 g flour').qty, '');
  assert.deepEqual(parseIngredientLine('Meat broth, only if needed'), { qty: '', unit: '', name: 'Meat broth', note: 'only if needed' });
  assert.equal(parseIngredientLine('200 g peeled tomatoes, squeezed and blended').name, 'peeled tomatoes');
});

/**
 * A recipe an AI reads in keeps its language (TraceApps/cooktrace#127): the
 * picture, file, PDF and cookbook imports and the server's web page fallback
 * all send the same rule, and Trace is told the same in its own words.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { KEEP_LANGUAGE } from '../server/lib/import-language.js';
import { aiExtractRecipe } from '../server/lib/recipe-ai-fallback.js';
import { TOOLS } from '../src/lib/aiChat.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('every import dialog that asks an AI sends the rule', () => {
  const dir = '../src/components/recipe/';
  const asking = readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith('.svelte') && /\bcallAI\(/.test(read(dir + f)));
  assert.deepEqual(asking.sort(), ['BulkFileImportDialog.svelte', 'CookbookImportDialog.svelte', 'FileImportDialog.svelte']);
  for (const f of asking) assert.match(read(dir + f), /Rules:[^`]*\$\{KEEP_LANGUAGE\}[^`]*`;/, f);
  // And beside the recipe: once for each way one is sent.
  const beside = (f) => read(dir + f).match(/(import|recipe|below|page)[^\n]*\. \$\{KEEP_LANGUAGE\}/g)?.length;
  assert.deepEqual(asking.map(beside), [1, 3, 3]);
});

test('the web page fallback sends it, and a recipe comes back as written', async () => {
  let sent;
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      sent = JSON.parse(raw);
      const recipe = { name: 'Kartoffelsuppe', ingredients: [{ name: '', items: [{ qty: '2', unit: 'tbsp', name: 'Butter' }] }], steps: [{ text: 'Kartoffeln schälen.' }] };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(recipe) } }] }));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const r = await aiExtractRecipe('<p>Kartoffelsuppe</p>', 'https://example.com/r', { provider: 'custom', model: 'm', baseUrl: `http://127.0.0.1:${srv.address().port}`, allowPrivate: true });
    for (const role of ['system', 'user']) assert.ok(sent.messages.find((m) => m.role === role).content.includes(KEEP_LANGUAGE), role);
    assert.equal(r.name, 'Kartoffelsuppe');
    assert.equal(r.steps[0].text, 'Kartoffeln schälen.');
  } finally { srv.close(); }
});

test('Trace keeps it too, unless asked to translate', () => {
  assert.match(TOOLS.find((t) => t.name === 'create_recipe').description, /own language unless the user asks for a translation/);
  assert.match(read('../src/components/ai/Trace.svelte'), /photo of a cookbook page[^\n]*own language unless the user asks for another/);
  assert.match(read('../src/components/ai/Trace.svelte'), /dictates a recipe[^\n]*in the language they spoke/);
  assert.match(read('../server/lib/mcp/tools/create-recipe.js'), /own language unless the user asks for a translation/);
});

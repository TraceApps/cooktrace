/**
 * #114: Trace could read the pantry but not change an item, so "translate
 * my pantry to English" read it and stopped. update_pantry_items changes
 * name, brand, notes or category of many items in one call, only the
 * fields given.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

test('Trace offers update_pantry_items, and runs it', () => {
  const chat = read('../src/lib/aiChat.js');
  assert.match(chat, /name: 'update_pantry_items'/);
  assert.match(chat, /pantry_id:\s+\{ type: 'integer'/);
  const trace = read('../src/components/ai/Trace.svelte');
  const handler = trace.slice(trace.indexOf("case 'update_pantry_items'"), trace.indexOf("case 'set_pantry_stock'"));
  assert.match(handler, /args\.items\.slice\(0, 100\)/, 'at most 100 at once');
  assert.match(handler, /NtApi\.updatePantryItem\(id, patch\)/, 'only the fields given');
  assert.match(handler, /return \{ ok: failed\.length === 0, changed, failed \};/);
});

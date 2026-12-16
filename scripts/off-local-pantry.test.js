/**
 * The Pantry on a CookTrace server with a local Open Food Facts mirror
 * (OFF_LOCAL_DB, as NutriTrace has had since nutritrace#22): the app's own
 * search and barcode code, through the real /api/proxy route, answered by a
 * small parquet mirror with the stock snapshot's columns.
 *
 *   - Name search keeps to the Search Country, and for the United States and
 *     Canada the country's own barcodes come first (nutritrace#363).
 *   - A mirror hit carries what the label says, so allergens, traces and the
 *     origin flag show as they do from the live service.
 *   - A mirror file without countries searches every country and says so.
 *   - Air-gapped (OFF_LOCAL_ONLY), nothing goes to Open Food Facts: a miss is
 *     a miss, and sharing a product is refused with its own message.
 *
 * OFF_LOCAL_ONLY is on for the whole file and DNS lookups are trapped, so a
 * request that slipped past the mirror is recorded and fails rather than
 * reaching the internet.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import dns from 'node:dns/promises';

const outbound = [];
dns.lookup = async (host) => { outbound.push(host); throw new Error('no network in tests'); };

const serverRequire = createRequire(new URL('../server/package.json', import.meta.url));
let DuckDBInstance = null, express = null;
try {
  ({ DuckDBInstance } = await import('../server/node_modules/@duckdb/node-api/lib/index.js'));
  express = serverRequire('express');
} catch { /* skipped below */ }
const skip = !DuckDBInstance && 'server packages are not installed here';

const dir = mkdtempSync(join(tmpdir(), 'ct-off-mirror-'));
// code, brand, popularity, countries, allergens, nova, nutriscore, origins
const ROWS = [
  ['818290011421',  'Chobani',  100, ['en:united-states'], ['en:milk'], 1, 'a', ['en:united-states']],
  ['4056489123456', 'Pilos',    900, ['en:germany', 'en:united-states'], ['en:milk'], 1, 'b', ['en:greece']],
  ['4056489999999', 'Milbona',  800, ['en:germany'], ['en:milk'], 1, 'b', []],
  ['5012345678900', 'Brooklea', 700, ['en:united-kingdom'], ['en:milk'], 1, 'b', []],
  ['689544001454',  'Fage',     500, ['en:united-states', 'en:france'], ['en:milk'], 1, 'a', ['en:greece']],
  ['070470003023',  'Yoplait',  300, ['en:united-states', 'en:canada'], ['en:milk'], 3, 'c', []],
];
async function makeParquet(file, { countries = true } = {}) {
  const inst = await DuckDBInstance.create(':memory:');
  const conn = await inst.connect();
  const list = a => a.length ? `[${a.map(x => `'${x}'`).join(', ')}]` : 'CAST([] AS VARCHAR[])';
  const val = ([code, brand, pop, cs, al, nova, ns, orig]) =>
    `('${code}', [{'lang': 'en', 'text': 'Greek Yogurt Plain'}], '${brand}', ${pop}, ${list(al)}, CAST([] AS VARCHAR[]), ` +
    `[{'lang': 'en', 'text': 'Milk, live cultures'}], CAST(${nova} AS INTEGER), '${ns}', ${list(orig)}, CAST(0.6 AS FLOAT)` +
    `${countries ? `, ${list(cs)}` : ''})`;
  await conn.run(`COPY (SELECT * FROM (VALUES ${ROWS.map(val).join(', ')}) AS t(code, product_name, brands, popularity_key,
    allergens_tags, traces_tags, ingredients_text, nova_group, nutriscore_grade, origins_tags, completeness${countries ? ', countries_tags' : ''}))
    TO '${file}' (FORMAT PARQUET)`);
  conn.closeSync(); inst.closeSync();
}

// The app's fetch goes to the real proxy route on a local port.
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
const realFetch = globalThis.fetch;
let base = null, server = null;
const asked = [];
const askedFull = [];
globalThis.fetch = (url, opts) => {
  const u = new URL(String(url), 'http://app.test');
  asked.push(u.searchParams.get('url'));
  askedFull.push(u.pathname + u.search);
  return realFetch(base + u.pathname + u.search, opts);
};
after(() => server?.close());

async function start(file) {
  process.env.OFF_LOCAL_DB = file;
  process.env.OFF_LOCAL_ONLY = '1';
  const off = await import('../server/lib/off-local.js');
  await off.primeFromStartup?.();
  const { default: proxy } = await import('../server/routes/proxy.js');
  const app = express();
  app.use('/api/proxy', proxy);
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  return off;
}

const pantry = await import('../src/lib/off.js');
const { settingPrefix } = await import('../src/lib/setting-key.js');
const { cleanCodes } = await import('../src/lib/allergens.js');
function setCountry(c) {
  store.clear();
  store.set(settingPrefix() + 'offSearchLanguage', JSON.stringify('en'));
  if (c) store.set(settingPrefix() + 'offSearchCountry', JSON.stringify(c));
}

let off;
test('the Pantry search keeps to the Search Country, US barcodes first', { skip }, async () => {
  const file = join(dir, 'off.parquet');
  await makeParquet(file);
  off = await start(file);
  setCountry('United States');
  const us = await pantry.searchByName('greek yogurt');
  assert.deepEqual(us.map(i => i.brand), ['Fage', 'Yoplait', 'Chobani', 'Pilos'],
    'Milbona and Brooklea are not sold in the US; the German packaging comes after the US barcodes');
  assert.equal(us.countryDropped, undefined);
  assert.match(asked.at(-1), /countries%3A%22en%3Aunited-states%22|countries:"en:united-states"/);

  // Germany: only the filter (imports are the norm there), by quality as before.
  setCountry('Germany');
  assert.deepEqual((await pantry.searchByName('greek yogurt')).map(i => i.brand).sort(), ['Milbona', 'Pilos']);
  // World: every product.
  setCountry(null);
  assert.equal((await pantry.searchByName('greek yogurt')).length, 6);
});

test('a mirror hit shows allergens and origin as the live service does, and carries NOVA and Nutri-Score', { skip }, async () => {
  setCountry('United States');
  const fage = (await pantry.searchByName('greek yogurt')).find(i => i.brand === 'Fage');
  assert.deepEqual(fage.allergens, cleanCodes(['en:milk']));
  assert.deepEqual(fage.traces, []);
  assert.equal(fage.allergens_source, 'label');
  assert.equal(fage.nova, 1);
  assert.equal(fage.nutriscore, 'a');
  assert.equal(fage.originTag, 'en:greece');
  assert.ok(Math.abs(fage.completeness - 0.6) < 1e-6);

  // A scan: a 12-digit UPC is found under its EAN-13 form.
  const scanned = await pantry.lookupBarcode('818290011421');
  assert.equal(scanned.brand, 'Chobani');
  assert.deepEqual(scanned.allergens, cleanCodes(['en:milk']));
  assert.equal(scanned.nova, 1);
});

test('air-gapped, a product the mirror lacks is not found, and nothing is asked of Open Food Facts', { skip }, async () => {
  // The proxy's own answer: the mirror's clean "not found", not a failed
  // trip to the internet.
  const r = await realFetch(`${base}/api/proxy?url=${encodeURIComponent('https://world.openfoodfacts.org/api/v3/product/3017620422003?lc=en')}`);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, 0);
  assert.equal(await pantry.lookupBarcode('3017620422003'), null);
  setCountry(null);
  assert.deepEqual(await pantry.searchByName('zzzz nothing'), []);
  assert.deepEqual(outbound, [], 'nothing was looked up');
});

test('Refresh from OFF asks past the mirror; air-gapped, the mirror still answers', { skip }, async () => {
  askedFull.length = 0;
  const live = await pantry.lookupBarcode('818290011421', { live: true });
  assert.match(askedFull.at(-1), /&live=1$/);
  assert.equal(live.brand, 'Chobani', 'air-gapped, live=1 is answered from the mirror');
  await pantry.lookupBarcode('818290011421');
  assert.doesNotMatch(askedFull.at(-1), /live=1/, 'a scan reads the mirror');
  const sheet = readFileSync(new URL('../src/components/pantry/PantryItemSheet.svelte', import.meta.url), 'utf8');
  assert.match(sheet, /on:click=\{\(\) => downloadFromOFF\(\{ live: true \}\)\}/, 'the button asks live');
  assert.match(sheet, /if \(\$offEnabled\) downloadFromOFF\(\);/, 'a scan does not');
  const proxy = readFileSync(new URL('../server/routes/proxy.js', import.meta.url), 'utf8');
  assert.match(proxy, /const wantLive = req\.query\.live === '1' && !isLocalOffOnly\(\);\n\s+if \(isLocalOffEnabled\(\) && isApiHost && !wantLive\)/);
  assert.deepEqual(outbound, []);
});

test('a mirror file without countries searches every country and says so', { skip }, async () => {
  const file = join(dir, 'no-countries.parquet');
  await makeParquet(file, { countries: false });
  await off.closeForTests?.();
  process.env.OFF_LOCAL_DB = file;
  const fresh = await import('../server/lib/off-local.js?nocountries');
  // The proxy holds the first module instance; ask the fresh one directly,
  // then check the Pantry reads its answer the same way.
  const r = await fresh.searchByName('greek yogurt +countries:"en:united-states"', { pageSize: 20 });
  assert.equal(r.country_ignored, true);
  assert.equal(r.hits.length, 6);
  const saved = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    setCountry('United States');
    const items = await pantry.searchByName('greek yogurt');
    assert.equal(items.countryDropped, true);
    assert.deepEqual(items.slice(0, 3).map(i => i.brand).sort(), ['Chobani', 'Fage', 'Yoplait'], 'US barcodes still first');
  } finally {
    globalThis.fetch = saved;
  }
});

test('air-gapped, sharing to Open Food Facts is refused with its own message', async () => {
  // What the app does with the server's refusal: its own message, not
  // "Open Food Facts could not be reached".
  const saved = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'OFF contributions are disabled on this server (air-gap mode).', kind: 'off_local_only' }),
    { status: 403, headers: { 'content-type': 'application/json' } });
  let err = null;
  try {
    await pantry.contributeToOFF({ name: 'Greek Yogurt', barcode: '3017620422003' }, { offUsername: 'me', offPassword: 'pw' });
  } catch (e) { err = e; } finally { globalThis.fetch = saved; }
  assert.equal(err?.kind, 'off_local_only');
  assert.equal(pantry.offShareMessage(err, k => k), 'off_share.air_gap');
  const route = readFileSync(new URL('../server/routes/off-contribute.js', import.meta.url), 'utf8');
  assert.match(route, /router\.post\('\/contribute'[^\n]*\n\s+if \(isLocalOffOnly\(\)\) \{\n\s+return res\.status\(403\)\.json\(\{[^\n]*kind: 'off_local_only' \}\);/);
  const en = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8'));
  assert.ok(en.off_share.air_gap);
});

test('Settings learns the mirror is on, and shows its panel in Food Sources', () => {
  const cfg = readFileSync(new URL('../server/routes/app-config.js', import.meta.url), 'utf8');
  assert.match(cfg, /const off_local = !!process\.env\.OFF_LOCAL_DB;/);
  assert.match(cfg, /off_local,\n\s+off_local_only,/);
  const stores = readFileSync(new URL('../src/stores/settings.js', import.meta.url), 'utf8');
  assert.match(stores, /envLocks = writable\(\{[^}]*off_local: false, off_local_only: false/);
  const page = readFileSync(new URL('../src/components/settings/SettingsFoodSources.svelte', import.meta.url), 'utf8');
  assert.match(page, /<OffMirrorPanel licensesUrl="https:\/\/github\.com\/TraceApps\/cooktrace\/blob\/main\/LICENSES\.md" \/>/);
  const index = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(index, /router\.use\('\/api\/off-local', +offLocalRoutes\);/);
  assert.match(index, /startOffLocalScheduler\(\)/);
});

test('a clearly better name match keeps its place; own barcodes first among equals', async () => {
  // A public-search page (scores as Open Food Facts sends them); the mirror
  // sends the same _score (2 for a name that starts with the query, 1 else).
  const saved = globalThis.fetch;
  const page = (hits) => async () => new Response(JSON.stringify({ hits, count: hits.length }), { status: 200, headers: { 'content-type': 'application/json' } });
  const p = (code, name, score) => ({ code, product_name: name, brands: 'B', _score: score, nutriments: {} });
  setCountry('United States');
  try {
    globalThis.fetch = page([p('4056489123456', 'Milk', 2), p('070470003023', 'Chocolate Milk', 1)]);
    assert.deepEqual((await pantry.searchByName('milk')).map(i => i.name), ['Milk', 'Chocolate Milk'],
      'the better match first, though only the second is a US barcode');
    globalThis.fetch = page([p('4056489123456', 'Milk Whole', 10), p('070470003023', 'Milk Whole', 9.5)]);
    assert.deepEqual((await pantry.searchByName('milk')).map(i => i.barcode), ['070470003023', '4056489123456'],
      'as good a match: the US barcode first');
  } finally {
    globalThis.fetch = saved;
  }
});

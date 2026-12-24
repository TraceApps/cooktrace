/**
 * TraceApps/nutritrace#355, the same search in CookTrace: with a Search
 * Country set, the Pantry's Open Food Facts search came back empty.
 * search-a-licious no longer has a `countries_tags` field (it is
 * `countries`, filled from countries_tags) and refused the whole query with
 * a 400, which showed as no results. The query now names `countries`; if
 * Open Food Facts refuses the country filter again, the same search runs
 * without it and says so; and a search that gets no answer is said in the
 * Pantry instead of looking like no results. Against replies recorded from
 * search.openfoodfacts.org (scripts/fixtures/off-355-country.json), never the
 * live service.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fx = JSON.parse(readFileSync(new URL('./fixtures/off-355-country.json', import.meta.url), 'utf8'));
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
let mode = 'index';
const asked = [];
// The app's /api/proxy passes Open Food Facts' status through.
globalThis.fetch = async (url) => {
  const target = new URL(new URL(String(url), 'http://app.test').searchParams.get('url'));
  const q = target.searchParams.get('q') || '';
  asked.push(q);
  let rec;
  if (mode === 'down') rec = { status: 503, body: { error: 'Upstream 503' } };
  else if (mode === 'limited') rec = { status: 429, body: { error: 'Upstream 429' } };
  else if (/\+\w+:"en:/.test(q) && (mode === 'refuse' || q.includes('countries_tags:'))) rec = fx.old_field;
  else if (q.includes('countries:"en:brazil"')) rec = fx.new_field;
  else if (q.includes('countries:')) rec = fx.other_country;
  else rec = fx.world;
  return new Response(JSON.stringify(rec.body), { status: rec.status, headers: { 'content-type': 'application/json' } });
};

const { searchByName, offSearchUrl, offRetryWithoutCountry, OFF_COUNTRY_FIELD, luceneEscape } = await import('../src/lib/off.js');
const { settingPrefix } = await import('../src/lib/setting-key.js');

async function search(country, m = 'index') {
  store.clear();
  store.set(settingPrefix() + 'offSearchLanguage', JSON.stringify('pt'));
  if (country) store.set(settingPrefix() + 'offSearchCountry', JSON.stringify(country));
  mode = m;
  asked.length = 0;
  return searchByName('leite ninho');
}

test('the recorded index refuses countries_tags and filters by countries', () => {
  assert.equal(fx.old_field.status, 400);
  assert.match(fx.old_field.body.errors[0].description, /Search field 'countries_tags' not found in index config/);
  assert.ok(fx.new_field.body.count > 0);
  assert.equal(fx.other_country.body.count, 0, 'another country really filters');
});

test('the country goes in as the field the index has', () => {
  assert.equal(OFF_COUNTRY_FIELD, 'countries');
  const q = new URL(offSearchUrl('leite ninho', { country: 'en:brazil', lang: 'pt' })).searchParams.get('q');
  assert.equal(q, 'leite ninho +countries:"en:brazil"');
  for (const s of [400, 404, 422]) assert.equal(offRetryWithoutCountry(s), true, String(s));
  for (const s of [429, 500, 503]) assert.equal(offRetryWithoutCountry(s), false, String(s));
});

test("with Brazil set, the Pantry finds Brazil's products in one request", async () => {
  const items = await search('Brazil');
  assert.deepEqual(asked, ['leite ninho +countries:"en:brazil"']);
  assert.ok(items.length > 0);
  assert.equal(items.countryDropped, undefined);
});

test('a country refused again: the same search without it, said so', async () => {
  const items = await search('Brazil', 'refuse');
  assert.deepEqual(asked, ['leite ninho +countries:"en:brazil"', 'leite ninho']);
  assert.ok(items.length > 0);
  assert.equal(items.countryDropped, true);
});

test('World sends no country', async () => {
  const items = await search('World');
  assert.deepEqual(asked, ['leite ninho']);
  assert.ok(items.length > 0);
});

test('no answer throws (a failed search), and is not asked again', async () => {
  for (const m of ['down', 'limited']) {
    await assert.rejects(search('Brazil', m), m);
    assert.equal(asked.length, 1, m);
  }
});

test("what was typed is escaped, as NutriTrace does, so it can't be refused as a bad query", () => {
  assert.equal(luceneEscape('12" pizza'), '12\\" pizza');
  assert.equal(luceneEscape('brand:nestle (light)'), 'brand\\:nestle \\(light\\)');
  assert.equal(luceneEscape('M&&M || x'), 'M\\&\\&M \\|\\| x');
  const q = new URL(offSearchUrl('12" pizza', { country: 'en:brazil' })).searchParams.get('q');
  assert.equal(q, '12\\" pizza +countries:"en:brazil"', "a stray quote can't close the country filter's");
  // The same function as NutriTrace's src/lib/off-map.js.
  const src = readFileSync(new URL('../src/lib/off.js', import.meta.url), 'utf8');
  assert.match(src, /\.replace\(\/\[\+\\-!\(\)\{\}\\\[\\\]\^"~\*\?:\\\\\\\/\]\/g, '\\\\\$&'\)/);
});

test('the Pantry settles each source and names the one that failed', () => {
  const p = readFileSync(new URL('../src/routes/Pantry.svelte', import.meta.url), 'utf8');
  assert.match(p, /await Promise\.allSettled\(\[/);
  assert.match(p, /failedSources = \{ off: why\(offR\), usda: why\(usdaR\), nt: why\(ntR\) \};/);
  assert.match(p, /offCountryDropped = !!offResults\.countryDropped;/);
  assert.match(p, /\{#if failedSources\[searchSource\]\}[\s\S]{0,200}cloud_off[\s\S]{0,120}pantry\.external\.search_failed/);
  assert.equal((p.match(/pantry\.external\.not_searched/g) || []).length, 2, 'with and without results in All');
  assert.equal((p.match(/pantry\.external\.off_country_dropped/g) || []).length, 2, 'All and OFF alone');
  // With sources pinned, only the ones picked are named.
  assert.match(p, /\.filter\(k => failedSources\[k\] && \(searchSource !== 'all' \|\| \(pinnedSources, _isSourceActive\(k\)\)\)\)/);
  assert.match(p, /\$: _offCountryNote = offCountryDropped && \(searchSource !== 'all' \|\| \(pinnedSources, _isSourceActive\('off'\)\)\);/);
  // A search that answers late leaves the newer one alone.
  assert.match(p, /const seq = \+\+_searchSeq;/);
  assert.match(p, /const settled = await Promise\.allSettled\(\[[\s\S]*?\]\);\n\s+if \(seq !== _searchSeq\) return;/);
  assert.match(p, /finally \{\n\s+if \(seq === _searchSeq\) externalLoading = false;/);
  // USDA refusing the key is named as the reason.
  assert.match(p, /\(r\.reason\?\.status === 401 \|\| r\.reason\?\.status === 403\) \? 'key' : true/);
  assert.match(p, /failedSources\[searchSource\] === 'key' \? \$_\('pantry\.external\.usda_key_refused'\)/);
  // USDA and NutriTrace throw on no answer too, so they're named the same way.
  for (const f of ['../src/lib/usda.js', '../src/lib/nt-foods.js']) {
    assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /if \(!res\.ok\) throw Object\.assign\(new Error\(/, f);
  }
  const en = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8')).pantry.external;
  assert.match(en.search_failed, /\{source\}/);
  assert.match(en.not_searched, /\{sources\}/);
  assert.match(en.off_country_dropped, /Search Country/);
  assert.match(en.usda_key_refused, /API key/);
});

test('the search sends only what Open Food Facts takes: it refuses the rest (422)', () => {
  const sent = [...new URL(offSearchUrl('hummus', { country: 'en:brazil', lang: 'pt', page: 2 })).searchParams.keys()];
  assert.deepEqual(sent.sort(), ['langs', 'page', 'page_size', 'q']);
});

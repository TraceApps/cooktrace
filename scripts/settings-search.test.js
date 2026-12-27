/**
 * Every setting can be found by its own name in the Settings search.
 *
 * The search looks through the labels listed in src/lib/setting-labels.js, in
 * the app's language, and the extra words in SECTION_KEYWORDS. This reads
 * every setting label and heading in each section's component and checks the
 * list holds it, so a new setting can't be left out of the search.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SETTING_LABELS, sectionMatches } from '../src/lib/setting-labels.js';
import { NUTRIMENTS } from '../src/lib/nutriments.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const page = read('routes/Settings.svelte');
const en = JSON.parse(read('i18n/en.json'));
const text = (key) => key.split('.').reduce((o, k) => o?.[k], en);

// The classes a setting's name, or a heading over settings, is written in.
const LABEL = /(?:setting-label|setting-subhead|sub-label|form-label|auto-bk-title|auto-bk-label|label-main|editor-card-title|security-label|row-label|auto-share-title|um-section-label|nut-group-label|merge-option-title|merge-title|storage-title|storage-header|support-subhead|opt-label|variant-mode-legend|variant-mode-title|um-role-label)\b/;

// Written in one of those classes, but not the name of a setting.
const NOT_A_SETTING = new Set([
  'settings_api_tokens_ct.intro_dev',         // part of a sentence
  'settings_api_tokens_ct.intro_middle',
  'settings_api_tokens_ct.intro_see',
  'settings_api_tokens_ct.intro_before',
  'settings_api_tokens_ct.empty.title',       // "No tokens yet"
  'settings_webhooks.empty.title',
  'settings_trace_ct.base_url_desc',          // a line under a setting
  'settings_email_ct.hint',
  'settings_backup_ui.preparing',             // shown while the button works
  'common.signing_out',
  'settings_server_connection_ui.upload_complete',
  'settings_server_connection_ui.upload_with_issues',
  'updates.server.headline',                  // news about a release
  'settings_auth_extra.user_mgmt_required',   // why the section is empty
  'settings_auth_extra.admin_only',
  'settings_kitchens_ct.um_required',
  'settings_import_nt.federation_disabled',
]);

/** Section to the source of its component and of the components inside it. */
function sections() {
  const imports = (src, dir) => Object.fromEntries([...src.matchAll(/import (\w+)\s+from '(\.[^']+\.svelte)'/g)]
    .map(([, name, path]) => [name, new URL(path, `file:///${dir}/`).pathname.slice(1)]));
  const used = (path, seen = new Set()) => {
    if (seen.has(path)) return seen;
    seen.add(path);
    const src = read(path);
    const known = imports(src, path.replace(/\/[^/]+$/, ''));
    for (const [, name] of src.matchAll(/<([A-Z]\w+)\b/g)) {
      if (/^components\/(settings|two-step|household)\//.test(known[name] || '')) used(known[name], seen);
    }
    return seen;
  };
  const top = imports(page, 'routes');
  const map = page.match(/const SECTION_COMPONENTS = \{([\s\S]*?)\n  \};/)[1];
  return Object.fromEntries([...map.matchAll(/^    (\w+):\s+(\w+),/gm)]
    .map(([, section, name]) => [section, [...used(top[name])].map(read)]));
}

/** The keys written as labels in a component. */
function labels(src) {
  const markup = src.replace(/<!--[\s\S]*?-->/g, '').split('<style')[0];
  const keys = [];
  for (const [, body] of markup.matchAll(new RegExp(`class="[^"]*?(?:^|[ "]|)${LABEL.source}[^"]*"([^<]*(?:<span class="material-symbols[^<]*</span>[^<]*)?)`, 'g'))) {
    for (const [, key] of body.matchAll(/\$_\('([\w.]+)'/g)) keys.push(key);
  }
  // Rows and cards that get their name from the script or a prop.
  for (const [, key] of markup.matchAll(/(?:\{ key: '\w+', label: |\bokLabel=\{)\$_\('([\w.]+)'/g)) keys.push(key);
  return keys.filter((k) => !NOT_A_SETTING.has(k));
}

test('every setting can be found by its name in the Settings search', () => {
  const found = Object.entries(sections());
  assert.ok(found.length >= 22, 'found the sections');
  const missing = [];
  let count = 0;
  for (const [section, sources] of found) for (const src of sources) for (const key of labels(src)) {
    count += 1;
    if (!SETTING_LABELS[section]?.includes(key)) missing.push(`${section}: '${key}'`);
  }
  assert.ok(count > 180, `found the labels (${count})`);
  assert.deepEqual([...new Set(missing)], [], `Add these to src/lib/setting-labels.js:\n${missing.join('\n')}`);
});

test('the list holds only names the section really shows', () => {
  const all = sections();
  for (const [section, keys] of Object.entries(SETTING_LABELS)) {
    assert.equal(new Set(keys).size, keys.length, `${section} lists nothing twice`);
    for (const key of keys) {
      assert.ok(all[section]?.some((src) => src.includes(`'${key}'`)), `${section}: ${key} is no longer there, take it out of src/lib/setting-labels.js`);
      assert.equal(typeof text(key), 'string', `${key} is in en.json`);
    }
  }
});

test('the search finds a setting by its full name, in any language', () => {
  for (const [section, keys] of Object.entries(SETTING_LABELS)) for (const key of keys) {
    assert.ok(sectionMatches(section, text(key).toLowerCase(), text), `${section} is found by "${text(key)}"`);
  }
  const es = JSON.parse(read('i18n/es.json'));
  const t = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? text(key);
  const name = t('settings_page.appearance.start_page');
  assert.notEqual(name, text('settings_page.appearance.start_page'), 'there is a Spanish name');
  assert.ok(sectionMatches('appearance', name.toLowerCase(), t));
  for (const n of NUTRIMENTS) assert.ok(sectionMatches('nutrition', n.label.toLowerCase(), text), `${n.label} is found`);
  assert.ok(!sectionMatches('about', 'start page', text));
});

test('the Settings page uses the list', () => {
  assert.match(page, /sectionMatches\(key, query, \$_\)/);
});

test('every language the app offers can be searched for by its English name', () => {
  const line = page.slice(page.indexOf('const SECTION_KEYWORDS = {')).match(/^ {4}regional:\s*\[(.*)\]/m)[1];
  const kw = [...line.matchAll(/'([^']*)'/g)].map((m) => m[1]);
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  const offered = [...read('i18n/index.js').matchAll(/register\('([a-z]{2})'/g)].map(m => m[1]);
  assert.ok(offered.length > 4, 'read the languages');
  for (const code of offered) if (code !== 'en') assert.ok(kw.includes(names.of(code).toLowerCase()), `${names.of(code)} isn't in the regional keywords`);
});

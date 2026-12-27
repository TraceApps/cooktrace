/**
 * The app and the public recipe page are drawn once their texts are in
 * (textsReady in src/i18n/index.js): drawn before, they showed the texts'
 * names, such as routes.diary.title. A language file that fails or hangs
 * never keeps the page from opening.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { get } from 'svelte/store';
import { init, locale, register, waitLocale, _ } from 'svelte-i18n';
import { textsReady } from '../src/i18n/index.js';

const later = (value, ms = 30) => () => new Promise((resolve) => setTimeout(() => resolve({ default: value }), ms));

test('waits for the texts, but not for ones that hang or fail', async () => {
  // The app's own files can't load here (JSON in Node), so languages of the test's own.
  register('xa', later({ hello: 'Hei' }));
  init({ fallbackLocale: 'xa', initialLocale: 'xa' });
  await textsReady();
  assert.equal(get(_)('hello'), 'Hei');

  register('xb', () => new Promise(() => {}));
  locale.set('xb');
  const start = Date.now();
  await textsReady(60);
  assert.ok(Date.now() - start < 2000);

  // Its file fails, and so does English's here: the page still opens.
  await locale.set(null);
  register('xc', () => Promise.reject(new Error('gone')));
  Promise.resolve(init({ fallbackLocale: 'xa', initialLocale: 'xc' })).catch(() => {});
  await assert.rejects(waitLocale());
  await textsReady();
});

test('main.js draws nothing before the texts', () => {
  const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const mounts = [...src.matchAll(/new (App|PublicRecipePage)\(/g)];
  assert.equal(mounts.length, 2);
  for (const m of mounts) assert.match(src.slice(0, m.index).split('\n').slice(-4).join('\n'), /textsReady\(\)/, m[1]);
});

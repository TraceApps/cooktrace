/**
 * A recipe's picture, changed or removed in the Android app, is saved.
 *
 * The phone's recipe save merged the stored row with the edit and then read
 * img_url first, so the stored picture always won over the one the editor
 * sent (imgUrl): a new picture showed in the editor, then vanished on save,
 * and never reached the server. Now the save takes the picture it was given,
 * kept under its stored address (lib/stored-image.js), and a save that only
 * shows the stored picture again (a rating, a favorite) leaves it alone.
 *
 * Runs the real api-native.js on the phone's real schema (scripts/android-sync).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as nodeModule from 'node:module';
import test from 'node:test';
import { originalOfCopy, storedImageUrl } from '../src/lib/stored-image.js';

const root = new URL('../', import.meta.url);
let skip = false;
try {
  const Database = createRequire(new URL('../server/package.json', import.meta.url))('better-sqlite3');
  new Database(':memory:').close();
  createRequire(new URL('../package.json', import.meta.url)).resolve('svelte/store');
  if (typeof nodeModule.register !== 'function') skip = 'needs module hooks';
} catch { skip = 'needs the server and app dependencies, built for this Node'; }

const SERVER = 'http://192.168.1.20:3003';
const OWN = 'https://app.cooktrace.local';
const COPY = `${OWN}/_capacitor_file_/data/user/0/com.cooktrace.app/files/image_cache/1j0ei94.png`;
const viaApp = url => `${OWN}/_server-media/${encodeURIComponent(url)}`;

function onPhone(code, server = SERVER) {
  const r = spawnSync(process.execPath, ['--import', './scripts/android-sync/register.mjs', '--input-type=module', '-e', `
    globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.dispatchEvent ??= () => true;
    globalThis.location = { origin: ${JSON.stringify(OWN)} };
    const store = new Map();
    Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i] ?? null, get length() { return store.size; } }, configurable: true });
    const dbn = await import('./src/lib/db-native.js');
    await dbn.dbInit();
    const { CtApiNative: api } = await import('./src/lib/api-native.js');
    const platform = await import('./scripts/android-sync/platform.mjs');
    const stored = async id => (await (await dbn.getDb()).query('SELECT img_url FROM recipes WHERE id = ?', [id])).values[0].img_url;
    const recipe = async (img) => (await api.createRecipe({ name: 'Bread', img_url: img, ingredients: [], steps: [] })).id;
    ${code}
  `], { cwd: root, encoding: 'utf8', env: { ...process.env, CT_SERVER: server } });
  const line = (r.stdout || '').split('\n').find(l => l.startsWith('RESULT '));
  if (!line) throw new Error(`phone run failed:\n${r.stdout}\n${r.stderr}`);
  return JSON.parse(line.slice(7));
}

test('the stored address of a shown picture', () => {
  const opts = { serverUrl: SERVER, imageMap: { '/uploads/a.png': COPY, [`${SERVER}/uploads/a.png`]: COPY } };
  assert.equal(storedImageUrl('', opts), '');
  assert.equal(storedImageUrl(null, opts), '');
  assert.equal(storedImageUrl('/uploads/b.png', opts), '/uploads/b.png');
  assert.equal(storedImageUrl(`${SERVER}/uploads/b.png`, opts), '/uploads/b.png', "the server's full address");
  globalThis.window = { location: { origin: OWN } };
  try {
    assert.equal(storedImageUrl(viaApp(`${SERVER}/uploads/b.png`), opts), '/uploads/b.png', 'through the app for a plain-HTTP server');
  } finally { delete globalThis.window; }
  assert.equal(storedImageUrl(COPY, opts), '/uploads/a.png', 'an offline copy');
  assert.equal(storedImageUrl(COPY.replace('1j0ei94', 'zzz'), opts), null, 'an offline copy the map does not know');
  assert.equal(storedImageUrl('https://site.example/wp-content/uploads/2024/x.jpg', opts),
    'https://site.example/wp-content/uploads/2024/x.jpg', "another site's uploads keep their address");
  assert.equal(storedImageUrl('http://other.example:3003/uploads/b.png', opts), 'http://other.example:3003/uploads/b.png');
  const local = `${OWN}/_capacitor_file_/data/user/0/com.cooktrace.app/files/uploads/x.jpg`;
  assert.equal(storedImageUrl(local, opts), local, 'a picture kept on the phone (Use Locally) is its own address');
  assert.equal(storedImageUrl(`${SERVER}/uploads/b.png`, { imageMap: {} }), `${SERVER}/uploads/b.png`, 'no server: as it is');
});

test("an offline copy of a recipe site's photo comes back as the site's address", () => {
  const site = 'https://site.example/wp-content/uploads/2024/x.jpg';
  const map = { '/wp-content/uploads/2024/x.jpg': COPY, [site]: COPY };
  assert.equal(originalOfCopy(COPY, map, SERVER), site);
  assert.equal(originalOfCopy(COPY, { '/uploads/a.png': COPY }, SERVER), '/uploads/a.png');
  assert.equal(originalOfCopy(COPY, {}, SERVER), null);
  // Cached while the server had another address: still its own path.
  assert.equal(originalOfCopy(COPY, { '/uploads/a.png': COPY, 'http://10.0.0.9:3003/uploads/a.png': COPY }, SERVER), '/uploads/a.png');
});

test('a new, removed or unchanged picture is saved as the editor said', { skip }, () => {
  const r = onPhone(`
    const out = {};
    // The editor's picker gives the server's full address of the upload.
    let id = await recipe('/uploads/old.png');
    await api.updateRecipe(id, { name: 'Bread', imgUrl: '${SERVER}/uploads/new.png' });
    out.newByAddress = await stored(id);
    // A plain-HTTP server's picture, shown through the app.
    id = await recipe('/uploads/old.png');
    await api.updateRecipe(id, { name: 'Bread', imgUrl: ${JSON.stringify(viaApp(`${SERVER}/uploads/new.png`))} });
    out.newViaApp = await stored(id);
    // Removed in the editor (imgUrl: null).
    id = await recipe('/uploads/old.png');
    await api.updateRecipe(id, { name: 'Bread', imgUrl: null });
    out.removed = await stored(id);
    // An import or other caller that names img_url.
    id = await recipe('/uploads/old.png');
    await api.updateRecipe(id, { name: 'Bread', img_url: '/uploads/imported.png' });
    out.byImgUrl = await stored(id);
    // A rating on the recipe view: the whole recipe, its picture shown by
    // its offline copy.
    platform.setImageMap({ '/uploads/old.png': ${JSON.stringify(COPY)}, '${SERVER}/uploads/old.png': ${JSON.stringify(COPY)} });
    id = await recipe('/uploads/old.png');
    const shown = await api.getRecipe(id);
    await api.updateRecipe(id, { ...shown, imgUrl: platform.resolveAssetUrl('/uploads/old.png'), rating: 4 });
    out.rated = await stored(id);
    // The editor showing the stored picture by its offline copy (imgUrl only).
    await api.updateRecipe(id, { name: 'Bread', imgUrl: ${JSON.stringify(COPY)} });
    out.copyUnchanged = await stored(id);
    // An import with Replace and no picture of its own keeps the recipe's.
    await api.updateRecipe(id, { name: 'Bread', img_url: null });
    out.importNoPicture = await stored(id);
    // A copy the map no longer knows: kept, never the phone-only path.
    platform.setImageMap({});
    await api.updateRecipe(id, { name: 'Bread', imgUrl: ${JSON.stringify(COPY)} });
    out.unknownCopy = await stored(id);
    // Stored by full address before: the same picture shown again stays as stored.
    id = await recipe('${SERVER}/uploads/old.png');
    await api.updateRecipe(id, { name: 'Bread', imgUrl: ${JSON.stringify(viaApp(`${SERVER}/uploads/old.png`))} });
    out.sameAgain = await stored(id);
    // No picture before, none after.
    id = await recipe(null);
    await api.updateRecipe(id, { name: 'Bread', imgUrl: '' });
    out.noneStillNone = await stored(id);
    // And the edit is queued for the server.
    out.pending = (await (await dbn.getDb()).query('SELECT sync_status FROM recipes WHERE id = ?', [id])).values[0].sync_status;
    console.log('RESULT ' + JSON.stringify(out));
  `);
  assert.equal(r.newByAddress, '/uploads/new.png', 'a new picture from the editor is saved');
  assert.equal(r.newViaApp, '/uploads/new.png');
  assert.equal(r.removed, null, 'a removed picture is removed');
  assert.equal(r.byImgUrl, '/uploads/imported.png');
  assert.equal(r.rated, '/uploads/old.png', 'a rating leaves the picture as stored');
  assert.equal(r.copyUnchanged, '/uploads/old.png', 'the offline copy of the stored picture leaves it as stored');
  assert.equal(r.importNoPicture, '/uploads/old.png', 'an import without a picture keeps the recipe its own');
  assert.equal(r.unknownCopy, '/uploads/old.png');
  assert.equal(r.sameAgain, `${SERVER}/uploads/old.png`);
  assert.equal(r.noneStillNone, null);
  assert.equal(r.pending, 'pending');
});

test('Use Locally: a picture kept on the phone is saved as its own address', { skip }, () => {
  const local = `${OWN}/_capacitor_file_/data/user/0/com.cooktrace.app/files/uploads/x.jpg`;
  const r = onPhone(`
    const id = await recipe(null);
    await api.updateRecipe(id, { name: 'Bread', imgUrl: ${JSON.stringify(local)} });
    console.log('RESULT ' + JSON.stringify(await stored(id)));
  `, '');
  assert.equal(r, local);
});

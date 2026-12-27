/**
 * local-backup.js — local-mode snapshot export/import for the Android
 * native app. When `getNativeMode() === 'local'` and no server is set,
 * the existing "Portable JSON Export" UI in Settings → Backup needs
 * to dump the on-device SQLite database (db-native.js), not the empty
 * IndexedDB shim. This module is the bridge.
 *
 * Snapshot shape:
 *   {
 *     format: 'cooktrace-local-snapshot',
 *     version: 1,
 *     created_at: 'ISO',
 *     tables: { recipes: [...rows], pantry_items: [...], ... },
 *     settings: { key: value, ... },
 *     images: { 'uploads/img_123.jpg': '<base64>', ... }   // optional
 *   }
 *
 * Images are walked out of @capacitor/filesystem's Data directory and
 * base64-encoded inline so a single .json file is fully portable. Large
 * libraries can opt out via { includeImages: false }.
 *
 * Round-trip is best-effort: import re-inserts every row with its
 * original id where possible (so cross-FK references survive), and
 * rewrites image paths if the platform reassigns file URIs.
 */

import { isNative } from './platform.js';
import { getDb, LOCAL_USER_ID } from './db-native.js';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { IMPORT_TABLES, exportTables, planImport } from './data-import.js';

const TABLES = [
  'recipes', 'pantry_items', 'cook_diary', 'shopping_list',
  'recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units',
  'cookbooks', 'recipe_cookbook_links', 'recipe_comments',
  'user_settings', 'ai_chat_history', 'recipe_revisions',
];

async function _selectAll(db, table) {
  const r = await db.query(`SELECT * FROM ${table}`, []);
  return r?.values || [];
}

/**
 * Dump the entire local DB to a single JSON object. Caller decides what
 * to do with it (download, share-sheet, save to Filesystem, etc.).
 *
 * @param {object} [opts]
 * @param {boolean} [opts.includeImages=true] base64-inline every file in
 *        the Data/uploads directory. Disable for a smaller dump.
 */
export async function exportLocalSnapshot(opts = {}) {
  if (!isNative) throw new Error('Local snapshot is only available in the Android app');
  const includeImages = opts.includeImages !== false;
  const db = await getDb();

  const tables = {};
  for (const t of TABLES) {
    try { tables[t] = await _selectAll(db, t); }
    catch (e) { tables[t] = { error: e.message || 'failed' }; }
  }

  // user_settings is in `tables` already (keyed list); also surface a
  // settings map for convenience.
  const settingsMap = {};
  for (const row of tables.user_settings || []) {
    if (row && row.key) settingsMap[row.key] = row.value;
  }

  const out = {
    format: 'cooktrace-local-snapshot',
    version: 1,
    created_at: new Date().toISOString(),
    tables,
    settings: settingsMap,
  };

  if (includeImages) {
    out.images = await _readUploads();
  }
  return out;
}

async function _readUploads() {
  const images = {};
  let entries;
  try {
    const list = await Filesystem.readdir({ path: 'uploads', directory: Directory.Data });
    entries = list?.files || [];
  } catch {
    return images;
  }
  for (const f of entries) {
    // f may be a string (older plugin) or { name, type } object.
    const name = typeof f === 'string' ? f : (f.name || '');
    if (!name) continue;
    try {
      const data = await Filesystem.readFile({
        path: `uploads/${name}`,
        directory: Directory.Data,
      });
      images[`uploads/${name}`] = typeof data?.data === 'string' ? data.data : '';
    } catch {}
  }
  return images;
}

/**
 * Apply a previously-exported snapshot to the local DB. Existing rows
 * with the same id are overwritten; new rows are inserted with their
 * original id where possible so cross-FK references in the dump
 * remain valid.
 *
 * Images: written back to Filesystem in the Data/uploads directory at
 * their original relative path. Existing files with the same name are
 * overwritten.
 */
/**
 * Build a ZIP backup of the local DB. Same data as exportLocalSnapshot
 * but split: `database.json` with every table, plus a real `uploads/`
 * directory with the image files (not base64-inlined). Easier to
 * inspect and to restore selectively than the single-JSON form.
 */
export async function exportLocalZip() {
  if (!isNative) throw new Error('Local backup ZIP is only available in the Android app');
  const JSZipMod = await import('jszip');
  const JSZip = JSZipMod.default || JSZipMod;
  const zip = new JSZip();

  // Tables + settings → database.json. Strip the images field so the
  // single-file fallback (JSON snapshot) and this ZIP form share the
  // same tables payload.
  const snapshot = await exportLocalSnapshot({ includeImages: false });
  zip.file('database.json', JSON.stringify({
    format: snapshot.format,
    version: snapshot.version,
    created_at: snapshot.created_at,
    tables: snapshot.tables,
    settings: snapshot.settings,
  }, null, 2));

  // Manifest with format identity + app version so future importers
  // can detect / migrate.
  zip.file('manifest.json', JSON.stringify({
    format: 'cooktrace-local-zip',
    version: 1,
    created_at: snapshot.created_at,
    tables: Object.keys(snapshot.tables || {}),
  }, null, 2));

  // Images as real files inside uploads/. Each entry's filename in
  // the snapshot.images map is already prefixed with `uploads/` so
  // we just write them through.
  let entries;
  try {
    const list = await Filesystem.readdir({ path: 'uploads', directory: Directory.Data });
    entries = list?.files || [];
  } catch {
    entries = [];
  }
  for (const f of entries) {
    const name = typeof f === 'string' ? f : (f.name || '');
    if (!name) continue;
    try {
      const data = await Filesystem.readFile({
        path: `uploads/${name}`,
        directory: Directory.Data,
      });
      const b64 = typeof data?.data === 'string' ? data.data : '';
      if (b64) zip.file(`uploads/${name}`, b64, { base64: true });
    } catch {}
  }

  return zip.generateAsync({ type: 'blob' });
}

/**
 * Restore from a ZIP previously produced by exportLocalZip. Inverse
 * of that function — reads database.json + every file under uploads/
 * back into the local DB and Filesystem.
 */
export async function importLocalZip(zipBlob) {
  if (!isNative) throw new Error('Local backup import is only available in the Android app');
  const JSZipMod = await import('jszip');
  const JSZip = JSZipMod.default || JSZipMod;
  const zip = await JSZip.loadAsync(zipBlob);

  const dbFile = zip.file('database.json');
  if (!dbFile) throw new Error('Not a CookTrace local backup ZIP (missing database.json)');
  const dbText = await dbFile.async('string');
  const snapshot = JSON.parse(dbText);
  if (snapshot.format !== 'cooktrace-local-snapshot') {
    throw new Error('Unrecognised backup format');
  }

  // Hydrate images sub-map back to base64 inlined (importLocalSnapshot
  // expects that shape).
  snapshot.images = snapshot.images || {};
  const imageFiles = [];
  zip.forEach((path) => { if (path.startsWith('uploads/')) imageFiles.push(path); });
  for (const path of imageFiles) {
    const entry = zip.file(path);
    if (!entry) continue;
    try { snapshot.images[path] = await entry.async('base64'); }
    catch {}
  }
  return importLocalSnapshot(snapshot);
}

export async function importLocalSnapshot(snapshot) {
  if (!isNative) throw new Error('Local snapshot import is only available in the Android app');
  if (!snapshot || snapshot.format !== 'cooktrace-local-snapshot') {
    throw new Error('Not a CookTrace local snapshot');
  }
  const db = await getDb();

  // Tables — clear + bulk insert. Each row keeps its id so cross-FK
  // references inside the snapshot remain valid after import.
  for (const t of TABLES) {
    const rows = snapshot.tables?.[t];
    // A backup from before the recipe history: the versions here are of
    // the recipes it replaces, so they go too, and each recipe starts its
    // history again with what it holds.
    if (t === 'recipe_revisions' && !Array.isArray(rows) && Array.isArray(snapshot.tables?.recipes)) {
      await db.run(`DELETE FROM recipe_revisions`, []);
      continue;
    }
    if (!Array.isArray(rows)) continue;
    await db.run(`DELETE FROM ${t}`, []);
    for (const row of rows) {
      const cols = Object.keys(row);
      const values = cols.map(k => {
        const v = row[k];
        if (v === undefined) return null;
        if (typeof v === 'object' && v !== null) return JSON.stringify(v);
        return v;
      });
      const ph = cols.map(() => '?').join(', ');
      try {
        await db.run(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${ph})`, values);
      } catch {}
    }
  }
  // The snapshot replaces what's here, so deletes noted since don't apply,
  // and its cookbook links go up again (a sync only keeps links the
  // server has, or ones waiting to go up).
  await db.run(`DELETE FROM sync_deletes`, []);
  await db.run(`UPDATE recipe_cookbook_links SET sync_status = 'pending'`, []);

  await _writeUploads(snapshot.images);
  return { ok: true };
}

// Images: write each base64 blob back to Data/uploads.
async function _writeUploads(images, { keep = false } = {}) {
  if (!images || typeof images !== 'object') return;
  for (const [path, b64] of Object.entries(images)) {
    // Only ever a picture in uploads: a file can name any path.
    if (!b64 || !/^uploads\/[^/\\]+$/.test(path)) continue;
    if (keep && await Filesystem.stat({ path, directory: Directory.Data }).then(() => true, () => false)) continue;
    try {
      await Filesystem.writeFile({
        path,
        data: b64,
        directory: Directory.Data,
        recursive: true,
      });
    } catch {}
  }
}

/**
 * Import JSON in Local mode: the file is added to what's on the phone
 * (lib/data-import.js), all of it or none of it, and nothing here is
 * changed or removed. Replacing everything is Restore From ZIP. Takes a
 * phone's own file or a server's. Settings are the caller's to apply.
 * Returns { added, already, skipped }, or null when it isn't an export.
 */
export async function importIntoLocal(data) {
  if (!isNative) throw new Error('Local import is only available in the Android app');
  const file = exportTables(data);
  if (!file) return null;
  const db = await getDb();
  const existing = {}, nextId = {};
  const seq = Object.fromEntries(((await db.query(`SELECT name, seq FROM sqlite_sequence`, []))?.values || []).map(r => [r.name, r.seq]));
  for (const t of IMPORT_TABLES) {
    existing[t] = await _selectAll(db, t);
    nextId[t] = existing[t].reduce((n, r) => Math.max(n, r.id || 0), seq[t] || 0) + 1;
  }
  // A phone's own file brings its pictures; a server's only says where they
  // were on that server.
  const phone = data.format === 'cooktrace-local-snapshot';
  const plan = planImport(file, { existing, nextId, picture: v => (phone || /^(https?:|data:)/i.test(v) ? v : null) });

  const writes = plan.inserts.map(({ table, row }) => {
    const full = { ...row };
    if (table !== 'recipe_cookbook_links') full.user_id = LOCAL_USER_ID;
    if (table !== 'disabled_units') full.sync_status = 'pending';
    // The phone works out a recipe's current version from its content.
    if (table === 'recipes') delete full.rev;
    const cols = Object.keys(full);
    return { statement: `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, values: cols.map(c => full[c]) };
  });
  for (const { table, id } of plan.revive) {
    writes.push({ statement: `UPDATE ${table} SET deleted_at = NULL, updated_at = datetime('now'), sync_status = 'pending' WHERE id = ?`, values: [id] });
  }
  const cooks = `FROM cook_diary WHERE recipe_id = ? AND deleted_at IS NULL AND kind = 'cooked'`;
  for (const id of plan.recount) {
    writes.push({ statement: `UPDATE recipes SET cook_count = (SELECT COUNT(*) ${cooks}), last_cooked_at = (SELECT MAX(date) ${cooks}) WHERE id = ?`, values: [id, id, id] });
  }
  if (phone) await _writeUploads(data.images, { keep: true });
  if (writes.length) await db.executeSet(writes);
  return { added: plan.added, already: plan.already, skipped: plan.skipped };
}

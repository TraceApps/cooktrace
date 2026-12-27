/**
 * local-backup.js: the Android app's own backups, without a server.
 *
 *   exportLocalZip / importLocalZip   Full Backup (Local) in Settings, and the
 *       scheduled ones (local-backup-scheduler.js): database.json (the
 *       snapshot below), manifest.json and the pictures in uploads/. A
 *       restore replaces everything, or, when anything goes wrong, nothing.
 *   exportLocalSnapshot   the same data as one JSON object, pictures inside
 *       it (Export JSON).
 *   importIntoLocal       Import JSON: adds what's missing here
 *       (data-import.js), from a snapshot or a server's export.
 *
 * Snapshot shape:
 *   {
 *     format: 'cooktrace-local-snapshot',
 *     version: 2,
 *     created_at: 'ISO',
 *     tables: { recipes: [...rows], pantry_items: [...], ... },
 *     settings: { key: value, ... },
 *     images: { 'uploads/img_123.jpg': '<base64>', ... }   // optional
 *   }
 * Version 1 had only the settings in the user_settings table. Neither has
 * the keys and passwords since 1.5.0: the file is in the open.
 */

import { isNative } from './platform.js';
import { getDb, dbExec, LOCAL_USER_ID } from './db-native.js';
import { DB } from './db.js';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { settingInFile, settingsForFile } from './backup-settings.js';
import { IMPORT_TABLES, exportTables, planImport } from './data-import.js';

const FORMAT = 'cooktrace-local-snapshot';
const UPLOADS = 'uploads';

// Every table with the person's data. scripts/backup-coverage.test.js fails
// when a new one is left out without a reason.
const TABLES = [
  'recipes', 'pantry_items', 'cook_diary', 'shopping_list',
  'recipe_categories', 'pantry_categories', 'custom_units', 'disabled_units',
  'cookbooks', 'recipe_cookbook_links', 'recipe_comments',
  'user_settings', 'ai_chat_history', 'recipe_revisions',
];

const _notABackup = () => Object.assign(new Error('Not a CookTrace backup from the Android app'), { code: 'NOT_A_BACKUP' });
const _rows = async (sql, params = []) => (await (await getDb()).query(sql, params))?.values || [];
const _value = v => (v === undefined ? null : v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
const _insert = (table, row) => {
  const cols = Object.keys(row);
  return { statement: `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, values: cols.map(c => _value(row[c])) };
};

/** Every table and setting on this phone (and, unless `includeImages` is
 *  false, its pictures). Throws when a table can't be read: a backup is
 *  never missing one without saying so. */
export async function exportLocalSnapshot({ includeImages = true } = {}) {
  if (!isNative) throw new Error('Local snapshot is only available in the Android app');
  const tables = {};
  for (const t of TABLES) tables[t] = await _rows(`SELECT * FROM ${t}`);
  tables.user_settings = tables.user_settings.filter(r => settingInFile(r.key));
  const out = {
    format: FORMAT,
    version: 2,
    created_at: new Date().toISOString(),
    tables,
    // The app reads its settings from its own storage, which has more of
    // them than the table (the ones that never go to a server).
    settings: settingsForFile(DB.getAllSettings()),
  };
  if (includeImages) out.images = (await _readUploads()).images;
  return out;
}

/** The names of the pictures and videos kept on this phone. */
async function _uploadNames() {
  let files;
  // No folder until the first picture is added.
  try { files = (await Filesystem.readdir({ path: UPLOADS, directory: Directory.Data }))?.files || []; } catch { return []; }
  // Older plugins give names, newer ones { name, type }.
  return files.filter(f => f?.type !== 'directory').map(f => (typeof f === 'string' ? f : f?.name || '')).filter(Boolean);
}

async function _readUploads() {
  const images = {};
  let missing = 0;
  for (const name of await _uploadNames()) {
    try {
      const data = (await Filesystem.readFile({ path: `${UPLOADS}/${name}`, directory: Directory.Data }))?.data;
      if (typeof data !== 'string') throw new Error('not text');
      images[`${UPLOADS}/${name}`] = data;
    } catch (e) {
      missing++;
      console.warn(`[local-backup] could not read ${name}:`, e?.message);
    }
  }
  return { images, missing };
}

/** Clear All Data: the pictures go with what they were of. One that a
 *  setting uses (the profile picture) stays, as settings do. */
export async function clearPictures() {
  const settings = JSON.stringify(DB.getAllSettings());
  for (const name of await _uploadNames()) {
    if (!settings.includes(name)) await Filesystem.deleteFile({ path: `${UPLOADS}/${name}`, directory: Directory.Data });
  }
}

// Only files in our own folder: a changed backup can't write anywhere else.
async function _writeUploads(images, keep = new Set()) {
  for (const [path, b64] of Object.entries(images && typeof images === 'object' ? images : {})) {
    if (!/^uploads\/[^/\\]+$/.test(path) || path.includes('..') || typeof b64 !== 'string' || !b64 || keep.has(path)) continue;
    await Filesystem.writeFile({ path, data: b64, directory: Directory.Data, recursive: true });
  }
}

/** The backup ZIP: { blob, missing } (files the phone couldn't read). */
export async function exportLocalZip() {
  if (!isNative) throw new Error('Local backup ZIP is only available in the Android app');
  const JSZipMod = await import('jszip');
  const zip = new (JSZipMod.default || JSZipMod)();
  const snapshot = await exportLocalSnapshot({ includeImages: false });
  zip.file('database.json', JSON.stringify(snapshot, null, 2));
  zip.file('manifest.json', JSON.stringify({
    format: 'cooktrace-local-zip',
    version: 1,
    created_at: snapshot.created_at,
    tables: Object.keys(snapshot.tables),
  }, null, 2));
  const { images, missing } = await _readUploads();
  for (const [path, b64] of Object.entries(images)) zip.file(path, b64, { base64: true });
  return { blob: await zip.generateAsync({ type: 'blob' }), missing };
}

/** Restore a ZIP from exportLocalZip. Replaces everything: ask first. */
export async function importLocalZip(zipBlob) {
  if (!isNative) throw new Error('Local backup import is only available in the Android app');
  const JSZipMod = await import('jszip');
  let zip, snapshot;
  try {
    zip = await (JSZipMod.default || JSZipMod).loadAsync(zipBlob);
    snapshot = JSON.parse(await zip.file('database.json').async('string'));
  } catch { throw _notABackup(); }
  const images = { ...(snapshot?.images || {}) };
  for (const path of Object.keys(zip.files)) {
    if (path.startsWith(`${UPLOADS}/`) && !zip.files[path].dir) images[path] = await zip.files[path].async('base64');
  }
  return importLocalSnapshot({ ...snapshot, images });
}

/**
 * Replace what's on this phone with a snapshot, rows with the ids they had.
 * All of it or none: the pictures are written first (a full phone stops
 * there, with nothing replaced), then the data in one transaction. The keys
 * and passwords on this phone stay, and none come from the file. Returns
 * { unread }: tables an older backup couldn't read when it was made.
 */
export async function importLocalSnapshot(snapshot) {
  if (!isNative) throw new Error('Local snapshot import is only available in the Android app');
  if (snapshot?.format !== FORMAT || !Array.isArray(snapshot.tables?.recipes)) throw _notABackup();

  const statements = [];
  const unread = TABLES.filter(t => snapshot.tables[t]?.error);
  for (const t of TABLES) {
    const rows = snapshot.tables[t];
    if (t === 'user_settings') {
      for (const r of await _rows(`SELECT key FROM user_settings`)) {
        if (settingInFile(r.key)) statements.push({ statement: `DELETE FROM user_settings WHERE key = ?`, values: [r.key] });
      }
    } else {
      // One the backup doesn't have (it's from before that table): empty
      // too, as it belongs to the data being replaced. Each recipe then
      // starts its history again with what it holds.
      statements.push({ statement: `DELETE FROM ${t}`, values: [] });
    }
    // Only this version's columns: another version's backup may have others.
    const known = new Set((await _rows(`PRAGMA table_info(${t})`)).map(c => c.name));
    for (const row of Array.isArray(rows) ? rows : []) {
      if (t === 'user_settings' && !settingInFile(row?.key)) continue;
      const kept = Object.fromEntries(Object.entries(row || {}).filter(([c]) => known.has(c)));
      // The ones that stay (keys) have ids of their own here.
      if (t === 'user_settings') delete kept.id;
      if (Object.keys(kept).length) statements.push(_insert(t, kept));
    }
  }
  // The snapshot replaces what's here, so deletes noted since don't apply,
  // and its cookbook links go up again (a sync only keeps links the server
  // has, or ones waiting to go up); edit_times empties itself with its rows.
  // A version's key from before 1.4 is
  // brought up to date at the next start (db-native.js).
  for (const t of ['sync_deletes', 'sync_echoes']) statements.push({ statement: `DELETE FROM ${t}`, values: [] });
  statements.push({ statement: `UPDATE recipe_cookbook_links SET sync_status = 'pending'`, values: [] });
  statements.push({ statement: `DELETE FROM sync_meta WHERE key = 'history_exact_amounts'`, values: [] });

  await _writeUploads(snapshot.images);
  await dbExec(statements);
  _restoreSettings(snapshot);
  return { unread };
}

function _restoreSettings(snapshot) {
  const settings = {};
  const rows = snapshot.tables.user_settings;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r?.deleted_at != null || r?.value == null || !settingInFile(r?.key)) continue;
    try { settings[r.key] = JSON.parse(r.value); } catch { settings[r.key] = r.value; }
  }
  // Version 1 had the rows above again here, as stored text.
  if (Number(snapshot.version) >= 2) Object.assign(settings, settingsForFile(snapshot.settings));
  // One the backup doesn't have wasn't set then. A version 1 backup doesn't
  // say which were set only in the app's storage, so those stay.
  if (Number(snapshot.version) >= 2) {
    for (const key of Object.keys(settingsForFile(DB.getAllSettings()))) if (!(key in settings)) DB.removeSetting(key);
  }
  for (const [key, value] of Object.entries(settings)) DB.setSetting(key, value);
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
    existing[t] = await _rows(`SELECT * FROM ${t}`);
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
  // Never over one that's here.
  if (phone) await _writeUploads(data.images, new Set((await _uploadNames()).map(n => `${UPLOADS}/${n}`)));
  await dbExec(writes);
  return { added: plan.added, already: plan.already, skipped: plan.skipped };
}

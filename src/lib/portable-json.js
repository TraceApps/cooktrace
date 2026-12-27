/**
 * Settings > Backup > Portable JSON: the file Export JSON makes, and what
 * Import JSON does with one. The rows come from wherever the data is: the
 * server, or this phone in Local mode.
 */
import { NtApi } from './api.js';
import { DB } from './db.js';
import { isNative, getServerUrl } from './platform.js';
import { exportTables, exportedRows } from './data-import.js';
import { SECRET_SET } from './secret-set.js';
import { USER_PREFS, DEVICE_PREFS, bulkSet } from '../stores/settings.js';

// Passwords, tokens and keys, and what they'd be said to work with. The file
// is for passing on, so they stay here. A test checks every secret the
// server knows (server/lib/secret-setting-keys.js) is listed.
export const NOT_EXPORTED = new Set([
  'aiApiKey', 'usdaApiKey', 'offPassword', 'ntInstanceToken', 'ntfyToken', 'gotifyToken',
  // Whoever knows these can send there, or read along.
  'appriseUrl', 'ntfyTopic',
  'aiKeyVerified', 'ntConnectionVerified', 'currentKitchenId',
]);

const SENT_TO = [['gotifyUrl', 'gotifyToken'], ['ntfyUrl', 'ntfyToken'], ['ntInstanceUrl', 'ntInstanceToken'], ['aiBaseUrl', 'aiApiKey']];

const _local = () => isNative && !getServerUrl();
const _settings = all => Object.fromEntries(Object.entries(all || {}).filter(([k]) => USER_PREFS.has(k) && !NOT_EXPORTED.has(k)));

export async function buildExport() {
  const settings = _settings(DB.getAllSettings());
  // Only what an import takes: no public links, nobody else's ids.
  const clean = tables => Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, exportedRows(t, rows)]));
  let data = null;
  // A connected phone's own copy, when it has changes the server doesn't,
  // or the server can't be reached.
  const connected = isNative && !!getServerUrl();
  const ahead = connected && await (await import('./db-native.js')).dbCountUnsynced();
  if (!_local() && !ahead) {
    try { data = await NtApi.exportData(); } catch (e) { if (!connected || e.status) throw e; }
  }
  if (data) {
    return { format: data.format, version: data.version, exportedAt: data.exportedAt, ...clean(exportTables(data)), settings };
  }
  const { exportLocalSnapshot } = await import('./local-backup.js');
  const copy = await exportLocalSnapshot();
  return { ...copy, tables: clean(exportTables(copy)), settings };
}

// A file's settings. The Android app's own files before version 2 hold them
// as its database does, as JSON text. A token this app never showed (all
// dots) says nothing.
function _fileSettings(data) {
  const old = data.format === 'cooktrace-local-snapshot' && !(data.version >= 2);
  const read = v => { if (!old || typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return v; } };
  return Object.fromEntries(Object.entries(data.settings || {}).map(([k, v]) => [k, read(v)]).filter(([, v]) => v !== SECRET_SET));
}

/**
 * Adds a file to what's here. Returns { added, already, settingsOnly }, the
 * first two as how many rows, or null when it isn't a CookTrace export.
 */
export async function applyImport(data) {
  const file = exportTables(data);
  if (!file) return null;
  let done = { added: {}, already: {} };
  const settingsOnly = !Object.values(file).some(rows => rows.length);
  if (!settingsOnly) {
    if (_local()) {
      const { importIntoLocal } = await import('./local-backup.js');
      done = await importIntoLocal(data);
    } else {
      done = await NtApi.importData({ format: 'cooktrace-export', version: 1, ...Object.fromEntries(Object.entries(file).map(([t, rows]) => [t, exportedRows(t, rows)])) });
    }
  }
  const settings = Object.fromEntries(Object.entries(_fileSettings(data)).filter(([k]) => USER_PREFS.has(k) || DEVICE_PREFS.has(k)));
  // A file never gets to send a password or token kept here to an address of
  // its own: the address stays too, unless the file brings its own secret.
  for (const [address, secret] of SENT_TO) {
    if (DB.getSetting(secret, '') && !settings[secret]) delete settings[address];
  }
  await bulkSet(settings);
  const total = o => Object.values(o || {}).reduce((n, v) => n + v, 0);
  return { added: total(done.added), already: total(done.already), settingsOnly };
}

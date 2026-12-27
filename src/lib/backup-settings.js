/**
 * backup-settings.js: which settings go in the phone's backup and come back
 * from one. Export JSON has a list of its own (portable-json.js).
 */
import { WRITE_ONLY_SETTINGS, ENCRYPTED_SETTINGS } from '../../server/lib/secret-setting-keys.js';

// About the server or the device it was made on, so wrong anywhere else: a
// Kitchen's id, a camera's id, and whether the keys (never in the file) were
// checked. The scanner's engine and what the update check keeps (updates_)
// belong to the device too, and are stored as they are, not as JSON.
const OF_THIS_PLACE = new Set(['currentKitchenId', 'scanCamId', 'scanEngine', 'aiKeyVerified', 'ntConnectionVerified']);

/**
 * Left out: keys and passwords (the file is kept in the open), what only
 * holds in one place, the phone's own backup schedule, and another account's
 * settings, which share the `wl_` a phone without an account uses.
 */
export const settingInFile = key => typeof key === 'string' && !!key
  && !WRITE_ONLY_SETTINGS.has(key) && !ENCRYPTED_SETTINGS.has(key) && !OF_THIS_PLACE.has(key)
  && !/^(localBackup|updates_)/.test(key) && !/^u\d+(@[^_]*)?_/.test(key);

/** A settings map with only those. */
export const settingsForFile = map => Object.fromEntries(Object.entries(map || {}).filter(([k]) => settingInFile(k)));

/**
 * db.js — IndexedDB abstraction layer for CookTrace.
 * Per-user-scoped settings live in localStorage; entity data (recipes,
 * pantry, cook_diary, shopping_list) lives in IndexedDB stores.
 */
import { settingPrefix } from './setting-key.js';
const DB = (() => {
  const DB_NAME = 'cooktrace';
  const DB_VERSION = 1;
  let _db = null;

  let _initPromise = null;
  const STORES = {
    recipes: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: [
        { name: 'name',      keyPath: 'name',      unique: false },
        { name: 'updatedAt', keyPath: 'updatedAt', unique: false },
        { name: 'tags',      keyPath: 'tags',      unique: false, multiEntry: true },
      ],
    },
    pantry: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: [
        { name: 'name',      keyPath: 'name',      unique: false },
        { name: 'updatedAt', keyPath: 'updatedAt', unique: false },
      ],
    },
    cookDiary: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: [
        { name: 'date',      keyPath: 'date',      unique: false },
        { name: 'recipeId',  keyPath: 'recipeId',  unique: false },
      ],
    },
    shoppingList: {
      keyPath: 'id',
      autoIncrement: true,
      indexes: [
        { name: 'updatedAt', keyPath: 'updatedAt', unique: false },
      ],
    },
  };

  function _open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        const txn = event.target.transaction;
        for (const [storeName, config] of Object.entries(STORES)) {
          if (!db.objectStoreNames.contains(storeName)) {
            const store = db.createObjectStore(storeName, {
              keyPath: config.keyPath,
              autoIncrement: config.autoIncrement,
            });
            for (const idx of config.indexes) {
              store.createIndex(idx.name, idx.keyPath, {
                unique: idx.unique,
                multiEntry: idx.multiEntry || false,
              });
            }
          } else {
            const store = txn.objectStore(storeName);
            for (const idx of config.indexes) {
              if (!store.indexNames.contains(idx.name)) {
                store.createIndex(idx.name, idx.keyPath, {
                  unique: idx.unique,
                  multiEntry: idx.multiEntry || false,
                });
              }
            }
          }
        }
      };
      request.onsuccess = (event) => { _db = event.target.result; resolve(_db); };
      request.onerror = (event) => reject(event.target.error);
    });
  }

  function _getStore(storeName, mode) {
    return _db.transaction(storeName, mode || 'readonly').objectStore(storeName);
  }

  function _p(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  // Without an account the prefix is 'wl_', which every account's starts with too.
  const _own = (k, prefix) => k.startsWith(prefix) && !(prefix === 'wl_' && /^wl_u\d+(@[^_]*)?_/.test(k));

  return {
    async init() {
      if (_db) return _db;
      if (!_initPromise) _initPromise = _open();
      return _initPromise;
    },
    add(store, item) {
      item.updatedAt = item.updatedAt || new Date().toISOString();
      return _p(_getStore(store, 'readwrite').add(item));
    },
    put(store, item) {
      item.updatedAt = new Date().toISOString();
      return _p(_getStore(store, 'readwrite').put(item));
    },
    get(store, id) {
      return _p(_getStore(store).get(id));
    },
    getAll(store) {
      return _p(_getStore(store).getAll());
    },
    getByIndex(store, indexName, value) {
      return _p(_getStore(store).index(indexName).getAll(value));
    },
    delete(store, id) {
      return _p(_getStore(store, 'readwrite').delete(id));
    },
    clear(store) {
      return _p(_getStore(store, 'readwrite').clear());
    },
    count(store) {
      return _p(_getStore(store).count());
    },

    // ── Settings (localStorage, per-user-scoped) ────────────────────────────
    _settingKey(key) {
      // Per account, and per server in the Android app (lib/setting-key.js).
      return settingPrefix() + key;
    },
    getSetting(key, def) {
      const raw = localStorage.getItem(this._settingKey(key));
      if (raw === null) return (def !== undefined ? def : null);
      try { return JSON.parse(raw); } catch(e) { return raw; }
    },
    setSetting(key, value, force = false) {
      const fullKey = this._settingKey(key);
      const next = JSON.stringify(value);
      const prev = localStorage.getItem(fullKey);
      if (!force && prev === next) return;
      localStorage.setItem(fullKey, next);
      window.dispatchEvent(new CustomEvent('wl:setting', { detail: { key } }));
    },
    getAllSettings() {
      const prefix = settingPrefix(); // e.g. 'wl_u3_', 'wl_u3@host_' or 'wl_'
      const s = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && _own(k, prefix)) {
          const bare = k.slice(prefix.length);
          try { s[bare] = JSON.parse(localStorage.getItem(k)); }
          catch(e) { s[bare] = localStorage.getItem(k); }
        }
      }
      return s;
    },
    removeSetting(key) {
      localStorage.removeItem(this._settingKey(key));
    },
    /** Every setting of this account, and only this one. */
    clearSettings() {
      const prefix = settingPrefix();
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && _own(k, prefix)) keys.push(k);
      }
      keys.forEach(k => localStorage.removeItem(k));
    },
    /** Move every setting from one user-prefix to another. Used when
     *  enable/disable user-management toggles change the key prefix. */
    migrateSettingsPrefix(fromUserId, toUserId) {
      const fromPrefix = settingPrefix(fromUserId == null ? null : String(fromUserId));
      const toPrefix   = settingPrefix(toUserId   == null ? null : String(toUserId));
      if (fromPrefix === toPrefix) return 0;
      let moved = 0;
      const orphans = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(fromPrefix)) continue;
        if (fromPrefix === 'wl_' && /^wl_u\d+(@[^_]*)?_/.test(k)) continue;
        orphans.push(k);
      }
      for (const fromKey of orphans) {
        const bare = fromKey.slice(fromPrefix.length);
        const toKey = toPrefix + bare;
        if (localStorage.getItem(toKey) === null) {
          localStorage.setItem(toKey, localStorage.getItem(fromKey));
          moved++;
        }
        localStorage.removeItem(fromKey);
      }
      return moved;
    },
  };
})();

export { DB };

/** YYYY-MM-DD in the user's local timezone (UTC slice gives wrong day after ~7pm in US). */
export function localDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

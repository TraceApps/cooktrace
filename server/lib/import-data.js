/**
 * An exported file (lib/data-import.js) written into an account: all of it,
 * or, if anything fails, none of it.
 */
import fs from 'fs';
import path from 'path';
import db from '../db.js';
import { IMPORT_TABLES, planImport } from './data-import.js';
import { localizeDataUrl } from './image-localizer.js';
import { isPrivateUploadPath } from './upload-paths.js';
import { autoShareNewRecipe } from './auto-share.js';
import { repairVariantTree } from './pantry-tree.js';

const UPLOADS_DIR = path.resolve(process.env.UPLOADS_PATH || './uploads');

// The file holds no pictures, only where they were: one still on this
// server or on the web is kept, one that was on another server or a phone
// would only show as broken.
function _picture(v) {
  if (typeof v !== 'string') return null;
  if (/^data:/i.test(v)) return localizeDataUrl(v);
  if (/^https?:\/\//i.test(v)) return v.includes('/_capacitor_file_/') ? null : v;
  const m = /^\/uploads\/([^?#]+)$/.exec(v);
  if (!m || isPrivateUploadPath('/' + m[1])) return null;
  const at = path.resolve(UPLOADS_DIR, m[1]);
  return at.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(at) ? v : null;
}

export function importData(file, u, username) {
  const mine = u == null ? 'user_id IS NULL' : 'user_id = ?';
  const args = u == null ? [] : [u];
  return db.transaction(() => {
    // Rows point at each other in both directions (a variant and its
    // generic), so the links are checked once everything is in.
    db.pragma('defer_foreign_keys = ON');
    const existing = {}, nextId = {};
    for (const t of IMPORT_TABLES) {
      existing[t] = t === 'recipe_cookbook_links'
        ? db.prepare(`SELECT l.* FROM recipe_cookbook_links l JOIN cookbooks c ON c.id = l.cookbook_id WHERE c.${mine}`).all(...args)
        : db.prepare(`SELECT * FROM ${t} WHERE ${mine}`).all(...args);
      if (t === 'recipe_cookbook_links' || t === 'disabled_units') continue;
      // Never an id used before, even by a row since deleted: a phone may
      // still know it as that row.
      const seq = db.prepare(`SELECT seq FROM sqlite_sequence WHERE name = ?`).get(t)?.seq || 0;
      const max = db.prepare(`SELECT MAX(id) AS id FROM ${t}`).get().id || 0;
      nextId[t] = Math.max(seq, max) + 1;
    }
    const plan = planImport(file, { existing, nextId, picture: _picture });

    for (const { table, row } of plan.inserts) {
      const full = { ...row };
      if (table !== 'recipe_cookbook_links') full.user_id = u;
      if (table === 'recipes') full.created_by_username = username;
      if (table === 'recipe_revisions') full.created_by = u;
      if (table === 'custom_units') full.full_name ??= full.abbr;
      const cols = Object.keys(full);
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => full[c]));
    }
    // Only cookbooks are kept once deleted, of the tables that can come back.
    for (const { table, id } of plan.revive) {
      db.prepare(`UPDATE ${table} SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ?`).run(id);
    }
    const stats = db.prepare(`SELECT COUNT(*) AS n, MAX(date) AS last FROM cook_diary WHERE recipe_id = ? AND deleted_at IS NULL AND kind = 'cooked'`);
    for (const id of plan.recount) {
      const { n, last } = stats.get(id);
      db.prepare(`UPDATE recipes SET cook_count = ?, last_cooked_at = ? WHERE id = ?`).run(n, last ?? null, id);
    }
    const made = t => plan.inserts.filter(i => i.table === t).map(i => i.row.id);
    repairVariantTree(made('pantry_items'));
    for (const id of made('recipes')) autoShareNewRecipe(u, id);
    return { added: plan.added, already: plan.already, skipped: plan.skipped };
  })();
}

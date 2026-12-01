/**
 * MCP tool: update_pantry_item (write) (#114)
 *
 * Change an existing pantry item's name, brand, notes or category: rename
 * or translate a pantry, fix a brand, file things under a category. Only
 * the fields sent change, through the same save the app's own edit uses
 * (lib/rest-merge.js saveRow). Stock has update_pantry_stock; creating has
 * add_pantry_item. Only the caller's own items.
 */
import { z } from 'zod';
import db from '../../../db.js';
import { toolResult, toolError } from '../_util.js';
import { saveRow } from '../../rest-merge.js';

export function updatePantryItemCore(userId, { item_id, name, brand, notes, category_id } = {}) {
  const existing = db.prepare(
    `SELECT * FROM pantry_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL`
  ).get(item_id, userId);
  if (!existing) throw new Error(`item_id ${item_id} not found in your pantry.`);
  const next = {};
  if (name !== undefined) {
    const n = String(name).trim();
    if (!n) throw new Error("name can't be empty.");
    next.name = n;
  }
  if (brand !== undefined) next.brand = brand == null ? null : (String(brand).trim() || null);
  if (notes !== undefined) next.notes = notes == null ? null : (String(notes).trim() || null);
  if (category_id !== undefined) {
    if (category_id == null) {
      next.category_id = null;
      next.category = null;
    } else {
      const cat = db.prepare(`SELECT id, slug FROM pantry_categories WHERE id = ? AND user_id = ?`).get(category_id, userId);
      if (!cat) throw new Error(`category_id ${category_id} isn't one of your pantry categories.`);
      next.category_id = cat.id;
      next.category = cat.slug;
    }
  }
  if (!Object.keys(next).length) throw new Error('Nothing to change: send at least one of name, brand, notes or category_id.');
  const changed = Object.keys(next).filter(k => k !== 'category' && next[k] !== existing[k]);
  if (changed.length) saveRow('pantry_items', existing.id, existing, next);
  return { ok: true, item_id: existing.id, was: existing.name, name: next.name ?? existing.name, changed };
}

export function registerUpdatePantryItem(server, { userId }) {
  server.registerTool(
    'update_pantry_item',
    {
      title: 'Update Pantry Item',
      description:
        "Change an existing pantry item's name, brand, notes or category (rename, translate, tidy). " +
        'Only the fields you send change. Use list_pantry for the item_id. Stock is update_pantry_stock.',
      inputSchema: {
        item_id:     z.number().int().positive(),
        name:        z.string().min(1).max(200).optional(),
        brand:       z.string().max(200).nullable().optional(),
        notes:       z.string().max(2000).nullable().optional(),
        category_id: z.number().int().positive().nullable().optional()
          .describe('A pantry category id of yours; null takes the item out of its category.'),
      },
    },
    async (args) => {
      try {
        return toolResult(updatePantryItemCore(userId, args));
      } catch (e) {
        return toolError(e.message);
      }
    }
  );
}

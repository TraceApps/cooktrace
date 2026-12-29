/**
 * MCP tool: create_recipe (destructive)
 *
 * Insert a new recipe. Semi-destructive because the row persists
 * across sessions and shows up in Recipes / search / Kitchen shares;
 * an agent that fabricates recipes can pollute the library in a way a
 * user has to hand-clean.
 *
 * Ingredients accept the simple flat shape ([{name, qty, unit, note}]),
 * so callers don't need to know about ingredient groups at all; they're
 * stored as one unnamed group, as the editor stores them (#94: stored
 * flat, the public API and the Android app showed none).
 *
 * Runs the same Kitchen auto-share hook POST /api/recipes does
 * (autoShareNewRecipe) so an MCP-created recipe fans out to Kitchen
 * members identically to one created in the app — the exact class of
 * bug that shipped for the native-Android write path before it was
 * fixed (see server/lib/auto-share.js).
 */
import { z } from 'zod';
import crypto from 'crypto';
import db from '../../../db.js';
import { toolResult, toolError } from '../_util.js';
import { autoShareNewRecipe } from '../../auto-share.js';
import { recordRevision } from '../../recipe-history.js';
import { nutritionSchema, mergeNutrition } from './recipe-edit.js';
import { deriveSodiumSalt } from '../../nutrition-derive.js';

const ingredientSchema = z.object({
  name: z.string().min(1).max(200),
  qty:  z.union([z.string(), z.number()]).optional(),
  unit: z.string().max(20).optional(),
  note: z.string().max(200).optional(),
});

export function registerCreateRecipe(server, { userId }) {
  server.registerTool(
    'create_recipe',
    {
      title: 'Create Recipe',
      description:
        'Add a new recipe. Requires confirm=true. Ingredients are a flat list of ' +
        '{name, qty, unit, note} objects (no need to group them). Steps are a plain ' +
        'list of instruction strings, one per step. nutrition: per-serving values, as the source ' +
        'states them. Keep a recipe in its own language unless the user asks for a translation.',
      inputSchema: {
        confirm:      z.boolean(),
        name:         z.string().min(1).max(200),
        description:  z.string().max(2000).optional(),
        servings:     z.number().int().positive().max(1000).optional(),
        prep_minutes: z.number().int().min(0).max(10000).optional(),
        cook_minutes: z.number().int().min(0).max(10000).optional(),
        rest_minutes: z.number().int().min(0).max(10000).optional(),
        total_minutes: z.number().int().min(0).max(10000).optional()
          .describe('Only when it differs from prep + cook + rest, e.g. when steps overlap.'),
        ingredients:  z.array(ingredientSchema).min(1),
        steps:        z.array(z.string().min(1).max(2000)).min(1),
        tags:         z.array(z.string().min(1).max(50)).max(20).optional(),
        source_url:   z.string().url().max(500).optional(),
        notes:        z.string().max(2000).optional(),
        nutrition:    nutritionSchema.optional(),
      },
    },
    async ({ confirm, name, description, servings, prep_minutes, cook_minutes, rest_minutes, total_minutes, ingredients, steps, tags, source_url, notes, nutrition }) => {
      if (confirm !== true) {
        return toolError(
          'create_recipe requires confirm=true. This safeguards against accidental ' +
          "library pollution. Set the confirm argument to true and re-invoke if you're sure."
        );
      }
      const cleanName = name.trim();
      if (!cleanName) return toolError('name is required and cannot be blank.');

      // Each with an id, as the editor gives them: steps' ingredient chips
      // and a later update_recipe point at it.
      const storedIngredients = ingredients.map(it => ({
        id:   crypto.randomUUID(),
        name: it.name.trim(),
        qty:  it.qty != null ? String(it.qty) : '',
        unit: it.unit || '',
        note: it.note || '',
      }));
      const storedSteps = steps.map(s => ({ title: '', text: s.trim(), refIds: [], imgUrl: '' }));

      const result = db.prepare(
        `INSERT INTO recipes
           (user_id, name, description, servings, prep_minutes, cook_minutes, rest_minutes, total_minutes,
            ingredients, steps, tags, source_url, notes, nutrition, visibility)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private')`
      ).run(
        userId,
        cleanName,
        description || null,
        servings ?? null,
        prep_minutes ?? null,
        cook_minutes ?? null,
        rest_minutes ?? null,
        total_minutes ?? null,
        JSON.stringify([{ name: '', items: storedIngredients }]),
        JSON.stringify(storedSteps),
        JSON.stringify(tags || []),
        source_url || null,
        notes || null,
        // Per serving, as the source states it (#74).
        JSON.stringify(deriveSodiumSalt(mergeNutrition({}, nutrition))),
      );

      const recipeId = result.lastInsertRowid;
      recordRevision(recipeId, { by: userId });
      try { autoShareNewRecipe(userId, recipeId); } catch { /* non-fatal — recipe is already saved */ }

      return toolResult({
        ok: true,
        created: {
          id: recipeId,
          name: cleanName,
          servings: servings ?? null,
          ingredient_count: storedIngredients.length,
          step_count: storedSteps.length,
        },
      });
    }
  );
}

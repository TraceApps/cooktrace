/**
 * recipe-search.js: the Recipes list's search text, kept while a recipe (or
 * another page under Recipes) is open.
 *
 * App.svelte builds the router afresh for every route ({#key $location}), so
 * typing a search, opening a recipe and coming back used to return an empty
 * search box. The page hands its search here as it changes and takes it back
 * when it opens, along with the view it was typed in (Recipes or Shared).
 * Kept in memory only: leaving the Recipes pages, tapping a recipe's category
 * label, adding a recipe or changing account forgets it.
 */

let held = null;
const _onClear = new Set();

/** True for the Recipes pages: '/', '/recipes' and anything under it. */
export function isRecipesSection(route) {
  const path = String(route || '/').split(/[?#]/)[0] || '/';
  return path === '/' || path === '/recipes' || path.startsWith('/recipes/');
}

/** Remember the search text and the view it was typed in. Empty forgets it. */
export function keep({ query, view } = {}) {
  const text = String(query ?? '');
  if (!text.trim()) { forget(); return; }
  held = { query: text, view: view || 'recipes' };
}

/** The search to put back on a return to Recipes, or null. */
export function restore() {
  return held ? { ...held } : null;
}

/** Forget the remembered search. */
export function forget() { held = null; }

/** Drop the search after adding a recipe, and empty a list still on screen. */
export function clear() {
  forget();
  for (const fn of _onClear) fn();
}

/** Call `fn` when the search is cleared, until the returned cleanup runs. */
export function onClear(fn) {
  _onClear.add(fn);
  return () => _onClear.delete(fn);
}

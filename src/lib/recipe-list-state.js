/**
 * recipe-list-state.js: how the Recipes list was left (search, filters, tab),
 * kept while a recipe (or another page under Recipes) is open.
 *
 * App.svelte builds the router afresh for every route ({#key $location}), so
 * opening a recipe and coming back used to return the full, unfiltered list.
 * The page hands its state here as it changes and takes it back when it opens.
 * Kept in memory only: leaving the Recipes pages, tapping a recipe's category
 * label or changing account forgets it.
 */

let held = null;

/** True for the Recipes pages: '/', '/recipes' and anything under it. */
export function isRecipesSection(route) {
  const path = String(route || '/').split(/[?#]/)[0] || '/';
  return path === '/' || path === '/recipes' || path.startsWith('/recipes/');
}

/** Remember how the list looks now. */
export function keep(state) { held = { ...state }; }

/** The state to put back on a return to Recipes, or null. */
export function restore() { return held ? { ...held } : null; }

/** Forget it: the list opens fresh. */
export function forget() { held = null; }

/**
 * At sign-in: the tab and category in the address belong to whoever was here
 * before, and the list would take them from it.
 */
export function clearListAddress(win = globalThis.window) {
  if (/^#\/(recipes\/?)?\?(view|category)=/.test(win?.location?.hash || '')) win.history.replaceState(win.history.state, '', '#/recipes');
}

/** The list's own address, for a tab and a category. */
export function listUrl({ view, category } = {}) {
  const params = new URLSearchParams();
  if (view === 'cookbooks' || view === 'shared') params.set('view', view);
  if (category) params.set('category', category);
  const qs = params.toString();
  return qs ? `#/recipes?${qs}` : '#/recipes';
}

/**
 * Where a list opened at `hash` should be, or null to leave it. A recipe's
 * close button goes to the bare list, so the tab and category come from the
 * kept state; an address that names its own (a link, browser Back) wins.
 */
export function returnUrl(hash, state) {
  if (!state || !['', '#/', '#/recipes', '#/recipes/'].includes(hash || '')) return null;
  const url = listUrl(state);
  return url === '#/recipes' ? null : url;
}

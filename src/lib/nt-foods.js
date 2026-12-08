/**
 * src/lib/nt-foods.js
 *
 * Search a connected NutriTrace instance's food catalog, for use as a
 * Pantry search source alongside OFF and USDA. Proxies through
 * server/routes/nt-federation.js's GET /api/nt/foods, which already
 * normalizes NT's food shape (serving_size/serving_unit, absolute
 * img_url) to match what OFF.searchByName / USDA.searchByName return,
 * so no further field-mapping is needed here.
 *
 * Requires the user's NT federation connection to already be enabled
 * and configured (Settings -> Food Sources); the endpoint 503s
 * otherwise. Any answer that isn't one throws, so the Pantry says this
 * source couldn't be searched rather than showing no results
 * (TraceApps/nutritrace#355).
 */
import { apiUrl } from './platform.js';

/**
 * Search the connected NT instance by free-text food name. Returns an
 * array of pantry-shape objects (no auth token needed here beyond the
 * normal cookie/Bearer session, since /api/nt/foods itself is
 * cookie-authenticated and looks up the user's own stored federation
 * token server-side).
 */
export async function searchByName(query) {
  const q = (query || '').trim();
  if (!q) return [];
  try {
    const res = await fetch(apiUrl(`/api/nt/foods?q=${encodeURIComponent(q)}`), {
      credentials: 'include',
    });
    // No answer is a failed search, said in the Pantry (nutritrace#355).
    if (!res.ok) throw Object.assign(new Error(`NutriTrace answered ${res.status}`), { status: res.status });
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.warn('[nt-foods] search failed:', e);
    throw e;
  }
}

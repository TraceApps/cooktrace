/**
 * off-local-proxy.js: answer Open Food Facts requests from the local mirror
 * (OFF_LOCAL_DB) before the proxy asks the public service. The same
 * matching as NutriTrace's server/lib/external-api.js tryLocalOff.
 */
import { logger } from '../logger.js';
import { isLocalOffOnly, lookupByBarcode, searchByName } from './off-local.js';

/** Pattern-match OFF URLs and dispatch to the local mirror. Returns:
 *  - parsed JSON object (use it as the response)
 *  - undefined (URL didn't match a known OFF shape, OR mirror returned an
 *               error / empty result and we should fall through to remote)
 *
 *  Known shapes:
 *    https://world.openfoodfacts.org/api/v{N}/product/<barcode>(.json)?
 *    https://search.openfoodfacts.org/search?q=<query>&page=<n>&page_size=<m>
 *
 *  Stale-mirror fallback: when the mirror cleanly returns "no match" (barcode
 *  not in the local DB, or search hits empty) AND air-gap mode is off, that
 *  counts as a cache miss and the request goes on to the live OFF API, so a
 *  product added to OFF since the last refresh is still found. Air-gap mode
 *  trusts the mirror as the only answer.
 */
export async function tryLocalOff(parsedUrl) {
  const host = parsedUrl.hostname;
  const path = parsedUrl.pathname;
  const airGap = isLocalOffOnly();
  // Barcode lookup: /api/vN/product/CODE.json (also .json-less, and point
  // versions like v3.5), which the mirror answers the same way.
  if (host === 'world.openfoodfacts.org' && /^\/api\/v\d+(?:\.\d+)?\/product\//.test(path)) {
    const m = path.match(/^\/api\/v\d+(?:\.\d+)?\/product\/([^/.]+)/);
    if (!m) return undefined;
    const code = m[1];
    const result = await lookupByBarcode(code);
    if (result == null) {
      logger.debug(`[off-local] barcode ${code} → mirror error, falling through to remote OFF`);
      return undefined;
    }
    if (result.status === 0 && !airGap) {
      logger.debug(`[off-local] barcode ${code} → miss, falling through to remote OFF`);
      return undefined;
    }
    logger.debug(`[off-local] barcode ${code} → hit from local mirror${airGap && result.status === 0 ? ' (air-gap, returning empty)' : ''}`);
    return result;
  }
  // Name search: /search?q=... and v2 /api/v2/search?search_terms=...
  if ((host === 'search.openfoodfacts.org' && path === '/search') ||
      (host === 'world.openfoodfacts.org' && path === '/api/v2/search')) {
    const q = parsedUrl.searchParams.get('q') || parsedUrl.searchParams.get('search_terms') || '';
    const page = parseInt(parsedUrl.searchParams.get('page') || '1', 10);
    const pageSize = parseInt(parsedUrl.searchParams.get('page_size') || '20', 10);
    const result = await searchByName(q, { page, pageSize });
    if (result == null) {
      logger.debug(`[off-local] search "${q}" → mirror error, falling through to remote OFF`);
      return undefined;
    }
    const hitCount = result.hits?.length ?? 0;
    if (hitCount === 0 && !airGap) {
      logger.debug(`[off-local] search "${q}" → 0 hits, falling through to remote OFF`);
      return undefined;
    }
    logger.debug(`[off-local] search "${q}" → ${hitCount} hits from local mirror${airGap && hitCount === 0 ? ' (air-gap, returning empty)' : ''}`);
    return result;
  }
  // Any other OFF endpoint (product upload, images): no local equivalent.
  return undefined;
}

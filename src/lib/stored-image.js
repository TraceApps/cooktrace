/**
 * stored-image.js: the address a picture is kept under, from the one a
 * screen showed it by (platform.js resolveAssetUrl).
 *
 * On Android a screen shows a picture by its offline copy
 * (.../_capacitor_file_/.../image_cache/<hash>), by the server's full
 * address, or through the app for a plain-HTTP server
 * (lib/server-media.js). None of those is what the recipe keeps: an
 * offline copy exists only on this phone, and the server's own pictures
 * are kept by their /uploads/ path, so they still show after the server's
 * address changes and on every other device.
 */
import { serverMediaSource } from './server-media.js';

const _ownUpload = (url, serverUrl) =>
  (serverUrl && url.startsWith(serverUrl + '/uploads/') ? url.slice(serverUrl.length) : url);

/**
 * The original address of an offline copy, from the image map (original
 * address -> copy). The map keeps each picture under its full address and
 * its path. The server's own pictures come back as their /uploads/ path,
 * which is right whatever address the server had when the copy was made
 * (the map keeps entries across an address change). Anything else comes
 * back as its full address: a recipe site's photo is often at
 * https://<site>/wp-content/uploads/..., whose path means nothing here.
 * null when the map doesn't know the copy.
 */
export function originalOfCopy(localUrl, imageMap, serverUrl) {
  if (!localUrl || !imageMap || typeof imageMap !== 'object') return null;
  const originals = Object.keys(imageMap).filter(k => imageMap[k] === localUrl);
  const upload = originals.find(u => u.startsWith('/uploads/'));
  if (upload) return upload;
  const full = originals.find(u => /^https?:\/\//i.test(u));
  if (full) return _ownUpload(full, serverUrl);
  return originals[0] || null;
}

/**
 * The address to keep for a picture a screen showed: '' for none, null for
 * an offline copy whose original isn't known (keep what is stored rather
 * than a path that only exists on this phone), else the stored form.
 */
export function storedImageUrl(shown, { imageMap, serverUrl } = {}) {
  if (!shown) return '';
  const url = serverMediaSource(shown);
  if (url.includes('/_capacitor_file_/') && url.includes('/image_cache/')) {
    return originalOfCopy(url, imageMap, serverUrl);
  }
  return _ownUpload(url, serverUrl);
}

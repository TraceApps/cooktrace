/**
 * The demo's API: the Android app's on-device one, plus the few calls only
 * the web app makes. Pictures are kept as data URLs in the database, since
 * there is nowhere to upload them.
 */
import { CtApiNative as Local } from '../src/lib/api-native.js';
import { dataUrl } from './files.js';

const refuse = async () => { throw Object.assign(new Error('Not available in the demo'), { status: 403 }); };

export const CtApiNative = {
  ...Local,
  uploadImage: dataUrl,
  scrapeRecipe: refuse, // a browser may not read other sites' pages
  async get(path) { return path === '/api/ai/history' ? [] : refuse(); },
  post: refuse, put: refuse, patch: refuse, del: refuse, _postFormWithProgress: refuse,
};

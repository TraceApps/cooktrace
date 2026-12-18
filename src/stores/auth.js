import { writable, get as getStore } from 'svelte/store';
import { loadServerSettings } from './settings.js';
import { isNative, getServerUrl, getAuthToken, apiUrl as _apiUrl } from '../lib/platform.js';
import { readAuth, startState, failureKind } from '../lib/auth-load.js';
import { deadlineSignal, isDeadlineError, noteQuiet, noteAnswered, SIGN_IN_CHECK_MS } from '../lib/request-deadline.js';

function _authHeaders() {
  const h = {};
  if (isNative && getServerUrl()) {
    const token = getAuthToken();
    if (token) h['Authorization'] = `Bearer ${token}`;
  }
  return h;
}

/** Currently logged-in user object, or null */
export const currentUser = writable(null);

/** Whether user management is enabled on the server */
export const userMgmtActive = writable(false);

/** True when the server has no users yet — PWA must show setup screen */
export const setupRequired = writable(false);
// Why the last sign-in didn't stick, if it didn't ('http' | 'dropped'), so
// the login page can say so. A store, not page state, because the login page
// is torn down and rebuilt when the user flips on and back off. See
// lib/cookie-check.js.
export const signInProblem = writable(null);
/** Why the server couldn't say who is signed in at startup, or null. The
 *  sign-in page says it with Retry, never the app with nobody signed in
 *  (lib/auth-load.js). */
export const authUnreachable = writable(null);
/** True when the server said this device's session was signed out (a
 *  password change, two-step sign-in changed, Sign Out Everywhere,
 *  nutritrace#222): the sign-in page says so (lib/fresh-session.js). */
export const sessionEnded = writable(false);
currentUser.subscribe((u) => { if (u) sessionEnded.set(false); });
// Whoever signs in (any path) is past it: a later sign-out never shows it again.
currentUser.subscribe((u) => { if (u) authUnreachable.set(null); });

// Synthetic local user for native standalone mode (no server configured).
// full_name is overridden at load time from the localUserName setting (set
// in the Wizard's name step) so the rest of the UI (Sidebar, Trace, etc.)
// can read $currentUser.full_name uniformly across server and local modes.
const LOCAL_USER = {
  id:        1,
  username:  'local',
  full_name: 'Local User',
  nickname:  null,
  role:      'admin',
  email:     null,
  avatar_url: null,
  birthday:  null,
  gender:    null,
};

/** Read profile fields from local settings and set $currentUser to the
 *  synthetic LOCAL_USER. Used by both native standalone and PWA single-user
 *  so the rest of the UI can read $currentUser uniformly.
 *
 *  `setUserId` controls whether to also write `wl:userId`. Native standalone
 *  always sets it (LOCAL_USER.id=1) — its settings are keyed `wl_u1_<key>`
 *  from day one. PWA single-user does NOT set it: existing installs already
 *  have settings under the anonymous `wl_<key>` prefix, and switching to a
 *  per-user key would orphan them. */
async function _hydrateLocalUser({ setUserId = true } = {}) {
  let fullName = 'Local User';
  let nickname = null;
  let birthday = null;
  let gender   = null;
  let avatar   = null;
  try {
    const { DB } = await import('../lib/db.js');
    const _s = (k) => {
      const v = DB.getSetting(k, null);
      return (typeof v === 'string' && v.trim()) ? v.trim() : null;
    };
    fullName = _s('localUserName')     || fullName;
    nickname = _s('localUserNickname') || null;
    birthday = _s('dob')               || null;
    gender   = _s('gender')            || null;
    avatar   = _s('localUserAvatar')   || null;
  } catch {}
  currentUser.set({ ...LOCAL_USER, full_name: fullName, nickname, birthday, gender, avatar_url: avatar });
  if (setUserId) localStorage.setItem('wl:userId', String(LOCAL_USER.id));
}

/** Load auth state — handles both server mode and native standalone mode */
export async function loadAuthState() {
  // Native standalone: use the synthetic local user, skip all HTTP calls.
  // Hydrate full_name / nickname / birthday / gender / avatar from settings
  // so Sidebar / Trace / Profile / etc. read $currentUser.* uniformly across
  // server and local modes. Wizard + Profile.svelte write to these keys.
  if (isNative && !getServerUrl()) {
    userMgmtActive.set(false);
    await _hydrateLocalUser();
    return;
  }

  // Native server mode: use cached auth IMMEDIATELY so app renders fast,
  // then refresh from server in the background
  if (isNative && getServerUrl()) {
    const cached = localStorage.getItem('ct:cachedUser');
    if (cached) {
      try {
        const user = JSON.parse(cached);
        // Only the account the session is for: one cached by an earlier
        // sign-in (before a Disconnect and a connect as someone else)
        // would be checked against the phone's copy as if signed in.
        const { tokenUserId } = await import('../lib/local-account.js');
        const sid = tokenUserId(getAuthToken());
        if (sid != null && String(sid) !== String(user?.id)) throw new Error('another account');
        currentUser.set(user);
        userMgmtActive.set(localStorage.getItem('ct:cachedUserMgmt') === '1');
        localStorage.setItem('wl:userId', String(user.id));
      } catch {
        // Not this session's account: the sign-in screen until the server
        // says who is signed in, never the phone's copy with nobody.
        localStorage.removeItem('ct:cachedUser');
        localStorage.removeItem('wl:userId');
      }
    }
    // No account to show yet on a server with accounts: sign-in first
    // (offline included), never the copy with no account. A server
    // without accounts (single-user) said so before, and shows the app.
    if (getStore(currentUser) == null && startState({ cachedUserMgmt: localStorage.getItem('ct:cachedUserMgmt') }).state === 'sign_in') userMgmtActive.set(true);
    // Refresh auth from server in the background (non-blocking)
    _refreshAuthFromServer();
    return;
  }

  // PWA: fetch from server (blocking: no cache to fall back on initially).
  // With an account kept here to open with, a server that doesn't answer
  // isn't waited on long: the app opens as it does offline
  // (lib/request-deadline.js).
  const kept = localStorage.getItem('ct:cachedUser') || localStorage.getItem('ct:cachedUserMgmt') === '0';
  await _fetchAuthFromServer({ waitMs: kept ? SIGN_IN_CHECK_MS : 8000 });
}

/** Fetch auth state from server — used by PWA (blocking) and as background refresh for native */
async function _fetchAuthFromServer({ waitMs = 8000 } = {}) {
  try {
    // Redirects not followed on the web: the server never sends one, so a
    // redirect is a sign-in proxy's (lib/auth-load.js).
    const timed = (url, init) => fetch(url, init).then((res) => { noteAnswered(); return res; }, (err) => { if (isDeadlineError(err)) noteQuiet(); throw err; });
    const { status: statusData, me: meData } = await readAuth(timed, _apiUrl, {
      credentials: 'include', headers: _authHeaders(), signal: deadlineSignal(waitMs),
      ...(isNative ? {} : { redirect: 'manual' }),
    });
    const user       = meData.user || null;
    // Signed out on this device since: the sign-in page says why, and the
    // account kept for opening offline goes (its queue stays, lib/offline-api.js).
    if (!user && meData.session_ended) {
      sessionEnded.set(true);
      localStorage.removeItem('ct:cachedUser');
    }
    const active     = !!statusData.active;
    authUnreachable.set(null);
    userMgmtActive.set(active);
    setupRequired.set(!!statusData.setup_required);
    // The server's word on accounts, kept for a load that can't ask it: a
    // single-user server opens offline too, one with accounts never does
    // without an account.
    if (!statusData.setup_required) localStorage.setItem('ct:cachedUserMgmt', active ? '1' : '0');

    // PWA single-user mode (server reachable, user mgmt off): hydrate the
    // synthetic LOCAL_USER from local settings so $currentUser is never
    // null. Mirrors native standalone — keeps Sidebar / Trace / gates that
    // read $currentUser.role === 'admin' working uniformly. Don't touch
    // `wl:userId`: settings already live under the anonymous `wl_<key>`
    // prefix and switching to per-user keys would silently orphan them.
    if (!active && !user) {
      await _hydrateLocalUser({ setUserId: false });
      localStorage.removeItem('wl:userId');
      if (meData.csrf) localStorage.setItem('ct:csrf', meData.csrf);
      else             localStorage.removeItem('ct:csrf');
      return;
    }

    currentUser.set(user);
    if (user) localStorage.setItem('wl:userId', String(user.id));
    else       localStorage.removeItem('wl:userId');
    // A paired watch talks to the server itself, so it needs this account's
    // address and token. Sent on every sign-in, which is also what refreshes
    // a token the watch has had refused.
    if (user && isNative) import('../lib/wear-pairing.js').then(({ pairWatch }) => pairWatch()).catch(() => {});
    if (meData.csrf) localStorage.setItem('ct:csrf', meData.csrf);
    else             localStorage.removeItem('ct:csrf');
    // Cache for offline fallback
    if (user) {
      localStorage.setItem('ct:cachedUser', JSON.stringify(user));
      localStorage.setItem('ct:cachedUserMgmt', active ? '1' : '0');
    }
    if (user) await loadServerSettings();
  } catch (e) {
    // Setting up a fresh server: the wizard stays, and says its own errors.
    if (getStore(setupRequired)) return;
    // Offline fallback for PWA (native uses cached auth above): the account
    // this browser last had, or the app for a single-user server. Otherwise
    // never the app with no account: the sign-in page, saying why.
    const start = startState({ cachedUser: localStorage.getItem('ct:cachedUser'), cachedUserMgmt: localStorage.getItem('ct:cachedUserMgmt'), failure: failureKind(e) });
    if (start.state !== 'sign_in') authUnreachable.set(null);
    if (start.state === 'cached') {
      currentUser.set(start.user);
      userMgmtActive.set(start.userMgmtActive);
      localStorage.setItem('wl:userId', String(start.user.id));
      return;
    }
    if (start.state === 'single_user') {
      userMgmtActive.set(false);
      await _hydrateLocalUser({ setUserId: false });
      return;
    }
    if (start.state === 'as_before') {
      // Never asked since this version, and no answer: as it always opened.
      userMgmtActive.set(false);
      currentUser.set(null);
      return;
    }
    console.warn('[auth] could not read who is signed in:', e?.status || e?.message || e);
    currentUser.set(null);
    userMgmtActive.set(true);
    const { serverProblemText } = await import('../lib/server-signin.js');
    authUnreachable.set(serverProblemText(e, { native: isNative }));
  }
}

/**
 * Signed in, and the app's pages can't read the server while the phone
 * reaches it: a reverse proxy stripping CORS (#48). Every request fails
 * as if offline, so say why once, instead of nothing. A refused request
 * is a TypeError; a timeout isn't, and is offline as before.
 */
let _pagesBlockedSaid = false;
async function _sayIfPagesBlocked(e) {
  if (_pagesBlockedSaid || !(e instanceof TypeError) || !getStore(currentUser)) return;
  try {
    // CookTrace's native check (Android's HTTP, no CORS): throws unless
    // the server itself answered.
    const { checkServer, checkPagesCanRead } = await import('../lib/server-signin.js');
    await checkServer(getServerUrl());
    // Only a refusal the pages see again: a TypeError from anything else
    // in the refresh isn't the proxy.
    await checkPagesCanRead(getServerUrl());
  } catch (e2) {
    if (!e2?.cors || _pagesBlockedSaid) return; // the server out of reach too: offline, as before
    _pagesBlockedSaid = true;
    const { showToast } = await import('./toast.js');
    showToast(e2.message, 12000, 'error');
  }
}

/** Background refresh — updates cached auth if server is reachable.
 *  On native, never clear currentUser silently if the server is unreachable;
 *  but DO clear it when the server explicitly says "no user" (401 from /me),
 *  which is what happens after logout. */
async function _refreshAuthFromServer() {
  if (isNative) {
    try {
      const [statusRes, meRes] = await Promise.all([
        fetch(_apiUrl('/api/auth/status'), { credentials: 'include', headers: _authHeaders(), signal: AbortSignal.timeout(3000) }),
        fetch(_apiUrl('/api/auth/me'),     { credentials: 'include', headers: _authHeaders(), signal: AbortSignal.timeout(3000) }),
      ]);
      // Status tells us whether multi-user mode is on. Always update if it
      // came back ok — independent of whether /me succeeds.
      let active = null;
      if (statusRes.ok) {
        try {
          const sd = await statusRes.json();
          active = !!sd.active;
          userMgmtActive.set(active);
          localStorage.setItem('ct:cachedUserMgmt', active ? '1' : '0');
        } catch {}
      }
      // 401 from /me means logged-out (after a logout call, or token expired).
      // Clear local user state so needsLogin in App.svelte fires the Login route.
      let meData = null;
      if (meRes.ok) { try { meData = await meRes.json(); } catch {} }
      // Signed out on this device (a password change, Sign Out Everywhere):
      // the sign-in page, saying why. The phone's copy and its unsent
      // changes stay for the account's next sign-in.
      if (meData?.session_ended && !meData.user) {
        const { endSessionHere } = await import('../lib/fresh-session.js');
        await endSessionHere();
        return;
      }
      if (meRes.status === 401) {
        currentUser.set(null);
        localStorage.removeItem('wl:userId');
        localStorage.removeItem('ct:cachedUser');
        localStorage.removeItem('ct:csrf');
        return;
      }
      if (!meRes.ok || !meData) return; // actual server error: keep cached auth
      const user       = meData.user || null;
      if (!user) return; // don't clear auth on native — keep cached user
      currentUser.set(user);
      localStorage.setItem('wl:userId', String(user.id));
      localStorage.setItem('ct:cachedUser', JSON.stringify(user));
      if (meData.csrf) localStorage.setItem('ct:csrf', meData.csrf);
      await loadServerSettings();
    } catch (e) {
      // Server unreachable: keep cached auth. Unless the server answers
      // the phone and only the app's pages can't read it (#48).
      _sayIfPagesBlocked(e);
    }
    return;
  }
  try {
    await _fetchAuthFromServer();
  } catch {}
}

/**
 * Inspect the URL hash for an OIDC callback marker and act on it:
 *   - ?oidc=ok      → toast success, refresh auth + settings
 *   - ?oidc=linked  → toast linked, refresh auth (Profile-page link flow)
 *   - ?oidc_error=  → toast the (URL-decoded) error message
 *
 * Strips the marker from the URL after handling so a refresh doesn't repeat
 * the side effects.
 */
export async function handleOidcCallback() {
  if (typeof window === 'undefined' || !window.location?.hash) return false;
  const hash = window.location.hash; // e.g. "#/?oidc=ok" or "#/profile?oidc_error=foo"
  const qIdx = hash.indexOf('?');
  if (qIdx < 0) return false;
  const path = hash.slice(0, qIdx);
  const params = new URLSearchParams(hash.slice(qIdx + 1));
  const ok = params.get('oidc');
  const err = params.get('oidc_error');
  if (!ok && !err) return false;

  // Strip marker(s) and leave the rest of the query intact.
  params.delete('oidc');
  params.delete('oidc_error');
  const remaining = params.toString();
  const cleanHash = remaining ? `${path}?${remaining}` : path;
  history.replaceState(history.state, '', window.location.pathname + window.location.search + cleanHash);

  const { showSuccess, showError } = await import('./toast.js');
  const { get } = await import('svelte/store');
  const { _ } = await import('svelte-i18n');
  const t = (key, fallback) => {
    try { const v = get(_)(key); return (v && v !== key) ? v : fallback; }
    catch { return fallback; }
  };
  if (err) {
    const { failed } = await import('../lib/messages.js');
    showError(failed('fail.sign_in', decodeURIComponent(err)));
    return true;
  }
  if (ok === 'ok') {
    showSuccess(t('done.signed_in', 'Signed in'));
    await _fetchAuthFromServer();
  } else if (ok === 'linked') {
    showSuccess(t('done.linked', 'Account linked'));
    await _fetchAuthFromServer();
  }
  return true;
}

export async function logout() {
  // OIDC RP-initiated logout: ask the server for an end_session URL so
  // signing out also ends the IdP session and the next sign-in isn't
  // silently completed by a still-alive IdP cookie. Mobile flag tells
  // the server to use the cooktrace://oidc-callback deep link as
  // post_logout_redirect_uri so the Capacitor browser can route back
  // into the app after the IdP destroys the session.
  let logoutUrl = null;
  // Android: the phone keeps its copy of the account, so signing back in to
  // the same account picks up where it left off. Send what's waiting first,
  // while the session still works: a push only, cut off after a few
  // seconds. What can't go now stays for this account (lib/local-account.js
  // keeps it from going up under anyone else).
  if (isNative && getServerUrl()) {
    try {
      const { pushBeforeSignOut } = await import('../lib/sync.js');
      await pushBeforeSignOut();
    } catch { /* never block sign-out */ }
  }
  try {
    const logoutPath = isNative
      ? '/api/auth/oidc/logout?mobile=1'
      : '/api/auth/oidc/logout';
    // Native clients send back the id_token_hint + providerId they were
    // handed at OIDC login time. PWA leaves the body empty and the server
    // reads the matching httpOnly cookie instead.
    let body = null;
    if (isNative) {
      try {
        const raw = localStorage.getItem('ct:oidc_logout_hint');
        if (raw) body = JSON.parse(raw);
      } catch {}
    }
    const oidcRes = await fetch(_apiUrl(logoutPath), {
      method: 'POST',
      credentials: 'include',
      // Android: a server that doesn't answer never holds up signing out.
      ...(isNative ? { signal: AbortSignal.timeout(5000) } : {}),
      headers: { ..._authHeaders(), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const oidcData = await oidcRes.json().catch(() => null);
    logoutUrl = oidcData?.logoutUrl || null;
    try { localStorage.removeItem('ct:oidc_logout_hint'); } catch {}
  } catch {}
  // Anything changed offline goes up before the session ends, and the copy
  // this browser keeps is cleared afterwards so the next account can't read
  // it. If it can't go up (signing out in a shop with no signal), ask first:
  // clearing it would destroy work the user never saw fail.
  if (!isNative) {
    try {
      const { flushOutbox, clearOffline, pendingCount } = await import('../lib/offline-api.js');
      const sent = await flushOutbox().catch(() => false);
      if (!sent && (await pendingCount()) > 0) {
        const waiting = await pendingCount();
        const { confirmDialog } = await import('./confirmDialog.js');
        const { get: getStore } = await import('svelte/store');
        const { _: t } = await import('svelte-i18n');
        const say = getStore(t);
        const ok = await confirmDialog({
          title: say('sync.sign_out_waiting_title'),
          message: say('sync.sign_out_waiting', { values: { count: waiting } }),
          confirmText: say('sync.sign_out_anyway'),
          dangerous: true,
        });
        if (!ok) return;
      }
      await clearOffline();
    } catch { /* nothing queued, or no database */ }
    // Pictures this account opened (service worker cache) go with it too, so
    // the next account on this browser doesn't see them.
    try { if (typeof caches !== 'undefined') await caches.delete('uploads-cache'); } catch { /* nothing cached */ }
  }
  try { await fetch(_apiUrl('/api/auth/logout'), { method: 'POST', credentials: 'include', headers: _authHeaders(), ...(isNative ? { signal: AbortSignal.timeout(5000) } : {}) }); } catch {}
  // Clear auth state — but keep cached data (foods, images, server URL)
  if (isNative) {
    const { setAuthToken } = await import('../lib/platform.js');
    setAuthToken(null);
    // The server's cookie from this sign-in can't stand in for the next.
    try { await (await import('../lib/local-account.js')).forgetServerCookies(); } catch { /* none */ }
    // Wipe biometric-cached JWT too, otherwise the next launch could bypass
    // the password gate after the user explicitly signed out.
    try {
      const { clearSavedToken } = await import('../lib/biometric.js');
      await clearSavedToken();
    } catch {}
  }
  localStorage.removeItem('wl:userId');
  localStorage.removeItem('ct:cachedUser');
  localStorage.removeItem('ct:csrf');
  // What the app holds in memory is this account's: gone before anyone
  // else signs in (lib/user-state.js). A sync still running writes nothing
  // more (lib/local-account.js).
  try {
    const { resetUserState } = await import('../lib/user-state.js');
    await resetUserState();
    if (isNative) {
      const la = await import('../lib/local-account.js');
      la.bumpAccountGeneration();
      la.resetAccountGate();
    }
  } catch { /* never block sign-out */ }
  currentUser.set(null);
  // The watch should not keep a working token for an account that signed out.
  if (isNative) import('../lib/wear-pairing.js').then(({ unpairWatch }) => unpairWatch()).catch(() => {});
  // Note: userMgmtActive is a server-wide flag, not per-session. Don't flip
  // it on logout — that hides the Login gate in App.svelte (needsLogin =
  // userMgmtActive && !currentUser) and leaves the user stuck in a half-
  // rendered app. Keep the cached value too so a post-logout reload doesn't
  // briefly flicker into the wizard before the server confirms.
  if (logoutUrl) {
    if (isNative) {
      try {
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url: logoutUrl, presentationStyle: 'popover' });
      } catch {}
    } else {
      window.location.href = logoutUrl;
    }
  }
}

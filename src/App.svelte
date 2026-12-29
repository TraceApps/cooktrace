<script>
  import { failed } from './lib/messages.js';
  import { onMount }   from 'svelte';
  import { fade, fly, slide } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { portal } from './lib/portal.js';
  import { initFold } from './lib/fold.js';
  import { isPullSyncExempt } from './lib/pull-sync.js';
  import { offlineState } from './lib/offline-api.js';
  import { handleBack } from './lib/back-stack.js';
  import Router, { location, replace } from 'svelte-spa-router';
  import { HOME_TAB, isHomeTab, trackTabDepth } from './lib/tab-nav.js';
  import { forget as forgetRecipeList, isRecipesSection } from './lib/recipe-list-state.js';

  import BottomNav from './components/layout/BottomNav.svelte';
  import Sidebar   from './components/layout/Sidebar.svelte';
  import UpdateBanner from './components/UpdateBanner.svelte';
  import TopTimerPill from './components/recipe/TopTimerPill.svelte';
  import CookingNow from './components/recipe/CookingNow.svelte';
  import { cookModeActive } from './stores/cookMode.js';
  import Toast     from './components/ui/Toast.svelte';
  import ConfirmDialogMount from './components/ui/ConfirmDialogMount.svelte';
  import PlainHttpSheetMount from './components/ui/PlainHttpSheetMount.svelte';
  import { DB }    from './lib/db.js';
  import { navStyle, applyAccentColor, accentColor, applyAppearance, appearance, disableAnimations, sidebarPersistent, language, pageBanners, bannerStyle, bannerAnimation, forceMobileLayout, reloadSettingStores } from './stores/settings.js';
  import { _, locale } from 'svelte-i18n';
  import { currentUser, userMgmtActive, setupRequired, loadAuthState, handleOidcCallback } from './stores/auth.js';
  import { needsNativeSetup, isNative, getNativeMode, getServerUrl, apiUrl, getAuthToken } from './lib/platform.js';
  import { writable, get as getStore } from 'svelte/store';
  import { createSetupCheck } from './lib/setup-gate.js';
  import { describeConnectionIssue } from './lib/connection-message.js';
  import { accountGate, ensureLocalAccount, accountReadyFor } from './lib/local-account.js';

  // Sync state — mirrored from the real sync store (dynamically imported).
  // Includes the smart-banner fields (connectionIssue, showErrorBanner) so
  // the banner + red cloud badge below stay reactive to the classifier.
  const syncState = writable({
    syncing: false, phase: '', progress: '', lastSync: null, error: null, online: true,
    connectionIssue: null, showErrorBanner: false,
  });
  $: _syncModeActive = isNative && getNativeMode() === 'server';
  // Server is reachable when we've seen a healthy probe recently AND no
  // structured issue is outstanding. Drives both the red cloud badge and
  // the banner suppression logic — matches NT's exact predicate.
  $: _serverReachable = $syncState.online && !$syncState.connectionIssue;
  // The server answers but the sync is failing, as opposed to no network at all.
  $: _syncFailing = $syncState.online && !!$syncState.connectionIssue;
  // The same badge for the web app, which keeps working offline in the
  // browser: amber while anything is waiting, red if the server refuses it.
  $: _webOffline = !isNative && ($offlineState.online === false || $offlineState.pending > 0);
  $: _webFailing = !isNative && (!!$offlineState.error || ($offlineState.refused || []).length > 0);
  // Tell them once, in their own words, what the server would not take.
  let _toldRefused = 0;
  $: if (!isNative && ($offlineState.refused || []).length > _toldRefused) {
    _toldRefused = $offlineState.refused.length;
    const _say = $offlineState.refused.map(r => $_('sync.refused', { values: { what: r.what, reason: r.reason } }));
    import('./stores/toast.js').then(({ showError }) => _say.forEach(m => showError(m)));
    import('./lib/offline-api.js').then(m => m.forgetRefused());
  }
  // Reactive copy build. Fed by the sync engine's classifier; falls back
  // to the generic "Sync error" title + raw message when a non-connection
  // error is surfaced with showFailureBanner=true.
  $: _connectionCopy = describeConnectionIssue($syncState.connectionIssue, $_, true);
  $: _syncBannerCopy = $syncState.showErrorBanner && _connectionCopy
    ? { ..._connectionCopy, icon: _connectionCopy.tone === 'wait' ? 'cloud_off' : 'cloud_alert' }
    : ($syncState.showErrorBanner && $syncState.error
      ? { title: $_('sync.error_title'), detail: $syncState.error, icon: 'error', tone: 'bad' }
      : null);

  // Pull-to-refresh gesture (native server mode). Mirrors NT App.svelte.
  const PULL_SYNC_SLOP = 10;
  const PULL_SYNC_THRESHOLD = 64;
  const PULL_SYNC_MAX = 88;
  let _pullStartX = 0;
  let _pullStartY = 0;
  let _pullDistance = 0;
  let _pullTracking = false;
  let _pullRefreshing = false;
  let _retryingConnection = false;

  async function _waitForSyncIdle(maxMs = 4000) {
    const start = Date.now();
    return new Promise(resolve => {
      const check = () => {
        let s; syncState.subscribe(v => s = v)();
        if (!s?.syncing || Date.now() - start > maxMs) resolve();
        else setTimeout(check, 100);
      };
      check();
    });
  }

  async function _runForcedSync() {
    try {
      const mod = await import('./lib/sync.js');
      let result = await mod.fullSync(false, true, true);
      if (result?.reason === 'busy') {
        await _waitForSyncIdle();
        result = await mod.fullSync(false, true, true);
      }
      return result;
    } catch (e) {
      console.warn('[sync] forced sync failed:', e?.message);
      return { ok: false };
    }
  }

  async function _retryServerConnection() {
    if (_retryingConnection) return;
    _retryingConnection = true;
    try { await _runForcedSync(); }
    finally { _retryingConnection = false; }
  }

  // Dismiss clears only the full banner surface; connectionIssue stays
  // so the cloud badge + Settings status keep telling the truth about
  // reachability. Dynamic-import reaches the REAL sync store, not the
  // App.svelte mirror — mirrors are one-way.
  async function _dismissSyncBanner() {
    try {
      const mod = await import('./lib/sync.js');
      mod.syncState.update(s => ({ ...s, showErrorBanner: false, error: null }));
    } catch { /* silent */ }
  }

  function _startPullSync(event) {
    if (!_syncModeActive || _pullRefreshing || sidebarOpen || showNativeSetup) return;
    // Dialogs, sheets, sidebars, the bottom bar and anything draggable keep
    // their own touch handling. See src/lib/pull-sync.js.
    if (isPullSyncExempt(event.target)) return;
    // Walk up from the touch target to the nearest scrolling ancestor.
    // Handles both editor pages (their own `.page-shell.editor-page`
    // becomes the scroller because it's position: fixed + overflow-y: auto)
    // AND list pages (scrolling bubbles to `.page-transition`). A single
    // gate covers any future scroll container without needing an allowlist.
    let el = event.target;
    while (el && el !== document.body) {
      const s = getComputedStyle(el);
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
        if (el.scrollTop > 0) return;
        break;
      }
      el = el.parentElement;
    }
    _pullStartX = event.touches[0].clientX;
    _pullStartY = event.touches[0].clientY;
    _pullTracking = true;
    _pullDistance = 0;
  }
  function _movePullSync(event) {
    if (!_pullTracking) return;
    const dx = event.touches[0].clientX - _pullStartX;
    const dy = event.touches[0].clientY - _pullStartY;
    if (Math.abs(dx) > Math.abs(dy)) { _pullTracking = false; _pullDistance = 0; return; }
    if (dy < PULL_SYNC_SLOP) return;
    event.preventDefault();
    _pullDistance = Math.min(PULL_SYNC_MAX, (dy - PULL_SYNC_SLOP) * 0.5);
  }
  async function _finishPullSync() {
    if (!_pullTracking) return;
    const hit = _pullDistance >= PULL_SYNC_THRESHOLD;
    _pullTracking = false;
    if (!hit) { _pullDistance = 0; return; }
    _pullRefreshing = true;
    console.info('[sync] pull-to-refresh triggered');
    try { await _runForcedSync(); }
    finally { _pullRefreshing = false; _pullDistance = 0; }
  }
  function _cancelPullSync() { _pullTracking = false; _pullDistance = 0; }

  // Drive svelte-i18n's active locale from the user's saved language setting.
  $: if ($language) locale.set($language);
  import NativeSetup from './routes/NativeSetup.svelte';

  let showNativeSetup = needsNativeSetup();

  // Eagerly imported (start page + the two tabs users land on most).
  import Recipes      from './routes/Recipes.svelte';
  import RecipeView   from './routes/RecipeView.svelte';
  import Pantry       from './routes/Pantry.svelte';
  import CookDiary    from './routes/CookDiary.svelte';
  import Shopping     from './routes/Shopping.svelte';
  import Login          from './routes/Login.svelte';
  import Trace      from './components/ai/Trace.svelte';

  // Lazy-loaded routes. svelte-spa-router accepts a `wrap()` async
  // component, so we defer the heavier pages (editors, Manage, Settings,
  // Wizard, public viewer) until the user navigates to them. Cuts the
  // start-page bundle by roughly 30%.
  import { wrap } from 'svelte-spa-router/wrap';
  const RecipeEditor   = wrap({ asyncComponent: () => import('./routes/RecipeEditor.svelte') });
  const PantryItemLink = wrap({ asyncComponent: () => import('./routes/PantryItemLink.svelte') });
  const RecipeVersion  = wrap({ asyncComponent: () => import('./routes/RecipeVersion.svelte') });
  const Manage         = wrap({ asyncComponent: () => import('./routes/Manage.svelte') });
  const CookbookView   = wrap({ asyncComponent: () => import('./routes/CookbookView.svelte') });
  const PublicRecipe   = wrap({ asyncComponent: () => import('./routes/PublicRecipe.svelte') });
  const Settings       = wrap({ asyncComponent: () => import('./routes/Settings.svelte') });
  const Wizard         = wrap({ asyncComponent: () => import('./routes/Wizard.svelte') });
  const Profile        = wrap({ asyncComponent: () => import('./routes/Profile.svelte') });
  const ForgotPassword = wrap({ asyncComponent: () => import('./routes/ForgotPassword.svelte') });
  const ResetPassword  = wrap({ asyncComponent: () => import('./routes/ResetPassword.svelte') });
  const AcceptInvite   = wrap({ asyncComponent: () => import('./routes/AcceptInvite.svelte') });

  const routes = {
    '/':                   Recipes,
    '/recipes':            Recipes,
    '/recipes/edit':       RecipeEditor,
    '/recipes/edit/:id':   RecipeEditor,
    '/recipes/:id/history/:rev': RecipeVersion,
    '/recipes/:id':        RecipeView,
    '/pantry':             Pantry,
    // The full-page editor is gone (#111): an old link or bookmark to it
    // opens the item's sheet, or the Pantry.
    '/pantry/edit':        PantryItemLink,
    '/pantry/edit/:id':    PantryItemLink,
    '/pantry/:id':         PantryItemLink,
    '/diary':              CookDiary,
    '/shopping':           Shopping,
    '/manage':             Manage,
    '/manage/:section':    Manage,
    '/cookbooks/:id':      CookbookView,
    '/r/:token':           PublicRecipe,
    '/settings':           Settings,
    '/settings/:section':  Settings,
    '/wizard':             Wizard,
    '/profile':            Profile,
    '/forgot-password':    ForgotPassword,
    '/reset-password':     ResetPassword,
    '/accept-invite':      AcceptInvite,
    '*':                   Recipes,
  };

  // Hide bottom nav + sidebar on full-screen detail/editor pages.
  // `/recipes/` (with trailing slash) catches /recipes/:id and /recipes/edit*
  // while keeping nav visible on the bare `/recipes` list.
  // The pages someone opens signed out, from an email or a link (Forgot
  // Password, Reset Password, Accept Invite): they skip the sign-in screen,
  // and like it they show no app menus (nutritrace#368).
  const AUTH_BYPASS = ['/forgot-password', '/reset-password', '/accept-invite'];
  const NAV_HIDDEN = ['/wizard', '/profile', '/recipes/', '/pantry/', '/cookbooks/', '/r/'];
  $: showNav       = !NAV_HIDDEN.some(p => $location.startsWith(p)) && !AUTH_BYPASS.includes($location);
  // The Recipes list's search and filters live for as long as the person stays in the
  // Recipes section; another tab starts it fresh (lib/recipe-list-state.js).
  $: if (!isRecipesSection($location)) forgetRecipeList();

  let _viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => { _viewportW = window.innerWidth; });
  }
  $: _persistentAllowed = _viewportW >= 768;

  $: _hasSidebar   = showNav && ($navStyle === 'sidebar' || $navStyle === 'both');
  $: sidebarPinned = _hasSidebar && _persistentAllowed && $sidebarPersistent;
  $: showHamburger = _hasSidebar && !sidebarPinned;

  // --page-top: just the device safe area (hamburger floats over banner)
  // --hamburger-offset: aligns h1 left edge with hamburger button left edge
  //   (used by the banner-on layout where the title sits BELOW the button)
  // --hamburger-row: extra header top-padding so title sits below hamburger
  //   (banner-on only — compact / no-banner layout drops this)
  // --hamburger-clearance: button RIGHT edge + small gap, used by the
  //   compact (banner-off) layout where the title sits BESIDE the button
  //   and needs padding-left to clear the button itself.
  // --sidebar-w: shifts content right when sidebar is persistent
  $: if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--page-top', 'var(--safe-top)');
    document.documentElement.style.setProperty(
      '--hamburger-offset',
      showHamburger ? '12px' : '0px'
    );
    // --hamburger-row only adds a vertical row of padding when the
    // banner-on layout is active (title sits BELOW the floating
    // hamburger). In banner-off / compact mode the title sits NEXT to
    // the button so no extra row is needed.
    // All three banner modes share the compact-header geometry
    // (illustrated SVG banners were retired). --hamburger-row stays 0.
    document.documentElement.style.setProperty('--hamburger-row', '0px');
    // 12px (left margin) + 40px (button width) + 12px (gap before title)
    document.documentElement.style.setProperty(
      '--hamburger-clearance',
      showHamburger ? '64px' : '0px'
    );
    document.documentElement.style.setProperty(
      '--sidebar-w',
      sidebarPinned ? '280px' : '0px'
    );
  }

  let sidebarOpen = false;

  let _prevPinned = false;
  function _syncSidebarToPin(pinned) {
    if (pinned) {
      sidebarOpen = true;
    } else if (_prevPinned) {
      sidebarOpen = false;
    }
    _prevPinned = pinned;
  }
  $: _syncSidebarToPin(sidebarPinned);

  $: if (!_hasSidebar) sidebarOpen = false;

  $: applyAccentColor($accentColor);
  $: applyAppearance($appearance);

  // Force-mobile layout: gates every desktop @media rule via the
  // :global(html:not(.force-mobile-layout)) prefix in Settings. When
  // on, wide viewports still get the mobile pattern (single-column
  // drill-in settings, no rail).
  $: if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('force-mobile-layout', !!$forceMobileLayout);
    // Room for two panes beside whatever sidebar is pinned, rather than a
    // desktop-sized viewport. A foldable's inner display is around 840px
    // open flat, so a 1024px gate left it on the phone layout on the one
    // screen with the most room. Matches NoteTrace.
    document.documentElement.classList.toggle(
      'wide-content',
      !$forceMobileLayout && _viewportW - (sidebarPinned ? 280 : 0) >= 720,
    );
  }

  $: if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('no-animations', !!$disableAnimations);
    // Apply exactly one `banner-animation-<style>` class on documentElement
    // so the CSS animation rules in base.css can target a single decorative
    // style without conflicting selectors. Only active when bannerStyle is
    // 'animated'; gradient + off get no animation class regardless.
    for (const cls of ['banner-animation-shimmer','banner-animation-drift','banner-animation-pulse','banner-animation-aurora']) {
      document.documentElement.classList.remove(cls);
    }
    if ($bannerStyle === 'animated') {
      document.documentElement.classList.add(`banner-animation-${$bannerAnimation || 'shimmer'}`);
    }
  }

  onMount(async () => {
    trackTabDepth();
    initFold();
    // Everyone's defaults (language, units, formats) from the server, signed
    // in or not: a setting nobody chose follows them (cooktrace#93).
    import('./stores/settings.js').then(({ loadInstanceDefaults }) => loadInstanceDefaults()).catch(() => {});
    // Update checks: a device that was already using the app keeps checking,
    // a fresh one stays quiet until setup asks. Runs first so nothing above
    // can skip it (see lib/updates.js).
    import('./lib/updates.js').then(({ migrateAutoCheck }) => migrateAutoCheck()).catch(() => {});
    // Local-mode scheduled backup tick — JS-side scheduler that fires
    // exportLocalZip() when due. No-ops in PWA / server modes. See
    // src/lib/local-backup-scheduler.js for design notes.
    if (isNative && getNativeMode() === 'local') {
      import('./lib/local-backup-scheduler.js').then(({ startLocalBackupScheduler }) => {
        startLocalBackupScheduler();
      }).catch(e => console.warn('[local-backup] scheduler start failed:', e?.message));
    }

    if (isNative) {
      // Update-notification tap listener: registered at boot so a
      // shade-notification tap that cold-starts the app still routes
      // to Settings → Updates for the install action.
      import('./lib/notifications.js').then(({ registerUpdateTapListener }) => {
        registerUpdateTapListener(() => {
          import('svelte-spa-router').then(({ push }) => push('/settings/updates'));
        });
      }).catch(() => { /* ignore */ });

      // The clock the phone and the wrist share, while a cook is handed
      // over. It sends nothing until there is one.
      import('./lib/wear-timers.js').then(({ watchTimers }) => watchTimers())
        .catch(() => { /* ignore */ });

      // Cook timers ring from the phone itself, locked or closed (#77).
      import('./lib/native-timers.js').then(({ phoneTimers }) => phoneTimers())
        .catch(() => { /* ignore */ });

      // Clean stale APKs from Directory.Data/updates/ on boot.
      import('./lib/updates.js').then(({ cleanUpdateCache }) => {
        cleanUpdateCache();
      }).catch(() => { /* ignore */ });
    } else {
      // PWA: register the service worker via virtual:pwa-register so we
      // get onNeedRefresh callbacks. Without this, registerType:'prompt'
      // downloads new bundles but never tells the app they're ready.
      import('./lib/pwa-update.js').then(({ registerPwaSw }) => registerPwaSw()).catch(() => {});
    }

    // Visibility-change trigger for BOTH update channels. A user who
    // leaves the tab open for hours / a laptop that resumes from sleep
    // gets a re-check the moment the tab regains focus — respecting the
    // per-user cadence setting (Settings → Updates). The GitHub-tag
    // check returns cached inside the cadence window; the PWA SW-file
    // check just forces the browser to compare sw.js against what it
    // registered (otherwise the browser only bothers every 24h).
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        import('./lib/updates.js').then(({ checkForUpdate, getAutoCheck }) => {
          if (!getAutoCheck()) return;
          checkForUpdate({ force: false }).catch(() => {});
        }).catch(() => {});
        if (!isNative) {
          import('./lib/pwa-update.js').then(({ checkForPwaUpdate }) => checkForPwaUpdate()).catch(() => {});
        }
      });
    }

    // Periodic PWA-bundle poll on the same cadence as the GitHub-tag
    // check, so a tab that stays open all day still surfaces a fresh
    // deploy without a full reload. Cadence honors the same
    // updateCheckInterval setting; 0 (manual) disables the poll.
    if (!isNative && typeof window !== 'undefined') {
      Promise.all([
        import('./lib/pwa-update.js'),
        import('./stores/settings.js'),
      ]).then(([{ checkForPwaUpdate }, { updateCheckInterval }]) => {
        let _pwaPollTimer = null;
        const _resetPoll = (hours) => {
          if (_pwaPollTimer) clearInterval(_pwaPollTimer);
          _pwaPollTimer = null;
          const h = Number(hours) || 0;
          if (!h) return; // manual only
          _pwaPollTimer = setInterval(checkForPwaUpdate, h * 60 * 60 * 1000);
        };
        updateCheckInterval.subscribe(_resetPoll);
      }).catch(() => {});
    }

    if (isNative) {

      import('@capacitor/app').then(({ App }) => {
        let lastBack = 0;
        App.addListener('backButton', ({ canGoBack }) => {
          // An open sheet, dialog or overlay closes first, then the slide-out
          // sidebar, and only then does back leave the page.
          if (handleBack()) return;
          if (sidebarOpen && !sidebarPinned) { sidebarOpen = false; return; }
          if (canGoBack) {
            window.history.back();
          } else if (!isHomeTab(getStore(location))) {
            // Tabs don't add to the history (lib/tab-nav.js): from another
            // tab, back goes to Recipes, and from there it leaves (#99).
            replace(HOME_TAB);
          } else {
            const now = Date.now();
            if (now - lastBack < 2000) {
              App.exitApp();
            } else {
              lastBack = now;
              import('./stores/toast.js').then(({ showSuccess }) => {
                showSuccess($_('done.tap_exit'));
              });
            }
          }
        });
        // Deep link callbacks: cooktrace://oidc-callback?code=… (or ?token=…
        // from servers older than the single-use code hand-off)
        // The app icon's shortcuts (from TraceApps/nutritrace#278): one that
        // starts the app arrives as the launch URL, and appUrlOpen below fires
        // for it too (lib/app-shortcut.js lets only the first through).
        App.getLaunchUrl?.().then(async (r) => {
          if (!/^cooktrace:\/\/new\//i.test(String(r?.url || ''))) return;
          const [{ parseAppLink }, sc] = await Promise.all([import('./lib/app-link.js'), import('./lib/app-shortcut.js')]);
          if (!sc.firstLaunchRead()) return; // not again after a reload
          const route = sc.shortcutRoute(sc.shortcutFromAppLink(parseAppLink(r.url)));
          if (route) (await import('svelte-spa-router'))[sc.shortcutNav(window.location.hash)](route);
        }).catch(() => {});
        App.addListener('appUrlOpen', async ({ url }) => {
          console.log('[app] deep link received:', url);
          try {
            // Read by hand (lib/app-link.js): older WebViews leave new URL()'s
            // host empty for this scheme, so SSO never finished there.
            const { parseAppLink } = await import('./lib/app-link.js');
            const link = parseAppLink(url);
            if (!link) throw new Error('not an app link');
            const params = link.params;
            const host = link.host;
            if (host === 'new') {
              // A shortcut (res/xml/shortcuts.xml): Recipes opens what it asks for.
              const sc = await import('./lib/app-shortcut.js');
              const route = sc.shortcutRoute(sc.shortcutFromAppLink(link));
              if (route) (await import('svelte-spa-router'))[sc.shortcutNav(window.location.hash)](route);
              return;
            }
            if (host === 'oidc-callback') {
              const errMsg = params.get('error');
              const linked = params.get('linked');
              let token = params.get('token');
              let idTokenHint = params.get('id_token_hint');
              let providerId  = params.get('provider_id');
              const code = params.get('code');
              // Signed in from Settings > Server Connection, with the phone
              // still in local mode: the token goes back to that screen, which
              // moves the phone's data over as a password sign-in does
              // (TraceApps/notetrace#36). That sign-in takes only the
              // single-use code it asked for, never a bare token another app
              // could hand over (lib/server-signin.js).
              const { pendingSsoConnect, forgetSsoConnect, ssoConnectResult, ssoCallbackAction } = await import('./lib/server-signin.js');
              const { redeemHandoff, challengeSent } = await import('./lib/oidc-app-handoff.js');
              const connecting = pendingSsoConnect(getNativeMode());
              const action = ssoCallbackAction({ code, token, error: errMsg, connecting, challengeSent: challengeSent() });
              if (connecting && action.do !== 'none') forgetSsoConnect();
              if (action.do === 'refuse') {
                import('./stores/toast.js').then(({ showError }) => showError($_('server_signin.token_refused')));
                return;
              }
              if (action.do === 'redeem') {
                try {
                  const data = await redeemHandoff(code, action.server);
                  token = data.token;
                  idTokenHint = data.id_token_hint || null;
                  providerId = data.provider_id != null ? String(data.provider_id) : null;
                } catch (e) {
                  import('./stores/toast.js').then(({ showError }) => showError(failed('fail.sign_in', e)));
                  return;
                }
              }
              if (connecting && token && !errMsg) {
                ssoConnectResult.set({ url: connecting.url, token, idTokenHint, providerId });
                window.location.hash = '#/settings/serverconn';
              } else if (errMsg) {
                import('./stores/toast.js').then(({ showError }) => showError(failed('fail.sign_in', decodeURIComponent(errMsg))));
              } else if (linked) {
                import('./stores/toast.js').then(({ showSuccess }) => showSuccess($_('done.linked')));
                await loadAuthState();
              } else if (token) {
                const { setAuthToken } = await import('./lib/platform.js');
                setAuthToken(token);
                // Stash the OIDC session hint so logout() can ask the IdP
                // to end the session via RP-initiated logout. PWA stores
                // this in an httpOnly cookie at the same point; native
                // can't reach that jar so we keep the equivalent here.
                if (idTokenHint && providerId) {
                  try {
                    localStorage.setItem('ct:oidc_logout_hint', JSON.stringify({
                      providerId,
                      idTokenHint,
                    }));
                  } catch {}
                }
                // A shortcut waiting under the sign-in screen opens next.
                const { isShortcutHash } = await import('./lib/app-shortcut.js');
                const shortcutWaiting = isShortcutHash(window.location.hash);
                import('./stores/toast.js').then(({ showSuccess }) => showSuccess($_('done.signed_in')));
                await loadAuthState();
                // Re-evaluate the NativeSetup gate. Without this the user
                // completes OIDC from NativeSetup, gets a valid token, and
                // stays visually stuck on the setup screen — because the
                // showNativeSetup flag was captured at App.svelte mount and
                // never re-checked. needsNativeSetup() reads the current
                // nativeMode + serverUrl which NativeSetup persists before
                // opening the OIDC browser, so this correctly flips to
                // false and reveals the router. Cross-app fix mirrored
                // from NutriTrace #110.
                showNativeSetup = needsNativeSetup();
                if (!shortcutWaiting) window.location.hash = '#/';
                // A plain-HTTP server confirmed on the setup screen isn't in the
                // image and media policy set at start (from
                // TraceApps/nutritrace#194); only a reload adds it.
                const { mediaPolicyStale } = await import('./lib/plain-http.js');
                if (mediaPolicyStale(document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content)) {
                  window.location.reload();
                }
              }
            }
          } catch (e) {
            console.warn('[app] deep link parse error:', e);
          }
        });
      });
    }

    // A saved server on plain http:// that this build hasn't been told to use
    // (from TraceApps/nutritrace#194): connected from a build that allowed
    // plain HTTP. Asked here, before anything goes to the server; until it's
    // confirmed nothing does (lib/plain-http.js), the app works from what's on
    // the phone, and the next launch asks again. One that isn't on your own
    // network is refused.
    if (isNative && getServerUrl()) {
      const saved = getServerUrl();
      const { serverAddressCheck, confirmPlainHttp } = await import('./lib/plain-http.js');
      const plain = serverAddressCheck(saved);
      if (plain === 'ask' || plain === 'refuse') {
        authLoaded = false;
        const { askPlainHttp } = await import('./stores/plainHttp.js');
        if (await askPlainHttp(saved, { kind: plain, stored: true })) {
          confirmPlainHttp(saved);
          window.location.reload();
          return;
        }
      }
    }
    try { await loadAuthState(); } finally { authLoaded = true; }
    // Never left on the blank page below: the setup redirect still has to run.
    try { await handleOidcCallback(); } catch (e) { console.warn('[app] OIDC sign-in callback failed:', e?.message || e); }

    // Env-lock state for AI / SMTP / OIDC. Fetched globally so the Trace
    // FAB knows about env-set AI_ENABLED without waiting for Settings to
    // load. Mirrors NutriTrace #36. Signed out it would only be refused;
    // signing in loads it (see _wasNeedsLogin below).
    // A fresh install refuses it until setup is done (see _setupFirst).
    if (!($userMgmtActive && !$currentUser) && (isNative || !$setupRequired)) loadEnvLocks();

    // Wizard gate. The web "no user + no user management" case is fully
    // covered by $setupRequired (the server distinguishes a fresh install
    // from intentional single-user mode via the single_user_mode flag in
    // app_config; see server/routes/auth.js GET /status). Native local
    // mode shows the wizard for goals/units/profile setup on first launch.
    // Same fix as NutriTrace #34.
    const _isNativeServer = isNative && getNativeMode() === 'server';
    const _isNativeLocal = isNative && getNativeMode() === 'local';
    if (!isNative && $setupRequired) {
      // Replaced, not pushed: Back from the wizard leaves the app instead
      // of landing on a page that can't load before setup.
      replace('/wizard');
    } else if (_isNativeLocal && !DB.getSetting('setupComplete', false)) {
      window.location.hash = '#/wizard';
    }
    _setupRouted = true;
    // Back in view during setup: the first account may have been made in
    // another tab or on another device meanwhile (see lib/setup-gate.js).
    if (!isNative) {
      const _backInView = () => { if (!document.hidden && getStore(setupRequired)) _recheckSetup(); };
      document.addEventListener('visibilitychange', _backInView);
      window.addEventListener('focus', _backInView);
    }

    // Sync engine — native server-connected mode only.
    if (isNative && getNativeMode() === 'server') {
      import('./lib/sync.js').then((mod) => {
        mod.syncState.subscribe(v => syncState.set(v));
        mod.startNetworkMonitor();
        mod.fullSync();
        // The 30s sync while the app is on screen (lib/sync.js keeps the one
        // loop and stops it when the app is hidden).
        mod.startSyncLoop();
        import('@capacitor/app').then(({ App }) => {
          App.addListener('resume', () => {
            mod.fullSync();
            // A watch paired since this app was last opened, or a token that
            // has been refreshed: either way the watch needs telling. Signing
            // in is not the only moment that matters, and on an app that is
            // already signed in it never happens at all.
            import('./lib/wear-pairing.js').then(({ pairWatch }) => pairWatch()).catch(() => {});
          });
        });
        // And on launch, once auth has settled.
        setTimeout(() => import('./lib/wear-pairing.js').then(({ pairWatch }) => pairWatch()).catch(() => {}), 2500);
      });
    }

    // The watch asks this phone instead of a server in Local mode: it is
    // answered here, and told so on launch and whenever the app comes back.
    if (isNative) import('./lib/wear-pairing.js').then(({ serveWatch }) => serveWatch()).catch(() => {});
    if (isNative && getNativeMode() === 'local') {
      setTimeout(() => import('./lib/wear-pairing.js').then(({ pairWatch }) => pairWatch()).catch(() => {}), 2500);
      import('@capacitor/app').then(({ App: CapApp }) => {
        CapApp.addListener('resume', () => {
          import('./lib/wear-pairing.js').then(({ pairWatch, keepAwakeForWatch }) => { pairWatch(); keepAwakeForWatch(false); }).catch(() => {});
        });
        // Off screen with the watch in use: stay awake for it.
        CapApp.addListener('pause', () => {
          import('./lib/wear-pairing.js').then(({ keepAwakeForWatch }) => keepAwakeForWatch(true)).catch(() => {});
        });
      }).catch(() => {});
    }

    // Auto-detect timezone
    const detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (detectedTz && !DB.getSetting('timezone', '')) {
      DB.setSetting('timezone', detectedTz);
      import('./stores/settings.js').then(({ scheduleSave }) => scheduleSave('timezone', detectedTz));
    }

    // PWA settings refresh
    if (!isNative && $userMgmtActive && $currentUser) {
      const _refreshSettings = () => import('./stores/settings.js').then(({ loadServerSettings, loadInstanceDefaults }) => { loadInstanceDefaults(); return loadServerSettings(); });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') _refreshSettings();
      });
      // Every 30 seconds while the tab is in front; coming back refreshes too.
      setInterval(() => { if (!document.hidden) _refreshSettings(); }, 30000);
    }
  });

  /**
   * Which sections the server holds by environment variable, Trace included.
   * Sends the Android app's token: cookies alone were refused there, which
   * left Trace looking unconfigured even with AI_* set on the server.
   */
  async function loadEnvLocks() {
    if (isNative && !getServerUrl()) return;
    try {
      const headers = {};
      const token = isNative ? getAuthToken() : null;
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(apiUrl('/api/app-config/env-locks'), { credentials: 'include', headers });
      if (!res.ok) return;
      const { envLocks } = await import('./stores/settings.js');
      envLocks.set(await res.json());
    } catch { /* defaults stay: Trace waits for a key in Settings */ }
  }

  // The web app learns who is signed in from the server. Until it knows,
  // nothing renders: the app used to load first and fire its requests
  // signed out, before the sign-in screen replaced it. Android starts from
  // the account it cached, so it never waits.
  let authLoaded = isNative;
  $: needsLogin = $userMgmtActive && !$currentUser && !AUTH_BYPASS.includes($location);
  // A fresh install opens on setup, and nothing else renders until it gets
  // there: every other page asks for data the server refuses until the
  // first account exists ("Setup required"), which showed up as an error
  // toast on the welcome screen. Once the account is made, the settings
  // that were refused load.
  $: _setupFirst = !isNative && $setupRequired;
  $: _setupPending = _setupFirst && $location !== '/wizard';
  // Going anywhere else before setup is done comes back to it, once the
  // server confirms setup is still needed; if it was done elsewhere, the
  // tab goes to sign-in instead.
  let _setupRouted = false;
  const _recheckSetup = createSetupCheck({
    reload: loadAuthState,
    setupRequired,
    goWizard: () => { if (getStore(location) !== '/wizard') replace('/wizard'); },
    goHome: () => replace('/'),
  });
  $: if (_setupRouted && _setupPending) _recheckSetup();
  let _wasSetupFirst = false;
  $: if (_setupFirst) _wasSetupFirst = true;
  else if (_wasSetupFirst) { _wasSetupFirst = false; if (!($userMgmtActive && !$currentUser)) loadEnvLocks(); }

  // Android, server mode: the phone's copy of the data must be this
  // account's before the app shows any of it (lib/local-account.js). A
  // different account than last time clears the copy; if that account
  // left changes that never went up, the person is asked first, and
  // saying no signs them back out. Every sign-in path ends by setting
  // $currentUser, so this is the one place that sees them all. Keyed on
  // the id, so a refreshed user object doesn't ask again; the gate itself
  // runs one check per account at a time.
  // Every platform: the setting stores follow the account signed in
  // (stores/settings.js), so another account never sees or saves the last
  // one's values.
  $: _settingsFor = $currentUser?.id ?? null;
  $: _settingsFor, reloadSettingStores();
  $: _settingsFor, forgetRecipeList();
  $: _accountId = isNative && getNativeMode() === 'server' && $currentUser?.id != null ? $currentUser.id : null;
  $: if (_accountId != null) _checkAccount();
  $: accountReady = _accountId == null || accountReadyFor($accountGate, _accountId);
  async function _checkAccount() {
    const user = getStore(currentUser);
    if (!user || user.id == null) return;
    const ok = await ensureLocalAccount(user, {
      signOut: async () => { const { logout } = await import('./stores/auth.js'); await logout(); },
    });
    if (ok) import('./lib/sync.js').then(m => m.fullSync()).catch(() => {});
  }

  let _wasNeedsLogin = needsLogin;
  $: {
    if (_wasNeedsLogin && !needsLogin && $currentUser) {
      _wasNeedsLogin = false;
      import('./stores/settings.js').then(({ loadServerSettings, loadInstanceDefaults }) => { loadInstanceDefaults(); return loadServerSettings(); }).catch(() => {});
      loadEnvLocks();
    } else if (needsLogin) {
      _wasNeedsLogin = true;
    }
  }
</script>

<svelte:window
  on:touchstart|capture={_startPullSync}
  on:touchmove|nonpassive|capture={_movePullSync}
  on:touchend|capture={_finishPullSync}
  on:touchcancel|capture={_cancelPullSync}
/>

{#if showNativeSetup}
  <NativeSetup />
  <Toast />

{:else if !authLoaded || _setupPending}
  <!-- Asking the server who is signed in, or on the way to setup: a blank page, never the app. -->
{:else if needsLogin}
  <Login />
{:else if !accountReady}
  <!-- Checking the phone's copy is this account's: never another account's data (the confirm dialog is mounted below). -->
  {#if $accountGate.state === 'error'}
    <div class="account-check-error" role="alert">
      <span class="material-symbols-rounded" aria-hidden="true">error</span>
      <h2>{$_('sync.account_check_failed_title')}</h2>
      <p>{$_('sync.account_check_failed')}</p>
      <div class="account-check-actions">
        <button class="btn btn-primary" on:click={_checkAccount}>{$_('sync.retry')}</button>
        <button class="btn btn-ghost" on:click={async () => { const { logout } = await import('./stores/auth.js'); await logout(); }}>{$_('common.sign_out')}</button>
      </div>
    </div>
  {:else}
    <div class="account-check-wait" role="status" aria-label={$_('updates.checking')}>
      <span class="material-symbols-rounded account-check-spin" aria-hidden="true">progress_activity</span>
    </div>
  {/if}
  <Toast />
{:else}

<Sidebar bind:open={sidebarOpen} persistent={sidebarPinned} on:close={() => { if (!sidebarPinned) sidebarOpen = false; }} />

<!-- Cook timer pill — global. Floats fixed in the viewport so it
     follows the user across every page, draggable to any position,
     and renders nothing when no timers are running. -->
<TopTimerPill />

<!-- What you have on the go, from anywhere. Cook mode survives closing the
     app and more than one recipe can be in it, so without this a dish you
     never formally finished is invisible until you remember which one it
     was. Renders nothing when nothing is cooking. -->
{#if !needsLogin}<CookingNow />{/if}

<!-- In-app update banner (native only). Renders only if the OS-level
     notification permission is denied — grants suppress the banner and
     route through a shade notification instead. -->
{#if !needsLogin}<UpdateBanner />{/if}

{#if showHamburger && $currentUser}
  <header class="app-topbar">
    <button
      class="hamburger"
      on:click={() => sidebarOpen = !sidebarOpen}
      aria-label={$_('app_ui.open_menu')}
    >
      <span class="material-symbols-rounded">menu</span>
      {#if (_syncModeActive && !_serverReachable) || _webOffline || _webFailing}
        <!-- Amber while simply offline (nothing lost, it just hasn't gone yet),
             red when the server is reachable but the sync is failing. -->
        {@const failing = _syncFailing || _webFailing}
        <span class="conn-badge" class:conn-failing={failing} class:conn-offline={!failing}
          aria-label={failing ? $_('sync.sync_failing') : (_webOffline ? $_('sync.pending_web', { values: { count: $offlineState.pending } }) : $_('sync.sync_offline'))}>
          <span class="material-symbols-rounded" style="font-size:10px">{failing ? 'cloud_alert' : 'cloud_off'}</span>
        </span>
      {/if}
    </button>
    <div class="topbar-spacer"></div>
  </header>
{/if}

{#if _syncModeActive && !needsLogin && _syncBannerCopy}
  <div class="sync-connection-banner {_syncBannerCopy.tone || 'bad'}"
    use:portal
    transition:slide={{ duration: $disableAnimations ? 0 : 200 }}>
    <span class="material-symbols-rounded sync-banner-icon">{_syncBannerCopy.icon}</span>
    <div class="sync-banner-copy">
      <div class="sync-banner-title">{_syncBannerCopy.title}</div>
      <div class="sync-banner-detail">{_syncBannerCopy.detail}</div>
    </div>
    <button class="sync-banner-btn sync-banner-retry"
      on:click={_retryServerConnection}
      disabled={_retryingConnection || $syncState.syncing}>
      {_retryingConnection ? $_('sync.retrying') : $_('sync.retry')}
    </button>
    <button class="sync-banner-btn sync-banner-dismiss"
      on:click={_dismissSyncBanner}
      aria-label={$_('sync.dismiss_message')}>
      <span class="material-symbols-rounded">close</span>
    </button>
  </div>
{/if}

<!-- Pull-to-refresh spinner: portalled so it floats above whatever
     route is mounted. Rotates the arrow to signal "release to sync"
     once the drag passes threshold, then swaps to a spinning refresh
     icon while the sync round is in flight. Placement + damping
     mirror NT exactly (safe-area top, sidebar-aware horizontal
     center, 0.45x translate for a slower reveal). Gated on
     _syncModeActive so PWA / native-standalone don't accidentally
     spawn one. -->
{#if _syncModeActive && !sidebarOpen && (_pullDistance > 0 || _pullRefreshing)}
  <div
    class="pull-sync-indicator"
    class:ready-to-sync={_pullDistance >= PULL_SYNC_THRESHOLD}
    use:portal
    style:transform={`translate(-50%, ${Math.round(_pullDistance * 0.45)}px)`}
    aria-hidden="true"
  >
    <span class="material-symbols-rounded" class:pull-sync-spin={_pullRefreshing}>
      {_pullRefreshing ? 'autorenew' : 'arrow_downward'}
    </span>
  </div>
{/if}

{#key $location}
  <!-- Uniform soft route transition: a subtle 8px rise + fade-in over
       200ms when entering a new route, paired with a quick fade-out on
       the old one. Gives every list → detail → editor hop a touch of
       polish without per-route choreography. Respects the user's
       reduce-motion / disable-animations preference. -->
  <div
    class="page-transition"
    class:has-topbar={showNav}
    in:fly={{ y: 8, duration: $disableAnimations ? 0 : 200, easing: cubicOut }}
    out:fade={{ duration: $disableAnimations ? 0 : 120 }}
  >
    <Router {routes} />
  </div>
{/key}

{#if showNav && ($navStyle === 'bottom' || $navStyle === 'both')}
  <BottomNav />
{/if}

<Toast />
{#if !_setupFirst}<Trace />{/if}

{/if}

{#if needsLogin}<Toast />{/if}
<ConfirmDialogMount />
{#if isNative}<PlainHttpSheetMount />{/if}

<style>
  .account-check-error {
    min-height: 100vh; min-height: 100dvh;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 8px; padding: 24px 16px; text-align: center;
    background: var(--bg); color: var(--text-1);
  }
  .account-check-error .material-symbols-rounded { font-size: 40px; color: var(--danger, #d33); }
  .account-check-error h2 { margin: 0; font-size: 18px; }
  .account-check-error p { margin: 0; max-width: 360px; color: var(--text-3); font-size: 14px; line-height: 1.5; }
  .account-check-actions { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; justify-content: center; }
  .account-check-wait {
    min-height: 100vh; min-height: 100dvh; display: flex; align-items: center; justify-content: center;
    background: var(--bg); color: var(--accent);
  }
  .account-check-spin { font-size: 36px; animation: account-check-spin 1s linear infinite; }
  @keyframes account-check-spin { to { transform: rotate(360deg); } }

  :global(body) { overflow-x: hidden; }

  :global(.no-animations *) {
    transition-duration: 0ms !important;
    animation-duration: 0ms !important;
  }

  .app-topbar {
    position: fixed;
    top: var(--safe-top);
    left: 0; right: 0;
    height: 0;
    z-index: 40;
    pointer-events: none;
  }

  .hamburger {
    position: fixed;
    top: calc(var(--safe-top) + 10px);
    left: 12px;
    width: 40px; height: 40px;
    border-radius: var(--radius-md);
    background: rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(10px) saturate(160%);
    -webkit-backdrop-filter: blur(10px) saturate(160%);
    border: 1px solid rgba(255, 255, 255, 0.18);
    display: flex; align-items: center; justify-content: center;
    cursor: pointer;
    z-index: 41;
    pointer-events: all;
    color: #ffffff;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
    transition: background var(--dur-fast), transform var(--dur-fast) var(--ease-spring);
  }
  .hamburger:hover  { background: rgba(0, 0, 0, 0.5); }
  .hamburger:active { transform: scale(0.92); }

  .topbar-spacer { flex: 1; }

  :global(.page-transition) {
    position: fixed;
    top: 0;
    left: var(--sidebar-w, 0px);
    right: 0;
    bottom: 0;
    overflow-y: auto;
    /* Clip any horizontal overflow so iOS can't grab it as a
       pannable region. Sits on the real scroll container so a stray
       wide element on any page (Recipes was the reported culprit)
       never lets the whole view drift left/right. */
    overflow-x: hidden;
    transition: left 0.25s ease;
  }
  :global(.bottom-nav) {
    left: var(--sidebar-w, 0px) !important;
    transition: left 0.25s ease !important;
  }

  .conn-badge {
    position: absolute;
    top: -2px;
    right: -2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px solid var(--surface-1);
    transition: background 0.3s;
  }
  .conn-offline {
    background: var(--warning);
    color: #1b1300;
  }
  .conn-failing {
    background: var(--danger);
    color: #fff;
  }

  .sync-bar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    z-index: 200;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 6px 16px;
    font-size: 12px;
    font-weight: 500;
    color: var(--accent);
    background: color-mix(in srgb, var(--accent) 8%, var(--bg));
    border-bottom: 1px solid color-mix(in srgb, var(--accent) 15%, transparent);
    transition: background 0.3s, color 0.3s;
  }
  .sync-bar-error {
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 8%, transparent);
    border-color: color-mix(in srgb, var(--danger) 15%, transparent);
  }
  .sync-bar-icon { font-size: 16px; }
  /* Allow the error string to wrap so a long failure (HTTP body, stack
     frame) doesn't get clipped on narrow phones. */
  .sync-bar-msg { flex: 1; min-width: 0; white-space: normal; word-break: break-word; }

  /* Smart connection banner. Ported from NT so it sits BELOW the
     device status bar and the app's compact header instead of covering
     the clock / hamburger on Android. */
  /* Same rule as the sidebar and the rest of the app: amber when there is no
     network, red when the server can't be reached or is answering with errors. */
  .sync-connection-banner.wait {
    color: var(--warning);
    background: color-mix(in srgb, var(--warning) 8%, var(--surface-2));
    border-color: color-mix(in srgb, var(--warning) 25%, var(--border));
  }
  .sync-connection-banner.wait .sync-banner-btn { color: var(--warning); }

  .sync-connection-banner {
    position: fixed;
    top: calc(var(--safe-top) + 60px);
    left: calc(var(--sidebar-w, 0px) + 12px);
    right: 12px;
    z-index: 250;
    display: flex; align-items: center; gap: 10px;
    padding: 10px 12px;
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 8%, var(--surface-2));
    border: 1px solid color-mix(in srgb, var(--danger) 25%, var(--border));
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    font-size: 12px;
    font-weight: 500;
    transition: left 0.25s ease;
  }
  .sync-banner-icon {
    flex: 0 0 auto;
    font-size: 18px;
  }
  .sync-banner-copy {
    min-width: 0; flex: 1;
    display: flex; flex-direction: column; gap: 2px;
    line-height: 1.35;
  }
  .sync-banner-title { font-size: 13px; font-weight: 600; }
  .sync-banner-detail { color: var(--text-2); font-weight: 400; }
  .sync-banner-btn {
    flex: 0 0 auto;
    border: 0;
    color: var(--danger);
    background: transparent;
    font: inherit; font-weight: 600;
    cursor: pointer;
  }
  .sync-banner-btn:disabled { opacity: 0.6; cursor: default; }
  .sync-banner-dismiss {
    display: flex; align-items: center;
    padding: 2px;
  }
  .sync-banner-dismiss .material-symbols-rounded { font-size: 18px; }

  /* Pull-to-refresh circular indicator — mirrors NT App.svelte exactly.
     Fixed top with safe-area offset so it clears the status bar; left
     accounts for a persistent sidebar so it centers over the CONTENT
     area, not the whole viewport. */
  .pull-sync-indicator {
    position: fixed;
    top: calc(var(--safe-top, 0px) + 8px);
    left: calc(var(--sidebar-w, 0px) + (100vw - var(--sidebar-w, 0px)) / 2);
    z-index: 251;
    width: 36px; height: 36px;
    display: flex; align-items: center; justify-content: center;
    color: var(--text-2);
    background: var(--surface-3);
    border: 1px solid var(--border-strong);
    border-radius: 50%;
    box-shadow: var(--shadow-lg);
    pointer-events: none;
    transition: color 120ms, border-color 120ms;
  }
  .pull-sync-indicator.ready-to-sync {
    color: var(--accent);
    border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  }
  .pull-sync-indicator .material-symbols-rounded {
    font-size: 20px;
    transition: transform 120ms;
  }
  .pull-sync-indicator.ready-to-sync .material-symbols-rounded {
    transform: rotate(180deg);
  }
  @keyframes pull-sync-spin { to { transform: rotate(360deg); } }
  .pull-sync-indicator .pull-sync-spin {
    animation: pull-sync-spin 0.8s linear infinite;
  }
</style>

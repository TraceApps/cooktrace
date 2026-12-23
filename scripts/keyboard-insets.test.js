// Android keeps one insets listener per view. Capacitor's SystemBars sets its
// own on the window's root view to keep the app clear of the status and
// navigation bars; @capacitor/keyboard before 8.0.3 set another on the same
// view, which replaced it, and on an older Android System WebView (below 140)
// the page went under the status bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const java = (p) => readFileSync(new URL(`../node_modules/@capacitor/${p}`, import.meta.url), 'utf8');

test('the keyboard plugin leaves the root view\'s insets listener to SystemBars', () => {
  const bars = java('android/capacitor/src/main/java/com/getcapacitor/plugin/SystemBars.java');
  assert.match(bars, /getDecorView\(\);\s+ViewCompat\.setOnApplyWindowInsetsListener\(view,/, 'SystemBars listens on the root view');
  const keyboard = java('keyboard/android/src/main/java/com/capacitorjs/plugins/keyboard/Keyboard.java');
  const views = [...keyboard.matchAll(/setOnApplyWindowInsetsListener\((\w+)/g)].map((m) => m[1]);
  assert.deepEqual(views, ['content']);
});

import { build } from 'vite';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// VitePWA finishes the bundle but can leave a Workbox/esbuild handle alive on
// Windows. The build promise has completed at this point, so explicitly end
// the short-lived build process instead of making container builds hang.
await build();

// Mobile budgets: what a phone downloads on a cold start over mobile data.
// The first load is the entry script plus every chunk index.html preloads with it.
const KIB = 1024;
// Include identity-safe retained writes, Body request checkpoints, and canonical sync recovery in the offline allowance.
// Allow the weigh-in confirmation, themed Undo surface, AI photo controls, workout summary polish, weight goal card, goal history card uplift, session-expiry sign-in handling, day options menu, food action sheet, month-paged habit calendars, Energy period totals, lease-owner sync recovery, weekly scheduled workouts, the trend-aware weigh-in baseline, thirty-day habit grids, the three-part Dashboard energy card, the Food Log day targets with phone timeline cards, the Dashboard week-against-targets and weight-trend insights, and the Lavender / Midnight Lime redesign (page-shaped loading skeletons, top-layer select menus that cards cannot clip, and the stable Food Log day strip and status) with Coach targets and weekly budget layout polish, coach edit plan modal, batch food swipe refinement, the time-of-day food picks with aligned timeline macro columns, and the flick-aware card swipe with the Dashboard trend-weight card that opens the weight chart or weigh-in history and the Body compare across every record with a touch-draggable overlay and inch display, plus the Dashboard-shaped startup skeleton, the food-picker and AI-description loading states, the day-by-day Coaching guidance chart and the Dashboard macro rings with the goal mark, in the offline bundle.
// Shared retained-draft attachment and capability dispatch add a small offline allowance;
// Android-only surfaces are excluded from the PWA precache and ship directly in the APK.
// The g/ml measure carried through food search, review, the diary, and saved foods adds a small allowance;
// dialog-anchored custom select alignment adds a small allowance.
// Page-shaped loading placeholders and the Dashboard steps chip with its lazily loaded details add a small allowance.
// Tap-to-edit food cards, midnight date navigation, goal parity, and portion wording add a small offline allowance.
// Segmented time input with uplifted hour and minute highlighting adds a small offline allowance.
// Google Health upload-status details and AI lead-in formatting add a small offline allowance.
// The Android device self-subscription lookup on signed-in startup (its logic loads only in the app) adds a small first-load allowance.
// Push messaging (Firebase) and the copy/move dialogs load on demand, which lowered both ceilings; keep them at the measured size.
// The Food Log day loading skeleton (summary and timeline shapes) adds a small precache allowance.
// Press-and-hold feedback, in-place hold before a drag, and checkbox enter/exit motion add a small first-load allowance.
// The Coach and weigh-in helpers, remembered notification preferences, and the UI audit layout fixes add a small first-load and offline allowance.
// The weigh-in actions menu, Quick add shortcut, plan editor current-choice badges, and check-in explanation add a small offline allowance.
// The collapsible unusual weigh-in note, the "Logged before" search marker, and contained list scrolling add a small first-load and offline allowance.
// The maintenance chart with its held-day marks adds a small offline allowance.
// Non-disruptive floating history connection notices add a small offline allowance.
// Dashboard preferences persistence across devices adds a small offline allowance.
// Retaining 409 conflicts for review and calm scan overlay feedback add a small first-load and offline allowance.
// High-contrast chart styling, guidance line differentiation, and dark-theme grid clarity add a small precache allowance.
// Round habit-calendar days with joined streaks add a small precache allowance.
// Swipe to dismiss, dismiss action, and message length capping on the undo notice add a small first-load allowance.
// Early undo release, keepalive background flush, and service worker outbox sync add a small first-load and precache allowance.
// Remaining macros, daily fiber, dashboard shortcuts, Quick Add macros/label, plan step jumps, body measurement copy, data export, and offline PWA share target precache add a small first-load and precache allowance.
// The scrolling Coach step rail, labelled plan quick edits, and the self-explaining Partial mark add a small precache allowance.
// The Dashboard Today nutrition carousel (Remaining / Current views via SwipeCarousel) adds a small first-load and precache allowance.
// Streamed export downloads (stall timeout instead of a deadline) and the shared selected-column chart highlight add a small precache allowance.
// The check-in evidence rows, named check-in prompt, and no-scroll time grid add a small precache allowance.
// The personal API token manager's copyable connection details add a small precache allowance.
// Stable chart readouts and their loading placeholders add a small precache allowance.
// Keep conflict review and the updated food-entry validation available offline.
// Keep the target-weight maintenance editor and range, and the gallery weight readings, available offline.
// Keep historical date selection, coverage readouts and average/total controls available offline.
// Keep CardFeedback AI error recovery and fallback actions inside LogFood available offline.
// Batch-aware Quick add and keyboard/ARIA accessibility enhancements add a small precache allowance.
// Weigh-in change and note badges and the workout date pill add a small precache allowance.
// Unified disclosure triggers, rotating chevron indicators, and DatePicker range controls add a small precache allowance.
// Collecting finished food estimates in the background (parked scans, batch delivery, the estimates card and its alert setting) adds 13 KiB to the offline allowance.
// Numeric input keystroke/paste guards and the responsive Log weight layout add 2 KiB to the offline allowance.
// The Food Log now loads while the Dashboard is idle, and the page starts with one script instead of thirty-two: the first load fell from 519 to 456 KiB.
// One shared look for field and dialog errors, with a plain sentence for each, adds 4 KiB to the offline allowance.
// Long food lists drawn as they scroll, a food search that answers offline, and Back steps inside dialogs add 5 KiB to the offline allowance.
// Pages prepared one at a time, and Body records saved before their upload, add 2 KiB to the offline allowance.
// A chart that follows the finger and a date picker for a phone on its side add 1 KiB to the offline allowance.
// Arrow keys in the calendar, answers spoken once, a six-step first setup and estimates in the top bar add 6 KiB to the offline allowance.
// Messages pushed up and away under the top bar, and the app update offered from it, add 1 KiB to the offline allowance.
const budgets = { firstLoad: 470 * KIB, precache: 1459 * KIB };
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const size = path => statSync(join(dist, path)).size;
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = html.match(/<script[^>]+src="\/(assets\/index-[^"]+\.js)"/)?.[1];
const preloads = [...html.matchAll(/rel="modulepreload"[^>]*href="\/([^"]+)"/g)].map(match => match[1]);
const precached = [...readFileSync(join(dist, 'sw.js'), 'utf8').matchAll(/"?url"?:\s*"([^"]+)"/g)].map(match => match[1]);
const precacheBytes = precached.reduce((total, path) => { try { return total + size(path); } catch { return total; } }, 0);

const failures = [];
if (!entry) failures.push('Could not find the entry script in dist/index.html.');
else {
  const firstLoad = [entry, ...preloads].reduce((total, path) => total + size(path), 0);
  console.log(`Mobile budgets: first load ${Math.round(firstLoad / KIB)} of ${budgets.firstLoad / KIB} KiB (entry ${Math.round(size(entry) / KIB)} KiB + ${preloads.length} preloaded chunks); precache ${Math.round(precacheBytes / KIB)} of ${budgets.precache / KIB} KiB across ${precached.length} files.`);
  if (firstLoad > budgets.firstLoad) failures.push(`First-load JavaScript exceeds its ${budgets.firstLoad / KIB} KiB budget.`);
}
if (!precached.length) failures.push('Could not read the service worker precache list.');
if (precacheBytes > budgets.precache) failures.push(`Precache exceeds its ${budgets.precache / KIB} KiB budget.`);
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
process.exit(0);

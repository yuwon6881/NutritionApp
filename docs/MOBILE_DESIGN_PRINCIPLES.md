# Mobile design principles (Android first)

Phones are the primary surface. This document narrows `UI_UX_DESIGN_PRINCIPLES.md` for the compact (<640 px) and medium (640–1023 px) tiers, with Android — the Capacitor app and installed Chrome PWA — as the reference platform. Where the two documents overlap, the general document owns tokens, components, and data honesty; this one owns how they behave in a hand.

## 1. One job per screen, obvious in one glance

- Each sheet or step has one primary action. It is the only `primary` button visible, and on compact/medium it sits full width in the thumb zone (sticky footer inside the sheet, returned to the flow while the on-screen keyboard is open).
- Shortcuts are not the primary path. In Log food, Quick add and Manual entry are calm `muted` buttons; search, recents, and the method tabs carry the weight.
- Remove chrome that repeats what the screen already says: a tab named Search does not need a visible "Food search" heading (keep it `sr-only` for structure), and a date header reads "Today · Tuesday, Sep 29", not an ISO string.
- A secondary line of copy earns its place by telling the person something they would otherwise get wrong. Descriptions that restate a label are hidden below 640 px: the Food Log page and timeline descriptions are hidden there, and its date field's label is announced but not shown beside the day strip.

## 2. Reachability and touch

- A sheet is pulled down from its header to close, in addition to the close button, Back, Escape and the backdrop. The content below scrolls as usual and never drags the sheet. Work that would be lost makes the sheet resist, return and ask.
- Every target is at least 44 px (48–58 px for the primary action and method tabs). Adjacent targets keep 8 px between them.
- Brief messages come in at the top, under the top bar or a dialog's header: the bottom belongs to the thumb, the dock and the selection bar.
- The most likely action on a phone gets the biggest control. The barcode tab leads with a scan panel; typing digits is the fallback, and there is one camera control.
- Photo inputs default to the camera and always offer "Choose from gallery" (`FileInput libraryOption`): `capture` alone hides the library on Android, which blocks logging a meal photographed earlier.
- Method choices with 3–4 options are a sunken track with a raised selected card, icon (22 px) over label, 58 px high, never a native `<select>`.

## 3. Motion that explains, then gets out of the way

- Durations and easing come from the shared motion tokens. Lists rise in with a ≤28 ms stagger capped at eight items; tab panels cross-fade (`MotionPanel axis="fade"`); totals pop once when their inputs change.
- The Dashboard plays a one-time landing cascade per launch: Today and the tiles rise in reading order, the calorie ring draws while its figure counts, and macro bars grow. The ring's accessible name always carries the true numbers. Steps and trend weight arrive after the rest: their tile holds its height, so a late figure moves nothing. The newest body figures are kept on the device, so they open with the page and stay without a connection. Returning to the Dashboard uses the normal page transition only.
- On phones the Dashboard is three cards: Today, the goal, then every other measure as a row of one card, with its name, figure and comparison on the left and a small picture on the right. A hairline parts the rows, never a gap, so the page stays short. The date ends the title's own line. A tile opens its page at the card it names, and the round arrow beside the page's title, or Back, returns to the Dashboard.
- Animations use `backwards` fill (or are cancelled on finish) so no transform outlives them. Reduced motion removes all of it — the global CSS rule for stylesheets, `useReducedMotion`/`useIntroProgress` for JS.
- Active work may show a spinner inside its own button. Idle states never loop.
- An unresolved food selection opens its review immediately, with the selected name, static nutrition/field placeholders and Back in view. Nutrition arrives inside that destination without another entrance animation. Leaving cancels the lookup and returns to the selected result; source failures use the shared neutral feedback and a retry action.

## 4. Android platform features — used where they help

| Feature | Decision | Where |
| --- | --- | --- |
| Haptics (`lib/haptics.ts`) | **Used.** `selection` for tab changes, adding a recent food, barcode hits, card lift, swipe thresholds; `success` for a completed log or AI estimate; `warning` when a logging action fails. Native Haptics in Capacitor, `navigator.vibrate` in the PWA; silent under reduced motion or the Settings toggle. | Log food, diary, batch |
| Hardware/predictive Back | **Used.** Back unwinds popover → step → selection → sheet → page via `useBackLayer`/`Modal` history, one visible thing at a time: copied foods before the selection they came from, a date step before its dialog. A step with changed values asks first, and its header arrow (`ModalBack guarded`) asks the same. | Everywhere |
| ML Kit barcode scanner | **Used** in the Android app with the in-page camera as fallback. | Barcode tab |
| Camera vs. gallery chooser | **Used.** Camera first, gallery one tap away. | AI photo/label |
| Edge-to-edge, safe areas, themed status bar | **Used.** Sheets and sticky footers add `env(safe-area-inset-bottom)`. The sticky top bar keeps `env(safe-area-inset-top)` inside its own padding, never a negative margin, so it cannot cover the page heading. Native status bar dynamically matches the active theme: `#090A0C` (light icons) in dark, `#F6F6F9` (dark icons) in light. | Shell, sheets |
| Push notifications | **Only for the weekly check-in reminder.** An "estimate ready" notification was rejected: AI scans take seconds, the draft is saved and resumes on return, and a new local-notification permission would cost more trust than it earns. | Settings |
| Live Updates / Xiaomi HyperOS island (Focus notifications) | **Not used.** They need native ongoing-notification code for long-running tasks (rides, timers). No NutritionApp task runs long enough to justify one. Revisit only for a genuinely long background job. | — |
| Share target (share a photo into the app) | **Used.** Android `ACTION_SEND` (`IncomingImageActivity`) and installed PWA `manifest.share_target` (`POST /share-target` -> `pwa_incoming` IDB) route shared meal/label photos to the same account/date confirmation modal before explicit AI analysis. | Incoming photo |
| Home-screen widget (Android) | **Used.** `NutritionWidgetProvider` / `NutritionWidgetStore` show today's cached calorie/macro summary, dated in words when it is from another day, with one-tap Log food, Scan, and Weight shortcuts through `NativeShortcutStore`, cleared on sign-out. | Android launcher |

Add a platform feature only when it removes a step, prevents an error, or confirms something the person cannot otherwise perceive. Never add one for novelty.

## 5. Readable, not overwhelming

- One number is the hero per card (energy, batch total, quick-add calories at 2.2 rem). Supporting values sit at 0.74–0.8 rem with tabular numerals.
- Rows are cards with a single tap target, the name on line one, and portion/basis/source on line two. Macros appear as the shared `P`, `C`, `F` columns where the basis is known, against the trailing edge of line two and in the same place on every row.
- Unknown stays `—`; a provisional AI value stays labelled as an estimate. Polish never changes a value's meaning.

## 6. Verification for mobile work

Check 360/390 px (compact) and 768 px (medium) in both themes, with real touch (`mobile-chromium`, Pixel 7) for gestures, Back, and the keyboard. Confirm the sticky primary action does not cover a focused field with the keyboard open, that nothing scrolls horizontally, and that reduced motion leaves every value visible at once.

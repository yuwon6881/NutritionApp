# UI/UX extension checklist

Use this checklist for every new screen, action, data card, search result, dialog, responsive layout, or animation. It is an instruction file, not a historical report. Future add-ons must update this file and the corresponding tests in the same change when they introduce a new reusable pattern or change an existing contract.

## 1. Inspect before editing

Run focused searches before creating code:

```powershell
rg -n "similar label or behavior" web/src api tests web/e2e
rg --files web/src/components/ui web/src/lib web/e2e
```

Read the closest existing feature and the relevant shared primitive. Check `web/src/index.css` for tokens, breakpoints, focus rules, motion variables, and an existing class before adding CSS. Check `UI_UX_DESIGN_PRINCIPLES.md` for the current component inventory and data/display contract.

Do not reimplement a button, field, form validator, select, date/time picker, modal, action sheet, status surface, motion wrapper, unit formatter, or food batch interaction that already exists. Extend the shared implementation when the behavior is genuinely reusable.

## 2. Choose the existing pattern

- Actions use `Button`; icon-only actions have an `aria-label` and remain keyboard reachable.
- Food-search uplift shows P/C/F only on a confirmed basis, reuses the shared portion conversion and macro summary, and opens a row without a confirmed basis immediately into a named review skeleton. Verify failure/retry, safe manual label entry, Back/Escape query/scroll/row-focus restoration, cancelled late replies, repaired cache rows, direct opening of confirmed 100-g foods and reduced motion. Never turn unconfirmed numbers into a 100-g draft.
- Coach review preserves compact two-line macro rows and trailing daily energy values below 640 px, including boosted days; verify the concise "Create estimate" action fits alongside Back without clipping or wrapping at 360/390 px.
- Inputs use `Field`/`Form`/`FileInput`; custom controls use the existing `Select`, `DatePicker`, `TimePicker`, or `SegmentedControl`. Date and time popovers mount into the nearest native `dialog` (or body) to stay unclipped by scroll containers; `TimePicker` popover stages edits until `Done` is pressed (Escape/outside click discards unconfirmed picks), caps height to the visual viewport (`visualViewport.height - 24px`), clamps and flips to avoid offscreen rendering, uses internally scrolling columns so Now and Done stay visible, and retains Back, Escape, focus containment, and trigger restoration. Current `DatePicker` does not cap height, so height capping applies only to `TimePicker`.
- Dialogs use `Modal` or `ActionSheet`, including dirty-close confirmation and focus restoration. Put closing actions in `.modal-actions`, go back from an inner step with `ModalBack`, head a removal or disconnect question with `mark`, and change the shell only in `dialogs.css`. A menu item that opens a dialog does so through `useAfterLayersSettle`, or the menu's own Back entry closes it again.
- Disclosures (`<details>`/`<summary>` or expandable `Button`s) reuse `.disclosure`, `.disclosure-trigger`, and `.disclosure-chevron` in `surfaces.css` rather than raw browser triangles: keep a 44 px compact target, visible focus ring, rotating `ChevronDown` on open (disabled under reduced motion), and hairline separation for expanded controls inside cards (such as `HistoryRange`).
- Text that wraps breaks well: headings balance and paragraphs avoid a lone last word (`surfaces.css`), and facts joined by a middle dot go through `ui/FactLine.tsx`, so a line breaks between two facts and never inside one.
- Page and panel changes use `MotionScene`/`MotionPanel`; coach step changes use `CoachMotion`. Use `MotionPanel`'s fade-only mode for form/dialog surfaces where horizontal movement could clip a focus ring or cause layout jitter. `MotionScene` does not steal focus on its first render. After a committed page change it focuses the destination heading, tagging keyboard navigation for the shared ring and pointer/automatic navigation for a temporary outline-suppressed semantic focus; blur clears that temporary origin.
- Async work uses `useAsyncAction` and the existing sync/status language. Card or panel failures use `CardFeedback` with a semantic tone, accessible announcement, and optional recovery action.
- Food search, portions, serving labels, batch review, swipe, and mobile menus extend `LogFood`, `FoodPicker`, `FoodBasket`, `BatchFoodRow`, and the API service. Quick add logs directly when the batch is empty and appends to the batch (without replacing the batch's meal time) when items are already queued; batch rows below 1024 px toggle actions on swipe, tap, or Enter/Space and dismiss on Escape. Search results explicitly distinguish authoritative product data (with declared servings or verified per-100 g) from unverified provider search hits that display a basis-unavailable state. Barcode input embeds the camera trigger inside the field adornment and checks account-private saved mappings before the provider. Missing or incomplete products and provider lookup failures open label scanning directly. "Your foods" supports persistent search and category filtering with structured recent entries. Recipe ingredient search reuses the food search presentation, live calorie card, and portion synchronization; it is a selection-purpose state, not a second search implementation.
- Food calendars scroll independently of date selection; desktop arrows move one week, while tap/date picker/Today select dates. The calorie ring round each date uses dated accepted targets and projected intake, caps at 100%, and exposes unknown values honestly. Use `DiaryEmptyState` for factual empty/read-only context and an available logging action.
- Notification reminder enablement combines device consent/subscription and account schedule saving; serialize automatic schedule edits silently without pending-save/saved card status banners, and show failures through spaced `CardFeedback`.
- Food timeline cards use an ultra-compact two-line layout without source strings, and any list of foods keeps P, C and F at one x position on every row: check a long portion, a three-digit gram value and a four-digit calorie total together, at 320 px and at 200% text; entry actions use one accessible action sheet for Edit, Copy, Move to, and Delete; copy/move destination dialogs must preserve the entry snapshot, keep date/time validation explicit, and make deletion immediate but undoable through the held outbox mutation and `UndoToast`. Multi-select supports touch hold (400 ms) and toolbar selection, undoable bulk deletion, bulk move with original time preservation, and clipboard copying to paste into specific timeline slots or viewing dates.
- Group with hairlines and spacing; do not nest a bordered or sunken tile inside a card, and do not show destructive colour at rest on repeated rows (see the design principles). Dates in any visible text, tooltip or accessible name go through `lib/format.ts`.
- New styling uses the semantic tokens and the existing responsive breakpoints; data uses its data color token (`--energy`, macros, `--weight`) and chrome stays calm ivory/forest with forest-green primary actions. Avoid inline colors, remote fonts, feature-only typography, and duplicate card/button systems. Reusable circular range controls belong in the shared slider primitive and must keep equivalent values visible, keyboard support, and reduced-motion behavior. Energy balance uses `--energy` for surplus bars and numeric energy values, and `--muted-foreground` for deficit bars; signed values (`+`/`−`) and above/below-zero geometry distinguish direction. Coaching progress guidance uses an ink-strong dashed line (`var(--ink-strong)`, `stroke-dasharray: 7 5`) for coaching goal, distinct from solid energy maintenance (`var(--energy)`) and dotted accepted trend (`var(--muted-foreground)`). Coach strategy figures (`.strategy-figures`) scale across tiers: 2 columns on phones (<640 px), 3 columns from 640–1279 px, and 6 columns on wide viewports (≥1280 px).
- The Dashboard stays a glance: one leading figure per measure and one small line on how it compares, with charts, lists and explanations on the page behind its tile (see Dashboard at a glance in the design principles). Tiles and those pages extend `components/dashboard/` and their pure helpers (`lib/dashboardGlance.ts`, `lib/weekNutrition.ts`, `lib/workouts.ts`): per-day figures come from projected entries, archived day totals, and dated accepted targets; unknown days, missing targets, and check-in-pending calorie targets stay unknown. The dominant Today nutrition surface (`.today-nutrition-card`) stacks the ring above three short macro columns below 900 px, and from there sets it beside three full-width macro bars. Whole-card actions use one plain `Button` with a complete accessible name. Dates render through `lib/format.ts`, never as ISO strings.
- Page section tabs (`section-segments`) keep tab-specific actions inside their tab so the tab bar never moves. Where a tab bar carries several labels, all remain visible in equal-width slots with a minimum 44 px target height, growing and wrapping cleanly for enlarged text.
- Measurement units use compact system presets (Metric / Imperial) and contextual in-situ `MiniUnitToggle` switches in field headers rather than heavy multi-select fieldsets; full multi-unit configuration remains in Settings.
- The mobile shell uses the existing `Modal`/`ActionSheet` and semantic tokens for safe-area-aware app bars, bottom navigation, bottom-sheet grab handles, touch scrolling, and Android/browser Back that unwinds popovers, dialog steps, selection mode, dialogs, then pages (`useBackLayer` for surfaces lighter than a `Modal`). Hover-only styling is gated by `@media (hover:hover)`, raw number inputs carry `inputMode`, and popovers dismiss on `pointerdown`; `check:standards` enforces all three. The Capacitor Android shell keeps the bundled interface available offline, routes API requests through the same production origin, and follows the active light or dark theme in its status bar. Preserve keyboard Escape, dirty-close confirmation, protected dialogs, focus restoration, and reduced-motion behavior when extending it.
- The Weight page projects pending scale-weight additions, edits, moves, and deletions across the selected range, including All history. Unknown downstream trend values are gaps with Pending readouts. Never use scale weight as a calculated trend. Re-evaluate ranges on the profile-local date boundary.
- Modal Close dismisses after dirty confirmation; Back/Escape can unwind new-food steps through the shared cancellation callback, while existing-entry editors close and restore focus. Preserve dismissal intent through discard confirmation.
- Cached training refreshes retain content and announce loading through an accessible status; initial connected loads show a skeleton.
- Stepping through dated Body records or photo sets uses `RecordNavigator` and `PhotoFrame` (buttons, arrow keys, touch swipe; fixed 3:4 frame; angle preserved).
- Chart scrubbing uses `useChartScrub` for touch and pointer inspection with a vertical indicator line and a fixed-height value readout, keeping keyboard arrow stepping accessible. Period bar charts use `BarChartFrame`/`useBarViewport` (tier-based bar count, one tier fewer when a card shares its row, finger scroll with tap-to-select, page buttons from 1024 px) instead of shrinking bars to fit. A new chart card composes `ChartStats`, `SingleReadout` or the three-cell readout, and `ChartCardSkeleton`; check it with one point, with a period that has gaps, with nothing recorded, and with figures of five digits at 320 px.
- Tactile feedback uses `web/src/lib/haptics.ts` (`hapticTick` with `selection`, `success`, or `warning`) for key interactions (card lift, method tabs, log commit, AI estimate, failure, barcode detect, swipe threshold) and respects reduced motion and user preference.
- Compact/medium sheets follow `docs/MOBILE_DESIGN_PRINCIPLES.md`: one primary action, sticky in the thumb zone (static while the keyboard is open); shortcuts stay secondary; 3–4 option choices use the sunken segmented track; camera photo inputs pass `FileInput libraryOption` so the gallery stays reachable; the barcode tab leads with the scan panel and its one camera control.
- External integrations (Google Health and Workout) reuse shared components (Card, Button, Modal, Checkbox, CardFeedback), hold step data strictly in runtime memory (never IndexedDB/localStorage), provide short pre-connect disclosure modals (retention and the upload/import choices), expose independent connection and weight-stream status in Settings, surface generic temporary Workout sync warnings without discarding cached completed summaries, and render discrete missing-data gaps and known-day averages in Progress charts. Step day markers must support click and keyboard selection, while Settings `Sync now` must bypass the short server cache and expose loading or provider-warning feedback. Weight sync must explain new-entry eligibility, profile-local noon/offset, background processing, retained Google copies, the check for an unconfirmed upload, and explicit recovery when that check is refused.

## 3. Implement the contract, not just the happy path

Helper text is one short line on a phone, and only where a person would otherwise choose wrong or miss a consequence. Leave out what the controls, figures or title beside it already show, and say things in the person's words, never the system's ("deployment", "storage retention").

For short derived date metadata, use `DatePicker hintPlacement="label"` and preserve its accessible description; keep longer guidance below the field. Coach age is derived from the selected birth date and displayed as “24 years old” beside the date label.

Keep bundled font subsets as same-origin files in production CSS, including subsets below Vite's asset inlining threshold; the font CSP permits only same-origin resources.

For held food-action and deletion feedback, reuse the themed `UndoToast` (`DialogToast` inside a dialog), wrapping message and 44 px secondary Undo action. Below 1024 px check that it comes in at the top with a long name at 320 px, moves nothing, and covers no control that is likely pressed next. A form in the page (not in a dialog) that holds unsaved edits sets `data-pwa-dirty`, so an app update does not reload over it. Weigh-in deletion requires date/weight confirmation before queuing; verify Cancel, Escape/Back, focus restoration and the 8-second Undo window.

For each new interaction, define and render the states that apply:

- initial/empty;
- loading without a disruptive layout flash;
- success with units, dates, source, and basis;
- partial or unknown data;
- offline/retained/pending work;
- retryable error and conflict;
- card-level errors and warnings use `CardFeedback` with a clear recovery action when one is available;
- a form or dialog that could not finish says so with `FormError` above its buttons, visible from wherever Save was pressed, and a missing answer reads as a sentence (check labels that are questions or carry a unit);
- a terminally rejected edit dropped with a brief non-blocking notice, never a blocking review surface;
- compact protein/carbohydrate/fat values in food batch and diary rows at every responsive width, with unknown nutrients still visible;
- recipe ingredient selection displaying live calorie/macro contribution cards, portion selection synchronized with grams, and live recipe-level nutrition preview cards;
- an explicit past-date `No food logged` choice that is not overwritten by an account-level missing-day default;
- a check-in countdown with a disabled muted circular control before the selected local day and an actionable colored circular control only when due;
- weight-goal progress showing the recorded start, current trend or labelled scale fallback, target, percentage, and remaining amount in Goal and Coach history;
- Google Health step synchronization showing fresh/stale/unavailable badges, showing today's steps on the Dashboard's Steps tile only while connected (with a dot when they need attention) and their details on the Activity page's Steps card, preserving unknown days as discrete gaps in charts without guessing zeros, and never feeding step metrics into caloric or coaching algorithms;
- Google Health weight synchronization showing disabled, permission-limited, pending, reconnect-required, failed, and unknown-upload states independently from steps; preserving local saves during provider failure; exposing recovery only for actionable failures; and never changing local weights, trends, expenditure, or coaching;
- disabled or permission-limited action;
- keyboard focus and reduced-motion behavior.

For nutrition data, retain unknowns and uncertainty. Do not guess serving grams, convert millilitres to grams, turn missing calories into zero, or auto-submit an AI estimate.

## 4. Add the right tests

Use the narrowest test that protects the contract, then add browser coverage for visible behavior.

| Change | Required protection |
| --- | --- |
| Pure ranking, formatting, parsing, or responsive calculation | A focused test beside the relevant TypeScript library or in `tests/` for API behavior, including unknown and tie cases |
| Shared component behavior | Extend the existing consumer/browser test and cover keyboard, focus, accessible name, and reduced motion where relevant |
| Screen layout or interaction | An isolated-API Playwright test in `web/e2e`, with light/dark and 390/768/1440 coverage when the screen is responsive |
| Dialog, destructive action, or dirty draft | Browser assertions for focus trapping, Escape/backdrop behavior, confirmation, restoration, and retained draft/error state |
| Food timeline entry actions | Browser assertions for tap and Enter/Space opening the editor (not after a drag) and for the absence of card swipe actions, date/time copy and move, undoable delete (Undo restores the same entry; an unchallenged delete persists), focus restoration, and retained mutation behavior; unit coverage for bulk selection, bulk move/delete, clipboard mutations, and slot pasting |
| Search or serving contract | API test for ordering/basis discriminator plus browser assertion for the displayed name, serving label, weight, verified per-100 g, and basis-unavailable state |
| Touch gestures, Back, or on-screen keyboard | A `*.touch.spec.ts` in the `mobile-chromium` project using the real-touch helpers in `e2e/helpers/touch.ts` |
| Mobile shell, modal, or action sheet behavior | Browser coverage at 390/768/1440 px for safe-area-aware layout, zero horizontal overflow, bottom-sheet presentation, Back/Escape dismissal, focus restoration, and reduced motion |
| Check-in cadence or goal progress display | Date-state unit tests plus browser coverage for the circular due/countdown control and the start-to-target weight journey across the responsive/theme matrix |
| Google Health integration | Unit tests for in-memory sync manager, known-day averaging, date lookups, weight grams/noon conversion, and preference state; API integration tests for OAuth partial consent, same-identity reconnect, KMS encryption, queue transaction/idempotency, lease/retry/unknown handling, multi-tenant isolation, disconnect cleanup, and export redaction; browser coverage for disclosure, permission-limited settings, recovery, focus restoration, and responsive/theme states |
| Animation | Browser assertion with `reducedMotion: 'reduce'` and, if the motion itself matters, a bounded no-preference assertion; content must remain usable without motion |

Prefer accessible locators (`getByRole`, `getByLabel`, `getByText`) over CSS implementation details. Use a CSS selector only for a structural invariant such as zero horizontal overflow or a known layout hook.

## 5. Run verification

From the repository root:

```powershell
dotnet test tests/Nutrition.Tests.csproj
```

From `web/`:

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npm.cmd run test:visual
```

The browser suite must use the dedicated isolated local API/database. Never aim it at production or a personal diary. If a live provider, camera, physical device, deployment, or external credential is not available, report that evidence boundary instead of calling it verified.

For a visual review, boot the isolated local application, inspect the changed screen at phone and tablet widths, and check both themes. Record any intentional skip or unavailable provider in the handoff/verification report.

## 6. Update the living instructions

If the change adds or changes a reusable component, breakpoint, motion rule, data-display convention, or testing expectation:

1. update `docs/UI_UX_DESIGN_PRINCIPLES.md`;
2. update this checklist;
3. update `AGENTS.md` and `CLAUDE.md` if the repository-wide instruction changes;
4. add or update the regression and browser tests;
5. keep the two instruction files identical when editing their shared repository guidance.

Do not merge a new visual convention that exists only in a component file. The instruction, implementation, and tests are one contract.

For gesture or motion changes, verify final release values, pointer cancellation, scroll/resize geometry invalidation, immediate Coach destination interaction and focus, and no completed animation retaining a transform. Keep pointer visuals coalesced per frame and promote layers only during active motion. Keep photo size/quality limits and metadata stripping while using asynchronous encoding.

For feedback changes, verify long error text wraps, tone remains visible without tinting the whole card, recovery targets stay at least 44 px below 1024 px, and a retry sends the failed read even when the outbox is empty. Keep `.coach-step-progress` free of `<button>` elements (plan steps are opened from `PlanStepMenu` or the names under the line in `coach/PlanSteps.tsx`, never from a tab row), keep `.daily-grid > .macros` to three macro bars (name and the one figure `TodayNutritionView` asks for, with the other beside it from 900 px) with no fiber row or partial note, and keep body-record previous-measurement copying explicit via button press. Keep timeline cards at >=640 px with fixed-minimum-width energy tracks so 4-digit calories align P/C/F columns across rows.

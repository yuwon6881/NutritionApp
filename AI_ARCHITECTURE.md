# Ask AI architecture

Ask AI is a read-only assistant with reviewable screen-opening proposals. It does not save food, weights, plans, or account settings. The existing screen and its normal validation remain responsible for every user-confirmed change.

## Request flow

`AiChatEndpoints` → `AiAssistantService` → `AiConversationMemoryService` / `AiBaselineSnapshotBuilder` → `AiAgentEngine` → `AiChatClient` and registered tools.

- The authenticated API owns one active conversation per account. Client history/state are replaced with server memory; `clientTurnId` identifies a retry and conversation ID/version protect against stale devices. EF treats `Version` as a concurrency token. A pending duplicate is a conflict, not a completed reply.
- Closing the panel keeps the current turn running, so reopening continues the same reply. New chat clears local state after the server confirms deletion. Streaming `done` is authoritative. After a conflict or lost stream, the client matches the turn ID against saved history. A saved reply appears once, and an unfinished message keeps its original turn ID for Retry message.
- Baseline context is compact profile metadata plus the same daily-summary tool used by the engine. Additional facts come from read-only tools, never from another preloaded calculation path.
- Tool definitions live in `api/Services/AI/Tools`; registration is explicit. `AiToolExecutor` validates arguments, caches within the request, bounds results, and publishes evidence only after a successful result is delivered. Returned names, notes, and other tool text are data, not instructions.
- `AiActionProposer` validates the allowlist, typed payloads, and current-turn evidence. Food IDs and prefilled food names must have been surfaced by a tool. Food searches retain the returned ID-to-name association in the evidence ledger; an ID-only proposal receives that verified name as its search query, never an opaque code. Ambiguous IDs require an explicit verified name. At most one action is accepted per turn. The panel waits for an explicit Open or Dismiss; Open uses the existing diary, food search, weight entry, coaching, expenditure, or barcode flow.

## Nutrition semantics

Daily summaries and food logs preserve unknown nutrients, and explicit logging-day status. Targets use the effective plan for each date, including weekday calories and macro scaling; a newer plan does not rewrite historical targets. Calories convert to the account's kcal/kJ preference. Food search labels the nutrient basis honestly rather than treating every serving as 100 g. Expenditure is identified as an estimate. Dates follow the profile timezone.

`get_coaching_history` reads the most recent accepted plans, check-in decisions, and goal-phase decisions (bounded per kind), along with the goal and body settings the coach uses. It leaves out clinical eligibility flags. Past plans are history: only the current recommendation can be accepted, through the Coach screen. Physique photos are not exposed to chat.

Canonical coaching/expenditure reads may refresh their derived estimate cache, and food lookup may refresh its public-product cache. These are existing read-service behaviors; no tool accepts a plan or edits diary, weight, or profile records.

## Bounds, accounting, and retention

- One turn permits four tool rounds plus a final answer, eight read-tool calls, 12,000 characters per tool result, and 40,000 tool-result characters overall. Prompt history is bounded independently.
- Each successful provider response atomically increments UTC daily chat usage, including responses preceding a later failed round. `Ai:ChatDailyTokenLimit` defaults to 100,000 input + output tokens and is checked before each provider call. This is an admission guard: an in-flight response or concurrent turns can cross the threshold. It is not a strict prepaid spending cap.
- Provider calls use the Responses API with `store: false`; encrypted reasoning items remain within the current tool loop. Chat model selection uses `OpenAi:Models:Chat`, then existing model fallbacks. Server configuration owns API credentials.
- Existing scheduled storage cleanup prunes completed turns older than `Retention:AiTurnRetentionDays` (default 90) and abandoned pending turns after ten minutes. A conversation survives panel closure; retained historical turns are finite. Usage retains its existing scheduled sweep. `AskAiReviewSafety` adds indexed cleanup dates and records concurrency metadata; migrations must run through normal deployment.

## Verification

`tests/AskAiTests.cs`, `AskAiReviewTests.cs`, `AskAiEngineTests.cs`, and `AskAiCoachingHistoryTests.cs` cover coaching-history bounds and tenancy, persistence/replay, stale writers, malformed and unsupported proposals, delivered evidence, archive/target/unit semantics, retention, accounting, provider failure, and round limits using local fake providers. `web/e2e/ask-ai.spec.ts` exercises responsive themes, keyboard/hit-testing, saved chat, failed reset, authoritative streamed replies, and manual action review.

Run the repository's full backend and frontend unit gates, build/budget checks, standards/docs checks, and browser gates. Local fake-provider and browser results do not establish live model answer quality, production configuration, Cloud Scheduler execution, physical Android behavior, or deployment/migration success.

## Cross-app evidence

The existing consent scopes authorize bounded peer summaries. Nutrition serves `/api/integrations/v1/nutrition-summary` (default 14, maximum 28 days), built from the same dated daily read as local Ask AI. Workout's richer chat cache is separate from its six-hour workout-start progression context. Complete-day intake, protein coverage, accepted-target gaps, and estimated-maintenance deficits remain distinct; incomplete today, unknown nutrients, and not-logging decisions never imply zero. Cleaned trends preserve weigh-in contexts and outlier filtering; raw scale measurements and trend dates remain separate.

Workout's existing training-summary endpoint adds optional completion dates, rep/timed-set counts, duration, effort coverage, exercise/load-model mix, and `X-Workout-Summary-Version: 2`. Existing fields remain compatible. Nutrition forwards its profile timezone and compares two complete seven-day windows by local completion date, excluding planned and active sessions. A zero/missing baseline, incomplete load evidence, incompatible retained corrections, or changed exercise mix cannot establish a volume percentage. Recorded set RPE is not session RPE. Live reads honor TrackRir; cached effort is withheld because a fallback cannot verify the current preference.

Fresh peer snapshots are reused for 15 minutes only with matching range/timezone metadata and central consent revalidation. Peer reads have a ten-second deadline. Authorization rejection never uses peer fallback; legacy caches cannot prove complete coverage or a fresh empty answer. Existing disconnected frozen Workout history remains historical. Older Nutrition workout-start snapshots remain explicitly limited historical fallback while consent is active; they cannot establish intake or coverage. Workout's optional `Integrations:NutritionSummaryUrl` consumer override defaults to the summary path on its configured Nutrition origin. No peer reads are added to baseline snapshots, no scheduled AI work is added, and the model/daily token limits are unchanged.

The complete assistant execution has a 150-second deadline; successful provider responses use a separate bounded accounting token so cancellation does not erase returned usage. Coaching tools surface eligibility, explanation, adaptation state, and evidence. AI proposals still open existing app screens and never save records. Workout's legacy openAddWorkoutDraft action is labelled View workouts to match the screen it opens.

Canonical DTOs and evaluation examples live in the workspace `parity/fitness-ai.*` files; run `node scripts/sync-fitness-ai.mjs --check` from the workspace root. Additive CrossAppAi migrations persist coverage metadata; apply producer migrations/contracts before consumers through normal deployment. They do not start a job or add a database service. See `CROSS_APP_AI_VALIDATION.md` for quality/cost rollout gates; fake-provider tests cannot certify live model quality or actual spend.

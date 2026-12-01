# Improvement plan: context-aware, precision-first suggestions

Companion to [`01-current-flow.md`](./01-current-flow.md). Plan only — do not implement
until the owner says go.

## 1. Objective and definition of done

**Ghost text should help the user write faster.** That means: the continuation is
something the user would plausibly type next, it is short enough to read at a glance, and
when the model has nothing good to say, **nothing is shown**.

Done when, on the golden set in [`03-eval-harness.md`](./03-eval-harness.md):

- 0/10 echo traps produce a suggestion (the observed `nvidia … guess what ?` case is one
  of them).
- ≥ 70% of live suggestions are rated useful by a human.
- ≥ 35% of shown suggestions are accepted (word or all), ≤ 30% typed over.
- Median time to first painted word ≤ 350 ms on the Apple engine.
- No regression in `pnpm test`, `pnpm run typecheck`, `pnpm run check`, helper selftest.

## 2. Design principles

1. **Silence beats noise.** Every guard is allowed to return "show nothing". A blank
   ghost is not a failure.
2. **Deterministic before generative.** Cheapest, testable checks first. Only escalate
   to a second model call for cases that survive them.
3. **Context must be earned.** Each context block has a measured quality/verbosity cost;
   no block ships without an eval showing it helps.
4. **The caret owns the sentence.** The unit of prediction is the current sentence, not
   the whole field and not the window.
5. **One suggestion, one clause.** No multi-sentence, no lists, no "here's a rewrite".
6. **Match the app.** Chat ≠ mail ≠ notes ≠ terminal. Length and tone follow `kind`.
7. **Never repeat the user.** Any 4-word run from the visible context appearing in the
   output is a defect, not a style question.
8. **Every drop is explainable.** Log a reason; a silent drop is a bug you cannot tune.

## 3. Target pipeline

New boxes are marked `NEW`; changed boxes `CHG`.

```
ctx (helper, unchanged shape)
  │
  ▼
SuggestionEngine.handleContext
  ├─ gates (CHG: precision rules + per-app backoff)
  ├─ context build (NEW: src/main/context/build.ts)
  │     stage   : last ~2 sentences + previous paragraph line
  │     meta    : kind, window title, placeholder/desc
  │     external: transcript (NEW, opt-in) or screen OCR (existing)
  │     style   : ≤2 decrypted samples, same kind (opt-in, exists in DB)
  │     vocab   : top terms not already in the stage
  ├─ prompt assemble (CHG: delimited blocks, kind variants, PROMPT_VERSION)
  ├─ cache lookup (CHG: versioned key, negative entries)
  ├─ debounce 60 ms → model
  │
  ▼
stream deltas
  │
  ├─ postprocess (CHG: normalized, case-insensitive echo stripping)
  ├─ quality gate (NEW: src/main/suggest/quality.ts)  ──drop──▶ silence + reason
  ├─ paint policy (NEW: first paint after 2 words or 300 ms)
  │
  ▼
overlay + arm keys  (unchanged)
```

## 4. Workstreams

### A. Context assembly — `src/main/context/build.ts` (new)

Replace the single `before` string with a budgeted, typed structure:

```ts
interface SuggestionContext {
  stage: string;           // text the model must continue from (≤ 400 chars)
  meta: { kind: AppKind; appName: string; windowTitle: string; hint?: string };
  external?: { source: 'transcript' | 'screen'; text: string };  // background only
  style: string[];         // ≤ 2 samples, same app kind, ≤ 120 chars each
  vocab: string[];         // ≤ 12 terms, deduped against the stage
  afterParagraph?: string; // ≤ 200 chars from the next line, weak context
}
```

Rules:

- **Stage** = the caret's current sentence plus the previous sentence if the current one
  is shorter than 40 chars; cut on sentence boundaries, not mid-word. If the field has
  one long run-on line, fall back to the last 300 chars on a word boundary.
- **`after` is not used for painting.** `afterParagraph` only takes text *after the
  current line*, because ghost text cannot be drawn over existing characters; keep the
  `text-after-caret` gate for rendering.
- **Style** requires `settings.learn`; read via a new
  `WritingRecorder.recentSamplesFor(kind, n)` (decrypt ≤ 2 rows, ≤ 120 chars each).
  Skip entirely when `learn` is off.
- **Vocab** is capped at 12 terms and filtered against `stage` (the current prompt sends
  up to 40 terms, which is mostly noise).
- Total context budget: **1200 chars** excluding instructions. Hard-truncate by block
  priority: stage > external > meta > style > vocab.

### B. Prompt policy — `src/main/engines/prompts.ts`

Move from "a chat transcript containing your text" to "a task with clearly delimited
data". Explicitly mark data and forbid copying it.

Instruction skeleton (≤ 900 chars, cached across sessions):

```
You continue the user's current sentence inside a text field.
You get CONTEXT (background only) and STAGE (the text ending at the cursor).
Write the next 2–N words the user would type next.

Rules:
- Continue from the exact end of STAGE. Never repeat words from STAGE or CONTEXT.
- One clause, one line. No quotes, no labels, no explanations, no URLs, no emoji.
- Use the leading space only when starting a new word; omit it when finishing a word.
- Match language, register, casing and punctuation of STAGE.
- If no useful continuation exists, output exactly: <skip>
```

Then a compact per-kind variant (a single line each, not a second instruction block):

| kind | tone hint | word cap |
| --- | --- | --- |
| `chat` | casual, contractions, often lowercase, no sign-off | 4 |
| `mail` | polite, complete clause, no greetings unless STAGE is a greeting | 6 |
| `notes` | terse, imperative bullets allowed only if STAGE is a bullet | 8 |
| `browser` / `doc` | neutral prose, no marketing language | 8 |
| `terminal` | command fragments, no prose | 4 |

Other prompt changes:

- Keep 3–4 few-shot pairs total, **kind-matched** at runtime (chat examples for chat).
  Fewer, better examples beat a long list; the current three are generic and one of them
  teaches a mid-word completion that rarely applies.
- Add one negative example: `STAGE: "… nvidia open sourced 1.32PB. guess what ?"` →
  `<skip>` (or a real answer, decided by the eval harness).
- `temperature`: 0.15 for chat, 0.2 elsewhere; `maximumResponseTokens` = `words * 2.5 + 4`,
  so the token budget stops being the effective length cap.
- `PROMPT_VERSION` constant exported from `prompts.ts`; part of the cache key and logged
  with every `shown` event.
- Length: `settings.length` becomes a **cap**, and the effective cap is
  `min(settingsCap, kindCap)`.

`<skip>` handling: on the sentinel (and on empty/whitespace), drop silently. Verify that
FoundationModels can return it; if not, the quality gate still enforces the same outcome.

### C. Quality gate — `src/main/suggest/quality.ts` (new, pure)

One function, no I/O, no model:

```ts
export type DropReason =
  | 'echo-context' | 'echo-window-title' | 'repeat-last-words'
  | 'ends-mid-word' | 'starts-with-punctuation' | 'duplicate-word'
  | 'low-information' | 'too-long';

export function assessContinuation(
  candidate: string,
  ctx: AssessmentInput,   // before, after, contextBlocks, windowTitle, kind
): DropReason | null;
```

Checks, cheapest first (all operate on a normalized form: lowercase, unify quotes,
collapse whitespace, strip trailing punctuation):

1. **Context echo (the headline fix).** Tokenize. Drop if any **4-gram** of the candidate
   occurs in the last 600 chars of `before` + `after`, in the external block, or in the
   window title. For candidates ≤ 3 words, drop if the normalized candidate is a
   substring of the normalized context. This is case-insensitive and position-agnostic,
   which is exactly what `stripPrefixEcho` lacks.
2. **Repeat adjacent words** — `the the`, `data data`.
3. **Starts with a closing/joining mark** (`,` `.` `;` `:` `)` `]`) when `before` has no
   matching opener, or starts with `?`/`!`.
4. **Ends mid-word** — last token shorter than 2 chars and not a known word/punctuation;
   also drop a trailing lone `-`.
5. **Low information** — the candidate is 1 word that already appears within the last
   10 words of `before` (already partially covered, generalize it), or is a URL/email.
6. **Too long** — exceeds the effective word cap after post-processing.

Wire-in points (all four, otherwise the bad text still leaks):

- `requestSuggestion` stream callback — gate the **paint**, not just the final text.
- `requestSuggestion` final result — drop + log reason.
- cache hits and post-Tab remainder — run the same gate (currently trusted blindly).
- `dismiss` paths — leave untouched.

Latency: O(n) over ≤ 40 tokens; target < 1 ms.

### D. Precision gating — `gates.ts` + engine

Availability-first rules to tighten:

| New rule | Rationale |
| --- | --- |
| Field looks like search / URL / username (`role === 'AXTextField'` and desc/title matches `search\|address\|url\|find\|username\|email`) → never suggest | Highest-frequency false-positive class; a wrong ghost in a URL bar is pure noise |
| `before` ends inside a URL or email token → never suggest | The model completes the URL wrongly and it is unusable |
| Mid-word with < 3 letters → no model call (alternatives may still show if enabled) | 2-letter prefixes have no information |
| Nothing but whitespace/emoji/punctuation since the last accept → wait | Prevents re-firing on no new information |
| Same `before` as the last dropped request within 1.5 s → do not re-request | Stops duplicate calls after AX jitter |

Adaptive precision (`settings.adaptivePrecision`, default **on** — phase P4):

- Maintain per-bundle rolling counters from `events` (last 20 `shown`).
- If acceptance < 25% and shown ≥ 8 → raise the local bar for 10 minutes: require
  `partialWord.length >= 3` or a 2× debounce; log the state change.
- Cleared on settings change or app restart. State is in-memory only.

### E. Conversation context for chat and mail — helper + opt-in

The `guess what ?` class of failure is unsolvable without the surrounding conversation.
Two implementations, in order of preference:

1. **AX transcript (new, permission-free).** `native/helper/TranscriptReader.swift`:
   from the focused window, walk the AX tree for static text nodes adjacent to the
   focused element, take the last ≤ 12 nodes in reading order, join, cap at 1500 chars.
   New message:
   `{"t":"transcript","bundleId","windowTitle","elementId","text"}`.
   Emitted at most once per (window, element) per 30 s, mirroring `ScreenContext`'s cache,
   with the same blocked-bundle list and never persisted.
2. **OCR fallback.** Reuse `ScreenContextService` when the AX tree yields nothing
   (Electron apps that hide the message list). Same sanitizer, same RAM-only rules.

Prompt placement: `CONTEXT` block above `STAGE`, labelled *"background only; do not
copy from it"*. The quality gate's 4-gram echo check runs against this block too, so a
model that copies the conversation is caught.

Settings: `chatContext` (default **false**). Off ⇒ current behavior. Document in the
Settings UI that it reads on-screen message text locally and stores nothing.

### F. Optional verification pass (phase P4, default off)

A second, tiny call: *"Is CANDIDATE a natural next few words after STAGE? Answer YES or
NO."* Model output → `YES`+trim / anything else → drop.

Run only when risk is non-trivial, to protect the latency budget:

- candidate length > 6 words, or
- kind is `chat` and `before` ends with `?`/`!`, or
- the candidate lost ≥ 25% of its text to echo stripping, or
- vocab/style match is low (no overlap with personal terms).

Budget 400 ms; on timeout, show nothing. Behind `verifySuggestions` (default false).
Measure with the eval harness before enabling by default.

### G. Paint policy and cache discipline

- **Paint policy:** buffer deltas and paint only when the candidate has ≥ 2 words or
  reaches a clause boundary, with a 300 ms first-paint deadline — whichever first. If the
  gate fails at 600 ms, drop silently. This removes the "plausible then obviously wrong"
  flash.
- **Cache key:** `sha1(PROMPT_VERSION | GUARD_VERSION | bundleId | kind | length |
  screenHead80 | last 300 chars)`; clear the whole cache when settings change.
- **Negative cache:** store `null` tombstones for dropped keys with a 5-minute TTL so
  backspace-and-retype does not regenerate the same bad text.
- **Stream dedupe:** skip the overlay render when the post-processed text is unchanged.

### H. Telemetry and explainability

- Migration `002_events_reason.sql`: `ALTER TABLE events ADD COLUMN reason TEXT;`
  (additive; never edit `001_init.sql`).
- Log `shown` with `reason='ok'` plus `prompt_version`-derived metadata in `chars`? No —
  keep the schema minimal: `reason` only, and encode the version into `engine` as
  `apple` stays; add the version to the diagnostics menu instead.
- Log `dropped` events with the `DropReason`. No text, ever.
- Settings → Diagnostics: counts by drop reason for today, p50/p95 latency, prompt
  version. This is what makes tuning possible without guessing.

## 5. Phases

Order matters: P0 must land first because it makes every later change measurable, and
P1 depends on the versioned cache from P0. Each phase ships independently and is
revertable.

### P0 — Guards that stop the bleeding (1–2 days)

- [ ] `src/main/suggest/quality.ts` + wiring at all four entry points.
- [ ] `postprocess.ts`: normalize before echo comparison (case-insensitive, whitespace,
      quotes); replace the suffix-vs-prefix loop with the shared 4-gram check; keep the
      public signature stable for existing tests.
- [ ] Versioned cache key + negative cache + clear on settings change.
- [ ] `002_events_reason.sql`, `EventsRepo` reason field, `dropped` logging.
- [ ] Vitest: golden regression table including the `nvidia … guess what ?` case;
      guards return `''`.
- [ ] Remove the "capitalize after punctuation" false-positive: only capitalize when the
      suggestion is not an echo (the gate runs first, so this is automatic).

Acceptance: the echo case returns no suggestion; `pnpm test`/`typecheck`/`check` green;
measured guard overhead < 2 ms; zero change to latency p50.

### P1 — Real context (2–3 days)

- [ ] `src/main/context/build.ts` with the budget and block priority above.
- [ ] `SuggestionEngine.requestSuggestion` builds `SuggestionContext` instead of passing
      raw `before`; keep `CompletionRequest.before/after` for compatibility but feed them
      from the stage block.
- [ ] Per-kind length caps + `effectiveLength = min(settings, kind)`.
- [ ] `WritingRecorder.recentSamplesFor(kind, n)`; wire `personal.samples` (opt-in).
- [ ] Vocab cap 12 + dedupe against the stage.
- [ ] Prompt renders the blocks; `PROMPT_VERSION = 'p2-context-blocks-1'`.
- [ ] Tests for the context builder: sentence cut, budget truncation, `after` from the
      next line only, no style when `learn` is off.

Acceptance: prompts stay ≤ 1200 chars of context; context build < 5 ms; golden set
unchanged or better; no test regressions.

### P2 — Prompt and length policy (2 days)

- [ ] New instructions + per-kind variants + kind-matched few-shots.
- [ ] `<skip>` sentinel handling.
- [ ] Token/word math per kind; temperature tuning.
- [ ] `PROMPT_VERSION = 'p3-kind-policy-1'`.
- [ ] Eval: old vs new on the 30-item live set; keep the better one, record the numbers
      in `03-eval-harness.md` under Results.
- [ ] Paint policy (buffer to 2 words / 300 ms).

Acceptance: ≥ 70% human-useful; echo 0/10; p50 time-to-first-word ≤ 350 ms.

### P3 — Conversation context (3–5 days, opt-in)

- [ ] `TranscriptReader.swift`, protocol message, `types.ts`, bridge handler.
- [ ] Sanitize + TTL cache + blocked bundles + `chatContext` setting (4 config files).
- [ ] Prompt block + echo guard coverage for it.
- [ ] OCR fallback path verified on WhatsApp and Slack.
- [ ] Privacy pass: verify nothing is written to disk; extend the existing sanitizer
      tests with transcript-shaped inputs.

Acceptance: on 20 scripted chat inputs (10 question-shaped), ≥ 50% on-topic
continuations; no verbatim transcript text in output; zero disk writes.

### P4 — Verification + adaptive precision (3–4 days)

- [ ] Risk-gated verification call behind `verifySuggestions`.
- [ ] Adaptive precision from `events` counters, `adaptivePrecision` setting.
- [ ] Diagnostics view for drop reasons.
- [ ] Eval the verification pass: does it raise useful-rate without killing acceptance?

Acceptance: typed-over rate down ≥ 25% relative to P2 baseline; acceptance not below
baseline; no p95 regression beyond 150 ms for the non-verified path.

### P5 — Polish (optional, 1–2 days)

- [ ] Pill placement when the ghost would overlap existing characters (fallback exists
      in the overlay payload but is unused).
- [ ] Hide the `⇥` hint for single-word suggestions.
- [ ] Stats: per-app accepted/shown.
- [ ] Per-kind length controls in Settings (advanced section only).

## 6. File map

| Area | Files |
| --- | --- |
| Guards | `src/main/suggest/quality.ts` (new), `postprocess.ts`, `SuggestionEngine.ts`, `tests/suggest.test.ts` |
| Context | `src/main/context/build.ts` (new), `src/main/suggest/SuggestionEngine.ts`, `src/main/personal/Recorder.ts`, `src/main/db/repos/samples.ts` |
| Prompt | `src/main/engines/prompts.ts`, `src/main/engines/AppleEngine.ts` |
| Gates | `src/main/suggest/gates.ts`, `src/main/suggest/SuggestionEngine.ts`, `tests/suggest.test.ts` |
| Transcript | `native/helper/TranscriptReader.swift` (new), `Protocol.swift`, `main.swift`, `src/main/helper/types.ts`, `src/main/helper/HelperBridge.ts`, `src/main/index.ts` |
| Telemetry | `src/main/db/migrations/002_events_reason.sql` (new), `src/main/db/repos/events.ts`, `src/main/ipc.ts`, `src/settings/App.tsx` |
| Settings | `src/main/db/repos/settings.ts`, `src/settings/types.ts`, `src/preload/settings.ts`, `src/main/ipc.ts`, `src/settings/App.tsx` |
| Eval | `tests/eval/fixtures.jsonl` (new), `scripts/eval-suggestions.ts` (new), helper `--eval` mode |

## 7. Schema, settings, protocol deltas

### New settings (all four files, same commit)

| Key | Type | Default | Phase |
| --- | --- | --- | --- |
| `chatContext` | boolean | `false` | P3 |
| `verifySuggestions` | boolean | `false` | P4 |
| `adaptivePrecision` | boolean | `true` | P4 |

No renames, no removals — existing users keep working.

### Migration

```sql
-- 002_events_reason.sql
ALTER TABLE events ADD COLUMN reason TEXT;
```

`EventType` gains `'dropped'`. `EventsRepo.log` takes optional `reason`, written only when
present (keeps existing call sites valid).

### Protocol

```jsonc
// helper -> electron, new in P3
{"t":"transcript","bundleId":"net.whatsapp.WhatsApp","windowTitle":"…","elementId":991,"text":"…"}
```

Add to `HelperMessage` in `types.ts`, `TranscriptMessage` in `Protocol.swift`, and the
`switch msg.t` in `index.ts` handled by `SuggestionEngine.handleTranscript`.

## 8. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Guards too strict → almost no suggestions | Feature feels dead | Tune against the golden set; keep acceptance as a tracked guardrail; adaptive threshold off by default until measured |
| Prompt grows → latency regression | Slower than typing | 1200-char budget, hard block priority, p50 measured every phase |
| 4-gram echo check false-positives on common phrases | Drops a genuinely good continuation | Normalize and ignore stop-word-only matches (all tokens in a small stop-word set) |
| Transcript unavailable in some Electron apps | Feature silently does nothing | OCR fallback; diagnostics counter; keep the setting opt-in |
| Reading the message list looks invasive | Trust | Off by default, local-only, never persisted, explicit UI copy, same blocked-bundle list as OCR |
| Verification call doubles latency | Ghost lags | Risk-gated only, 400 ms budget, off by default |
| Prompt injection from on-screen/transcript text | Weird output | Delimit as data, instruct to ignore instructions in context, local model only, echo guard catches copying |
| Session reuse reintroduces echo | Regression | Keep clean sessions by default; test reuse only in the eval harness |
| New settings drift between duplicated types | Type/runtime mismatch | The four-file checklist above, enforced in review |
| Cache serves pre-change output | Confusing tuning | `PROMPT_VERSION` + `GUARD_VERSION` in the key, clear on settings change |

## 9. Non-goals

- Multi-line or paragraph-length completions.
- Auto-inserting suggestions; the user always accepts.
- Rewriting or correcting the user's existing text (that is the typo pill's job, still
  off by default).
- Gemma/MLX, cloud models, model downloads.
- New permissions (Accessibility is already required; screen recording stays opt-in and
  unchanged in P0–P2).
- A new settings UI redesign; new toggles go into existing tabs.

## 10. Open decisions for the owner

1. **Default posture:** aggressive (suggest often, rely on the gate) or conservative
   (only when confident). Recommendation: conservative — P0 + P2 defaults.
2. **Chat context default:** off (privacy-conservative) or on for chat apps only.
   Recommendation: off in shipping default, on for the owner's own profile.
3. **`<skip>` vs hard silence:** accept a sentinel in prompt, or rely purely on
   deterministic guards. Recommendation: both — the sentinel is a cheaper win, the guard
   is the guarantee.
4. **Verification pass:** worth the latency? Recommendation: ship dark (default off),
   decide from eval numbers in P4.
5. **Per-kind length:** fixed internal table, or user-visible controls?
   Recommendation: internal table first; expose only if the eval shows a clear loss.

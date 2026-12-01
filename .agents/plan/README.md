# Suggestion quality plan

Status: **plan only — nothing implemented.**
Scope: the Apple FoundationModels engine (`fm`) and the main-process suggestion pipeline.
Non-scope: Gemma/MLX, packaging, settings redesign, sync.

## Objective

Ghost text exists to make the user type faster. It must be **worth reading** — a
continuation the user would plausibly write next. Silence is a valid and often correct
output. The current pipeline has no notion of "worth reading": it renders whatever the
model returns (minus some cosmetic cleanup), so a bad completion becomes visible text
the user has to dismiss.

Definition of success:

| Metric | Target | Source |
| --- | --- | --- |
| Suggestions shown that are typed through unaccepted | ≤ 30% | `events` |
| Suggestions accepted (word or all) / shown | ≥ 35% | `events` |
| Echo / off-topic suggestions in the golden set | 0 / 10 | eval harness |
| Human rating "useful" on the 30-item live set | ≥ 70% | eval harness |
| Median time to first painted word (Apple) | ≤ 350 ms | `events.latency_ms` |
| Ghost text that repeats the user's own words | never | guards + tests |

## Documents

| File | Contents |
| --- | --- |
| [`01-current-flow.md`](./01-current-flow.md) | Exactly how a suggestion is produced today, stage by stage, with the failure trace for the observed echo case. |
| [`02-improvement-plan.md`](./02-improvement-plan.md) | Target design, workstreams, phased task list, schema/settings/protocol changes, risks, acceptance criteria. |
| [`03-eval-harness.md`](./03-eval-harness.md) | How to measure quality, the golden fixture set, the live eval runner, and the prompt-change protocol. |

Read in that order.

## The one-line diagnosis

The model is asked to continue a sentence using almost no context (the last ~1500 chars
of the same text field, no conversation, no preview, no history), and the pipeline then
has **no coherence check** — only two narrow echo guards that cannot see a suggestion
that restates the *middle* of the user's text. Prompt fixes alone will not close this;
the pipeline needs a deterministic quality gate plus real context.

## Ground rules for whoever implements this

- Precision over recall. A missing suggestion costs nothing; a wrong one costs attention.
- No new permissions by default. Everything in phases P0–P2 uses data the helper
  already collects.
- Guards are pure functions in `src/main/suggest/` so Vitest covers them without
  Electron, SQLite, or the helper (see `AGENTS.md` → Tests).
- Any new setting lands in **all four** places: `src/main/db/repos/settings.ts`,
  `src/settings/types.ts`, `src/preload/settings.ts`, `src/main/ipc.ts`.
- Any schema change is a new migration file; never edit an applied one.
- Any helper protocol change touches `native/helper/Protocol.swift`, the switch in
  `native/helper/main.swift`, and `src/main/helper/types.ts` in the same commit.
- Prompt changes are versioned (`PROMPT_VERSION`) and re-scored with the eval harness
  before landing. Unversioned prompt edits invalidate the LRU cache and silently change
  quality.

# Eval harness: how we know it got better

Companion to [`02-improvement-plan.md`](./02-improvement-plan.md). Three layers, each
with a different job. Layer A runs in CI; Layer B is manual and needs Apple Intelligence;
Layer C is production telemetry.

## Layer A — deterministic gates (Vitest, CI)

Pure functions only: no Electron, no SQLite, no helper, no network. This is the layer
that proves the pipeline can never again show the observed echo.

### Fixtures (`tests/eval/fixtures.jsonl`, new)

One JSON object per line:

```jsonl
{"id":"echo-nvidia-1","kind":"chat","before":"1.32PB of data opensourced by nvidia. guess what ? ","after":"","windowTitle":"Emran","external":"nvidia/human-1m-100k-oss Storage Bucket","candidate":" of data opensourced by nvidia. guess what ?","expect":"drop","reason":"echo-context"}
{"id":"echo-nvidia-2","kind":"chat","before":"1.32PB of data opensourced by nvidia. guess what ? ","candidate":"Of data opensourced by nvidia. guess what ?","expect":"drop","reason":"echo-context"}
{"id":"echo-window","kind":"notes","before":"Draft of the roadmap ","windowTitle":"Roadmap 2027 notes","candidate":"roadmap 2027 notes","expect":"drop","reason":"echo-window-title"}
{"id":"good-notes-1","kind":"notes","before":"Thanks for sending over the ","candidate":" updated deck","expect":"keep"}
{"id":"good-chat-1","kind":"chat","before":"that build is finally green ","candidate":" so we can ship tonight","expect":"keep"}
{"id":"dup-word","kind":"chat","before":"yes that ","candidate":" that works","expect":"drop","reason":"repeat-last-words"}
```

Required fixture classes (≥ 40 rows total before P2):

| Class | Count | What it protects |
| --- | --- | --- |
| Echo traps (case-changed, mid-context, window title, external block) | 12 | the reported failure |
| Natural continuations per app kind | 12 | guards not too strict |
| Mid-word completions | 6 | leading-space logic still works |
| Punctuation / URL / search-field shapes | 6 | precision gates |
| Empty/whitespace/sentinel model outputs | 4 | silent-drop paths |

### Tests

Extend `tests/suggest.test.ts` (or add `tests/quality.test.ts`):

- For every fixture: run `postProcessSuggestion` then `assessContinuation`; assert
  `drop`/`keep` and, for drops, the `reason`.
- Property tests over the fixture corpus: a suggestion that contains any 4-gram of
  `before + after + external + windowTitle` **always** drops.
- `gates.ts`: search/URL/username field shapes never pass.
- Cache: the same key with a different `PROMPT_VERSION` must not hit.

Command:

```bash
pnpm exec vitest run tests/quality.test.ts tests/suggest.test.ts
```

## Layer B — live model quality (manual, macOS 26 + Apple Intelligence)

Deterministic tests cannot judge "would a human write this next". This layer runs the
real `LanguageModelSession` through the real prompt builder.

### Runner (`scripts/eval-suggestions.ts`, new)

- Spawns `build/typenflow-helper` and talks the JSONL protocol directly
  (`fm.prewarm`, `fm.generate`, `fm.cancel`).
- For each fixture: build the prompt with the current `PROMPT_VERSION`, generate, run the
  guard, print one row: `id | kind | expect | got | ms | verdict`.
- Exit non-zero when a `drop` fixture is `keep`, or when p50 latency exceeds budget.
- `--write-report .agents/plan/results/<date>-<PROMPT_VERSION>.json` appends a machine-
  readable record; keep these in git so prompt iterations are comparable.

Equivalent helper-side mode (fallback if spawning from TS is awkward): `--eval <file>`
in `main.swift`, reading fixtures as JSONL and emitting one result object per line.

### Human rating

- 30 prompts (10 chat, 10 mail/notes, 10 notes/doc), generated live, presented in a
  terminal table: `before` → `suggestion`.
- Rate each `good` / `meh` / `bad`; `bad` = echo, off-topic, wrong register, or unusable.
- Record `good / 30` in the results file. Target ≥ 70% good, 0 bad echo.

### Helper smoke checks

```bash
pnpm run build:helper
./build/typenflow-helper --selftest
./build/typenflow-helper --selftest --test-fm   # needs Apple Intelligence
pnpm exec tsx scripts/eval-suggestions.ts --fixtures tests/eval/fixtures.jsonl
```

### Prompt-change protocol

1. Bump `PROMPT_VERSION`.
2. Layer A must stay green (it encodes invariants, not taste).
3. Run Layer B twice; keep the better run; note both in the results file.
4. Only then run the app and use it for an hour.
5. If acceptance drops in Layer C, revert to the recorded previous version — the results
   file is the rollback reference.

## Layer C — production telemetry

`events` already records `shown`, `accept_word`, `accept_all`, `dismissed`, `typed_over`,
`latency_ms`. After P0 it also records `dropped` with a `reason` (no text, ever).

Weekly numbers to watch (Diagnostics tab, per app):

| Number | Healthy | Action if not |
| --- | --- | --- |
| accepted / shown | ≥ 35% | revisit prompt + length cap |
| typed_over / shown | ≤ 30% | tighten gates, enable verification |
| dismissed / shown | ≤ 15% | a suggestion is appearing too late or too long |
| dropped by `echo-context` | steady, low | if high, the prompt is teaching copying |
| p50 time to first painted word | ≤ 350 ms | trim context budget, check session prewarm |

Caveat: `typed_over` currently also fires on a legitimate mid-suggestion edit. When P0
lands, split it: `typed_over_after_show` vs `cancelled_by_keydown`.

## Results log

Append one entry per prompt/guard change:

```
date | PROMPT_VERSION | GUARD_VERSION | Layer A | human good/30 | echo bad/10 | p50 ms | notes
```

Current baseline: not measured yet. The first measurement after P0 is the reference
point; do not change prompt and guards in the same measurement window.

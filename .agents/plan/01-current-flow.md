# How suggestions work today

Everything below is the state of the code at the time of writing. Paths are relative to
the repo root. Line numbers are approximate — trust the symbol names.

## At a glance

```
keypress in any app
        │
        ▼
CGEventTap (native/helper/EventTap.swift)
  not an armed key → disarm everything → onTyping
        │
        ▼
AccessibilityMonitor.scheduleRefresh(30ms)  ◄── also AX value/selection/focus observers
  coalesces to one readContext()
        │
        ▼
{"t":"ctx", before, after, caret, font, wordCompletions, typo, ...}
        │  JSONL stdout
        ▼
HelperBridge → src/main/index.ts:441 → SuggestionEngine.handleContext(ctx)
        │
        ├─ 1 emoji `:shortcode`            (settings.emoji, default off)
        ├─ 2 snippet trigger                (no snippets seeded)
        ├─ 3 gates.shouldSuggest            (hard pass/fail)
        ├─ 4 typo pill                      (settings.typoFix, default off)
        ├─ 5 word alternatives 1–5          (settings.alternatives, default off)
        ├─ 6 post-Tab remainder / type-through
        ├─ 7 LRU cache  sha1(bundleId|length|screenHead|last 300 chars)
        ├─ 8 60 ms debounce → requestSuggestion
        │
        ▼
AppleEngine.complete → {"c":"fm.generate", instructions, prompt, maxTokens, temperature}
        │                       (fresh LanguageModelSession every request)
        ▼
AppleModelService.generate → streamResponse → fm.delta / fm.done
        │
        ▼
postProcessSuggestion(accumulated)  ← runs on every delta
        │
        ▼
overlay render + helper.arm({tab, shiftTab, esc})
        │
        ▼
Tab = next word · Shift+Tab = all · Esc = dismiss · events row
```

## 1. Capture (Swift helper)

Triggers that lead to a context read:

- `EventTap` reports any non-swallowed key → `scheduleRefresh(30ms)` (`main.swift:77`).
- AX observers on the frontmost app for `AXFocusedUIElementChanged`,
  `AXValueChanged`, `AXSelectedTextChanged` (`Accessibility.swift:147-151`).
- App activation → `scheduleRefresh(80ms)` (`Accessibility.swift:112-113`).
- Insertion of text by the helper → `scheduleRefresh(40ms)` (`main.swift:137`).

All of these collapse into one `readContext()` per burst; the timer is cancelled and
replaced (`Accessibility.swift:84-91`).

`readContext()` (`Accessibility.swift:169-289`) produces:

| Field | Source | Limit |
| --- | --- | --- |
| `before` | `AXStringForRange` (fallback `AXValue`) | 4000 chars before caret |
| `after` | same | 1000 chars after caret |
| `caret` | `AXBoundsForRange` chain: char-before right edge → zero-length range → char-at-caret → field frame | — |
| `font` | `AXAttributedStringForRange` (`AXFont`, `AXForegroundColor`) | 1 char |
| `windowTitle` | focused window `AXTitle` | none |
| `wordCompletions` / `typo` | `NSSpellChecker` (`Spelling.swift`) | — |
| screen OCR | `ScreenContext.swift`, axe one capture per (window, element), OCR ≤ 900 chars | opt-in |

Secure fields (`AXSecureTextField`) abort early. Password managers are excluded in
`AppRules.evaluate`. `AXManualAccessibility` / `AXEnhancedUserInterface` are set for
known Electron/Chromium bundles so their text is readable.

## 2. Policy and routing (main process)

`appRules.evaluate(ctx, settings)` → `{allowed, kind, recordAllowed, promptOverride?}`.
`kind` comes from a bundle-id allowlist (`AppRules.ts:78`): `mail | chat | browser |
notes | terminal | code | other`. Terminals may replace `before` with a single extracted
agent prompt line (`TerminalAgent.ts`).

`SuggestionEngine.handleContext` (`SuggestionEngine.ts:96`) is a priority chain. The
first five stages short-circuit the model:

1. **Emoji picker** — `matchEmojiTrigger(before)`; off by default.
2. **Snippets** — `snippetsRepo.matchSuffix(before)`; none seeded.
3. **Gates** — `shouldSuggest` (`gates.ts`) must pass.
4. **Typo pill** — `ctx.typo` from the spellchecker; `settings.typoFix`, default **off**.
5. **Alternatives** — `wordCompletions` while mid-word; `settings.alternatives`,
   default **off**.

Then: post-Tab remainder → type-through → battery gate → cache → alternatives render
→ debounce → model.

Because 1, 2, 4 and 5 are off by default, **the only live path is the model ghost
text.** Treat everything else as dormant.

## 3. Gates (`src/main/suggest/gates.ts`)

| Check | Reason string |
| --- | --- |
| `settings.enabled` | `disabled` |
| app allowed | `app-disallowed` / `code-editor-off` / `terminal-no-agent` / … |
| not `AXSecureTextField` | `secure-field` |
| caret rect exists | `no-caret` |
| `selLen === 0` | `selection-non-empty` |
| rest of the **current line** after caret is blank | `text-after-caret` |
| ≥ 2 non-space chars before caret | `too-short` |
| `before` does not end in `.` `!` `?` | `after-sentence-punctuation` |

The last rule means "typing `Guess what?` with no trailing space produces nothing; the
same text with a trailing space is allowed."

## 4. Prompt (`src/main/engines/prompts.ts`)

Two independent strings per request. Settings → budget:

| `length` | words (`maxWordsForLength`) | tokens (`maxTokensForLength`) |
| --- | --- | --- |
| `short` | 3 | 10 |
| `medium` (default) | 8 | 20 |
| `sentence` | 18 | 36 |

Instructions (`buildAppleInstructions`, ~800 chars) — role, "predict only the next
words", 6 numbered rules (do not repeat the last word, raw output only, leading space
rules, match tone/language, capitalize after `.`/`!`/`?`, single line, max N words),
then 3 one-line examples.

User prompt (`buildAppleUserPrompt`):

```
App: WhatsApp (chat)
Window: <window title, ≤120>
Author: <aboutMe, ≤200>              (optional)
Preferred terms: <vocab, ≤30 terms>  (optional, from VocabRepo)
Visible screen context: <OCR, ≤800>  (optional, off by default)
Text before cursor: <last 1500 chars>
Text after cursor: <first 300 chars> (only when non-empty)
Continue directly from the end of "Text before cursor" without repeating the last word:
```

Defaults (`DEFAULT_SETTINGS`): `engine=apple`, `debounceMs=60`, `length=medium`,
`typoFix=false`, `alternatives=false`, `emoji=false`, `screenContext=false`,
`learn=false`, `aboutMe=''`.

Consequence: for a chat composer the model typically sees ~10–40 words of the user's
own text plus a window title. It has **no conversation**, no link preview, no document,
no earlier paragraphs.

## 5. Model call (`src/main/engines/AppleEngine.ts`, `native/helper/AppleModel.swift`)

- `{"c":"fm.generate", id, instructions, prompt, maxTokens, temperature:0.2}`.
- `AppleModelService.generate` takes a **clean session** (`takeCleanSession`), prewarms
  a replacement standby session, then `streamResponse` (`AppleModel.swift:63-97`).
- Every delta is forwarded as `fm.delta`; abort sends `fm.cancel` and rejects.
- `warmup()` prewarms on helper `ready`/status (`index.ts:414-417`).
- Streaming is real: the ghost text is painted progressively.

## 6. Post-processing (`src/main/suggest/postprocess.ts`)

Runs on **every accumulated delta**, not just the final text. Ordered stages:

1. Strip block-cursor glyphs (`▌`), keep the first line, trim end.
2. Strip wrapping quotes.
3. `repeatsLastWords(before, text)` — drop when the first 2–3 words of the suggestion
   equal the **last 2–3 words** of `before`.
4. `stripPrefixEcho` — (a) exact `before`-tail vs suggestion-head overlap of 4–60 chars,
   **case-sensitive**; (b) suggestion is exactly / starts with the last word; (c)
   suggestion starts with the current partial word.
5. Leading-space repair (word boundary vs mid-word completion, `STANDALONE_WORD_STARTERS`).
6. Capitalize when `before` ends a sentence.
7. `trimToLength` — `short` 3 words, `medium` 8, `sentence` first sentence or 18.
8. Drop punctuation-only / empty results.

There is no check that the suggestion continues the sentence, no overlap measurement
against the paragraph, no app-kind awareness, and no "is this useful" step.

## 7. Display and accept

- Overlay (`src/overlay/overlay.ts`) renders one line of ghost text (field font, 42%
  opacity), a `⇥` hint, plus optional alternatives bar / typo pill / emoji list.
- `helper.arm({tab, shiftTab, digits, esc, trigger})` — keys are swallowed **only**
  while armed; any other key disarms.
- Tab inserts the leading whitespace + next word and keeps the remainder for 600 ms;
  Shift+Tab (or `` ` ``) inserts all; Esc dismisses.
- Insertion is synthetic key events via `Typer.insert(text, back)`.

## 8. Cache and type-through

- LRU (100 entries) keyed by `sha1(bundleId | length | screenHead80 | last 300 chars)`.
  **Only successful suggestions are stored; there is no negative cache**, and the key has
  no prompt/guard version, so changing the prompt or settings keeps serving old output.
- `matchTypeThrough(previousBefore, currentBefore, suggestion)` shrinks the ghost while
  the user types the suggestion's own words; a mismatch logs `typed_over` and re-requests.

## 9. Telemetry

`events` rows: `shown` (with `latency_ms`), `accept_word`, `accept_all`, `accept_alt`,
`typo_fix`, `emoji`, `dismissed`, `typed_over`. **No text is stored.** There is no
column for *why* a suggestion was dropped — drops are silent.

## 10. Failure trace: the observed echo

Field text: `1.32PB of data opensourced by nvidia. guess what ?` + trailing space.
Model returned `of data opensourced by nvidia. guess what ?` — i.e. it restated the
middle of the user's own line instead of continuing it.

| Stage | Behavior | Outcome |
| --- | --- | --- |
| `after-sentence-punctuation` gate | only blocks when `before` ends exactly on `?` | **passed** (trailing space) |
| `repeatsLastWords` | compares suggestion head to `before` tail | no match (`of data…` vs `guess what ?`) |
| `stripPrefixEcho` (a) | suffix-vs-prefix, case-sensitive | no match — the echo starts at word 3 of the context, not at its tail |
| `stripPrefixEcho` (b) | needs a word char before the `?` | last word resolves to `""` |
| `stripPrefixEcho` (c) | no partial word at caret | skipped |
| capitalize-after-punctuation | `of` → `Of` | **made the echo look like a fresh sentence** |
| `trimToLength('medium')` | exactly 8 tokens | kept in full |
| render | no further checks | **shown** |

Why the model produced it at all:

1. **No referent.** "guess what ?" is a question about the link preview that was pasted;
   neither the preview nor any conversation is in the prompt.
2. **Chat model, chat-formatted prompt, no prefill.** FoundationModels has no raw
   continuation API; a labelled transcript invites restating quoted material.
3. **Fresh session per request.** No memory across keystrokes; every request re-infers
   everything from a one-line prompt.
4. **No coherence judge.** Even an obvious restatement is indistinguishable from a good
   continuation to the current pipeline.

## 11. Structural limitations (ordered by impact)

1. No quality gate after generation — the only defenses are two narrow echo filters.
2. Context is one text field; conversation, previews, selection, and history are absent.
3. Streaming paints before the suggestion is known to be sane.
4. No negative cache / no prompt versioning, so bad output repeats and prompt edits are
   invisible to the cache.
5. Length is global (`medium` = 8 words), not per app kind — 8 words is too long for a
   chat message, often too short for a note.
6. Gates are tuned for availability, not precision: 2 characters is enough to fire.
7. Personal style samples are recorded (`samples` table, encrypted) and never used;
   `req.personal.samples` is hardcoded to `[]` (`SuggestionEngine.ts:683`).
8. Pixel context (`ScreenContext`) is whole-window OCR, opt-in, and not scoped to the
   conversation the caret is in.

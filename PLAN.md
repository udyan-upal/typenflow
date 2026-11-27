# TypeAssist — Full Build Plan

System-wide AI autocomplete for macOS (a Cotypist-style clone), built with **Electron + TypeScript**, a small **Swift helper**, **SQLite** for storage, and two local model engines:

- **Default:** Apple's on-device model (Foundation Models / Apple Intelligence). Nothing to download.
- **Optional:** **Gemma 4 E2B (4-bit MLX, full multimodal build, ~3.5 GB)**. Only downloaded when you click **Download**, and removable with **Remove**.

Status: planning. Target: personal use first, distribution later.
Machine: MacBook Air, Apple Silicon (arm64). Free disk at planning time: ~21 GB.

---

## 1. Goals and non-goals

### Goals (v1, personal use)
1. Gray "ghost text" suggestions inline in almost any Mac text field, roughly matching the field's font and position.
2. **Tab** accepts the next word, **Shift+Tab** accepts the whole suggestion, and typing through the suggestion keeps it in sync.
3. 100% local. No text leaves the Mac. Works offline.
4. Switchable engine: Apple on-device model (default) or Gemma 4 E2B on MLX (downloaded on demand).
5. Feels instant: suggestion visible within **≤150 ms** of a typing pause on the Gemma engine. The Apple engine is best-effort, with a target of ≤400 ms.
6. Learns your vocabulary and phrasing (opt-in). Stored in SQLite.

### Non-goals (v1)
- Windows/Linux, Intel Macs.
- Cloud models, accounts, payments, licensing.
- App Store distribution (sandboxing makes the Accessibility API and event taps impractical).
- Multi-line completions (Return can send messages in chat apps, so suggestions stay single-line).

---

## 2. Feature list (parity with Cotypist)

| # | Feature | Phase | Notes |
|---|---|---|---|
| F1 | Inline ghost-text suggestions in other apps | 1 | AX caret rect + transparent overlay window |
| F2 | Tab = next word, Shift+Tab = whole line | 1 | CGEventTap swallows keys **only** while a suggestion is visible |
| F3 | Type-through: suggestion shrinks as you type matching letters | 1 | No new model call while the typed text matches |
| F4 | Esc dismisses the suggestion | 1 | First Esc is swallowed, the next passes through |
| F5 | Menu-bar app (no Dock icon), pause/resume, launch at login | 1 | |
| F6 | Engine switch: Apple model ⇄ Gemma 4 E2B | 2 | |
| F7 | Model manager: download / cancel / resume / remove Gemma, with disk-space check | 2 | **Never auto-downloads** |
| F8 | Per-app rules: on/off per app, always off for password managers | 2 | Password fields are already hidden by macOS (AXSecureTextField) |
| F9 | Browser + Electron-app support (Chrome, Arc, Slack, Notion, Obsidian…) | 2 | Helper sets `AXManualAccessibility` / `AXEnhancedUserInterface` automatically |
| F10 | Inline typo correction ("teh" → "the", press Tab) | 3 | NSSpellChecker in the helper |
| F11 | Word alternatives: number keys 1–5 pick a word | 3 | Only shown while you are mid-word |
| F12 | Emoji: type `:` + shortcode, pick with 1–5 / Tab / ↑↓ + Return | 3 | |
| F13 | Personalization: learns vocabulary, names, phrasing (opt-in recording) | 4 | SQLite, encrypted text, secrets stripped |
| F14 | Code editors: off by default; "AI chat panel only" or "everywhere" | 4 | VS Code, Cursor, Zed, JetBrains |
| F15 | Terminals: auto-on only when an AI agent prompt is detected (Claude Code, Codex, OpenCode, Copilot CLI; works inside tmux/zellij) | 4 | Text-pattern detection |
| F16 | Battery mode: on-request only (⌥Tab), lighter engine, shorter suggestions | 4 | `powerMonitor` |
| F17 | Stats: words accepted today, keystrokes saved | 4 | SQLite |
| F18 | Suggestion length: short / medium / sentence | 2 | |
| F19 | Export / wipe all learned data | 4 | |
| F20 | Sync across Macs (encrypted, via iCloud Drive folder) | 5 (later) | Only for multi-Mac use |
| F21 | Use Gemma's vision: optional screen context (window screenshot → better suggestions) | 5 (later) | Reason to keep the multimodal build |

---

## 3. Architecture

```
┌──────────────────────────────── Electron app (TypeAssist.app) ─────────────────────────────────┐
│                                                                                                  │
│  Main process (TypeScript)                                                                       │
│  ┌────────────────┐  ┌──────────────────┐  ┌───────────────┐  ┌──────────────┐  ┌────────────┐   │
│  │ HelperBridge   │→ │ SuggestionEngine │→ │ EngineRouter  │→ │ AppleEngine  │  │ MlxEngine  │   │
│  │ (JSONL stdio)  │  │ (state machine,  │  │ (picks engine │  │ (via helper) │  │ (HTTP to   │   │
│  └───────▲────────┘  │ debounce, cache) │  │  per settings │  └──────────────┘  │ localhost) │   │
│          │           └───┬──────────┬───┘  │  / battery)   │                    └─────▲──────┘   │
│          │               │          │      └───────────────┘                          │          │
│          │        ┌──────▼───┐ ┌────▼──────────┐ ┌──────────────┐ ┌────────────────┐  │          │
│          │        │ Overlay  │ │ Personalizer  │ │ AppRules     │ │ ModelManager   │──┘          │
│          │        │ Window   │ │ (vocab, style)│ │              │ │ (download/rm,  │             │
│          │        └──────────┘ └──────┬────────┘ └──────────────┘ │  runtime, srv) │             │
│          │                            │                           └───────┬────────┘             │
│          │                     ┌──────▼──────────────────────────────────▼──────┐                │
│          │                     │ SQLite (better-sqlite3)  ~/Library/Application  │                │
│          │                     │ Support/TypeAssist/typeassist.db                │                │
│          │                     └─────────────────────────────────────────────────┘                │
│          │   Renderers: Overlay (ghost text) · Settings · Onboarding · Model manager              │
└──────────┼───────────────────────────────────────────────────────────────────────────────────────┘
           │ stdin/stdout (newline-delimited JSON)
┌──────────▼──────────────────────────────┐        ┌──────────────────────────────────────────────┐
│ typeassist-helper (Swift, CLI binary)   │        │ mlx_lm.server (Python sidecar, optional)     │
│ • AX: focused field, text, caret, font  │        │ • only runs when Gemma engine is selected    │
│ • CGEventTap: Tab/Shift-Tab/digits/Esc  │        │ • 127.0.0.1:<random port>, offline mode       │
│ • Types text (synthetic key events)     │        │ • loads model from local folder              │
│ • NSSpellChecker (typos, completions)   │        └──────────────────────────────────────────────┘
│ • FoundationModels (Apple engine)       │
└─────────────────────────────────────────┘
```

### Why this split
- Electron can't read other apps' text fields, capture keys system-wide, or call Apple's on-device model. The Swift helper does those three things and nothing else.
- A separate helper binary (rather than a native Node addon) is easier to build, debug and restart, and it isn't tied to a specific Electron ABI.
- MLX runs as a Python sidecar (`mlx_lm.server`), because MLX's mature LLM tooling is in Python and the server exposes an OpenAI-compatible API.

---

## 4. Tech stack

| Layer | Choice |
|---|---|
| App shell | Electron (latest stable), TypeScript, esbuild |
| UI | React + Vite for Settings/Onboarding; plain TS/CSS for the overlay (tiny, fast) |
| Native | Swift 6, built with `swiftc` from Command Line Tools (no Xcode needed); `Cocoa`, `ApplicationServices`, `FoundationModels` |
| Database | SQLite via **better-sqlite3** (synchronous, fast, WAL mode); migrations in TS |
| Text encryption | AES-256-GCM per row; key generated once and protected with Electron `safeStorage` (macOS Keychain) |
| Apple engine | `FoundationModels` (`SystemLanguageModel`, `LanguageModelSession`) inside the helper |
| MLX engine | Python 3.12 venv created with `uv`, packages `mlx-lm` (+ `mlx-vlm` later for vision), `mlx_lm.server` |
| Model | `mlx-community/gemma-4-e2b-it-4bit` (full multimodal 4-bit build, ~3.5 GB) |
| Emoji data | `emojibase-data` (names + GitHub/Slack shortcodes) |
| Packaging | electron-builder, arm64 only, hardened runtime, ad-hoc or Developer ID signing |
| Tests | Vitest (TS), XCTest-free Swift self-test mode in helper (`--selftest`), Playwright for the Settings UI |

---

## 5. Engines

### 5.1 Common interface (TypeScript)

```ts
interface CompletionEngine {
  id: 'apple' | 'gemma-mlx';
  status(): Promise<EngineStatus>;          // ready | needs-download | starting | unavailable(reason)
  warmup(): Promise<void>;
  complete(req: CompletionRequest, signal: AbortSignal): Promise<CompletionResult>;
  dispose(): Promise<void>;
}

interface CompletionRequest {
  before: string;            // text before caret (trimmed to ~1500 chars)
  after: string;             // text after caret on the same paragraph (≤300 chars)
  app: { bundleId: string; name: string; kind: AppKind }; // mail | chat | doc | browser | terminal-agent | code-chat ...
  partialWord: string;       // letters right before caret, if any
  length: 'short' | 'medium' | 'sentence';
  personal: { vocab: string[]; samples: string[]; aboutMe?: string };
}

interface CompletionResult { text: string; alternatives?: string[]; latencyMs: number; engine: string }
```

### 5.2 Apple on-device engine (default)
- Lives in the Swift helper behind `#if canImport(FoundationModels)` + `@available(macOS 26, *)`.
- Requirements: macOS 26+, Apple Silicon, **Apple Intelligence turned on** in System Settings (and its model finished downloading). Apple Intelligence also requires a supported device/Siri language (e.g. English).
- Helper reports `SystemLanguageModel.default.availability` → onboarding shows the exact fix (not eligible / not enabled / still downloading).
- One long-lived `LanguageModelSession` with fixed instructions, `prewarm()` on focus, a fresh session every N requests so the transcript doesn't grow.
- Options: low temperature (0.2), `maximumResponseTokens` 12–32 depending on length setting, streaming so the first word can show early.
- Prompt (chat-style, since there's no raw-continuation API):
  - Instructions: "You are an autocomplete engine. Continue the user's text from the cursor. Output ONLY the continuation, no quotes, no explanation. Match their language, tone and spelling. Max N words."
  - User turn: app kind, optional vocab line, the text with a `▌` cursor marker, and the after-text.
- Post-process: strip quotes/echoes of the prefix, cut at newline, cut to length setting.
- Known limitation: Apple's model is tuned for chat/summarization, so completions will be a bit more generic and slower than Gemma with prefill. That's acceptable for a zero-download default.

### 5.3 Gemma 4 E2B on MLX (optional, downloaded on demand)
- Model: `mlx-community/gemma-4-e2b-it-4bit`, full build with vision + audio towers (~3.5 GB).
- `mlx-lm` loads this checkpoint for text and ignores the vision/audio weights at load time. The full build stays on disk so the vision feature (F21) can use it later through `mlx-vlm`.
- Runtime: `mlx_lm.server --model <local path> --host 127.0.0.1 --port <free port>` with `HF_HUB_OFFLINE=1` so it never reaches the network.
- Uses **raw `/v1/completions` with prefill** for much better continuations. Gemma 4 turn format:

```
<|turn>system
You are an autocomplete engine… (app kind, vocab, style samples)<turn|>
<|turn>user
Text after cursor (for context): «after»<turn|>
<|turn>model
«text before caret»
```

  The model continues the prefilled model turn, i.e. the user's own text.
- Stop sequences: `<turn|>`, `\n`. `max_tokens` 8 / 16 / 32. Temperature 0.15.
- Prompt-prefix caching in mlx-lm keeps repeat requests fast while you type in the same field.
- Server lifecycle: starts when the Gemma engine is selected and the model is installed. Idle shutdown after 15 min (configurable) frees ~2–2.5 GB of RAM. Health-check `GET /v1/models`, auto-restart on crash (max 3 tries, then show an error in the menu).

### 5.4 Engine router
- Default `apple`. If Apple is unavailable and Gemma is installed → offer to switch. If neither → onboarding explains both options.
- Battery mode can force "on-request only" and/or shorter length (and later a lighter model).

---

## 6. Model manager (explicit download / remove)

UI: **Settings → Models**

| Model | Size | Status | Action |
|---|---|---|---|
| Apple on-device model | built into macOS | Ready / Needs Apple Intelligence | "Open System Settings" |
| Gemma 4 E2B (4-bit, vision + audio) | ~3.5 GB | Not downloaded | **[Download]** |
| | | Downloading 41% · 1.4 / 3.5 GB · 6.2 MB/s | [Pause] [Cancel] |
| | | Installed · 3.5 GB | [Use] **[Remove]** |
| MLX runtime (Python + mlx-lm) | ~1 GB | Not installed | **[Install]** (needed for Gemma) |

Rules:
1. **Nothing downloads automatically.** Not at first launch, not on engine switch. Selecting Gemma when it isn't installed opens the Models page.
2. Before downloading: check free disk space (`statfs`). Require model size + 2 GB headroom, otherwise show "Need X GB free, you have Y GB".
3. Download is done by Electron directly from the Hugging Face API:
   - list files: `GET https://huggingface.co/api/models/<repo>/revision/main` (pin the commit SHA)
   - per file: `GET https://huggingface.co/<repo>/resolve/<sha>/<file>` with `Range` headers → **resumable**
   - write to `models/.partial/<repo>/`, verify sizes (and the LFS sha256 when provided), then atomic rename to `models/<repo>@<sha>/`
   - progress events → UI; pause/cancel supported
4. **Remove** = stop the server if it's using the model → delete the folder → update the DB row → show freed space. The "Remove MLX runtime" button is separate.
5. Storage location: `~/Library/Application Support/TypeAssist/models/`. Never the shared `~/.cache/huggingface`, so removing is clean and complete.
6. Models table in SQLite records repo, revision, path, bytes, status and installed_at.

MLX runtime install (button):
- Prefer `uv` if present (`which uv`), otherwise show `brew install uv` instructions.
- `uv venv --python 3.12 runtime/venv` → `uv pip install mlx-lm` (later `mlx-vlm`) → smoke test `python -c "import mlx_lm"`.
- Lives in `~/Library/Application Support/TypeAssist/runtime/` and can be removed.

---

## 7. Swift helper (`typeassist-helper`)

Single CLI binary at `Contents/Resources/typeassist-helper`, spawned by Electron, quits when stdin closes.

### 7.1 Responsibilities
1. **Permissions:** `AXIsProcessTrustedWithOptions` (prompt on request), and report trust changes.
2. **App tracking:** on app activation, set `AXManualAccessibility = true` (Electron apps) and `AXEnhancedUserInterface = true` (Chromium browsers, from a list) so their text becomes readable. Skip our own process.
3. **Context reading** (on keystroke, AX value/selection change, focus change, mouse up; coalesced):
   - focused element → role/subrole → skip `AXSecureTextField`
   - `AXSelectedTextRange`, `AXNumberOfCharacters`, then `AXStringForRange` for only ~4000 chars before / 1000 after (terminals have huge buffers), falling back to `AXValue`
   - placeholder detection (`AXPlaceholderValue`)
   - caret rect via `AXBoundsForRange` (char before caret → its right edge; fall back to zero-length range, char at caret, then field frame for empty fields)
   - font size/family + text color via `AXAttributedStringForRange` (`AXFont`, `AXForegroundColor`)
4. **Key capture:** `CGEventTap` (session, head-insert, default). Keys are swallowed **only when Electron has armed that key**. Any other key disarms everything at once (so normal typing is never eaten) and triggers a re-read.
5. **Insertion:** optional N backspaces, then `CGEvent` keyboard events with `keyboardSetUnicodeString` in ≤16-UTF-16 chunks. Events are tagged (`eventSourceUserData` magic) so our own tap ignores them, flags cleared, and newlines replaced.
6. **Spelling:** `NSSpellChecker` with `automaticallyIdentifiesLanguages`. It returns completions for the partial word and a correction for a misspelled partial or just-finished word. Words in your personal vocabulary are ignored.
7. **Apple engine:** FoundationModels sessions, streaming deltas back to Electron.

### 7.2 Protocol (newline-delimited JSON)

Helper → Electron:
```jsonc
{"t":"ready","trusted":true,"macos":"26.1","fm":"available|notEnabled|notEligible|notReady|unsupportedOS"}
{"t":"perm","trusted":true}
{"t":"app","bundleId":"com.tinyspeck.slackmacgap","name":"Slack","pid":123}
{"t":"ctx","seq":42,"bundleId":"…","role":"AXTextArea","subrole":"","desc":"…","elementId":991,
 "before":"Hey Sam, thanks for the","after":"","selLen":0,
 "caret":{"x":512,"y":300,"w":1,"h":17},"field":{"x":…},
 "font":{"size":13,"family":"Lato","color":[0.1,0.1,0.1]},
 "wordCompletions":["there","their"],
 "typo":{"word":"teh","back":4,"len":3,"fix":"the","trail":" ","partial":false}}
{"t":"noctx","reason":"secure|nofocus|norange|novalue|nocaret|self"}
{"t":"typing","code":0,"cmd":false}        // any non-captured key
{"t":"key","k":"tab|shifttab|digit|up|down|enter|esc|trigger","n":2}
{"t":"mouse"} {"t":"focus"} {"t":"inserted","len":5}
{"t":"fm.delta","id":"r7","text":" update"} {"t":"fm.done","id":"r7"} {"t":"fm.error","id":"r7","msg":"…"}
{"t":"log","m":"…"}
```

Electron → helper:
```jsonc
{"c":"state","tab":true,"shiftTab":true,"digits":3,"arrows":false,"enter":false,"esc":true,"trigger":false}
{"c":"insert","text":"update you","back":0}
{"c":"refresh"} {"c":"prompt"} {"c":"ignoreWords","words":["Upal","Factiiv"]}
{"c":"config","spell":true}
{"c":"fm.generate","id":"r7","instructions":"…","prompt":"…","maxTokens":16,"temperature":0.2}
{"c":"fm.cancel","id":"r7"} {"c":"fm.prewarm"}
{"c":"quit"}
```

### 7.3 Build
`scripts/build-helper.sh`:
```bash
swiftc -O -target arm64-apple-macos14 \
  -framework Cocoa -framework ApplicationServices \
  native/helper/*.swift -o build/typeassist-helper
```
FoundationModels is weak-linked and guarded with `@available(macOS 26, *)`, so the helper still runs on macOS 14/15 (Gemma engine only). This needs the macOS 26 SDK, i.e. Command Line Tools 26+.

---

## 8. Suggestion pipeline (Electron main)

### 8.1 State machine
```
IDLE ──ctx──▶ DEBOUNCING (60 ms; 0 ms right after accept) ──▶ REQUESTING ──result──▶ SHOWING
  ▲                                        │ new ctx → abort                              │
  └─────────── noctx / mouse / focus / esc / app disabled ◀────────────────────────────────┘
SHOWING + ctx where typed text is a prefix of the suggestion → SHOWING (trimmed, no request)
SHOWING + Tab → insert next word, keep remainder (stays armed for rapid Tab-Tab-Tab)
```

### 8.2 When to suggest (gates)
- Field is editable, not secure, app allowed by rules.
- The rest of the current line after the caret is empty or whitespace (no ghost text over existing text).
- Selection length is 0.
- At least 2 non-space chars typed in this field session, or the field already has text.
- Not right after sentence punctuation + no space (wait for the space).
- Terminal: only if an agent prompt is detected; use the current prompt line only.
- Code editor: only if enabled, and in "chat only" mode the element desc/role must look like a chat input.

### 8.3 Post-processing
- Drop if the suggestion is empty, only punctuation, or repeats the last 3+ words.
- Fix the leading space: add a space if the caret follows a word and the suggestion starts with a letter; remove a double space.
- Cut at the length setting: short ≈ 3 words, medium ≈ 8, sentence = up to the first `.?!`.
- Cache: LRU keyed by `hash(before tail 300 chars + app)`, which helps with backspace-then-retype.

### 8.4 Accept logic
- **Tab:** next word = leading whitespace + word + trailing punctuation. Insert it, then trim the remainder.
- **Shift+Tab:** insert everything.
- **Digit n:** replace the partial word with alternative n (backspace `partialWord.length` + type).
- **Typo pill shown:** Tab applies the fix (backspace `back`, type `fix + trail`). A typo takes priority over a completion.
- Each accept is logged to the `events` table (for stats + learning).

### 8.5 Overlay window
- One `BrowserWindow`: `transparent`, `frame:false`, `focusable:false`, `hasShadow:false`, `type:'panel'`, always-on-top at `screen-saver` level, visible on all Spaces/fullscreen, `setIgnoreMouseEvents(true)`, shown with `showInactive()` (never steals focus).
- Positioned at the caret (AX and Electron both use top-left global coordinates in points). Clamped to the display's work area.
- Renders: ghost text (field font family if available, else system font; caret height × 0.78 for size, unless AX gives a size; color = field text color at 40% opacity, auto light/dark), a tiny `⇥` hint, an alternatives row `1 there  2 their  3 then`, a typo pill `teh → the ⇥`, and the emoji picker list.
- Hidden on any typing/mouse/focus event first, then re-shown, so stale text never lingers.

---

## 9. Personalization

Opt-in toggle: **"Learn from my writing"** (off by default).

- **Always (no recording needed):** accepted suggestions and rejected ones (shown then typed over) are counted for stats/tuning. No text is stored, only counts.
- **When recording is on:** when a field goes idle for 3 s, or focus leaves it, store the newly written segment (diff since the last snapshot).
  - Sanitize first: remove API keys/tokens (`sk-…`, `ghp_…`, `AKIA…`, JWTs, long hex/base64 ≥ 24 chars), card-like numbers (Luhn 13–19 digits), anything typed in fields of password-manager apps, and segments under 3 words.
  - Encrypt the text (AES-GCM) before it is inserted.
- **Derived data (rebuilt nightly or on demand):**
  - `vocab`: words not in the system dictionary, capitalized names, your recurring phrases, each with counts and last_seen.
  - The top ~40 vocab terms are injected into the prompt. Vocab words are also sent to the helper as ignore-for-spellcheck.
  - 2–3 short recent samples from the **same app kind** are used as style examples (Gemma engine only, to keep the Apple prompt small).
- "About me" free-text field (name, role, sign-off) is optionally added to the prompt.
- Retention setting: 30 / 90 / 365 days / forever. **Wipe all** and **Export** buttons.

---

## 10. SQLite database

File: `~/Library/Application Support/TypeAssist/typeassist.db` · `journal_mode=WAL` · `foreign_keys=ON` · migrations table-driven.

```sql
-- schema version tracking
CREATE TABLE migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL);

-- key/value settings (JSON values)
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,             -- JSON
  updated_at INTEGER NOT NULL
);

-- per-app rules
CREATE TABLE app_rules (
  bundle_id   TEXT PRIMARY KEY,
  name        TEXT,
  mode        TEXT NOT NULL DEFAULT 'auto',  -- auto | on | off | chat_only | agent_only
  kind        TEXT,                          -- mail | chat | doc | browser | terminal | code | notes | other
  record      INTEGER NOT NULL DEFAULT 1,    -- allow learning from this app
  updated_at  INTEGER NOT NULL
);

-- models known to the app
CREATE TABLE models (
  id           TEXT PRIMARY KEY,            -- 'gemma-4-e2b-it-4bit'
  engine       TEXT NOT NULL,               -- 'gemma-mlx'
  repo         TEXT NOT NULL,               -- 'mlx-community/gemma-4-e2b-it-4bit'
  revision     TEXT,                        -- pinned commit sha
  path         TEXT,
  bytes_total  INTEGER,
  bytes_done   INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL,               -- not_installed | downloading | paused | installed | error
  error        TEXT,
  installed_at INTEGER
);
CREATE TABLE model_files (
  model_id  TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  file      TEXT NOT NULL,
  bytes     INTEGER NOT NULL,
  sha256    TEXT,
  done      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (model_id, file)
);

-- suggestion events (no text, just metrics)
CREATE TABLE events (
  id          INTEGER PRIMARY KEY,
  ts          INTEGER NOT NULL,
  bundle_id   TEXT,
  engine      TEXT,
  type        TEXT NOT NULL,     -- shown | accept_word | accept_all | accept_alt | typo_fix | emoji | dismissed | typed_over
  words       INTEGER NOT NULL DEFAULT 0,
  chars       INTEGER NOT NULL DEFAULT 0,
  latency_ms  INTEGER
);
CREATE INDEX idx_events_ts ON events(ts);

-- daily rollup for stats UI
CREATE TABLE daily_stats (
  day          TEXT PRIMARY KEY,  -- 'YYYY-MM-DD'
  shown        INTEGER NOT NULL DEFAULT 0,
  accepted     INTEGER NOT NULL DEFAULT 0,
  words_saved  INTEGER NOT NULL DEFAULT 0,
  chars_saved  INTEGER NOT NULL DEFAULT 0,
  avg_latency  REAL
);

-- recorded writing (opt-in), encrypted
CREATE TABLE samples (
  id          INTEGER PRIMARY KEY,
  ts          INTEGER NOT NULL,
  bundle_id   TEXT,
  app_kind    TEXT,
  text_enc    BLOB NOT NULL,      -- AES-256-GCM(iv|tag|ciphertext)
  words       INTEGER NOT NULL
);
CREATE INDEX idx_samples_kind_ts ON samples(app_kind, ts);

-- learned vocabulary
CREATE TABLE vocab (
  term       TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,       -- word | name | phrase
  count      INTEGER NOT NULL DEFAULT 1,
  last_seen  INTEGER NOT NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,   -- user added manually
  blocked    INTEGER NOT NULL DEFAULT 0    -- user removed / never suggest
);

-- user-defined text expansions (later)
CREATE TABLE snippets (
  trigger  TEXT PRIMARY KEY,
  body     TEXT NOT NULL
);
```

Default settings (`settings` rows):
`engine=apple`, `enabled=true`, `length=medium`, `tabAcceptsWholeLine=false`, `debounceMs=60`, `typoFix=true`, `alternatives=true`, `emoji=true`, `learn=false`, `retentionDays=90`, `codeEditors=off`, `terminalAgents=true`, `battery={onRequestOnly:false, shorter:true}`, `launchAtLogin=true`, `gemmaIdleShutdownMin=15`.

Seed `app_rules` with `mode='off'` for 1Password, Bitwarden, Keychain Access, Dashlane, Proton Pass, plus our own app. Code editors (`com.microsoft.VSCode`, `com.todesktop.230313mzl4w4u92` Cursor, `dev.zed.Zed`, JetBrains IDs) are seeded with `mode='off'`, and terminals with `agent_only`.

---

## 11. App rules and special cases

| Category | Default | Detection |
|---|---|---|
| Native Cocoa apps (Mail, Notes, Messages, Pages) | on | AX works out of the box |
| Safari | on | native AX |
| Chromium browsers (Chrome, Arc, Brave, Edge, Dia) | on | helper sets `AXEnhancedUserInterface` |
| Electron apps (Slack, Notion, Obsidian, Discord) | on | helper sets `AXManualAccessibility` |
| Google Docs | needs setup | Tools → Accessibility → turn on screen-reader support (onboarding tip) |
| Terminals (Terminal, iTerm2, Ghostty, Warp, WezTerm, kitty) | agent_only | last ~40 lines contain agent UI markers (`Claude Code`, `╭─`, `│ >`, `codex`, `opencode`, `copilot`) → use the current prompt line |
| Code editors | off | toggles: "AI chat panel only" / "everywhere" |
| Password managers | always off | bundle list |
| Secure fields | never | AXSecureTextField (macOS hides them anyway) |

---

## 12. Emoji (F12)
- Trigger regex on `before`: `(^|\s):([a-z0-9_+\-]{2,30})$`
- Search `emojibase-data` shortcodes + names (prefix match first, then contains), top 5, with recent emoji ranked higher (from the `events` table).
- Picker in the overlay. Arming: `digits=5, tab, arrows, enter, esc`.
- On select: backspace `query.length + 1`, then type the emoji.

---

## 13. Onboarding flow
1. Welcome → explain what it does + privacy.
2. **Accessibility permission:** button → helper `prompt` → poll until trusted. Explain that the app may need a restart.
3. **Engine check:** Apple model available? Show ✅ or the exact fix ("Turn on Apple Intelligence in System Settings"). Gemma is offered as optional, with the size and a **Download** button (manual, never automatic).
4. Try-it field inside the onboarding window (uses the same pipeline on our own window for testing).
5. Tips: Google Docs accessibility mode, turn off macOS autocorrect if it conflicts, shortcuts cheat sheet.

---

## 14. Settings window (tabs)
- **General:** enable/pause, launch at login, suggestion length, Tab behavior, debounce, typo fix, alternatives, emoji.
- **Engine & Models:** engine picker, model manager table (Download / Pause / Cancel / Remove), MLX runtime install/remove, server status + logs, latency test button.
- **Apps:** list of seen apps with mode dropdowns, plus code-editor and terminal-agent toggles.
- **Personalization:** learn toggle, retention, "About me", vocab list (pin/block/add), export, wipe.
- **Battery:** on-request only (⌥Tab), shorter suggestions.
- **Shortcuts:** cheat sheet (Tab, Shift+Tab, 1–5, Esc, ⌥Tab, `:`).
- **Stats:** today / 7 days / all-time words saved, acceptance rate, average latency per engine.
- **About / Diagnostics:** permission status, helper status, macOS version, "copy diagnostics".

Menu-bar menu: status line (engine + ready), pause for 1 h / until tomorrow, disable for current app, words saved today, Settings…, Quit.

---

## 15. Project structure

```
type-assist/
├── PLAN.md
├── package.json
├── electron-builder.yml
├── tsconfig.json
├── scripts/
│   ├── build-helper.sh
│   ├── build.mjs                 # esbuild main/preload/overlay
│   └── dev.mjs                   # watch + restart electron
├── native/helper/
│   ├── main.swift                # entry, stdin loop
│   ├── Protocol.swift
│   ├── Accessibility.swift       # context reading, caret, font
│   ├── EventTap.swift
│   ├── Typer.swift               # synthetic typing
│   ├── Spelling.swift
│   └── AppleModel.swift          # FoundationModels engine
├── src/
│   ├── main/
│   │   ├── index.ts              # app bootstrap, tray, windows
│   │   ├── helper/HelperBridge.ts
│   │   ├── suggest/SuggestionEngine.ts
│   │   ├── suggest/gates.ts
│   │   ├── suggest/postprocess.ts
│   │   ├── suggest/accept.ts
│   │   ├── engines/types.ts
│   │   ├── engines/AppleEngine.ts
│   │   ├── engines/MlxEngine.ts
│   │   ├── engines/prompts.ts
│   │   ├── models/ModelManager.ts     # download / resume / verify / remove
│   │   ├── models/Runtime.ts          # uv venv + mlx-lm install, server process
│   │   ├── personal/Recorder.ts
│   │   ├── personal/Sanitizer.ts
│   │   ├── personal/Vocab.ts
│   │   ├── personal/crypto.ts
│   │   ├── emoji/EmojiSearch.ts
│   │   ├── rules/AppRules.ts
│   │   ├── db/index.ts                # better-sqlite3 open + migrations
│   │   ├── db/migrations/*.sql
│   │   ├── db/repos/*.ts              # settings, models, events, samples, vocab
│   │   ├── power/Battery.ts
│   │   └── ipc.ts
│   ├── preload/ (overlay.ts, settings.ts)
│   ├── overlay/ (index.html, overlay.ts, overlay.css)
│   └── settings/ (React app: Onboarding, General, Models, Apps, Personalization, Stats…)
├── assets/ (trayTemplate.png, icon.icns)
└── build/entitlements.mac.plist
```

Runtime data:
```
~/Library/Application Support/TypeAssist/
├── typeassist.db
├── models/mlx-community--gemma-4-e2b-it-4bit@<sha>/
├── models/.partial/
├── runtime/venv/
└── logs/ (main.log, helper.log, mlx-server.log — rotated, never contain typed text)
```

---

## 16. Milestones

### M0 — Spike (1–2 days): prove the risky parts
- [ ] Helper prints the context JSON for the focused field in Notes, Safari, Chrome, Slack, Terminal.
- [ ] Caret rect is accurate (draw a red dot overlay at the caret).
- [ ] Event tap swallows Tab only when armed, and inserts text via synthetic events.
- [ ] `FoundationModels` call works from the CLI helper on this Mac (check macOS version + Apple Intelligence).
- **Exit:** ghost text "hello world" appears at the caret in 3 apps, and Tab types it.

### M1 — Core autocomplete with Apple engine (≈1 week)
- [ ] Project scaffold, build scripts, tray app, overlay window.
- [ ] SQLite + migrations + settings repo.
- [ ] SuggestionEngine state machine, gates, debounce, abort, type-through, Tab/Shift+Tab/Esc.
- [ ] AppleEngine + prompt + post-processing.
- [ ] Onboarding: permission + Apple Intelligence check.
- **Exit:** daily-usable in Mail/Notes/Slack/Chrome with the Apple model.

### M2 — Gemma engine + model manager (≈1 week)
- [ ] Models page; resumable HF downloader with disk-space check, verify, atomic install, **Remove**.
- [ ] MLX runtime installer (uv) + remove.
- [ ] MlxEngine: server lifecycle, port, health, idle shutdown, prefill prompt.
- [ ] Engine switch, latency test, length setting.
- [ ] App rules + Apps tab, browser/Electron enhancement verified.
- **Exit:** Gemma suggestions in ≤150 ms; Remove frees ~3.5 GB; nothing downloads unless clicked.

### M3 — Typos, alternatives, emoji (≈4–5 days)
- [ ] Typo pill + Tab fix (partial + finished word).
- [ ] Word alternatives 1–5 (spellchecker completions ranked by vocab + model first word).
- [ ] Emoji picker.

### M4 — Personalization, terminals, code editors, battery, stats (≈1 week)
- [ ] Recorder + sanitizer + encryption; vocab builder; prompt injection; ignore-words to helper.
- [ ] Terminal agent detection; code-editor modes.
- [ ] Battery mode + ⌥Tab on-request trigger.
- [ ] Stats tab, export/wipe, retention job.

### M5 — Polish and later features
- [ ] Packaging (electron-builder, signing, notarization when distributing), auto-update.
- [ ] Screen-context with Gemma vision via `mlx-vlm` (F21).
- [ ] iCloud Drive encrypted sync (F20).
- [ ] Lighter model option for battery; snippets/text expansion.

---

## 17. Testing
- **Unit (Vitest):** gates, post-processing, accept-word splitting, type-through matching, sanitizer (secret patterns), emoji search, prompt builders, migrations, model manager (mock HTTP with Range + resume).
- **Helper self-test:** `typeassist-helper --selftest` opens a test NSTextView window and checks the context read, caret rect and insertion.
- **Manual compatibility matrix** (keep in `docs/compat.md`): Notes, Mail, Messages, TextEdit, Pages, Safari, Chrome, Arc, Slack, Notion, Obsidian, Discord, WhatsApp, Telegram, Google Docs, Terminal + Claude Code, iTerm2 + tmux, VS Code chat, Cursor chat. Columns: context ✓, caret ✓, font ✓, insert ✓, notes.
- **Latency log:** p50/p95 per engine shown in Diagnostics.
- **Safety checks:** never active in secure fields or password managers; logs contain no typed text.

---

## 18. Risks and open questions

| Risk | Impact | Mitigation |
|---|---|---|
| Your macOS version is older than 26 → no Apple engine | Default engine missing | Check in M0. If below 26, Gemma becomes the default (still manual download) |
| Apple Intelligence not enabled / region-language limits | Default engine unavailable | Onboarding explains the fix; offer Gemma |
| Apple model quality/latency for autocomplete | Weaker suggestions | Short outputs, streaming, prewarm; Gemma for best quality |
| Caret rect wrong in some apps | Ghost text misplaced | Fallback chain; per-app "hide inline, show near caret pill" mode |
| Synthetic typing dropped or reordered in some Electron apps | Garbled insert | Small delays between chunks; per-app paste fallback (pasteboard + ⌘V, restoring the clipboard) |
| `AXEnhancedUserInterface` breaks window managers (Rectangle etc.) | Window snapping glitches | Only for listed Chromium browsers; per-app toggle |
| RAM: Gemma server uses ~2–2.5 GB | Pressure on a MacBook Air | Idle shutdown; Apple engine as default |
| Disk: 21 GB free now | Download can fail | Pre-download disk check (model + 2 GB) |
| Conflicts with macOS autocorrect | Double corrections | Onboarding tip to turn off macOS autocorrect |
| Helper permission ties to parent app (dev = Terminal/Electron, prod = TypeAssist.app) | Re-granting permissions | Document it; stable bundle ID + signing |

**Open questions for you**
1. Which macOS version is your Mac on (Apple menu → About This Mac)? This decides whether the Apple default works.
2. Is Apple Intelligence turned on?
3. Should Tab accept **next word** (Cotypist-like) or **whole suggestion** by default?
4. React for the Settings UI OK, or plain HTML/TS?

---

## 19. Disk and memory budget

| Item | Disk | RAM while active |
|---|---|---|
| TypeAssist app (Electron) | ~250 MB | ~150–250 MB |
| node_modules (dev only) | ~400 MB | — |
| Swift helper | <2 MB | ~20 MB |
| Apple on-device model | 0 (part of macOS) | managed by macOS |
| MLX runtime (venv + mlx-lm) | ~1 GB | — |
| Gemma 4 E2B 4-bit (full multimodal) | ~3.5 GB | ~2–2.5 GB while the server runs |
| SQLite DB | <50 MB/year | — |
| **Total with Gemma** | **~5.2 GB** | |

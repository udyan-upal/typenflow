# typenflow — Project Status & TODO

Project: **typenflow** — System-wide local AI autocomplete for macOS  
Author: [udyan-upal](https://github.com/udyan-upal)  
Last updated: 2026-11-28

---

## Completed

### Setup & Tooling
- [x] Electron + TypeScript + `esbuild` build pipeline (`scripts/build.mjs`, `scripts/dev.mjs`)
- [x] `pnpm` workspace configuration (`pnpm-workspace.yaml`)
- [x] React + Vite + Tailwind CSS v4 setup for Settings & Onboarding UI
- [x] Vitest unit test suite (`tests/suggest.test.ts`, `tests/m3.test.ts`, `tests/m4.test.ts` — 27 tests passing)
- [x] SQLite storage using built-in `node:sqlite` (`DatabaseSync`, WAL mode, schema migrations at `~/Library/Application Support/typenflow/typenflow.db`)

### M0 — Native Swift Helper (`native/helper/`)
- [x] `typenflow-helper` CLI binary compiled with `swiftc` (`scripts/build-helper.sh`)
- [x] Newline-delimited JSONL stdio protocol (`Protocol.swift`, `HelperBridge.ts`)
- [x] macOS Accessibility context reader: focused element, text before/after caret, caret rect fallback chain with `caretExact` reliability detection, font/color, and focused window title (`Accessibility.swift`)
- [x] Automatic `AXManualAccessibility` (Electron apps) and `AXEnhancedUserInterface` (Chromium browsers), skipping `AXSecureTextField`
- [x] `CGEventTap` key capture armed only while an overlay is visible, plus immediate dismissal on `scrollWheel` and `leftMouseDown` (`EventTap.swift`)
- [x] Synthetic UTF-16 chunked keyboard typing with backspaces and self-event tagging (`Typer.swift`)
- [x] `NSSpellChecker` partial-word completions and typo detection (`Spelling.swift`)
- [x] Apple `FoundationModels` (`SystemLanguageModel` / `LanguageModelSession`) streaming with prewarmed clean standby sessions (`AppleModel.swift`)
- [x] One-shot-per-context active-window screen capture via `ScreenCaptureKit` + in-memory Apple `Vision` OCR (`ScreenContext.swift`, RAM-only, never saved to disk, 30 s window cache, password-manager exclusion)

### M1 — Core Autocomplete & Apple Intelligence
- [x] `SuggestionEngine` state machine (`IDLE → DEBOUNCING → REQUESTING → SHOWING`), 100-entry LRU cache, and abort-on-new-context
- [x] Type-through shrinking (matching typed characters trim the ghost suggestion without re-calling the model)
- [x] Accept shortcuts: **Tab** (next word by default, configurable to whole suggestion), **`` ` `` (backtick)** or **Shift+Tab** (whole suggestion), **Esc** (dismiss)
- [x] Post-processing: quote/echo stripping, block-cursor glyph stripping, 1–3 word duplicate guard, smart leading-space preservation & word-boundary spacing, length budgets (`short` / `medium` / `sentence`), and automatic capitalization after sentence-ending punctuation (`. ! ?`)
- [x] Context-aware Apple Intelligence prompting with app name, app kind, window title, sanitized screen context, and few-shot non-repetition rules
- [x] Real installed macOS apps scanner (`InstalledApps.ts`) with dynamic defaults (password managers locked `off`, code editors `off`, terminals `agent_only`)
- [x] Local usage metrics (`events` and `daily_stats` tables)

### M3 — Typos, Word Alternatives & Emoji
- [x] Inline typo correction pill (`teh → the ⇥`) taking priority over completion, applied via **Tab** (off by default on fresh installs)
- [x] Mid-word numbered word alternatives (`1–5`) replacing the partial word on digit keypress (off by default on fresh installs)
- [x] Emoji picker (`:shortcode`) with built-in shortcode dictionary, recency boost, and `1–5` / **Tab** / **↑ ↓** / **Enter** selection (off by default on fresh installs)
- [x] Settings toggles for typo correction, word alternatives, and emoji picker

### M4 — Personalization, Screen Context, Terminals/Code Editors, Battery & Stats
- [x] Opt-in writing recorder (`WritingRecorder`, captures newly written diffs after 3 s idle or focus change, off by default)
- [x] Opt-in screen-context awareness (`screenContext: false` by default, Screen Recording consent in Onboarding Step 3 + toggle in **Personalization**, sanitized before prompt injection, extracts domain vocabulary when learning is enabled)
- [x] Secret sanitizer (`Sanitizer.ts` strips API keys, GitHub/AWS/Slack tokens, JWTs, long hex/base64, Luhn credit card numbers, and password-manager text)
- [x] Per-row AES-256-GCM encryption (`SampleCrypto`) using Electron 45 async `safeStorage` (`isAsyncEncryptionAvailable` / `encryptStringAsync` / `decryptStringAsync`)
- [x] Vocabulary builder (`Vocab.ts`, `VocabRepo`) extracting names and domain terms → injected into Apple Intelligence prompts & synced as `ignoreWords` to helper
- [x] **Personalization** tab in Settings (learn toggle, screen-context toggle, retention `30 / 90 / 365 days / forever`, manual add, pin/block/remove, **Export JSON**, and **Wipe All**)
- [x] Global code-editor mode (`off` / `chat_only` / `everywhere`) and terminal-agent toggle in **Settings → Apps**
- [x] Terminal AI-agent active prompt-line extraction (`TerminalAgent.ts`) for Claude Code, Codex, OpenCode, Copilot CLI, and `tmux`/`zellij`
- [x] **Battery** mode via Electron `powerMonitor` (`BatteryMonitor`): on-request-only trigger (`⌥Tab`), shorter suggestions on battery, and **Battery** settings tab
- [x] Expanded **Stats** & **Diagnostics**: Today / Last 7 Days (with daily bar chart) / All-Time, acceptance rate, and p50/p95 latency metrics

### UI/UX & Brand Polish
- [x] **Porcelain & Burnished Bronze** design system with **Light / Dark / System** theme switcher (synced to Electron `nativeTheme`)
- [x] Custom **Keystroke Trail + Mic** logo (`assets/logo.svg`) and monochrome macOS menu-bar template icons (`assets/trayTemplate.png`, `assets/trayTemplate@2x.png`)
- [x] Tactile pill toggle switches, segmented controls, custom slider, single-row 5-column ghost color swatches (**Auto**, **Mist**, **Sky**, **Lavender**, **Bronze**), and sidebar navigation
- [x] Overlap protection: right-edge field-aware sizing, automatic below-field floating pill fallback when caret bounds are unreliable (e.g. Chrome Omnibox), vertical baseline alignment, and immediate hide on scroll

---

### M5 — Packaging, Distribution, Snippets & QA
- [x] macOS packaging config with `electron-builder` (`arm64` DMG/ZIP, hardened runtime, `build/entitlements.mac.plist`, `electron-builder.yml`, `dist:dir` / `dist:mac` scripts)
- [x] Generated macOS `.icns` app icon (`assets/icon.icns` + `assets/icon.png`) via `scripts/build-icon.sh`
- [x] Snippets / text expansion (`SnippetsRepo`, boundary trigger matching + Tab/Enter expansion in `SuggestionEngine`, IPC, and **Snippets** tab in Settings)
- [x] App compatibility matrix (`docs/compat.md`) and `NSTextView` self-test in `typenflow-helper --selftest`

---

## Remaining

### Future Roadmap
- [ ] Run `pnpm install && pnpm run dist:mac` to install `electron-builder` and produce the signed/notarized `.dmg` (requires Developer ID credentials for signing/notarization)
- [ ] Encrypted iCloud Drive sync across Macs (F20 — deferred by user)
- [ ] Speech-to-text / voice input integration (future roadmap)

### Deferred — M2 (Gemma 4 E2B / MLX Sidecar)
- [ ] Model Manager UI (**Settings → Models**) with disk-space check, resumable Hugging Face download, SHA-256 verification, and Remove
- [ ] `uv`-based Python 3.12 + `mlx-lm` runtime installer and remover
- [ ] `MlxEngine` (`mlx_lm.server` lifecycle, health check, idle shutdown, prefill completions)
- [ ] Engine switcher (Apple Intelligence ⇄ Gemma 4 E2B) and latency benchmark
- [ ] Raw multimodal image screen-context via `mlx-vlm` (F21) — bypasses Vision OCR when a multimodal model is enabled

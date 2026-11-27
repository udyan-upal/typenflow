# typenflow — Project Status & TODO

Project: **typenflow** — System-wide local AI autocomplete for macOS  
Author: [udyan-upal](https://github.com/udyan-upal)  
Last updated: 2026-11-27

---

## Completed

### Setup & Tooling
- [x] Electron + TypeScript + `esbuild` build pipeline (`scripts/build.mjs`, `scripts/dev.mjs`)
- [x] `pnpm` workspace configuration (`pnpm-workspace.yaml`)
- [x] React + Vite + Tailwind CSS v4 setup for Settings & Onboarding UI
- [x] Vitest unit test suite (`tests/suggest.test.ts`, `tests/m3.test.ts` — 18 passing tests)
- [x] SQLite storage using built-in `node:sqlite` (`DatabaseSync`, WAL mode, schema migrations at `~/Library/Application Support/typenflow/typenflow.db`)

### M0 — Native Swift Helper (`native/helper/`)
- [x] `typenflow-helper` CLI binary compiled with `swiftc` (`scripts/build-helper.sh`)
- [x] Newline-delimited JSONL stdio protocol (`Protocol.swift`, `HelperBridge.ts`)
- [x] macOS Accessibility context reader: focused element, text before/after caret, caret rect fallback chain, font/color, and focused window title (`Accessibility.swift`)
- [x] Automatic `AXManualAccessibility` (Electron apps) and `AXEnhancedUserInterface` (Chromium browsers), skipping `AXSecureTextField`
- [x] `CGEventTap` key capture armed only while an overlay is visible (`EventTap.swift`)
- [x] Synthetic UTF-16 chunked keyboard typing with backspaces and self-event tagging (`Typer.swift`)
- [x] `NSSpellChecker` partial-word completions and typo detection (`Spelling.swift`)
- [x] Apple `FoundationModels` (`SystemLanguageModel` / `LanguageModelSession`) streaming with prewarmed clean standby sessions (`AppleModel.swift`)

### M1 — Core Autocomplete & Apple Intelligence
- [x] `SuggestionEngine` state machine (`IDLE → DEBOUNCING → REQUESTING → SHOWING`), 100-entry LRU cache, and abort-on-new-context
- [x] Type-through shrinking (matching typed characters trim the ghost suggestion without re-calling the model)
- [x] Accept shortcuts: **Tab** (next word by default, configurable to whole suggestion), **`` ` `` (backtick)** or **Shift+Tab** (whole suggestion), **Esc** (dismiss)
- [x] Post-processing: quote/echo stripping, 1–3 word duplicate guard, leading-space normalization, length budgets (`short` / `medium` / `sentence`), and automatic capitalization after sentence-ending punctuation (`. ! ?`)
- [x] Context-aware Apple Intelligence prompting with app name, app kind, window title, and few-shot non-repetition rules
- [x] Per-app rules repository seeded with password managers (`off`), code editors (`off`), and terminals (`agent_only`)
- [x] Local usage metrics (`events` and `daily_stats` tables)

### M3 — Typos, Word Alternatives & Emoji
- [x] Inline typo correction pill (`teh → the ⇥`) taking priority over completion, applied via **Tab**
- [x] Mid-word numbered word alternatives (`1–5`) replacing the partial word on digit keypress
- [x] Emoji picker (`:shortcode`) with built-in shortcode dictionary, recency boost, and `1–5` / **Tab** / **↑ ↓** / **Enter** selection
- [x] Settings toggles for typo correction, word alternatives, and emoji picker

### UI/UX & Brand Polish
- [x] **Porcelain & Burnished Bronze** design system with **Light / Dark / System** theme switcher (synced to Electron `nativeTheme`)
- [x] Custom **Keystroke Trail + Mic** logo (`assets/logo.svg`) and monochrome macOS menu-bar template icons (`assets/trayTemplate.png`, `assets/trayTemplate@2x.png`)
- [x] Tactile pill toggle switches, segmented controls, and sidebar navigation (including **Onboarding** in the sidebar)
- [x] Ghost text color presets: **Auto**, **Soft Mist**, **Sky Whisper**, **Lavender Haze**, and **Burnished Bronze**
- [x] Right-edge overlay overlap fix (field-aware sizing + automatic below-caret floating pill fallback)
- [x] Vertical baseline alignment fix for inline ghost text

---

## Remaining

### M4 — Personalization, Terminals/Code Editors, Battery & Stats
- [ ] Opt-in writing recorder (captures newly written diffs after 3 s idle or focus change, off by default)
- [ ] Secret sanitizer (strips API keys like `sk-…`, `ghp_…`, `AKIA…`, JWTs, long hex/base64, Luhn card numbers, and password-manager text)
- [ ] Per-row AES-256-GCM encryption for stored writing samples using a key protected by Electron `safeStorage` (macOS Keychain)
- [ ] Vocabulary builder (`vocab` table: custom terms, names, recurring phrases → inject top ~40 into prompts + send as `ignoreWords` to helper)
- [ ] **Personalization** tab in Settings (learn toggle, retention `30 / 90 / 365 / forever`, vocab pin/block/add)
- [ ] **Export** and **Wipe all** learned data + automatic retention cleanup job (F19)
- [ ] Global code-editor mode (`off` / `chat_only` / `everywhere`) and terminal-agent toggle in **Settings → Apps** (F14)
- [ ] Terminal AI-agent active prompt-line extraction for Claude Code, Codex, OpenCode, Copilot CLI, and `tmux`/`zellij` (F15)
- [ ] **Battery** mode via Electron `powerMonitor`: on-request-only trigger (`⌥Tab`), shorter suggestions, and **Battery** settings tab (F16)
- [ ] Expanded **Stats** & **Diagnostics**: 7-day breakdown, acceptance rate, and p50/p95 latency metrics (F17)

### M5 — Packaging, Distribution & Future Features
- [ ] macOS packaging with `electron-builder` (`arm64`, hardened runtime, `build/entitlements.mac.plist`, signing, notarization, auto-update)
- [ ] Generate macOS `.icns` app icon from `assets/logo.svg`
- [ ] **Launch at Login**: register typenflow as a macOS login item via Electron `app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true })` (backed by `SMAppService` on macOS 13+), so it starts silently in the menu bar at login. Expose a **Launch at Login** toggle in **Settings → General** (on by default after onboarding) and keep it in sync with **System Settings → General → Login Items**
- [ ] Snippets / text expansion UI and trigger engine (backed by existing `snippets` table)
- [ ] Encrypted iCloud Drive sync across Macs (F20)
- [ ] Speech-to-text / voice input integration (future roadmap)
- [ ] Silent active-window screenshot context: capture the active window silently (via macOS Screen Recording permission, excluding password managers & private windows) to feed visual/OCR context into suggestions for much higher context awareness
- [ ] Manual app compatibility matrix (`docs/compat.md`) and `NSTextView` self-test in `typenflow-helper --selftest`

### Deferred — M2 (Gemma 4 E2B / MLX Sidecar)
- [ ] Model Manager UI (**Settings → Models**) with disk-space check, resumable Hugging Face download, SHA-256 verification, and Remove
- [ ] `uv`-based Python 3.12 + `mlx-lm` runtime installer and remover
- [ ] `MlxEngine` (`mlx_lm.server` lifecycle, health check, idle shutdown, prefill completions)
- [ ] Engine switcher (Apple Intelligence ⇄ Gemma 4 E2B) and latency benchmark
- [ ] Optional screen-context vision via `mlx-vlm` (F21)

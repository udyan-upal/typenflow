# typenflow

[![CI](https://github.com/udyan-upal/typenflow/actions/workflows/ci.yml/badge.svg)](https://github.com/udyan-upal/typenflow/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
![Platform: macOS 26+](https://img.shields.io/badge/platform-macOS%2026%2B-lightgrey)

100% local, system-wide AI autocomplete for macOS—powered by **Apple Intelligence** (`FoundationModels`), a lightweight native **Swift** helper, **Electron + TypeScript**, and **SQLite**. No text leaves your Mac.

Contributions are welcome — start with [CONTRIBUTING.md](./CONTRIBUTING.md).

Website: **[udyan-upal.github.io/typenflow](https://udyan-upal.github.io/typenflow/)**

## Features

* **Inline ghost-text suggestions** across macOS apps (Notes, Mail, Safari, Chrome, Arc, Slack, Notion, Obsidian, and more), matching the active field's font, falling back to a below-field floating pill when caret bounds are unavailable or near right edges, and hiding immediately on scroll.
* **Fast keyboard control:** accept word-by-word with `Tab`, accept the full suggestion with `` ` `` (backtick) or `Shift+Tab`, type right through matching suggestions, trigger manually on battery with `⌥Tab`, or dismiss with `Esc`.
* **Snippets & text expansion:** define short triggers (e.g. `;sig`, `/cal`) in **Settings → Snippets** and expand them anywhere with `Tab` or `Enter`.
* **Opt-in Personalization & Screen Context:** learns custom vocabulary locally with AES-256-GCM encryption (macOS Keychain via `safeStorage`) and secret stripping, plus optional one-shot-per-context active-window Screen Context in RAM (never saved to disk).
* **Writing Aids (opt-in):** inline typo correction (`teh → the ⇥`), mid-word numbered alternatives (`1–5`), and built-in emoji picker (`:shortcode`)—all off by default on fresh installs.
* **Per-app rules, Terminals & Battery mode:** real installed macOS apps list; password managers and `AXSecureTextField` inputs are always locked off; code editors default to off; terminals auto-activate only for AI agents (Claude Code, Codex, OpenCode, Copilot CLI); Battery mode supports on-request-only (`⌥Tab`) and shorter suggestions.
* **Porcelain & Burnished Bronze UI:** menu-bar app with **Light / Dark / System** mode and customizable ghost-text tints (**Auto**, **Mist**, **Sky**, **Lavender**, **Bronze**).

## Requirements

* **Mac:** Apple Silicon (`arm64`)
* **macOS:** macOS 26+ with **Apple Intelligence** enabled in System Settings
* **Toolchain:** Xcode Command Line Tools (`xcode-select --install`, providing `swiftc`, `sips`, and macOS 26 SDK), **Node.js 22+**, and **pnpm 12+**

## Build from Source

### 1. Clone & install dependencies

```bash
git clone https://github.com/udyan-upal/typenflow.git
cd typenflow
pnpm install
```

### 2. Build all components & run locally

```bash
# Build native Swift helper, Electron main/preload/overlay bundles, and React Settings UI
pnpm run build

# Launch typenflow (appears in your macOS menu bar)
pnpm start
```

You can also run individual build steps:

```bash
# Compile only the native Swift helper -> build/typenflow-helper
pnpm run build:helper

# Regenerate assets/icon.png and assets/icon.icns from the vector icon geometry
pnpm run build:icon

# Bundle Electron main, preload, and overlay scripts -> dist/
pnpm run build:electron

# Build the React + Vite Settings UI -> dist/settings/
pnpm run build:settings
```

### 3. Package as a macOS `.app` / `.dmg`

To install dependencies (including `electron-builder`) and build the `arm64` macOS `.dmg` and `.zip` installer in `release/`:

```bash
pnpm install && pnpm run dist:mac
```

To build only an unpacked `.app` bundle (faster for local testing, skips DMG creation):

```bash
pnpm run dist:dir
```

> **Note:** Packaging uses `electron-builder.yml` and `assets/entitlements.mac.plist` (`arm64`, bundling `build/typenflow-helper` and `assets/icon.icns`). Set `CSC_NAME` to the certificate to sign with, e.g. `export CSC_NAME="Apple Development: Your Name (TEAMID)"` (list yours with `security find-identity -v -p codesigning`). A stable certificate keeps macOS Accessibility grants across rebuilds. Without `CSC_NAME` the app is signed ad-hoc: it runs, but every rebuild needs Accessibility re-granted. Notarized distribution additionally needs a Developer ID certificate and `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`.

### Development & Testing

```bash
# Watch Electron bundles + run Vite dev server for Settings UI
pnpm run dev

# Test the Swift helper (Accessibility, NSTextView, SpellChecker, Apple Intelligence)
pnpm run test:helper
./build/typenflow-helper --selftest --test-fm

# Preview the landing page with no-store headers
pnpm run site

# Lint & format check (Biome)
pnpm run check

# Run Vitest unit tests
pnpm test

# Typecheck without emitting (the build does not typecheck)
pnpm run typecheck
```

## First-Run Setup

1. Launch the app (`pnpm start` or open the packaged `typenflow.app`) and open **Onboarding** from the menu-bar icon.
2. **Accessibility permission:** Click **Grant Permission** and enable your terminal (during dev) or `typenflow` in **System Settings → Privacy & Security → Accessibility**.
3. **Apple Intelligence:** Confirm the status shows **Ready** (if not, enable Apple Intelligence in System Settings).
4. **Screen context (optional):** Grant **Screen Recording** permission in Onboarding Step 3 and toggle **Screen context awareness** in **Settings → Personalization** for RAM-only active-window context.
5. **Google Docs tip:** Enable **Tools → Accessibility → Turn on screen reader support** inside Google Docs so macOS Accessibility can read the editor.

## Keyboard Shortcuts

Keys are only intercepted while a suggestion, snippet, typo pill, or picker is visible—normal typing is never blocked.

| Key | Action |
| --- | --- |
| `Tab` | Accept next word *(configurable to whole suggestion in Settings)*, expand snippet, or apply typo fix |
| `` ` `` (Backtick) or `Shift + Tab` | Accept the full suggestion |
| `⌥ Tab` | Request a suggestion manually (Battery on-request-only mode) |
| `1 – 5` | Pick a numbered word alternative or emoji |
| `:shortcode` | Open the emoji picker (e.g. `:rocket`, `:fire`) |
| `↑` / `↓` / `Enter` | Navigate and insert from the emoji picker (or expand snippet with `Enter`) |
| `Esc` | Dismiss the current suggestion, snippet, typo pill, or picker |

## Architecture

```mermaid
flowchart TB
    subgraph MacApps["Active macOS App (Notes, Safari, Chrome, Slack, …)"]
        Field["Focused Text Field & Caret"]
    end

    subgraph Helper["Native Swift Helper (typenflow-helper)"]
        AX["Accessibility (AXUIElement)<br/>text, caret rect, font, window title"]
        Tap["CGEventTap<br/>Tab / ` / Shift+Tab / ⌥Tab / 1–5 / Esc / Scroll"]
        Typer["Synthetic Typer<br/>UTF-16 CGEvent insertion"]
        Spell["NSSpellChecker<br/>typos & word completions"]
        Screen["ScreenCaptureKit + Vision<br/>one-shot RAM-only context"]
        FM["Apple FoundationModels<br/>prewarmed standby sessions"]
    end

    subgraph Electron["Electron Main Process (TypeScript)"]
        Bridge["HelperBridge<br/>JSONL over stdio"]
        Engine["SuggestionEngine<br/>gates, debounce, LRU cache,<br/>snippets, type-through, post-process"]
        AppleEng["AppleEngine<br/>prompt builder & streaming"]
        Rules["AppRules, TerminalAgent & Battery"]
        Personal["Sanitizer, Vocab & AES-GCM Crypto"]
        DB[("SQLite (node:sqlite)<br/>typenflow.db")]
    end

    subgraph Renderers["Electron Renderers"]
        Overlay["Transparent Overlay Window<br/>ghost text, snippet/typo pill, 1–5 alts, emoji"]
        Settings["Settings & Onboarding UI<br/>React + Vite + Tailwind + Tray"]
    end

    Field <-->|"AX read / synthetic keys"| AX
    Field <-->|"key & scroll intercept"| Tap
    Typer -->|"insert text"| Field
    AX --> Spell
    AX --> Screen

    AX & Tap & Spell & Screen & FM <-->|"newline-delimited JSON"| Bridge
    Bridge <--> Engine
    Engine <--> AppleEng
    AppleEng -.->|"fm.generate / fm.delta"| Bridge
    Engine --> Rules
    Engine --> Personal
    Engine --> DB
    Engine -->|"IPC render"| Overlay
    Settings <-->|"IPC settings, rules, snippets, stats"| DB
    Settings <-->|"IPC status & prompts"| Bridge
```

## Project Structure

```text
type-n-flow/
├── native/helper/        # Swift helper (AX context, CGEventTap, ScreenContext, Typer, Spelling, FoundationModels)
├── src/
│   ├── main/             # Electron main process, SuggestionEngine, AppleEngine, AppRules, Personalization, Battery, SQLite DB
│   ├── preload/          # Isolated IPC bridges for overlay and settings windows
│   ├── overlay/          # Transparent click-through ghost-text, snippet/typo pill, alternatives, and emoji overlay
│   └── settings/         # React + Vite + Tailwind CSS Onboarding & Settings UI
├── assets/               # Logo SVG, generated icon.png / icon.icns, and monochrome macOS menu-bar template PNGs
├── build/                # Compiled typenflow-helper binary and entitlements.mac.plist
├── docs/                 # macOS app compatibility matrix (docs/compat.md)
├── scripts/              # build-helper.sh, build-icon.sh, esbuild bundler (build.mjs), dev runner (dev.mjs)
├── tests/                # Vitest unit tests (suggestion, typo, alternatives, emoji, crypto)
├── site/                 # Landing page served by GitHub Pages
├── .github/              # CI workflow, issue forms, and pull request template
├── electron-builder.yml  # macOS arm64 DMG/ZIP packaging configuration
├── CONTRIBUTING.md       # Setup, tests, and pull request guidelines
├── AGENTS.md             # Deeper notes for coding agents and contributors
├── SECURITY.md           # How to report vulnerabilities and our privacy guarantees
├── CODE_OF_CONDUCT.md    # Contributor Covenant 2.1
├── LICENSE               # MIT
└── TODO.md               # Completed milestones and upcoming roadmap
```

## Privacy & Local Storage

* **100% local:** Completions and optional Screen Context OCR run strictly on-device via Apple's `FoundationModels` and `Vision` frameworks. Screenshots are never written to disk and nothing is sent to external servers.
* **Local database:** Settings, per-app rules, snippets, aggregate usage stats, and optional AES-256-GCM encrypted writing samples are stored in `~/Library/Application Support/typenflow/typenflow.db`.

## Roadmap & Compatibility

* See [TODO.md](./TODO.md) for completed milestones (M0, M1, M3, M4, M5) and future roadmap (voice input, deferred M2 Gemma/MLX support).
* See [docs/compat.md](./docs/compat.md) for the macOS app compatibility matrix and QA checklist.

## Contributing

Contributions are welcome: bug reports, app-compatibility notes, code, and docs.

1. Read [CONTRIBUTING.md](./CONTRIBUTING.md) for setup, build commands, tests, and the ground rules (on-device only, never relax the password-field guards).
2. Browse [open issues](https://github.com/udyan-upal/typenflow/issues); `good first issue` is the easy entry point.
3. Run `pnpm run check`, `pnpm run typecheck`, and `pnpm test` before opening a pull request. CI verifies those along with the Electron/Settings bundles, the Swift helper build/self-test, and unpacked macOS packaging (`electron-builder --dir`).
4. Everyone taking part agrees to the [Code of Conduct](./CODE_OF_CONDUCT.md).

Please open an issue before starting a large change so the approach can be agreed on first. CI verifies the helper build and `--selftest` on `macos-26`, so describe any live app / Apple Intelligence behaviour you verified manually if you touch `native/helper/`.

## Security

Do not report vulnerabilities in a public issue. Use GitHub's [private advisory form](https://github.com/udyan-upal/typenflow/security/advisories/new); see [SECURITY.md](./SECURITY.md) for scope, what to include, and the privacy guarantees that count as security bugs.

## License

Released under the [MIT License](./LICENSE). © 2026 Udyan Saha Upal.

By contributing you agree that your contributions are licensed under the same terms.

## Author

Built by **[udyan-upal](https://github.com/udyan-upal)**.

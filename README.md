# typenflow

100% local, system-wide AI autocomplete for macOS—powered by **Apple Intelligence** (`FoundationModels`), a lightweight native **Swift** helper, **Electron + TypeScript**, and **SQLite**. No text leaves your Mac.

## Features

* **Inline ghost-text suggestions** across macOS apps (Notes, Mail, Safari, Chrome, Arc, Slack, Notion, Obsidian, and more), matching the active field's font and automatically dropping into a clean below-caret pill near right edges.
* **Fast keyboard control:** accept word-by-word with `Tab`, accept the full suggestion with `` ` `` (backtick) or `Shift+Tab`, type right through matching suggestions, or dismiss with `Esc`.
* **Inline typo correction:** spots typos via `NSSpellChecker` and displays a quick-fix pill (`teh → the ⇥`) applied with `Tab`.
* **Word alternatives (`1–5`):** numbered mid-word completions for rapid selection.
* **Emoji picker (`:`):** type `:shortcode` (e.g. `:fire`, `:rock`) and pick with `1–5`, `Tab`, or `↑ / ↓` + `Enter`.
* **Per-app rules & privacy:** password managers and `AXSecureTextField` password inputs are always disabled; code editors default to off and terminals default to AI-agent mode.
* **Porcelain & Burnished Bronze UI:** menu-bar app with **Light / Dark / System** mode and customizable light ghost-text tints (**Auto**, **Soft Mist**, **Sky Whisper**, **Lavender Haze**, **Burnished Bronze**).

## Requirements

* **Mac:** Apple Silicon (`arm64`)
* **macOS:** macOS 26+ with **Apple Intelligence** enabled in System Settings
* **Toolchain:** Xcode Command Line Tools (`swiftc` with macOS 26 SDK), **Node.js 22+**, and **pnpm 12+**

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Build the Swift helper, Electron bundles, and Settings UI
pnpm run build

# 3. Launch typenflow (appears in your macOS menu bar)
pnpm start
```

### Development & Testing

```bash
# Watch Electron bundles + run Vite dev server for Settings UI
pnpm run dev

# Rebuild only the native Swift helper
pnpm run build:helper

# Test the Swift helper & Apple Intelligence directly from Terminal
./build/typenflow-helper --selftest --test-fm

# Run Vitest unit tests
pnpm test
```

## First-Run Setup

1. Launch the app (`pnpm start`) and open **Onboarding** from the menu-bar icon.
2. **Accessibility permission:** Click **Grant Permission** and enable your terminal (during dev) or `typenflow` in **System Settings → Privacy & Security → Accessibility**.
3. **Apple Intelligence:** Confirm the status shows **Ready** (if not, enable Apple Intelligence in System Settings).
4. **Google Docs tip:** Enable **Tools → Accessibility → Turn on screen reader support** inside Google Docs so macOS Accessibility can read the editor.

## Keyboard Shortcuts

Keys are only intercepted while a suggestion, typo pill, or picker is visible—normal typing is never blocked.

| Key | Action |
| --- | --- |
| `Tab` | Accept next word *(configurable to whole suggestion in Settings)* or apply typo fix |
| `` ` `` (Backtick) or `Shift + Tab` | Accept the full suggestion |
| `1 – 5` | Pick a numbered word alternative or emoji |
| `:shortcode` | Open the emoji picker (e.g. `:rocket`, `:fire`) |
| `↑` / `↓` / `Enter` | Navigate and insert from the emoji picker |
| `Esc` | Dismiss the current suggestion, typo pill, or picker |

## Architecture

```mermaid
flowchart TB
    subgraph MacApps["Active macOS App (Notes, Safari, Chrome, Slack, …)"]
        Field["Focused Text Field & Caret"]
    end

    subgraph Helper["Native Swift Helper (typenflow-helper)"]
        AX["Accessibility (AXUIElement)<br/>text, caret rect, font, window title"]
        Tap["CGEventTap<br/>Tab / ` / Shift+Tab / 1–5 / Esc"]
        Typer["Synthetic Typer<br/>UTF-16 CGEvent insertion"]
        Spell["NSSpellChecker<br/>typos & word completions"]
        FM["Apple FoundationModels<br/>prewarmed standby sessions"]
    end

    subgraph Electron["Electron Main Process (TypeScript)"]
        Bridge["HelperBridge<br/>JSONL over stdio"]
        Engine["SuggestionEngine<br/>gates, debounce, LRU cache,<br/>type-through, post-process"]
        AppleEng["AppleEngine<br/>prompt builder & streaming"]
        Rules["AppRules & EmojiSearch"]
        DB[("SQLite (node:sqlite)<br/>typenflow.db")]
    end

    subgraph Renderers["Electron Renderers"]
        Overlay["Transparent Overlay Window<br/>ghost text, typo pill, 1–5 alts, emoji"]
        Settings["Settings & Onboarding UI<br/>React + Vite + Tailwind + Tray"]
    end

    Field <-->|"AX read / synthetic keys"| AX
    Field <-->|"key intercept"| Tap
    Typer -->|"insert text"| Field
    AX --> Spell

    AX & Tap & Spell & FM <-->|"newline-delimited JSON"| Bridge
    Bridge <--> Engine
    Engine <--> AppleEng
    AppleEng -.->|"fm.generate / fm.delta"| Bridge
    Engine --> Rules
    Engine --> DB
    Engine -->|"IPC render"| Overlay
    Settings <-->|"IPC settings, rules, stats"| DB
    Settings <-->|"IPC status & prompts"| Bridge
```

## Project Structure

```text
type-n-flow/
├── native/helper/        # Swift helper (AX context, CGEventTap, synthetic typing, NSSpellChecker, FoundationModels)
├── src/
│   ├── main/             # Electron main process, SuggestionEngine, AppleEngine, AppRules, EmojiSearch, node:sqlite DB
│   ├── preload/          # Isolated IPC bridges for overlay and settings windows
│   ├── overlay/          # Transparent click-through ghost-text, typo, alternatives, and emoji overlay
│   └── settings/         # React + Vite + Tailwind CSS Onboarding & Settings UI
├── assets/               # Logo SVG and monochrome macOS menu-bar template PNGs
├── scripts/              # build-helper.sh, esbuild bundler (build.mjs), dev runner (dev.mjs)
├── tests/                # Vitest unit tests
└── TODO.md               # Completed milestones and upcoming roadmap
```

## Privacy & Local Storage

* **100% local:** Completions run on-device via Apple's `FoundationModels`. Nothing is sent to external servers.
* **Local database:** Settings, per-app rules, and aggregate usage counts (never typed text) are stored in `~/Library/Application Support/typenflow/typenflow.db`.

## Roadmap

See [TODO.md](./TODO.md) for completed milestones (M0, M1, M3) and upcoming work (M4 personalization/battery/stats, M5 packaging/snippets/sync/speech-to-text, and deferred M2 Gemma/MLX support).

## Author

Built by **[udyan-upal](https://github.com/udyan-upal)**.

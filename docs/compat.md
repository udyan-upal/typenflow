# typenflow — macOS App Compatibility Matrix

Last updated: 2026-11-28 · Tested on macOS 27.2.1 (Apple Silicon `arm64`)

## Summary

typenflow reads the focused text field through macOS Accessibility (`AXUIElement`), aligns inline ghost text at the exact caret when `AXBoundsForRange` is available, and automatically falls back to a floating pill below the field when an app reports unreliable or missing character bounds.

| Category | Apps | Default Mode | Caret Placement | Notes |
| --- | --- | --- | --- | --- |
| **Native AppKit** | Notes, Mail, Messages, TextEdit, Reminders, Pages | `auto` (On) | Inline | Full `AXBoundsForRange` + font/color matching. |
| **Chromium Browsers** | Chrome, Arc, Dia, Brave, Edge, Vivaldi | `auto` (On) | Inline (web inputs) / Floating pill (Omnibox) | Helper enables `AXEnhancedUserInterface` automatically. Omnibox falls back to floating pill to prevent text overlap. |
| **Safari** | Safari | `auto` (On) | Inline | Works in standard `<input>`, `<textarea>`, and `contenteditable`. |
| **Google Docs** | Google Docs in Chrome/Arc/Safari | `auto` (On) | Inline / Pill | Requires **Tools → Accessibility → Turn on screen reader support** inside Google Docs. |
| **Electron Apps** | Slack, Notion, Discord, Linear, Obsidian, WhatsApp | `auto` (On) | Inline / Pill | Helper sets `AXManualAccessibility = true` on activation. Scroll immediately dismisses overlays. |
| **Terminals (AI Agents)** | Terminal, iTerm2, Ghostty, Warp, Kitty, WezTerm, Alacritty | `agent_only` | Inline / Pill | Activates only when Claude Code, Codex, OpenCode, or Copilot CLI is detected in the active buffer (including inside `tmux`/`zellij`). Plain shell prompts are ignored. |
| **Code Editors** | VS Code, Cursor, Zed, JetBrains IDEs, Xcode | `off` (configurable) | Inline / Pill | Off by default to avoid colliding with code LSP/Copilot completions. Configurable to `chat_only` or `everywhere` in **Settings → Apps**. |
| **Password Managers & Secure Fields** | 1Password, Bitwarden, Dashlane, KeePassXC, Apple Passwords, Keychain Access, any `AXSecureTextField` | Locked `off` | Disabled | Hard-blocked in both the native helper and Electron main process. Never suggested, never recorded, never captured by Screen Context. |

## Verification Checklist

1. Run `pnpm run test:helper` — confirms `ok: true`, `nsTextViewOk: true`, `fm: "available"`, and `spellTestTypoFix: "the"`.
2. Verify Accessibility permission in **Onboarding → Step 1** and Apple Intelligence in **Step 2**.
3. Test inline ghost text in Apple Notes (`Tab` = next word, `` ` `` / `⇧Tab` = full phrase, `Esc` = dismiss).
4. Test scrolling in Chrome/Slack while a suggestion is visible — overlay hides immediately.
5. Test Chrome Omnibox — floating pill appears below the field without overlapping typed text.
6. Test a snippet trigger (e.g. `;sig`) in **Settings → Snippets** — pill previews the snippet and `Tab` expands it cleanly.
7. Test a password field (`AXSecureTextField`) or 1Password — zero suggestions and zero Screen Context captures.

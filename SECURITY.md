# Security Policy

typenflow is a privacy-first tool that reads text from whichever app is focused and can insert text into it. Security and privacy bugs are treated as high priority.

## Supported versions

Only the latest commit on `main` (and the newest tagged release, if any) receives fixes. There are no long-term support branches.

| Version | Supported |
| --- | --- |
| `main` / latest release | ✅ |
| Older commits | ❌ |

## Reporting a vulnerability

**Do not open a public issue, and do not include exploit details in a pull request.**

Use GitHub's private reporting flow: go to the repository's **Security** tab → **Report a vulnerability**
([direct link](https://github.com/udyan-upal/typenflow/security/advisories/new)).
If you cannot use that form, open a minimal issue asking the maintainer for a private channel — leave out the details.

Please include:

- A description of the issue and its impact.
- Steps to reproduce, ideally with a small proof of concept.
- Your macOS version, chip, and whether you ran from source or a packaged build.
- Any relevant helper logs (redact any text you actually typed, and any window titles).

This is a single-maintainer project, so responses are best-effort. You can expect an acknowledgement within about a week and an assessment after that. Please give us a reasonable window to ship a fix before disclosing publicly; we will credit you in the release notes unless you prefer otherwise.

## Scope

In scope:

- Anything that can make captured text, screenshots, or personalization data leave the device, or be written to disk unencrypted.
- Bypassing the secure-input guards: `AXSecureTextField` fields and known password-manager bundle IDs must stay disabled.
- Vulnerabilities in the Accessibility / `CGEventTap` / ScreenCaptureKit code paths (e.g. reading text from a window that should not be read, typing into the wrong app, or injecting input when no suggestion is visible).
- Privilege escalation, code execution, or sandbox escape through the helper binary, IPC bridge, preload scripts, or the Settings web UI.
- Path traversal or SQL injection in the local SQLite layer and migrations.

Out of scope:

- The app requires Accessibility and optionally Screen Recording permissions to work. Their normal use is not a vulnerability.
- macOS or Apple Intelligence behaviour outside this codebase.
- Issues that require an attacker who already has full local access to your unlocked Mac.
- Missing hardening such as code signing, notarization, or App Sandbox for local development builds.

## Privacy guarantees

These are product guarantees, not aspirations. Regressions are security bugs:

1. Completion and OCR inference runs on-device through Apple `FoundationModels` and `Vision`. No network calls carry typed text or screenshots.
2. Screenshots used for Screen Context are held in RAM only and never written to disk.
3. Personalization data, when enabled, is encrypted with AES-256-GCM using a key held in the macOS Keychain via Electron `safeStorage`.
4. `events` / `daily_stats` store aggregate counts only — never the text you type.
5. Password fields and known password-manager apps are always excluded.

# Contributing to typenflow

Thanks for helping out. typenflow is a macOS menu-bar app, so most of the code is TypeScript plus a small Swift helper. You do not need a full Apple Intelligence setup to contribute — tests, Settings UI, and the Electron bundle all build without it.

By taking part you agree to our [Code of Conduct](./CODE_OF_CONDUCT.md). Contributions are accepted under the [MIT License](./LICENSE).

## Ways to contribute

- **Bug reports** — use the [bug report template](https://github.com/udyan-upal/typenflow/issues/new?template=bug_report.yml). Include your macOS version, chip, and Apple Intelligence status.
- **Compatibility reports** — tell us which app auto-complete works (or does not work) in, and update [docs/compat.md](./docs/compat.md).
- **Code** — fix a bug, add a test, improve the Settings UI, or pick something from [TODO.md](./TODO.md). Issues labelled `good first issue` are a good start.
- **Docs** — corrections to the README, `docs/`, or the onboarding copy are always welcome.

Please open an issue before starting a large change so we can agree on the approach.

## Requirements

| Need | Why |
| --- | --- |
| Apple Silicon Mac | The helper targets `arm64-apple-macos26` (macOS 26+ only) |
| macOS 26+ with Apple Intelligence | Only to *run* completions |
| Xcode Command Line Tools (`xcode-select --install`) | `swiftc` with the macOS 26 SDK; also `sips` for icons |
| Node.js 22+ | `node:sqlite` and Electron 45 |
| pnpm 12 | `packageManager` is `pnpm@12.3.4`; enable it with `corepack enable` |

Without the macOS 26 SDK you can still run `pnpm test`, `pnpm run typecheck`, `pnpm run build:electron`, and `pnpm run build:settings`.

## Setup

```bash
# Fork the repo on GitHub, then:
git clone https://github.com/<your-user>/typenflow.git
cd typenflow
pnpm install
pnpm run build     # helper + Electron bundles + Settings UI
pnpm start         # run the menu-bar app
```

For iterative work, `pnpm run dev` rebuilds the helper, watches the Electron bundles, serves the Settings UI on `:5173`, and launches Electron. Quit any running copy of typenflow first — two helpers will fight over the event tap.

Useful commands:

```bash
pnpm test                     # Vitest unit tests (suggestion, typo, alternatives, emoji, crypto)
pnpm run typecheck            # tsc --noEmit; the build does not typecheck
pnpm run build:helper         # swiftc -> build/typenflow-helper
pnpm run test:helper          # ./build/typenflow-helper --selftest
./build/typenflow-helper --selftest --test-fm   # requires Apple Intelligence
pnpm run build:icon           # regenerate assets/icon.png and icon.icns
```

`AGENTS.md` has the deeper notes on the build split, the JSONL helper protocol, IPC, and the database. Read it before touching the native helper or the data layer.

## Where things live

```text
native/helper/   Swift helper: Accessibility, CGEventTap, typing, spelling, ScreenCaptureKit, FoundationModels
src/main/        Electron main: HelperBridge, SuggestionEngine, AppleEngine, rules, personalization, SQLite
src/preload/     IPC bridges for the overlay and Settings windows
src/overlay/     Transparent ghost-text / snippet / emoji overlay (no Electron or Node imports)
src/settings/    React + Vite + Tailwind Settings and Onboarding UI
tests/           Vitest unit tests
docs/            Compatibility matrix and QA notes
```

## Ground rules

These are load-bearing for the product, not style preferences:

1. **Nothing leaves the Mac.** Completions, OCR, and personalization stay on-device. Do not add analytics, telemetry, remote logging, or network calls that carry typed text or screenshots.
2. **Never relax the password-field guards.** `AXSecureTextField` inputs and known password-manager bundle IDs stay disabled. No exceptions, no debug flags.
3. **Keep the helper protocol in sync.** A new message needs a matching case in `native/helper/main.swift`, a type in `native/helper/Protocol.swift`, and a type in `src/main/helper/types.ts`.
4. **Keep duplicated settings types in sync.** Settings types live in both `src/main/db/repos/settings.ts` and `src/settings/types.ts` (Vite cannot import the main process), plus the preload bridge in `src/preload/settings.ts` and the channel names in `src/main/ipc.ts`.
5. **Migrations are append-only.** Editing an applied `NNN_*.sql` file does nothing on existing databases. Add a new numbered file.
6. **No typed text in aggregate tables.** `events` and `daily_stats` hold counts only.

## Tests

- Add or update a test in `tests/` for any change to pure logic (suggestions, typos, alternatives, emoji, sanitization, crypto).
- Run the whole suite before opening a pull request: `pnpm run check && pnpm run typecheck && pnpm test`.
- Vitest does not launch Electron, SQLite, or the helper, so DB tests must not assume `dist/` or a packaged app exists.
- If you change the helper, also run `pnpm run build:helper` and `pnpm run test:helper`, and describe what you checked manually (event tap, caret alignment, per-app behaviour) in the PR.

## Pull requests

1. Branch from `main` (`git switch -c fix-caret-on-safari`).
2. Keep the change focused; separate refactors from behaviour changes.
3. Match the surrounding style. TypeScript, CSS, and JSON are checked with Biome (`pnpm run check` / `pnpm run format` — 2 spaces, single quotes in JS/TS); for Swift, match the 4-space indentation in `native/helper/`.
4. Write commit messages in **sentence case, imperative mood, with no conventional-commit prefix** — say what changed, not which files:
   - `Hide the suggestion when the window scrolls`
   - `Add a test for the secure-field guard`

   A `commit-msg` hook (Husky) runs commitlint (`commitlint.config.js`) and rejects messages with a conventional-commit prefix, a lowercase first letter, a trailing period, or a subject over 72 characters. Check a message with `echo "Your message" | pnpm exec commitlint`, and don't bypass the hook with `--no-verify`.
5. Fill in the pull request template: what changed, why, how you tested it, and screenshots/GIFs for UI changes.
6. CI must pass. It runs `pnpm run check`, `pnpm run typecheck`, `pnpm test`, and both JS bundles on Ubuntu, plus `pnpm run build:helper`, the helper self-test, and unpacked macOS arm64 packaging via `electron-builder --dir` on Apple Silicon macOS 26 (`macos-26`).

Small, well-described PRs get merged fastest. If a review request sits unanswered for a week, feel free to ping the thread.

## Reporting security issues

Do not open a public issue for a vulnerability. Follow [SECURITY.md](./SECURITY.md).

## Questions

Open a [discussion or issue](https://github.com/udyan-upal/typenflow/issues) — questions about setup, permissions, or app compatibility are welcome.

# AGENTS.md

Local menu-bar autocomplete for macOS. Electron (TypeScript) talks to a Swift helper over JSONL stdio. Completions are on-device Apple `FoundationModels` only. Gemma/MLX is not implemented (`TODO.md`); do not add it unless asked. Packaging is implemented with electron-builder (`electron-builder.yml`, `dist:mac` / `dist:dir`, and `.github/workflows/release.yml`). `PLAN.md` is a design spec and is often ahead of the code.

Repo folder is `type-n-flow`. npm name, menu-bar title, and data dir are `typenflow`.

## Commands

Requires Apple Silicon, Node 22+, pnpm 12 (`packageManager` is `pnpm@12.3.4`), and Xcode CLT with a macOS 26 SDK (`swiftc`). `pnpm-workspace.yaml` is not a monorepo — it only allows the `electron` and `esbuild` install scripts.

```bash
pnpm install
pnpm run build          # helper, then esbuild, then Vite settings
pnpm start              # electron . — does not rebuild
pnpm run dev            # rebuild helper + electron, Vite :5173, then Electron
pnpm test               # vitest run tests/**/*.test.ts
pnpm exec vitest run tests/suggest.test.ts -t "blocks secure"
pnpm run check          # biome ci . (lint + format check)
pnpm run lint           # biome lint .
pnpm run format         # biome format --write .
pnpm run typecheck      # tsc --noEmit; build does not typecheck
pnpm run build:helper
pnpm run test:helper    # ./build/typenflow-helper --selftest
./build/typenflow-helper --selftest --test-fm   # needs Apple Intelligence
```

`build/` and `dist/` are gitignored. A fresh clone cannot `pnpm start` until `pnpm run build`.

## Build split

| Output | Tool | Source |
| --- | --- | --- |
| `build/typenflow-helper` | `swiftc` flat glob of `native/helper/*.swift` | no `Package.swift` |
| `dist/main`, `dist/preload`, `dist/overlay` | esbuild (`scripts/build.mjs`) | CJS main/preload, IIFE overlay |
| `dist/settings` | Vite (`vite.config.ts`, root `src/settings`) | React + Tailwind v4 |
| `dist/main/db/migrations/*.sql` | copied, not bundled | `src/main/db/migrations` |

- Unpackaged Electron loads the helper from `build/typenflow-helper` (not `dist`). Do not run `node dist/main/index.js`. `node:sqlite` is external and used from Electron's Node.
- `package.json` has no `"type": "module"`. Do not add it without changing the esbuild CJS targets.
- Do not import `electron` or Node into `src/overlay/overlay.ts`.
- `pnpm run dev` sets `TYPENFLOW_DEV_URL=http://localhost:5173` (`strictPort`). Settings then `loadURL`; overlay always `loadFile`s `dist/overlay`. The esbuild watcher does not restart Electron or reload the overlay. Swift is not watched — rebuild the helper and restart. Quit the menu-bar app before starting another `dev`/`start` or the helper/event tap will fight itself.

## Native helper

- Target is `arm64-apple-macos26` linked against `FoundationModels`. The helper requires the macOS 26+ SDK to build, and completions need macOS 26+ with Apple Intelligence enabled. `fm` on the `ready` message is the source of truth (`available` / `notEnabled` / `notEligible` / `notReady` / `unsupportedOS`).
- Protocol is one JSON object per line. Electron → helper commands use `c` (`state`, `insert`, `refresh`, `prompt`, `ignoreWords`, `config`, `fm.prewarm`, `fm.generate`, `fm.cancel`, `quit`). Helper → Electron messages use `t` (`ready`, `perm`, `app`, `ctx`, `noctx`, `typing`, `key`, `mouse`, `focus`, `inserted`, `fm.delta`, `fm.done`, `fm.error`, `log`). Keep `native/helper/Protocol.swift`, the switch in `main.swift`, and `src/main/helper/types.ts` in sync. Bad lines are dropped.
- During dev, Accessibility must be granted to the terminal that launches Electron (packaged app later). The event tap stays down until `AXIsProcessTrusted()`. Password fields (`AXSecureTextField`) and password-manager bundle IDs are always off — do not relax that.
- `--selftest` exits 0 after a spellcheck probe. It does not prove the event tap or AX context path works.

## Data and IPC

- DB: `~/Library/Application Support/typenflow/typenflow.db` (WAL). Migrations are `NNN_*.sql`, applied in filename order, recorded by filename. Editing an already-applied file does nothing on an existing DB — add a new file and rebuild so `build.mjs` copies it into `dist`.
- `events` / `daily_stats` are aggregate counts only. Do not store typed text there.
- Settings and app-rule types are duplicated in `src/main/db/repos/settings.ts` and `src/settings/types.ts` (Vite cannot import main). Update both, plus the preload bridge (`src/preload/settings.ts` `window.typenflow`) and `src/main/ipc.ts` channel names.
- Renderer never touches the helper or DB directly. Main is the only owner of `HelperBridge`, `SuggestionEngine`, and `openDatabase`.

## Tests

Vitest covers pure suggestion, typo, alternatives, emoji, and crypto logic. It does not launch Electron, SQLite, or the helper. New DB tests must not assume `node dist/...` or a packaged app. CI (`.github/workflows/ci.yml`) runs `pnpm run check` (Biome lint/format), `pnpm run typecheck`, `pnpm test`, and JS bundles on Ubuntu, plus `pnpm run build:helper`, the helper self-test, and unpacked macOS arm64 packaging via `electron-builder --dir` on Apple Silicon macOS 26 (`macos-26`).

## Commits

**Never commit unless the user explicitly asks for it in that turn.** Do not commit plans, docs, generated files, or work-in-progress on your own initiative.

Sentence case, imperative, no conventional-commit prefix (`feat:`, `fix:`) — say what changed, not which files. Start with a capital letter and leave off the trailing period.

A `commit-msg` hook (Husky) runs commitlint with `commitlint.config.js`, so a non-conforming subject is rejected locally. Check one with `echo "Your message" | pnpm exec commitlint`. Do not bypass the hook with `--no-verify`.

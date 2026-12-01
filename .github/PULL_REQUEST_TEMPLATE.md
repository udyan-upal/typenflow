<!--
Keep the title sentence case and imperative, e.g. "Hide the pill when the window scrolls".
Do not include conventional-commit prefixes.
-->

## Summary

<!-- What changed, and why? Link the issue if there is one. -->

Closes #

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor or cleanup
- [ ] Documentation
- [ ] Build, CI, or tooling

## How I tested it

<!-- Commands you ran and the manual checks you did. Say which apps you tried. -->

- [ ] `pnpm run check`
- [ ] `pnpm test`
- [ ] `pnpm run typecheck`
- [ ] `pnpm run build` (or the individual build steps)
- [ ] Manual check in the app: <!-- which apps and what you did -->

## Screenshots or recordings

<!-- Required for UI changes. Redact any private text. -->

## Checklist

- [ ] The change is focused, and I described what it does rather than listing files.
- [ ] Tests cover new pure logic, or I explained why a test is not practical.
- [ ] Nothing sends typed text, screenshots, or personalization data off the device.
- [ ] Password-field and password-manager guards are unchanged.
- [ ] If I changed the helper protocol, `Protocol.swift`, `main.swift`, and `src/main/helper/types.ts` are in sync.
- [ ] If I changed settings types, `repos/settings.ts`, `src/settings/types.ts`, `preload/settings.ts`, and `src/main/ipc.ts` are in sync.
- [ ] Documentation (`README.md`, `docs/`, `AGENTS.md`) is updated where needed.
- [ ] Commits use sentence case and imperative mood, with no `feat:`/`fix:` prefix.

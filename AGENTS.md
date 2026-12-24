# AmbyNotes-Excalidraw — agent guide

Official Excalidraw plugin (`amby.excalidraw`) for Amby Notes. Read [README.md](README.md) first.

- **Public API only:** code in `src/` imports `@amby/plugin-api`, React, npm packages and files of this repository. Never `@/...`; ESLint and `tests/isolation-guard.test.ts` enforce it.
- **React comes from the host.** Do not add `react` here: a second copy breaks hooks. `.npmrc` keeps npm from installing it.
- **Keep the entry small:** `src/main.tsx` is read at every start of Amby. Everything heavy belongs to `src/sketch-editor.tsx`.
- **Never lose data of a drawing:** unknown fields and an Obsidian wrapper must survive. Read and save only with `parseSketch` and `serializeSketchWithTemplate`.
- **Texts** live in `src/locales/resources.ts`, in every language of Amby.
- **Signing key:** never read, print, commit or generate the official key. Tests make their own.

Before finishing: `AMBY_HOST_DIR=../amby-notes npm run verify`.

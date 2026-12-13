# TypeScript conventions

Use existing project tooling. For new code prefer these conventions. Keep renames within
the task and check imports, consumers, and case-sensitive builds.

| Thing | Form | Example |
| --- | --- | --- |
| Component | PascalCase, one primary component per file | `SettingsPanel.tsx` |
| Other module or directory | kebab-case | `resolve-site.ts`, `site-view/` |
| Type | PascalCase | `LoadState` |
| Function or value | camelCase | `resolveSite` |
| Constant with shared fixed meaning | SCREAMING_SNAKE_CASE | `PROJECT_SECTIONS` |
| Jotai atom | camelCase with Atom suffix | `selectionAtom` |
| Boolean | is, has, can, or should prefix | `isLoading` |

Spell words out except for established terms such as URL, ID, and UI. Prefer `type` for
unions and ordinary data shapes. Use `interface` when its semantics help.

For a new app, start with layers under `src/`. Put client state in `atoms/`, session guards
in `auth/`, presentation in `components/`, queries and mutations in `data/`, configured
adapters in `lib/`, pages in `routes/`, and pure helpers in `utils/`. Create layers as needed.
Group features within a layer as they grow, for example `components/site-view/`.
Established feature-based layouts can stay intact.

Organize a shared UI package by component. Prefer named exports and a public entry point
that respects the package's build and tree-shaking constraints.

Prefer ESLint and Prettier for new TypeScript projects. Use `eslint-config-prettier` when
both run together. Keep strict checking on and let the configured tools own formatting.

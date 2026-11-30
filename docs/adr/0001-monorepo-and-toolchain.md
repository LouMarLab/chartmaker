# ADR-0001: pnpm monorepo, TypeScript 6.0, Vite 8, Vitest 5, React 18

Status: accepted (2026-11-30)

Context: spec §5 asks for a pnpm-workspace monorepo with strict TypeScript, ESLint, Prettier.
Decision: pnpm 10 workspaces (`packages/*`, `apps/*`); packages export TypeScript sources directly
(`"exports": "./src/index.ts"`) so Vite, Vitest and `tsc --noEmit` consume them without a build step.
TypeScript **6.0.3** because typescript-eslint 8.74 (latest) supports `<6.1`; TypeScript 7 (native) is not yet
supported by the lint toolchain. React **18.3** per spec. Vitest projects per package, run from the root.
Consequences: no per-package build artefacts; the web app's Vite build bundles everything.

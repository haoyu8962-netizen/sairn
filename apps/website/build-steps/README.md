# build-steps

Steps that write files into `dist/` after `astro build` and before the object manifest (shared contract §7). Each
`*.mjs` file here default-exports `async function ({ distDir, websiteRoot, logger })`; `integrations/publication.mjs`
imports them in file-name order and awaits each one, and a step that throws fails the build. Name files with a
numeric prefix (`10-version-marker.mjs`) to fix their order. The steps do not run while
`scripts/publication-plan.mjs` builds. See `docs/publication-interface.md`.

# Vendored page script

`t.js` is a byte-for-byte copy of `build/output/t.js` from our own statistics
repository, commit `ee4e3082b0ce42e7b5954213ed86ede9765546ee`. Never edit it here,
and never format it: change it there, build, copy the file and update the hash in
`__tests__/vitePlugin.test.ts`.

The web gets it with two replacements, made and explained in `../vitePlugin.ts`
(`pageScript`). If a new version no longer matches them, the build fails: adapt the
replacements there, not this file.

What it does: `docs/architecture/web-statistics-design.md`.

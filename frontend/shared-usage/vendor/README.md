# Vendored page script

`t.js` is a byte-for-byte copy of `build/output/t.js` from our own statistics
repository, commit `5ab41cc798fe9986adad2ae27eac6eb11ed61b86`. Never edit it here,
and never format it: change it there, build, copy the file and update the hash in
`__tests__/vitePlugin.test.ts`.

The web gets it with two replacements, made and explained in `../vitePlugin.ts`
(`pageScript`). If a new version no longer matches them, the build fails: adapt the
replacements there, not this file.

What it does: `docs/architecture/web-statistics-design.md`.

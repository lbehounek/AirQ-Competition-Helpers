# Frontend
- Material UI v7, light appearance
- Mapbox, Maplibre, Leaflet
- Vite + React

# Versioning
- branching model with pull requests
- conventional commits
- do not commit until instructed - code must be fully working before comitting

# Code
- use clear modular architecture
- separate 
- use functional programming as much as possible
- when dealing with a complex problem that is not resolved within first 5 prompts, be sure to go in detail and go step-by-step through the whole algorithm to examine carefully what is wrong and where - do not guess!
- respect DRY and KISS principles
- if unsure, ask the user, do not guess!
- reuse existing logic as much as possible, prefer to extend functions scope in for greater flexibility instead of adding new, very similar functions

## Dev server

- `.claude/skills/vite-dev-server/SKILL.md`: Vite (and Slidev) listens on localhost only, never `--host 0.0.0.0` or `host: true`. Exploited in the wild as CVE-2026-140097.

## Shared frame

- `.claude/skills/shared-shell/SKILL.md`: the bar, theme, step names and tours of all three screens live in `frontend/shared-shell`. Read it before changing a header, theme or navigation.
- `frontend/shared-platform`: the one typed description of `window.electronAPI` (`bridge.ts`, compared with `preload.js` and `main.js` by a test) and the few things several pages do differently in the Windows app. Do not declare the bridge anywhere else.

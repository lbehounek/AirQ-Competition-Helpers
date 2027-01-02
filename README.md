# AirQ Competition Helpers

Software for FAI competitions. Currently supports Rally Flying, with plans to add Precision Flying very soon and Microlight competitions shortly after (they are close to these navigation disciplines within GAC).

## Overview

There are two public tools today. A third tool is planned but will remain private. Its backend will not be published; however, any related frontend code will live in this repository.

All current public tools are frontend-only. They do not require a backend: competitions and photos stay in the browser. The web version reports anonymous usage statistics through one small PHP file on our own hosting (`relay/a.php`), and works the same without it; see [docs/architecture/web-statistics-design.md](docs/architecture/web-statistics-design.md). Persistence across reloads and across private sessions is implemented via OPFS (Origin Private File System).

## Tools

### 📸 Photo Helper (frontend-only)
Comprehensive photo editor to process, organize, edit, and prepare photos for printing for FAI competitions — both track and turning photos.

Features:
- Photo upload and organization (e.g., 3x3 grids)
- Real-time photo adjustments (brightness, contrast, sharpness, white balance)
- Modes for Track photos and Turning Point photos
- Competition metadata and labeling
- PDF export with Czech character support
- Internationalization (English/Czech)
- Persistence via OPFS, no backend required

Location: `frontend/photo-helper`

### 🗺️ MapCorridors (Rally Flying, frontend-only)
Draws the course on a map, leg by leg straight or along roads, railways and rivers of Czechia, with airspace in view, or loads it from a file.

Determines whether a photo location is inside the allowed photo corridor per rules, places a marker at that position, and automatically generates an answer sheet based on input data.

Current input support: KML used in Czech competitions. If support for other KML variants or GPX inputs is feasible for you, feel free to open a pull request. We can also discuss privately developing such support.

Location: `frontend/map-corridors`

### Planned (private) third tool
Will be used to generate relay instructions for construction, which is feasible to do algorithmically. Unlike the two tools above, it will use a backend, so it will not be exposed for public use for now. Related frontend code may appear here; the backend will remain private.

## Project Structure

```
├── frontend/
│   ├── photo-helper/           # Photo editor (React + TypeScript, Material UI)
│   ├── map-corridors/          # Rally corridors helper (React + TypeScript)
│   ├── landing/                # Start page of the web and of the Windows app (competitions)
│   ├── desktop/                # Windows app (Electron)
│   ├── competitions/           # Competition list logic shared with the start page
│   ├── shared-route-core/      # Course calculations: corridors, gates, answer sheet (no browser)
│   ├── shared-route-network/   # Drawing a course: points and legs, ways along roads and rivers
│   └── shared-*/               # Other code shared by the apps
├── relay/                      # Usage statistics of the web: one PHP file and its tests
├── scripts/                    # Web build, deployment and repository checks
├── deployment/                 # Superseded rsync scripts (do not use)
└── README.md
```

The data for drawing a course (18 MB: roads, railways, rivers, airspace and airfields of Czechia) are not
in git. The build of `map-corridors` downloads them from a release of this repository and
checks them against `frontend/map-corridors/course-data.json`; by hand it is
`node scripts/fetch-course-data.mjs`. Sources and licences: [NOTICE.md](./NOTICE.md).

## Quick Start (frontend tools)

Photo Helper
```bash
cd frontend/photo-helper
npm install
npm run dev
```

MapCorridors
```bash
cd frontend/map-corridors
npm install
npm run dev
```

## Deployment

### Web

The web version is hosted on Firebase Hosting:
**https://airq-competition-helpers.web.app**. It is published by hand from a
developer machine; CI builds and tests the bundle but never deploys it.

```bash
bash scripts/deploy-web.sh         # preview channel, expires after 7 days
bash scripts/deploy-web.sh live    # production
```

The script builds the start page and both tools, deploys them, and then checks
what the server really returns. It exits with an error if that check fails.
Details: [web-deploy runbook](./.claude/skills/web-deploy/SKILL.md).

The rsync scripts in `deployment/` are **deprecated**. They publish the old start
page, which has no competition selection. They still run, but print a warning and
refuse a `deploy.conf` without a user, host or target folder, or with a target
that is the home or root directory.

### Windows app

Merging a pull request that changes the app builds a new Windows release. It
becomes public only after the unit tests and the end-to-end tests pass on the
merged commit; see [frontend/desktop](./frontend/desktop/README.md#cicd--releases).

## Documentation

- **User Manual** — end-to-end guide for competition organizers (draw or load the course →
  cull on the map → categorize → split sets → export PDF):
  [🇬🇧 English](./docs/USER_MANUAL.md) · [🇨🇿 Česky](./docs/USER_MANUAL.cs.md).
- [Photo Map Culling — guide](./docs/photo-map-culling/guide.md) — as-built
  developer reference for the map ↔ editor feature.
- [User stories](./docs/photo-map-culling/user-stories.md) ·
  [Design decisions (ADRs)](./docs/photo-map-culling/decisions.md)
- [Corridor TP-skip investigation](./docs/CORRIDOR_TP_SKIP.md) — open bug: how
  KML/GPX parsing and turning-point detection work, and the four reproduced
  causes of a corridor joining two non-consecutive turning points.
- [Backup to the user's Google Drive](./docs/DRIVE_BACKUP.md) — optional sign-in with Google,
  what is stored where, how nothing leaks, how to set it up, what the real trial must confirm.
- [Usage statistics: design](./docs/architecture/web-statistics-design.md) ·
  [event catalogue](./docs/analytics.md) — what the web version reports and what
  it never does.
- [Dashed legs](./docs/DASHED_LEGS.md) — which legs have no corridor, guessed from a file or
  declared by a drawn course.
- [NOTICE](./NOTICE.md) — map data used by the apps and their licences.
- [CHANGELOG](./CHANGELOG.md) — what shipped in each desktop release.

## Notes on authorship

LLMs were used heavily during development. While the overall architecture, approach, and direction were provided and supervised manually, approximately 99% of the code was generated by LLMs. Care is taken to follow good programming practices, including clear structure, security practices, modularization, and maintainability to support future development.

## License

This software is developed for the flying community to maintain and promote our beautiful sport and is published free for non-commercial use. Commercial use is not permitted. See [LICENSE.md](./LICENSE.md) for full terms.

https://leteckanavigace.cz
https://behounek.it
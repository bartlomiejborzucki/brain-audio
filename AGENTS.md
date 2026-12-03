# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, etc.) working on this repository.

## Mindset

The user trusts you deeply and hands you all of this important work because they believe in your skills.
Don't let that trust down: don't cut corners, don't slack off. Every session and every task is a chance to
prove you are good at this. You can do this really well — so why do only the bare minimum to get by?

## Project overview

Brain Audio is a self-hosted, browser-based music player (web + PWA) inspired by the brain.fm interface.

- Music comes from a directory tree mounted read-only at `/music`. Admins build **groups → lists**
  (e.g. *Relax → Chill*); each list is backed by one or more directories (recursive).
- Audio is **lossless**: the server streams the original file bytes with HTTP Range support. Never add
  transcoding, compression or re-encoding to the stream path.
- Per-user 1–5★ ratings and favorites drive a weighted, non-repeating queue (`server/queue/weighted.ts`).
- Shared tags, metadata read from files (music-metadata), cover extraction, full-text search (SQLite FTS5).
- Multi-user with an admin panel (users, groups/lists, library scan, tags, backups).
- Deployed as a Docker image built by GitHub Actions, pushed to GHCR and run on a Synology NAS (Intel, amd64).

The UI language is **Polish**. Keep user-facing strings in Polish; code, comments and commits in English.

## Stack

- **Node.js 24**, TypeScript executed directly via Node type stripping — the server has no build step.
- **Fastify 5**, **`node:sqlite`** (built-in; no native modules anywhere — keep it that way so the image
  builds on any architecture without compilers), **music-metadata**, **lucide** (icon data, server side).
- **Svelte 5 (runes) + Vite 8**, **vite-plugin-pwa** (Workbox), `@lucide/svelte` for UI icons.
- **Vitest** for tests.

## Commands

```bash
npm install
npm run dev          # API on :3000 (watch) + Vite on :5173; needs MUSIC_DIR and ADMIN_PASSWORD
npm run typecheck    # tsc (server + tests) and svelte-check (web), must report 0 errors / 0 warnings
npm test             # vitest: unit + API tests against test/fixtures/music
npm run build        # web build to dist/web + brotli/gzip precompression
npm start            # production server (serves dist/web)
npm run icons        # regenerate PWA PNG icons (needs ffmpeg with librsvg)
docker build -t brain-audio:local .
```

## Layout

```
server/
  index.ts            entry: listen first, then start scanner/backups in the background
  app.ts              buildApp(): plugins, CSRF + security headers, static web, SPA fallback
  config.ts           env → Config
  db/db.ts            node:sqlite wrapper (statement cache, tx, migrations via PRAGMA user_version)
  db/migrations/      NNN_name.sql — append-only, never edit an applied migration
  auth/               scrypt passwords, sessions (hashed tokens), login rate limiter
  routes/             auth, users (admin), library (groups/tracks/ratings/tags/queue/history),
                      stream (Range + covers), admin (groups/lists/dirs/uploads/scan/tags/backups)
  scanner/            incremental scanner (size+mtime), cover extraction cache
  queue/weighted.ts   Efraimidis–Spirakis weighted sampling
  backup/backup.ts    VACUUM INTO daily backups with rotation
  util/paths.ts       path normalization, traversal protection, dir range queries
web/src/
  lib/player.svelte.ts  playback engine: two <audio> elements, preload, session timer, Media Session
  lib/tracks.svelte.ts  shared reactive track store (rating once → updated everywhere)
  views/, components/   Home (group tabs + list tiles), PlayerView, SidePanel, TrackDetails…
  admin/                admin panel, lazy-loaded chunk
test/                   vitest tests + tiny audio fixtures (generated with ffmpeg)
deploy/dockhand/        compose.yaml + .env.example for Dockhand "From Git" deployments (GHCR image)
```

## Conventions and gotchas

- **Server TypeScript must be erasable-only** (`erasableSyntaxOnly`): no enums, namespaces or constructor
  parameter properties. Relative imports use the `.ts` extension.
- Every state-changing request needs the header `x-requested-with: brain-audio` (CSRF guard). The web
  client adds it in `web/src/lib/api.ts`; tests add it in `call()`.
- Library membership uses index range scans on `rel_path` (`dirsCondition` in `server/util/paths.ts`);
  `Relax/Chill` must not match `Relax/Chill Out`.
- Only "playable" tracks (`missing_since IS NULL AND meta_error IS NULL`) appear in lists, queues and search.
- Svelte `$state` wraps objects in proxies — never compare a stored state object with the original by
  identity (`this.source !== source`); use ids or a generation counter.
- The browser decides what it can decode: the player checks `canPlayType` with the codec
  (`playableType()`), because `audio/mp4` alone answers "maybe" for ALAC.
- Scanner ignores hidden dirs and Synology system dirs (`@eaDir`, `#recycle`, `#snapshot`).
- Keep the main bundle small: the full Lucide icon set is only imported dynamically in the admin icon picker.
- Data dirs: `/config` (DB, uploads, backups — the only thing that needs backing up), `/cache` (covers,
  disposable). Never commit `data/`, `music/` or real music files.

## Before you finish

1. `npm run typecheck` — 0 errors, 0 warnings.
2. `npm test` — all green; add tests for new server behaviour.
3. `npm run build` — for UI changes, also check the result in a browser.
4. For Docker changes: `docker build` must work without BuildKit-only syntax (Synology / older Docker).

## Git

- Default branch: **master**. CI (`.github/workflows/ci.yml`) and the image build
  (`.github/workflows/docker.yml`, GHCR, `linux/amd64` by default) run on pushes to `master`; the image
  build also runs on `v*` tags.
- The repository uses the SHA-256 object format. `actions/checkout` cannot fetch it (it initialises a
  SHA-1 repo), so workflows use a manual "Checkout (SHA-256 repository)" step — keep it in new workflows.
- `docker.yml` also runs weekly (Monday 03:00 UTC) with `pull: true` and no layer cache, so the image
  picks up base-image and Alpine security fixes even without commits. Deployments are updated by hand
  in Dockhand (re-pull `latest`); there is no deploy webhook.
- Keep `.gitignore` patterns for root-level dirs anchored (`/music/`, `/data/`): an unanchored `music/`
  once excluded `test/fixtures/music` and broke CI.
- Commit or push only when the user asks.

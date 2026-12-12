# Final Frontier — API Server

Express/TypeScript/Prisma/Postgres API for the Final Frontier lore archive and campaign
reader. Consumed by `ff-site` (sibling repo) and by token-authenticated external clients.

Requirements are in `FF design document.md` (FR-*/NFR-* ids): read it before changing
scope, but treat `prisma/schema.prisma` as what is actually built. The two have diverged
both ways. There is no `Species` model: the wiki owns species, served read-only from the
wiki cache (`GET /api/species`, filled by `npm run refresh:wiki-cache`, never fetched
live). Don't add a species table back.

## Environment

- `npm run dev` (`tsx watch`, restarts on save) serves `:3000`; the API is under `/api`,
  Swagger at `/api/docs` (built from `src/openapi.ts`; `npm run docs` lints it, and public
  operations declare `security: []`).
- `.env` (template in `README.md`): `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRATION`,
  `SALT_ROUNDS`, `PORT`, optional `PORTRAIT_BUNDLE_DIR` (missing means those endpoints
  404), `REGISTRATION_OPEN` (`"true"` allows self-registration), `FF_SITE_DIR` /
  `FF_SITE_OLD_DIR` (seed sources).
- Run only Postgres locally: `npm run docker:up -- db`. Plain `docker:up` also starts the
  containerized API, which collides with `npm run dev` on `:3000`.
- **Dev schema changes**: `npx prisma db push`, then `npx prisma generate`, then
  `npm run db:search-indexes` and `npm run db:triggers` (Prisma can't express the
  full-text GIN indexes, the persona triggers or the NPC-name partial index; both scripts
  are idempotent and must stay that way). There are no versioned migrations.
- **Prod schema changes** ship as a SQL file in `prisma/prod-sql/` in the same PR
  (`prisma migrate diff`; see `prisma/prod-sql/README.md` and "Schema changes" in
  `docs/deploying.md`). Never `db push` against prod.
- A change `db push` would lose data on ships as a one-shot SQL script in
  `prisma/scripts/`, run on an existing DB before `db push`. On a machine you just pulled
  onto, check for unapplied ones: `rename-alias-to-persona.sql` (if an `aliases` table
  exists), `story-authors-to-many.sql` (if `stories.authorId` exists; then `npm run
  backfill:story-authors`), and `prisma/prod-sql/202611102208_story-voices-as-personas.sql`
  then `202611110614_story-voices-drop-legacy.sql` (if `story_segments` doesn't exist; run
  these with `psql -1 -f` instead of `db push`, which would drop the old columns without
  copying them). Apply with `docker exec -i ff-server-db-1 psql -U <user> <db> < <file>`.

## Architecture

- **Modules**: `src/<feature>/<feature>.controller.ts` (routes) and `<feature>.service.ts`
  (Prisma and logic). Controllers never call Prisma. Everything imports the one client from
  `src/db.ts`: prod Postgres allows 20 connections, each client owns a pool, and the
  client's write hooks (word counts) only see writes made through it.
- **Prisma runs Rust-free** (`engineType = "client"` + `@prisma/adapter-pg`). Adapter P2002/P2003 errors carry the
  constraint in `meta.driverAdapterError.cause.constraint` (`constraintNames` in
  `src/utils/import.ts`). `.env` is loaded by `dotenv/config` as the first import of
  `src/server.ts` and `src/db.ts`.
- **Response envelope**: `{ status: "success", data }` or `{ status: "error", message }`.
  Never leak Prisma objects or stack traces.
- **Auth**: `Authorization: Bearer <JWT>` (`authenticate` in
  `src/auth/security.middleware.ts`) reloads the user on every request and rejects tokens
  older than `passwordChangedAt` and `loginDisabled` accounts. `isAdmin` gates admin
  routes. Ownership (creator-or-admin) is checked inline in each controller. While
  `mustChangePassword` is set, only GETs and `PUT /api/user/password` get through.
- **Accounts**: usernames are fixed (the archive import maps players by username; rename
  in the archive's `meta/<season>.json` before seeding). Players start on the default
  password (`src/user/default-password.ts`) with `mustChangePassword`; admins never use it
  and the admin password reset refuses admin and system accounts. System accounts
  (`prisma/scripts/system-accounts.ts`) are `loginDisabled`. In dev, skip the forced change
  with `UPDATE "User" SET "mustChangePassword" = false;`.
- **Archive immutability**: every write to Seasons, Episodes and Messages is admin-only.
  Owners may stamp personas on their own character's lines (`.../personas/apply`). Add no
  member write path to archive data, direct or indirect. `Message`, `StoryLine` and
  `StorySegment` reference character and persona with `onDelete: Restrict`.
- **NPC personas** (`Persona.characterId` null) voice one-off speakers. Move voices between
  characters and NPCs only through `src/speaker/speaker.service.ts`, which rewrites
  messages, story lines and story segments together in one transaction.
- **Avatars**: character and persona uploads arrive as a `data:` URL in `image`, are
  checked by `src/utils/avatar-image.ts` (PNG, 14x14, 16 KB), stored in `avatar_images`
  and replaced by `/api/avatars/<sha256>.png`. Bytes never go in `image`: every
  transcript message embeds it. Only uploads are checked, and `export:overlay` carries the
  path but not the bytes, so a fresh seed shows the letter tile for an uploaded avatar.
  User avatars are booru post ids resolved by `src/utils/booru.ts`; the live booru needs
  `IMAGE_KEY` (sent as `x-bypass-key`) to pass Cloudflare.
- **Logging** (`src/utils/logger.ts`): never `console.*` in `src/`. Use
  `logger.info|warn|error|debug(event, fields)` with `area.thing` event names, and
  `logger.caught("what failed", error)` in catch blocks (it omits the error message,
  which can quote written values). Never log passwords, tokens or request bodies.
- **Word counts** are cached in memory (`src/utils/word-counts.ts`) and invalidated by a
  write hook in `src/db.ts`. A new model whose writes change archive text or speakers
  goes in `ARCHIVE_MODELS`.
- **Slugs** (`src/utils/slug.ts`) and **GUY dates** (`src/utils/guy-time.ts`) have
  identical copies in ff-site (see the workspace map). Stored slugs never change.
  Real-world timestamps stay `DateTime`.
- **HTML sanitization**: user rich text (blurbs, descriptions, commentary) goes through
  `sanitizeText()` (`src/utils/sanitize.ts`) before storage.
- **Stories**: `POST /api/stories/import` writes a whole story in one transaction; slug,
  title or `contentHash` conflicts are 409. Any member converts and imports and is always
  credited as an author; members get only `{id, username, icon}` from `GET /users`, for
  the author picker. Replacing text (`PUT .../import`, which keeps notes and the story
  row), re-voicing and the published date are for authors and admins
  (`storyService.isAuthorOrAdmin`); every other story write is admin-only. `publishedDate`
  is a calendar date at midnight UTC: clients show the first 10 characters, never local
  time. Story voices are personas (character, character + persona, or NPC persona), resolved
  by `src/story/story-voices.ts`; any importing member may create an NPC persona by name.
  An NPC persona an operation leaves with no lines is deleted (only ones that operation
  released). Re-voicing never touches narration or text. `contentHash` is an import-time
  fingerprint, not updated by line edits (`npm run backfill:story-hashes`).
- **Episodes**: admins import with `POST /api/admin/episode-import` (one transaction,
  updating existing episodes in place). `POST /api/episodes/import` answers 410.
- **Admin jobs** (`src/jobs/`): idempotent database-only maintenance through `runJob` (one
  transaction, dry run rolls back, recorded as a `JobRun`). Admin data fixes
  (`src/admin/archiveFixes.ts`) also run as jobs and write only through `ctx.tx`. A job
  never reads files outside `dist/`. One-off data fixes go in a prod-sql file instead.
- **View counters** (`src/view/`): daily member/anonymous counts per episode or story slug,
  never who read what.
- **Portrait bundle** (`src/portrait/`): sprites for ff-site's portrait creator, members
  only, from `PORTRAIT_BUNDLE_DIR` (one folder per mod; never in git; on prod outside the
  deploy folder, which the deploy mirrors with `--delete`). Only the gzipped indexes stay in
  memory. The folders on disk are the truth: a folder with no row is enabled.
  `:mod` is matched against the directory listing, never joined into a path. Nothing may
  name a specific mod. Members upload mod folders in pieces (`portrait.upload.ts`). Saved
  portraits (`saved.service.ts`) are private to their owner (an admin may read and delete).
- **Galaxy map** (`src/galaxy/`, read by ff-site's `/galaxy`): places (SYSTEM or LANDMARK,
  in klyr) hold bodies in one self-referential tree under a parentless primary (a star or
  a `stars` barycenter, created with the system and never deleted alone). A barycenter is
  only created by `POST /galaxy/bodies/:id/group` or with its components (two or more) in a new
  system's tree. What may orbit what is `PARENTS` in `galaxy.validation.ts`, which is pure
  and tested in `test/galaxy.test.ts`. Its key lists must match ff-site's `data.ts`; the
  site owns labels, colors and derived physics, and nothing derived is stored
  (designations included). Rules shared with the site, kept in step: `checkClearance` =
  `satelliteRange` (with `DENSITY` copied from `COMPOSITIONS`), `checkGroupZone` and
  `checkOneOfGroupZone` = `groupZoneLimits`. The place's creator or an admin edits a place and its bodies; any
  member adds places and tags episodes (needed as new campaigns happen). Travelogue tags
  hold the episode slug with no FK, so whatever changes an episode's slug moves its tags
  (`updateEpisode`, `episodeImport.ts`). Any change to a system's bodies takes `lockPlace`
  first. Place names never repeat (`assertPlaceNameFree`); slugs here are editable, since
  they link to the wiki. Places and bodies carry `wiki` from the wiki cache
  (`MAP_BUCKETS` in `wiki.client.ts`). The launch map is
  `prisma/scripts/seed-data/galaxy.json`. Not built yet: the map in `/api/search`.

## Seeding

`npm run seed` wipes all data, then runs `SEED_SCRIPTS` (`prisma/scripts/seed.ts`) as child
processes and stops at the first failure. Only run it against an empty or disposable DB.

- Episodes come from ff-site's `archive-to-markdown/api/<season>/*.json`, gitignored build
  output: run `python3 md-to-api.py --all` there first. The hand-edited markdown is the
  source of truth for transcript text, speakers and personas; fix attribution there, not in
  scripts keyed on message numbers.
- Colors, avatars and bios with no other source are in `prisma/scripts/seed-data/`; after
  editing them on the site, `npm run export:overlay` (and `export:vm-appended` for Vortox
  Machina lines) writes them back for committing.
- `migrate-vm-to-story.ts` and `backfill-slugs.ts` are historical one-offs, not tooling.

## Conventions

- Route shapes, status codes, service naming (`getAll[X]`, `get[X]By[Y]`, `create[X]`, ...)
  and the error pattern (service throws, controller maps to a status, `app.ts` falls back)
  are in `docs/notes/NEW_STYLE_GUIDE.md`. Follow its patterns, not its examples: those come
  from an unrelated project (songs, playlists, MongoDB).
- Services are a default-exported object of async functions: throw on bad input, return
  `null` for a missing record.
- `GET /:id` routes accept a numeric id or a slug (`/^\d+$/` picks the lookup).
- 4-space indent, double quotes.
- Comments follow the workspace rule: only what naming can't say (units, nulls,
  invariants, cross-file coupling, a reason that keeps a choice from being undone), one
  line where possible, no decision history and no narration of the code.

## Testing

`npm test` runs the unit tests in `test/`. `api-tests/` is a Bruno collection for manual
endpoint checks.

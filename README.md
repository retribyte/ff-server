# FF site backend

The backend for the [Final Frontier site](https://vortox.space). This server is responsible for serving the site's static files and handling the API requests. The server is built using Node.js and Express.js.

The backend uses a PostgreSQL database to store user data, such as user accounts and user-generated content such as characters, weapons, items, etc. We use the Prisma ORM to interact with the database.

## Installation

1. Clone this repository and run `npm install`.
2. Create a `.env` file in the root directory. Fill in credentials as you see fit:

```
POSTGRES_USER=vortox
POSTGRES_PASSWORD=password
POSTGRES_DB=final-frontier

DATABASE_URL="postgresql://vortox:password@localhost:5432/final-frontier?schema=public"

PORT=3000
JWT_SECRET="change-me-in-production"
JWT_EXPIRATION=86400
SALT_ROUNDS=12

# Optional
# Self-registration is closed unless this is "true" (accounts are pre-seeded)
REGISTRATION_OPEN=false
PASSWORD_MIN_LENGTH=8
BOORU_URL="https://booru.vortox.space"
# Sent as the x-bypass-key header to get past the booru's Cloudflare bot challenge
IMAGE_KEY=
# Only if the booru stops serving posts anonymously (HTTP Basic auth)
BOORU_USER=
BOORU_PASSWORD=
# Portrait creator: absolute path of the sprite bundle (one folder per mod, built by
# ff-site's scripts/portrait-extract/extract.py). Unset or missing: the bundle
# endpoints answer 404 and the server still starts. Never inside a deployed folder.
PORTRAIT_BUNDLE_DIR=
```

3. Start the Postgres container (requires Docker). Only the `db` service: the
   compose file's `ff-api` service would fight `npm run dev` for port 3000.

```bash
npm run docker:up -- db
```

4. Generate the Prisma client and apply the schema (this project uses
   `db push`, not migrations), then the search indexes and triggers that
   `db push` can't express:

```bash
npx prisma generate
npx prisma db push
npm run db:search-indexes
npm run db:triggers
```

**Updating an existing database** (e.g. after pulling onto another machine):
some schema changes need a one-shot SQL script in `prisma/scripts/` run
*before* `npx prisma db push`, or `db push` drops data. See "Schema changes" in
`CLAUDE.md` for the list and the run command.

5. (Optional) Seed the database with the real archive. This wipes it first.
   The episodes come from ff-site's build step, so run that first:

```bash
(cd ../ff-site/archive-to-markdown && python3 md-to-api.py --all)
npm run seed
```

6. Start the dev server:

```bash
npm run dev
```

The API is accessible at `http://localhost:3000/api/`. API docs are served at `http://localhost:3000/api/docs`.

## Production

The live site is https://vortox.space, self-hosted behind Cloudflare. Merging to
`main` deploys automatically: see [`docs/deploying.md`](docs/deploying.md) for the
PR flow, schema changes, failed migrations and rollbacks.

- **Schema changes ship as reviewed SQL** in `prisma/prod-sql/`, in the same PR as
  the `schema.prisma` change. CI checks it, and the deploy applies it before the new
  code. Never `prisma db push` against prod: the production database is the source
  of truth.
- Production-only env (in the host's `.env`, not deployed): `HOST`, `PORT`,
  `CANONICAL_HOST=vortox.space` (308s `www.` to it), plus fresh secrets.

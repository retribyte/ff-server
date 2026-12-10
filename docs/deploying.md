# Deploying

**https://vortox.space** is self-hosted behind Cloudflare. Host access and layout are
deliberately not documented in this public repo.

## The normal way: merge to `main`

Both repos have `.github/workflows/deploy.yml`. Work happens on feature branches and
goes to `main` by PR (`main` is protected; there is no `dev` branch).

- **On a PR:** `test` runs on GitHub's runners. ff-server: `prisma generate`,
  `tsc --noEmit`, `npm test`. ff-site: lint, tests, `tsc --noEmit`, `next build`.
  None need a database or a `.env`.
- **On a push to `main`:** `test`, `version` (tags a release; see `docs/versioning.md`),
  then `deploy`, which runs `scripts/deploy-local.sh` on the self-hosted runner. It
  only runs for `main`, one deploy at a time per repo, never cancelled midway. "Run
  workflow" on `main` redeploys.
- **The health check** calls real routes over loopback after the restart and wants a
  200 from each: ff-server's read the database, ff-site's render pages. If it fails,
  **the new code is live**: see "Rolling back".
- **A change that needs both repos merges ff-server first.** Keep each change
  backward-compatible with the code that is live until its deploy lands.
- **New environment variables** are added on the host by hand, before merging.
- A push to `main` deploys everything on `main`, not just your commit.

The repos are public, so the runner must never run anything but a deploy from `main`:
the workflow's `if:` limits the job, the `production` environment only allows `main`,
and the runner refuses other jobs host-side.

## Schema changes

Production only gets reviewed SQL, never `prisma db push`. Develop with `db push` on dev
as usual, then:

1. **Generate the SQL** from the old to the new schema, into `prisma/prod-sql/`, named
   `YYYYMMDDHHMM_what-it-does.sql`:
   ```sh
   git show origin/main:prisma/schema.prisma > /tmp/old.prisma
   npx prisma migrate diff --from-schema-datamodel /tmp/old.prisma \
       --to-schema-datamodel prisma/schema.prisma --script \
       > prisma/prod-sql/$(date -u +%Y%m%d%H%M)_what-it-does.sql
   ```
   Read it. A `DROP`, a `NOT NULL` without a default, or a rename (which Prisma writes
   as drop + add) needs hand-written SQL that keeps the data. Delete any
   `BEGIN;`/`COMMIT;` lines: the file already runs in one transaction, and the applier
   refuses them.
2. **Check it locally** (optional; CI does the same): with a throwaway Postgres reachable
   via `PGHOST`/`PGUSER`/`PGPASSWORD`, run `scripts/verify-schema-sql.sh origin/main`.
   It builds the base schema plus the hand-written triggers and indexes in a scratch
   database, applies the new SQL, and fails if the result differs from `schema.prisma`
   or lost one of those.
3. **Commit it in the same PR.** The required `schema` check runs that comparison and
   fails if an already-merged file was edited or removed. It also runs
   `scripts/lint-prod-sql.sh`, because the scratch database has no rows: the lint fails
   on statements that lose data and on `NOT NULL` without a `DEFAULT` until the file has
   a `-- reviewed: why` comment, and warns about constraints existing rows might break.
   A trigger whose body uses a dropped column is caught by nobody.
4. **Merge.** Before installing the new code, the deploy dumps the database if anything
   is pending (the last 3 dumps are kept), then applies each pending file in order, as
   role `ff`, each in a transaction with its row in `_sql_migrations` (filename +
   sha256). **If a file fails, the deploy stops with the old code still live.** That
   file rolled back; files before it stay applied. An applied file that was edited
   later is refused.

Rules for these files: backward-compatible with the live code (add columns; drop in a
later PR once nothing reads them); nothing that can't run in a transaction
(`CONCURRENTLY`, `BEGIN`/`COMMIT`); no `CREATE EXTENSION` (role `ff` isn't a superuser);
never edit a merged file, add a new one.

### When a migration fails

A merged file that fails on prod fails again on every deploy, so nothing in ff-server
ships until it's dealt with. Prod is fine meanwhile: old code, and the file rolled back.
A new file can't get past the failing one, and the `schema` check refuses editing or
deleting it. So:

1. Find the file name and sha256 in the deploy log (`== applying <file> (<sha256>)`) and
   work out why it failed. To try a fix on real data, restore a backup locally.
2. On the host, mark that file as dealt with so the applier skips it:
   ```sh
   psql -v ON_ERROR_STOP=1 -c "INSERT INTO _sql_migrations (filename, sha256) VALUES ('<file>', '<sha256>')"
   ```
   Only for a file whose log shows it failed: it changed nothing, and now never will.
3. Open a PR with a new file that does what the failed one should have. `main`'s
   `schema.prisma` already includes the change, so CI starts from a database that has
   it and prod doesn't. Write the new file to work on both:
   ```sql
   ALTER TABLE items ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
   ALTER TABLE items ALTER COLUMN note DROP DEFAULT;
   ```

### Rolling back

- **Code only:** revert the PR. Merging the revert deploys it.
- **A PR with SQL:** a revert fails `schema`, since it removes a merged file. Keep the
  file, revert the rest by hand, and add a new file that undoes the SQL if
  `schema.prisma` goes back too.
- **Prod is down right now:** in Actions, re-run the last good run on `main`. Migrations
  stay backward-compatible, so its commit works on the migrated database. Revert on
  `main` too.
- **A migration damaged data:** stop the API, then restore the pre-migration dump into
  an empty `ff` database. Anything written since the dump is lost.

**Not automated:**
- The hand-written triggers and GIN indexes (`npm run db:triggers`, `db:search-indexes`)
  live outside `schema.prisma`. A migration that rebuilds `messages`, `story_lines` or
  `personas` must re-create the affected ones in its own SQL (copy them from
  `prisma/scripts/create-triggers.ts` / `create-search-indexes.ts`).
- Data backfills that need the app (`npm run backfill:*`): write them as SQL in the
  migration, or run them by hand on the host.
- Restores, seeds and anything else that touches data wholesale: prod is the source of
  truth.

## Building and restoring the database

Prod data was built locally and restored on the host, never seeded there:

```sh
git -C ../ff-site worktree add --detach /tmp/ff-site-prod main
scripts/build-prod-db.sh /tmp/ff-site-prod      # -> backups/prod-<date>.dump
```

The script runs the full seed into a scratch `ff_prod` database, refreshes the wiki
cache, uploads every story manuscript as the admin, gives admin accounts random
passwords (written to a mode-600 file in your home directory; players keep the
hands-off default) and dumps it. Restore into an **empty** `ff` database:

```sh
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction -d ff prod-<date>.dump
psql -c ANALYZE
```

Now that players use the site, prod is the source of truth: never restore over it.

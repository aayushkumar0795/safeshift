# safeshift

A tool to check that a PostgreSQL schema change causes no downtime, before it runs in
production.

Tools like pgroll help you run a migration without downtime, but nothing tells you up front
whether a given migration is safe. Will any app query fail while it runs? Will reads queue up
behind an `ALTER TABLE` waiting for its lock, and for how long? Most teams find out from an
outage. safeshift is meant to answer that before the change ships: it runs the app's queries
as load, applies the migration to a copy of the database while that load runs and watches what
happens.

This is an early version. The pieces it needs underneath are in place and tested. The checking
itself is still to come (see "Planned").

## What works now

- **A made-up app to test against.** A small help desk: teams, agents, customers, tickets,
  comments and tags (`schema/base.sql`). `safeshift seed` creates the schema and fills it with
  generated data. The same seed always gives the same rows, and the command prints a
  fingerprint of the data so you can check that. Every name, company and email is made up.
- **A plain migration runner.** Migrations are SQL files named `NNNN_name.sql` in
  `migrations/`. They run in version order, each in its own transaction, and are recorded in a
  `safeshift_migrations` table with a checksum. It refuses to run if an applied file was
  edited or removed, or if a new file is older than the latest applied one. An advisory lock
  stops two runners applying at once.
- **A simple load generator.** It runs a fixed list of help desk queries (mostly reads, some
  inserts and updates) from N workers for T seconds. Each worker has its own connection and
  sends its next query as soon as the last one returns. It reports successes, errors by
  SQLSTATE code and p50, p95, p99 and max latency per query.
- **A CLI** that ties these together.

## Needs

- Node 22 or later
- A local PostgreSQL server (tested on 17). No Docker and no internet are needed once
  `npm install` has run.

## Quick start

```bash
npm install
npm run build

# Uses DATABASE_URL, or postgres://localhost:5432/safeshift if it is not set.
node dist/cli.js db create
node dist/cli.js seed --seed 42
node dist/cli.js migrate status
node dist/cli.js migrate
node dist/cli.js load --workers 8 --duration 10
```

During development `npm run safeshift -- <command>` runs the CLI from source.

## Commands

| Command | What it does |
|---|---|
| `db create` / `db drop` | Create or drop the database named in the connection URL |
| `seed [--seed n] [--scale x]` | Wipe the `public` schema, create the help desk tables and fill them. Scale 1 is about 10,000 tickets and 30,000 comments |
| `migrate [--dir path] [--to version]` | Apply pending migrations |
| `migrate status [--dir path]` | Show each migration as applied, pending, changed or missing. Exits 1 if any is changed or missing |
| `load [--workers n] [--duration s] [--seed n] [--statement-timeout ms] [--json]` | Run the workload and print a report. Exits 1 if any query failed |

Every command takes `--database-url`. Without it `DATABASE_URL` is used, and without that
`postgres://localhost:5432/safeshift`. The user name comes from the URL, `PGUSER` or your login
name, as usual for PostgreSQL.

`seed` drops everything in the `public` schema of the target database. Point it only at a
database made for safeshift.

## Tests

```bash
npm run typecheck
npm test
```

The database tests need a running PostgreSQL server. Each test file creates its own database
with a random `safeshift_test_...` name and drops it at the end, so nothing is left behind. They
use the server in `SAFESHIFT_TEST_DATABASE_URL`, else `DATABASE_URL`, else the default above
(only the host, port and user are taken from it, never its database). The user needs the right
to create databases.

## Layout

```
src/
  cli.ts, commands.ts   command line
  config.ts, db.ts      connection settings and small database helpers
  random.ts             seeded random numbers
  seed/                 data generator, word lists, bulk insert, fingerprint
  migrate/              migration files and runner
  load/                 workload queries, load runner, latency stats, report table
schema/base.sql         the help desk schema
migrations/             example migrations for the help desk
tests/                  unit tests and tests against a real database
```

## Planned

1. **Query capture and replay at a set rate.** Record an app's real queries and their rate,
   then replay them as load at that rate instead of the fixed list.
2. **Lock watcher.** Sample `pg_locks` and `pg_stat_activity` while a migration runs and build a
   timeline of who waited on whom, including the lock queue behind a waiting `ALTER`.
3. **Risk rules for each kind of DDL.** Adding a column with a default, a new index, a foreign
   key, a type change and so on.
4. **Safe-split suggestions.** Suggest a safer way to make the same change (expand and contract,
   `CONCURRENTLY`, `NOT VALID` then `VALIDATE`) and prove it by running it under the same load.
5. **A report page** that shows the run, the timeline and the verdict for each step.

## Licence

MIT. See [LICENSE](LICENSE).

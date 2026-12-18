# safeshift

A tool to check that a PostgreSQL schema change causes no downtime, before it runs in
production.

Most teams learn that a migration was unsafe from an outage. An `ALTER TABLE` waits for its
lock, every query behind it queues up and the app times out. safeshift is meant to tell you
before the change ships how long those waits will be at your real traffic, not only which
statements look risky.

The plan has two halves that check each other. A simulator of PostgreSQL's lock manager takes a
captured traffic trace and a migration and predicts the wait distribution and queue length. A
real run applies the same migration to a throwaway copy while the trace is replayed as load and
records the waits PostgreSQL actually had. A fuzzer makes random migrations and traffic mixes,
finds where the two disagree and shrinks each case to a small repro.

This is an early version. The pieces underneath are in place and tested. The capture, replay,
lock watching and simulator are still to come (see "Planned").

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

1. **Trace capture and open-loop replay.** Record an app's queries from the PostgreSQL log and
   replay them at the recorded rate (or a multiple of it), with how late each send was measured.
2. **Lock watcher.** Sample `pg_locks`, `pg_stat_activity` and `pg_blocking_pids` during a run
   and record each replayed query's own wait, tested against waits of known length.
3. **Lock model.** Lock modes, the conflict matrix and FIFO wait queues, including the waiting
   `ALTER` that blocks every query behind it.
4. **Rules for each ALTER form.** Which lock each form takes and whether it rewrites the table.
5. **Simulator.** Predict the wait distribution and queue length for a trace and a migration.
6. **Differential runner.** Run the same case on real PostgreSQL and compare it with the
   prediction. The target is p99 wait and p99 queue length within 20% or 5 ms (2 queries),
   whichever is larger.
7. **Fuzzer and shrinker.** Random migrations and traffic mixes, every disagreement shrunk to a
   small repro.
8. **Safe-split suggestions and a report.**

## Licence

MIT. See [LICENSE](LICENSE).

import { parseArgs } from "node:util";
import { databaseUrl, DEFAULT_MIGRATIONS_DIR, redactUrl } from "./config.js";
import { createDatabase, dropDatabase, withClient } from "./db.js";
import { formatLoadReport, table } from "./load/format.js";
import { runLoad } from "./load/runner.js";
import { migrate, migrationStatus } from "./migrate/runner.js";
import { databaseFingerprint, seedDatabase } from "./seed/insert.js";

export interface Output {
  out: (line: string) => void;
  err: (line: string) => void;
}

const consoleOutput: Output = {
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
};

export const HELP = `safeshift: check that a PostgreSQL schema change causes no downtime

Usage: safeshift <command> [options]

Commands:
  db create             create the database named in the connection URL
  db drop               drop that database
  seed                  wipe the database, create the help desk schema and fill it
      --seed <n>          seed for the data (default 1)
      --scale <x>         size; 1 is about 10,000 tickets (default 1)
  migrate               apply pending migrations in order
      --dir <path>        migrations folder (default: migrations/)
      --to <version>      stop after this version
  migrate status        list migrations and whether each is applied
  load                  run the help desk queries as load and report
      --workers <n>       parallel connections (default 4)
      --duration <s>      seconds to run (default 10)
      --seed <n>          seed for query choice and parameters (default 1)
      --statement-timeout <ms>  per-statement limit, 0 for none (default 0)
      --json              print the report as JSON

Options for every command:
  --database-url <url>  connection URL (default: DATABASE_URL, else postgres://localhost:5432/safeshift)
  -h, --help            show this help`;

/** Thrown for bad command lines; the message is shown with a pointer to --help. */
export class UsageError extends Error {}

function intOption(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n)) throw new UsageError(`--${name} must be a whole number, got "${value}"`);
  return n;
}

function numberOption(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new UsageError(`--${name} must be a number, got "${value}"`);
  return n;
}

/** Runs one command line and returns the exit code. */
export async function main(argv: string[], io: Output = consoleOutput, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "database-url": { type: "string" },
        help: { type: "boolean", short: "h" },
        seed: { type: "string" },
        scale: { type: "string" },
        dir: { type: "string" },
        to: { type: "string" },
        workers: { type: "string" },
        duration: { type: "string" },
        "statement-timeout": { type: "string" },
        json: { type: "boolean" },
      },
    });
  } catch (err) {
    io.err(`${(err as Error).message}\nRun "safeshift --help" for usage.`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, sub, ...extra] = positionals;
  if (values.help || command === undefined || command === "help") {
    io.out(HELP);
    return 0;
  }
  const url = values["database-url"] ?? databaseUrl(env);

  try {
    if (extra.length > 0) throw new UsageError(`unexpected argument "${extra[0]}"`);
    switch (command) {
      case "db":
        return await dbCommand(sub, url, io);
      case "seed": {
        if (sub !== undefined) throw new UsageError(`unexpected argument "${sub}"`);
        const seed = intOption(values.seed, "seed", 1);
        const scale = numberOption(values.scale, "scale", 1);
        if (!(scale > 0) || scale > 100) throw new UsageError("--scale must be above 0 and at most 100");
        io.out(`seeding ${redactUrl(url)} with seed ${seed} at scale ${scale}`);
        await withClient(url, async (client) => {
          const result = await seedDatabase(client, seed, scale);
          const rows = Object.entries(result.counts).map(([name, n]) => [name, String(n)]);
          io.out(table(["table", "rows"], rows));
          io.out(`fingerprint: ${await databaseFingerprint(client)}`);
          io.out(`done in ${(result.millis / 1000).toFixed(1)} s`);
        });
        return 0;
      }
      case "migrate": {
        const dir = values.dir ?? DEFAULT_MIGRATIONS_DIR;
        if (sub === "status") {
          const statuses = await withClient(url, (client) => migrationStatus(client, dir));
          if (statuses.length === 0) {
            io.out(`no migrations in ${dir}`);
            return 0;
          }
          const rows = statuses.map((s) => [
            String(s.version), s.name, s.state, s.appliedAt ? s.appliedAt.toISOString() : "",
          ]);
          io.out(table(["version", "name", "state", "applied at"], rows, 99));
          return statuses.some((s) => s.state === "changed" || s.state === "missing") ? 1 : 0;
        }
        if (sub !== undefined) throw new UsageError(`unknown migrate command "${sub}"`);
        const to = values.to === undefined ? undefined : intOption(values.to, "to", 0);
        const result = await withClient(url, (client) =>
          migrate(client, dir, {
            to,
            onApplied: (file, millis) => io.out(`applied ${file.file} in ${millis.toFixed(0)} ms`),
          }),
        );
        io.out(
          result.applied.length === 0
            ? `nothing to apply (${result.alreadyApplied} already applied)`
            : `applied ${result.applied.length} migration(s), ${result.alreadyApplied} were already applied`,
        );
        return 0;
      }
      case "load": {
        if (sub !== undefined) throw new UsageError(`unexpected argument "${sub}"`);
        const workers = intOption(values.workers, "workers", 4);
        const durationSeconds = numberOption(values.duration, "duration", 10);
        const json = values.json === true;
        const report = await runLoad({
          url,
          workers,
          durationSeconds,
          seed: intOption(values.seed, "seed", 1),
          statementTimeoutMs: intOption(values["statement-timeout"], "statement-timeout", 0),
          onTick: json ? undefined : (s, ok, errors) => io.err(`  ${s.toFixed(0)} s: ${ok} ok, ${errors} errors`),
        });
        io.out(json ? JSON.stringify(report, null, 2) : formatLoadReport(report));
        return report.errors > 0 ? 1 : 0;
      }
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (err) {
    if (err instanceof UsageError || err instanceof RangeError) {
      io.err(`${err.message}\nRun "safeshift --help" for usage.`);
      return 2;
    }
    io.err(`error: ${(err as Error).message}`);
    return 1;
  }
}

async function dbCommand(sub: string | undefined, url: string, io: Output): Promise<number> {
  if (sub === "create") {
    const made = await createDatabase(url);
    io.out(made ? `created ${redactUrl(url)}` : `already there: ${redactUrl(url)}`);
    return 0;
  }
  if (sub === "drop") {
    const dropped = await dropDatabase(url);
    io.out(dropped ? `dropped ${redactUrl(url)}` : `not there: ${redactUrl(url)}`);
    return 0;
  }
  throw new UsageError(sub === undefined ? "db needs a command: create or drop" : `unknown db command "${sub}"`);
}

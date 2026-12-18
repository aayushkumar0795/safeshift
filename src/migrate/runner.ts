import type pg from "pg";
import { inTransaction, type Queryable } from "../db.js";
import { loadMigrations, type MigrationFile } from "./files.js";

export const MIGRATIONS_TABLE = "safeshift_migrations";

/** Key for pg_advisory_lock, so two runners on one database never apply at the same time. */
const LOCK_KEY = 0x5afe5;

export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
  applied_at: Date;
  duration_ms: number;
}

export type MigrationState = "applied" | "pending" | "changed" | "missing";

export interface MigrationStatus {
  version: number;
  name: string;
  state: MigrationState;
  appliedAt: Date | null;
}

export async function ensureMigrationsTable(client: Queryable): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (
      version      integer PRIMARY KEY,
      name         text NOT NULL,
      checksum     text NOT NULL,
      applied_at   timestamptz NOT NULL DEFAULT now(),
      duration_ms  integer NOT NULL
    )`);
}

export async function appliedMigrations(client: Queryable): Promise<AppliedMigration[]> {
  const exists = await client.query("SELECT to_regclass($1) IS NOT NULL AS ok", [MIGRATIONS_TABLE]);
  if (!exists.rows[0]?.ok) return [];
  const res = await client.query<AppliedMigration>(
    `SELECT version, name, checksum, applied_at, duration_ms FROM ${MIGRATIONS_TABLE} ORDER BY version`,
  );
  return res.rows;
}

/** Joins the files on disk with the rows in the migrations table. */
export function compareMigrations(files: MigrationFile[], applied: AppliedMigration[]): MigrationStatus[] {
  const byVersion = new Map(applied.map((row) => [row.version, row]));
  const statuses: MigrationStatus[] = files.map((file) => {
    const row = byVersion.get(file.version);
    byVersion.delete(file.version);
    if (!row) return { version: file.version, name: file.name, state: "pending", appliedAt: null };
    const state: MigrationState = row.checksum === file.checksum ? "applied" : "changed";
    return { version: file.version, name: file.name, state, appliedAt: row.applied_at };
  });
  for (const row of byVersion.values()) {
    statuses.push({ version: row.version, name: row.name, state: "missing", appliedAt: row.applied_at });
  }
  return statuses.sort((a, b) => a.version - b.version);
}

export async function migrationStatus(client: Queryable, dir: string): Promise<MigrationStatus[]> {
  return compareMigrations(await loadMigrations(dir), await appliedMigrations(client));
}

export interface MigrateOptions {
  /** Stop after this version. Without it every pending migration runs. */
  to?: number;
  /** Called after each migration is applied. */
  onApplied?: (migration: MigrationFile, millis: number) => void;
}

export interface MigrateResult {
  applied: Array<{ version: number; name: string; millis: number }>;
  alreadyApplied: number;
}

/**
 * Applies pending migrations in version order. Each file runs in its own transaction
 * together with its row in the migrations table, so a failed file leaves no trace.
 *
 * It refuses to run when the history is not clean: an applied file that was edited,
 * an applied version whose file is gone, or a new file older than the latest applied one.
 */
export async function migrate(client: pg.Client, dir: string, options: MigrateOptions = {}): Promise<MigrateResult> {
  const files = await loadMigrations(dir);
  await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
  try {
    await ensureMigrationsTable(client);
    const applied = await appliedMigrations(client);
    const statuses = compareMigrations(files, applied);
    const problems = statuses.filter((s) => s.state === "changed" || s.state === "missing");
    if (problems.length > 0) {
      const list = problems.map((p) => `${p.version}_${p.name} (${p.state})`).join(", ");
      throw new Error(`migration history does not match the files: ${list}`);
    }
    const latest = applied.reduce((max, row) => Math.max(max, row.version), 0);
    const pending = files.filter((f) => statuses.find((s) => s.version === f.version)?.state === "pending");
    const late = pending.filter((f) => f.version < latest);
    if (late.length > 0) {
      const list = late.map((f) => f.file).join(", ");
      throw new Error(`new migrations are older than the latest applied version ${latest}: ${list}`);
    }
    const result: MigrateResult = { applied: [], alreadyApplied: applied.length };
    for (const file of pending) {
      if (options.to !== undefined && file.version > options.to) break;
      const started = performance.now();
      await inTransaction(client, async () => {
        try {
          await client.query(file.sql);
        } catch (err) {
          throw new Error(`migration ${file.file} failed: ${(err as Error).message}`, { cause: err });
        }
        const millis = Math.round(performance.now() - started);
        await client.query(
          `INSERT INTO ${MIGRATIONS_TABLE} (version, name, checksum, duration_ms) VALUES ($1, $2, $3, $4)`,
          [file.version, file.name, file.checksum, millis],
        );
      });
      const millis = performance.now() - started;
      result.applied.push({ version: file.version, name: file.name, millis });
      options.onApplied?.(file, millis);
    }
    return result;
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_KEY]);
  }
}

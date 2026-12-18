import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DEFAULT_DATABASE_URL } from "../src/config.js";
import { createDatabase, dropDatabase, withDatabaseName } from "../src/db.js";

/**
 * The server the database tests use. Set SAFESHIFT_TEST_DATABASE_URL (or DATABASE_URL) to
 * point at another server; only the host, port and user are used, never that database.
 */
export function testServerUrl(): string {
  return process.env.SAFESHIFT_TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
}

/** Creates an empty database with a random name and returns its URL and a cleanup. */
export async function throwawayDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `safeshift_test_${process.pid}_${randomBytes(4).toString("hex")}`;
  const url = withDatabaseName(testServerUrl(), name);
  await createDatabase(url);
  return { url, drop: async () => void (await dropDatabase(url)) };
}

/** Writes migration files into a new temporary folder. */
export async function migrationsFolder(files: Record<string, string>): Promise<{ dir: string; remove: () => Promise<void> }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "safeshift-migrations-"));
  for (const [name, sql] of Object.entries(files)) await writeFile(path.join(dir, name), sql);
  return { dir, remove: () => rm(dir, { recursive: true, force: true }) };
}

export function captureOutput(): { out: string[]; err: string[]; io: { out: (l: string) => void; err: (l: string) => void } } {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (l) => out.push(l), err: (l) => err.push(l) } };
}

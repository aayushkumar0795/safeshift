import path from "node:path";
import { fileURLToPath } from "node:url";

/** Used when DATABASE_URL is not set. The user comes from PGUSER or the login name. */
export const DEFAULT_DATABASE_URL = "postgres://localhost:5432/safeshift";

export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env.DATABASE_URL?.trim();
  return fromEnv ? fromEnv : DEFAULT_DATABASE_URL;
}

/** The repo root, found from this file's place in src/ or dist/. */
export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BASE_SCHEMA_FILE = path.join(PROJECT_ROOT, "schema", "base.sql");
export const DEFAULT_MIGRATIONS_DIR = path.join(PROJECT_ROOT, "migrations");

/** Shows a connection URL without its password. */
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.password) parsed.password = "****";
    return parsed.toString();
  } catch {
    return url;
  }
}

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export interface MigrationFile {
  version: number;
  name: string;
  file: string;
  sql: string;
  checksum: string;
}

const FILE_PATTERN = /^(\d+)_([A-Za-z0-9][A-Za-z0-9_-]*)\.sql$/;

/** Reads the version and name from a file name like `0003_add_customer_locale.sql`. */
export function parseMigrationFileName(fileName: string): { version: number; name: string } | null {
  const match = FILE_PATTERN.exec(fileName);
  if (!match) return null;
  const version = Number(match[1]);
  if (!Number.isSafeInteger(version) || version <= 0) return null;
  return { version, name: match[2] as string };
}

export function checksumOf(sql: string): string {
  // Line endings are normalised so a checkout on another system does not look like an edit.
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

/**
 * Loads every `.sql` file in the folder, sorted by version.
 * Other files (a README, for example) are skipped. A `.sql` file with a bad name or two
 * files with the same version are errors, since either would make the order unclear.
 */
export async function loadMigrations(dir: string): Promise<MigrationFile[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const migrations: MigrationFile[] = [];
  const seen = new Map<number, string>();
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".sql")) continue;
    const parsed = parseMigrationFileName(entry.name);
    if (!parsed) {
      throw new Error(`bad migration file name "${entry.name}": expected NNNN_some_name.sql`);
    }
    const other = seen.get(parsed.version);
    if (other) throw new Error(`two migrations have version ${parsed.version}: ${other} and ${entry.name}`);
    seen.set(parsed.version, entry.name);
    const sql = await readFile(path.join(dir, entry.name), "utf8");
    if (sql.trim() === "") throw new Error(`migration ${entry.name} is empty`);
    migrations.push({ ...parsed, file: entry.name, sql, checksum: checksumOf(sql) });
  }
  return migrations.sort((a, b) => a.version - b.version);
}

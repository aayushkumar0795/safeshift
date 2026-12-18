import { afterEach, describe, expect, it } from "vitest";
import { checksumOf, loadMigrations, parseMigrationFileName } from "../src/migrate/files.js";
import { compareMigrations, type AppliedMigration } from "../src/migrate/runner.js";
import { DEFAULT_MIGRATIONS_DIR } from "../src/config.js";
import { migrationsFolder } from "./helpers.js";

describe("parseMigrationFileName", () => {
  it("reads the version and name", () => {
    expect(parseMigrationFileName("0003_add_customer_locale.sql")).toEqual({ version: 3, name: "add_customer_locale" });
    expect(parseMigrationFileName("12_x-y.sql")).toEqual({ version: 12, name: "x-y" });
  });

  it("rejects names that do not fit", () => {
    for (const bad of ["add.sql", "0001.sql", "0001_.sql", "0000_zero.sql", "0001_a b.sql", "0001_a.txt"]) {
      expect(parseMigrationFileName(bad), bad).toBeNull();
    }
  });
});

describe("checksumOf", () => {
  it("ignores Windows line endings", () => {
    expect(checksumOf("SELECT 1;\r\nSELECT 2;\r\n")).toBe(checksumOf("SELECT 1;\nSELECT 2;\n"));
  });

  it("changes when the SQL changes", () => {
    expect(checksumOf("SELECT 1;")).not.toBe(checksumOf("SELECT 2;"));
  });
});

describe("loadMigrations", () => {
  let cleanup: (() => Promise<void>) | undefined;
  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  it("sorts by number, not by text", async () => {
    const folder = await migrationsFolder({
      "10_ten.sql": "SELECT 10;",
      "2_two.sql": "SELECT 2;",
      "1_one.sql": "SELECT 1;",
      "README.md": "not a migration",
    });
    cleanup = folder.remove;
    const files = await loadMigrations(folder.dir);
    expect(files.map((f) => f.version)).toEqual([1, 2, 10]);
  });

  it("refuses two files with one version", async () => {
    const folder = await migrationsFolder({ "0001_a.sql": "SELECT 1;", "1_b.sql": "SELECT 1;" });
    cleanup = folder.remove;
    await expect(loadMigrations(folder.dir)).rejects.toThrow(/two migrations have version 1/);
  });

  it("refuses a badly named or empty file", async () => {
    const bad = await migrationsFolder({ "first.sql": "SELECT 1;" });
    await expect(loadMigrations(bad.dir)).rejects.toThrow(/bad migration file name/);
    await bad.remove();
    const empty = await migrationsFolder({ "0001_empty.sql": "  \n" });
    cleanup = empty.remove;
    await expect(loadMigrations(empty.dir)).rejects.toThrow(/is empty/);
  });

  it("loads the example migrations that ship with the repo", async () => {
    const files = await loadMigrations(DEFAULT_MIGRATIONS_DIR);
    expect(files.length).toBeGreaterThan(0);
    expect(files.map((f) => f.version)).toEqual(files.map((_, i) => i + 1));
  });
});

describe("compareMigrations", () => {
  const file = (version: number, sql: string) => ({
    version, name: `m${version}`, file: `${version}_m${version}.sql`, sql, checksum: checksumOf(sql),
  });
  const row = (version: number, sql: string): AppliedMigration => ({
    version, name: `m${version}`, checksum: checksumOf(sql), applied_at: new Date(0), duration_ms: 1,
  });

  it("marks each migration applied, pending, changed or missing", () => {
    const statuses = compareMigrations(
      [file(1, "a"), file(2, "b-edited"), file(4, "d")],
      [row(1, "a"), row(2, "b"), row(3, "c")],
    );
    expect(statuses.map((s) => [s.version, s.state])).toEqual([
      [1, "applied"],
      [2, "changed"],
      [3, "missing"],
      [4, "pending"],
    ]);
  });
});

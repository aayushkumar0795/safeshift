import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_MIGRATIONS_DIR } from "../src/config.js";
import { resetPublicSchema, withClient } from "../src/db.js";
import { migrate, migrationStatus, MIGRATIONS_TABLE } from "../src/migrate/runner.js";
import { seedDatabase } from "../src/seed/insert.js";
import { migrationsFolder, throwawayDatabase } from "./helpers.js";

describe("migrate", () => {
  let db: Awaited<ReturnType<typeof throwawayDatabase>>;
  const folders: Array<() => Promise<void>> = [];

  beforeAll(async () => {
    db = await throwawayDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });
  afterEach(async () => {
    await withClient(db.url, (c) => resetPublicSchema(c));
    for (const remove of folders.splice(0)) await remove();
  });

  async function folder(files: Record<string, string>): Promise<string> {
    const f = await migrationsFolder(files);
    folders.push(f.remove);
    return f.dir;
  }

  it("applies pending migrations in order and records them", async () => {
    const dir = await folder({
      "1_create.sql": "CREATE TABLE notes (id int PRIMARY KEY);",
      "2_add.sql": "ALTER TABLE notes ADD COLUMN body text;",
    });
    await withClient(db.url, async (c) => {
      const result = await migrate(c, dir);
      expect(result.applied.map((m) => m.version)).toEqual([1, 2]);
      const rows = await c.query(`SELECT version, name FROM ${MIGRATIONS_TABLE} ORDER BY version`);
      expect(rows.rows).toEqual([{ version: 1, name: "create" }, { version: 2, name: "add" }]);
      await c.query("INSERT INTO notes (id, body) VALUES (1, 'x')");
    });
  });

  it("does nothing the second time", async () => {
    const dir = await folder({ "1_create.sql": "CREATE TABLE notes (id int);" });
    await withClient(db.url, async (c) => {
      await migrate(c, dir);
      const again = await migrate(c, dir);
      expect(again).toEqual({ applied: [], alreadyApplied: 1 });
    });
  });

  it("stops at --to", async () => {
    const dir = await folder({
      "1_a.sql": "CREATE TABLE a (id int);",
      "2_b.sql": "CREATE TABLE b (id int);",
      "3_c.sql": "CREATE TABLE c (id int);",
    });
    await withClient(db.url, async (c) => {
      const result = await migrate(c, dir, { to: 2 });
      expect(result.applied.map((m) => m.version)).toEqual([1, 2]);
      const states = (await migrationStatus(c, dir)).map((s) => s.state);
      expect(states).toEqual(["applied", "applied", "pending"]);
    });
  });

  it("rolls back a failed migration and keeps the ones before it", async () => {
    const dir = await folder({
      "1_ok.sql": "CREATE TABLE ok (id int);",
      "2_bad.sql": "CREATE TABLE half (id int);\nSELECT * FROM no_such_table;",
    });
    await withClient(db.url, async (c) => {
      await expect(migrate(c, dir)).rejects.toThrow(/2_bad\.sql failed: relation "no_such_table" does not exist/);
      const res = await c.query("SELECT to_regclass('ok') IS NOT NULL AS ok, to_regclass('half') IS NULL AS gone");
      expect(res.rows[0]).toEqual({ ok: true, gone: true });
      expect((await migrationStatus(c, dir)).map((s) => s.state)).toEqual(["applied", "pending"]);
    });
  });

  it("refuses to run when an applied file was edited", async () => {
    const first = await folder({ "1_a.sql": "CREATE TABLE a (id int);" });
    const edited = await folder({ "1_a.sql": "CREATE TABLE a (id bigint);", "2_b.sql": "CREATE TABLE b (id int);" });
    await withClient(db.url, async (c) => {
      await migrate(c, first);
      await expect(migrate(c, edited)).rejects.toThrow(/1_a \(changed\)/);
      const res = await c.query("SELECT to_regclass('b') AS b");
      expect(res.rows[0]).toEqual({ b: null });
    });
  });

  it("refuses to run when an applied file is gone", async () => {
    const first = await folder({ "1_a.sql": "CREATE TABLE a (id int);" });
    const later = await folder({ "2_b.sql": "CREATE TABLE b (id int);" });
    await withClient(db.url, async (c) => {
      await migrate(c, first);
      await expect(migrate(c, later)).rejects.toThrow(/1_a \(missing\)/);
    });
  });

  it("refuses a new file older than the latest applied one", async () => {
    const first = await folder({ "1_a.sql": "CREATE TABLE a (id int);", "3_c.sql": "CREATE TABLE c (id int);" });
    const withGap = await folder({
      "1_a.sql": "CREATE TABLE a (id int);",
      "2_b.sql": "CREATE TABLE b (id int);",
      "3_c.sql": "CREATE TABLE c (id int);",
    });
    await withClient(db.url, async (c) => {
      await migrate(c, first);
      await expect(migrate(c, withGap)).rejects.toThrow(/older than the latest applied version 3: 2_b\.sql/);
    });
  });

  it("lets only one runner apply at a time", async () => {
    const dir = await folder({
      "1_slow.sql": "SELECT pg_sleep(0.3); CREATE TABLE slow (id int);",
      "2_next.sql": "CREATE TABLE next_one (id int);",
    });
    const [r1, r2] = await Promise.all([
      withClient(db.url, (c) => migrate(c, dir)),
      withClient(db.url, (c) => migrate(c, dir)),
    ]);
    // Whichever got the lock first applied both files; the other found nothing to do.
    expect(r1.applied.length + r2.applied.length).toBe(2);
  });

  it("applies the example migrations to a seeded help desk", async () => {
    await withClient(db.url, async (c) => {
      await seedDatabase(c, 1, 0.02);
      const result = await migrate(c, DEFAULT_MIGRATIONS_DIR);
      expect(result.applied.length).toBeGreaterThan(0);
      const statuses = await migrationStatus(c, DEFAULT_MIGRATIONS_DIR);
      expect(statuses.every((s) => s.state === "applied")).toBe(true);
      const cols = await c.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'tickets' AND column_name = 'channel'");
      expect(cols.rowCount).toBe(1);
    });
  });
});

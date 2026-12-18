import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main } from "../src/commands.js";
import { databaseExists, withDatabaseName } from "../src/db.js";
import { captureOutput, migrationsFolder, testServerUrl, throwawayDatabase } from "./helpers.js";

describe("cli without a database", () => {
  it("prints help", async () => {
    const cap = captureOutput();
    expect(await main(["--help"], cap.io)).toBe(0);
    expect(cap.out.join("\n")).toContain("Usage: safeshift <command>");
    const none = captureOutput();
    expect(await main([], none.io)).toBe(0);
  });

  it("rejects an unknown command or option with code 2", async () => {
    const cap = captureOutput();
    expect(await main(["frobnicate"], cap.io)).toBe(2);
    expect(cap.err.join("\n")).toContain('unknown command "frobnicate"');
    const opt = captureOutput();
    expect(await main(["seed", "--colour"], opt.io)).toBe(2);
  });

  it("checks number options", async () => {
    const cap = captureOutput();
    expect(await main(["load", "--workers", "two"], cap.io)).toBe(2);
    expect(cap.err.join("\n")).toContain("--workers must be a whole number");
    const scale = captureOutput();
    expect(await main(["seed", "--scale", "0"], scale.io)).toBe(2);
  });

  it("reports a connection failure as an error, not a crash", async () => {
    const cap = captureOutput();
    const code = await main(["migrate", "status", "--database-url", "postgres://127.0.0.1:1/nothing"], cap.io);
    expect(code).toBe(1);
    expect(cap.err.join("\n")).toMatch(/^error: /);
  });
});

describe("cli against a real database", () => {
  let db: Awaited<ReturnType<typeof throwawayDatabase>>;

  beforeAll(async () => {
    db = await throwawayDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  it("creates and drops a database", async () => {
    const url = withDatabaseName(testServerUrl(), `safeshift_cli_${process.pid}`);
    const env = { DATABASE_URL: url };
    const made = captureOutput();
    expect(await main(["db", "create"], made.io, env)).toBe(0);
    expect(made.out[0]).toMatch(/^created /);
    expect(await databaseExists(url)).toBe(true);
    const again = captureOutput();
    expect(await main(["db", "create"], again.io, env)).toBe(0);
    expect(again.out[0]).toMatch(/^already there/);
    expect(await main(["db", "drop"], captureOutput().io, env)).toBe(0);
    expect(await databaseExists(url)).toBe(false);
  });

  it("seeds, migrates and runs load end to end", async () => {
    const env = { DATABASE_URL: db.url };
    const seed = captureOutput();
    expect(await main(["seed", "--seed", "5", "--scale", "0.05"], seed.io, env)).toBe(0);
    const seedText = seed.out.join("\n");
    expect(seedText).toMatch(/tickets\s+500/);
    expect(seedText).toMatch(/fingerprint: [0-9a-f]{32}/);

    const before = captureOutput();
    expect(await main(["migrate", "status"], before.io, env)).toBe(0);
    expect(before.out.join("\n")).toMatch(/1\s+add_ticket_channel\s+pending/);

    const mig = captureOutput();
    expect(await main(["migrate"], mig.io, env)).toBe(0);
    expect(mig.out.join("\n")).toContain("applied 0001_add_ticket_channel.sql");
    const again = captureOutput();
    expect(await main(["migrate"], again.io, env)).toBe(0);
    expect(again.out.join("\n")).toMatch(/nothing to apply/);

    const load = captureOutput();
    expect(await main(["load", "--workers", "2", "--duration", "1", "--json"], load.io, env)).toBe(0);
    const report = JSON.parse(load.out.join("\n"));
    expect(report.errors).toBe(0);
    expect(report.ok).toBeGreaterThan(0);

    const text = captureOutput();
    expect(await main(["load", "--workers", "1", "--duration", "0.5"], text.io, env)).toBe(0);
    expect(text.out.join("\n")).toMatch(/^all\s+\d+\s+0/m);
  });

  it("exits 1 from migrate status when history and files disagree", async () => {
    const env = { DATABASE_URL: db.url };
    const first = await migrationsFolder({ "1_a.sql": "CREATE TABLE cli_a (id int);" });
    const edited = await migrationsFolder({ "1_a.sql": "CREATE TABLE cli_a (id bigint);" });
    try {
      expect(await main(["seed", "--scale", "0.01"], captureOutput().io, env)).toBe(0);
      expect(await main(["migrate", "--dir", first.dir], captureOutput().io, env)).toBe(0);
      const status = captureOutput();
      expect(await main(["migrate", "status", "--dir", edited.dir], status.io, env)).toBe(1);
      expect(status.out.join("\n")).toMatch(/1\s+a\s+changed/);
      const run = captureOutput();
      expect(await main(["migrate", "--dir", edited.dir], run.io, env)).toBe(1);
      expect(run.err.join("\n")).toContain("does not match the files");
    } finally {
      await first.remove();
      await edited.remove();
    }
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withClient } from "../src/db.js";
import { generateSeedData, rowCounts } from "../src/seed/generate.js";
import { databaseFingerprint, insertRows, seedDatabase } from "../src/seed/insert.js";
import { throwawayDatabase } from "./helpers.js";

describe("seedDatabase", () => {
  let a: Awaited<ReturnType<typeof throwawayDatabase>>;
  let b: Awaited<ReturnType<typeof throwawayDatabase>>;

  beforeAll(async () => {
    [a, b] = await Promise.all([throwawayDatabase(), throwawayDatabase()]);
  });
  afterAll(async () => {
    await Promise.all([a?.drop(), b?.drop()]);
  });

  it("creates the schema and inserts every generated row", async () => {
    const expected = rowCounts(generateSeedData(7, 0.05));
    await withClient(a.url, async (client) => {
      const result = await seedDatabase(client, 7, 0.05);
      expect(result.counts).toEqual(expected);
      const res = await client.query<{ tickets: number; comments: number; ticket_tags: number }>(
        `SELECT (SELECT count(*)::int FROM tickets) AS tickets,
                (SELECT count(*)::int FROM comments) AS comments,
                (SELECT count(*)::int FROM ticket_tags) AS ticket_tags`,
      );
      expect(res.rows[0]).toEqual({ tickets: expected.tickets, comments: expected.comments, ticket_tags: expected.ticketTags });
    });
  });

  it("gives the same fingerprint for the same seed in two databases", async () => {
    const fpA = await withClient(a.url, async (c) => {
      await seedDatabase(c, 11, 0.05);
      return databaseFingerprint(c);
    });
    const fpB = await withClient(b.url, async (c) => {
      await seedDatabase(c, 11, 0.05);
      return databaseFingerprint(c);
    });
    expect(fpA).toMatch(/^[0-9a-f]{32}$/);
    expect(fpA).toBe(fpB);
  });

  it("gives a different fingerprint for another seed", async () => {
    const fp11 = await withClient(a.url, async (c) => {
      await seedDatabase(c, 11, 0.05);
      return databaseFingerprint(c);
    });
    const fp12 = await withClient(b.url, async (c) => {
      await seedDatabase(c, 12, 0.05);
      return databaseFingerprint(c);
    });
    expect(fp11).not.toBe(fp12);
  });

  it("wipes earlier data on a second seed", async () => {
    await withClient(a.url, async (c) => {
      await seedDatabase(c, 1, 0.05);
      await c.query("CREATE TABLE leftover (id int)");
      await seedDatabase(c, 1, 0.02);
      const res = await c.query("SELECT to_regclass('leftover') AS t, (SELECT count(*)::int FROM tickets) AS n");
      expect(res.rows[0]).toEqual({ t: null, n: 200 });
    });
  });

  it("lets the app add comments after seeding", async () => {
    await withClient(a.url, async (c) => {
      await seedDatabase(c, 1, 0.02);
      const res = await c.query<{ id: string }>(
        "INSERT INTO comments (ticket_id, author_customer_id, body, created_at) VALUES (1, 1, 'hi', now()) RETURNING id",
      );
      const max = await c.query<{ n: number }>("SELECT count(*)::int AS n FROM comments");
      expect(Number(res.rows[0]!.id)).toBe(max.rows[0]!.n);
    });
  });

  it("splits large inserts into several statements", async () => {
    await withClient(a.url, async (c) => {
      await c.query("CREATE TEMP TABLE wide (a int, b int, c int)");
      const rows = Array.from({ length: 25_000 }, (_, i) => [i, i, i]);
      expect(await insertRows(c, "wide", ["a", "b", "c"], rows)).toBe(25_000);
    });
  });
});

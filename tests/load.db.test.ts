import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withClient } from "../src/db.js";
import { runLoad } from "../src/load/runner.js";
import { HELPDESK_WORKLOAD, loadWorkloadContext, type WorkloadQuery } from "../src/load/workload.js";
import { seedDatabase } from "../src/seed/insert.js";
import { throwawayDatabase } from "./helpers.js";

describe("load", () => {
  let db: Awaited<ReturnType<typeof throwawayDatabase>>;

  beforeAll(async () => {
    db = await throwawayDatabase();
    await withClient(db.url, (c) => seedDatabase(c, 3, 0.05));
  });
  afterAll(async () => {
    await db?.drop();
  });

  it("reads id ranges from the seeded data", async () => {
    const ctx = await withClient(db.url, (c) => loadWorkloadContext(c));
    expect(ctx.maxTicketId).toBe(500);
    expect(ctx.teamCount).toBe(8);
    expect(ctx.tagNames).toContain("refund");
  });

  it("refuses an empty database", async () => {
    const empty = await throwawayDatabase();
    try {
      await withClient(empty.url, async (c) => {
        await expect(loadWorkloadContext(c)).rejects.toThrow();
      });
    } finally {
      await empty.drop();
    }
  });

  it("runs every query with no errors", async () => {
    const report = await runLoad({ url: db.url, workers: 3, durationSeconds: 1.5, seed: 1 });
    expect(report.errors).toBe(0);
    expect(report.ok).toBeGreaterThan(50);
    expect(report.durationSeconds).toBeGreaterThanOrEqual(1.5);
    expect(report.durationSeconds).toBeLessThan(5);
    expect(report.queries.map((q) => q.name)).toEqual(HELPDESK_WORKLOAD.map((q) => q.name));
    for (const q of report.queries) expect(q.ok, q.name).toBeGreaterThan(0);
    expect(report.latency.count).toBe(report.ok);
    expect(report.latency.p50).toBeLessThanOrEqual(report.latency.p95);
    expect(report.latency.p95).toBeLessThanOrEqual(report.latency.p99);
    expect(report.latency.p99).toBeLessThanOrEqual(report.latency.max);
  });

  it("counts failed queries by SQLSTATE and keeps going", async () => {
    const queries: WorkloadQuery[] = [
      { name: "good", weight: 1, sql: "SELECT 1", params: () => [] },
      { name: "missing_table", weight: 1, sql: "SELECT * FROM no_such_table", params: () => [] },
    ];
    const report = await runLoad({ url: db.url, workers: 2, durationSeconds: 0.5, seed: 1, queries });
    const good = report.queries.find((q) => q.name === "good")!;
    const bad = report.queries.find((q) => q.name === "missing_table")!;
    expect(good.ok).toBeGreaterThan(0);
    expect(good.errors).toBe(0);
    expect(bad.ok).toBe(0);
    expect(bad.errors).toBeGreaterThan(0);
    expect(bad.errorCodes).toEqual([{ code: "42P01", count: bad.errors, example: expect.stringContaining("no_such_table") }]);
  });

  it("applies the statement timeout", async () => {
    const queries: WorkloadQuery[] = [{ name: "sleepy", weight: 1, sql: "SELECT pg_sleep(1)", params: () => [] }];
    const report = await runLoad({ url: db.url, workers: 1, durationSeconds: 0.3, seed: 1, queries, statementTimeoutMs: 50 });
    expect(report.queries[0]!.errorCodes[0]?.code).toBe("57014");
  });

  it("sends the same queries in the same order for the same seed", async () => {
    // Record which query each pick chose. Runs differ in length, so compare the common start.
    const recorder = () => {
      const order: string[] = [];
      const queries: WorkloadQuery[] = HELPDESK_WORKLOAD.map((q) => ({
        ...q,
        sql: "SELECT 1",
        params: () => {
          order.push(q.name);
          return [];
        },
      }));
      return { queries, order };
    };
    const a = recorder();
    const b = recorder();
    const c = recorder();
    await runLoad({ url: db.url, workers: 1, durationSeconds: 0.3, seed: 5, queries: a.queries });
    await runLoad({ url: db.url, workers: 1, durationSeconds: 0.3, seed: 5, queries: b.queries });
    await runLoad({ url: db.url, workers: 1, durationSeconds: 0.3, seed: 6, queries: c.queries });
    const n = Math.min(a.order.length, b.order.length, c.order.length);
    expect(n).toBeGreaterThan(20);
    expect(a.order.slice(0, n)).toEqual(b.order.slice(0, n));
    expect(a.order.slice(0, n)).not.toEqual(c.order.slice(0, n));
  });

  it("rejects bad options before connecting", async () => {
    await expect(runLoad({ url: db.url, workers: 0, durationSeconds: 1, seed: 1 })).rejects.toThrow(RangeError);
    await expect(runLoad({ url: db.url, workers: 1, durationSeconds: 0, seed: 1 })).rejects.toThrow(RangeError);
    await expect(runLoad({ url: db.url, workers: 1, durationSeconds: 1, seed: 1, queries: [] })).rejects.toThrow(RangeError);
  });
});

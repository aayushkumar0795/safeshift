import { describe, expect, it } from "vitest";
import { formatLoadReport, table } from "../src/load/format.js";
import type { LoadReport } from "../src/load/runner.js";

describe("table", () => {
  it("pads columns to the widest cell", () => {
    const text = table(["name", "n"], [["a", "1"], ["longer", "100"]]);
    expect(text.split("\n")).toEqual(["name      n", "------  ---", "a         1", "longer  100"]);
  });
});

describe("formatLoadReport", () => {
  const latency = { count: 3, mean: 2, p50: 1.234, p95: 12.34, p99: 123.4, max: 150 };
  const report: LoadReport = {
    workers: 2,
    seed: 1,
    durationSeconds: 1.02,
    ok: 3,
    errors: 1,
    throughput: 2.94,
    latency,
    queries: [
      {
        name: "ticket_by_id",
        ok: 3,
        errors: 1,
        errorCodes: [{ code: "57014", count: 1, example: "canceling statement due to statement timeout" }],
        latency,
      },
    ],
  };

  it("shows a row per query, a total and the errors", () => {
    const text = formatLoadReport(report);
    expect(text).toContain("2 workers for 1.0 s, seed 1");
    expect(text).toMatch(/ticket_by_id\s+3\s+1\s+1\.23\s+12\.3\s+123\s+150/);
    expect(text).toMatch(/^all\s+3\s+1/m);
    expect(text).toContain("throughput: 3 queries/s");
    expect(text).toContain("ticket_by_id: 1 x 57014");
  });
});

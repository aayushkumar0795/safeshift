import { describe, expect, it } from "vitest";
import { percentile, QueryTally, summarize } from "../src/load/stats.js";

describe("percentile", () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1);

  it("uses the nearest rank", () => {
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile(values, 99)).toBe(99);
    expect(percentile([1, 2, 3, 4], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4], 51)).toBe(3);
  });

  it("handles the ends and an empty list", () => {
    expect(percentile(values, 0)).toBe(1);
    expect(percentile(values, 100)).toBe(100);
    expect(percentile([], 50)).toBe(0);
    expect(percentile([7], 99)).toBe(7);
  });
});

describe("summarize", () => {
  it("sorts by number, not as text", () => {
    const s = summarize([10, 9, 100, 2]);
    expect(s.max).toBe(100);
    expect(s.p50).toBe(9);
    expect(s.mean).toBeCloseTo(30.25);
    expect(s.count).toBe(4);
  });

  it("gives zeros for no values", () => {
    expect(summarize([])).toEqual({ count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 });
  });
});

describe("QueryTally", () => {
  it("counts errors by code and keeps the first message", () => {
    const t = new QueryTally();
    t.recordOk(1.5);
    t.recordError("40P01", "deadlock detected");
    t.recordError("40P01", "deadlock detected again");
    t.recordError("57014", "canceling statement due to statement timeout");
    expect(t.ok).toBe(1);
    expect(t.errors).toBe(3);
    expect(t.errorCodes.get("40P01")).toEqual({ count: 2, example: "deadlock detected" });
  });

  it("merges two tallies", () => {
    const a = new QueryTally();
    const b = new QueryTally();
    a.recordOk(1);
    b.recordOk(2);
    b.recordError("57014", "timeout");
    a.merge(b);
    expect(a.ok).toBe(2);
    expect(a.latencies).toEqual([1, 2]);
    expect(a.errorCodes.get("57014")?.count).toBe(1);
  });
});

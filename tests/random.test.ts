import { describe, expect, it } from "vitest";
import { Random } from "../src/random.js";

describe("Random", () => {
  it("gives the same sequence for the same seed", () => {
    const a = new Random(42);
    const b = new Random(42);
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it("gives different sequences for neighbouring seeds", () => {
    const a = new Random(1);
    const b = new Random(2);
    expect(a.next()).not.toEqual(b.next());
  });

  it("keeps next() in [0, 1)", () => {
    const rng = new Random(7);
    for (let i = 0; i < 10_000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("int() covers both ends of the range and nothing outside", () => {
    const rng = new Random(3);
    const seen = new Set<number>();
    for (let i = 0; i < 2_000; i++) seen.add(rng.int(1, 6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("int() rejects a bad range", () => {
    const rng = new Random(3);
    expect(() => rng.int(5, 1)).toThrow(RangeError);
    expect(() => rng.int(0.5, 2)).toThrow(RangeError);
  });

  it("weighted() follows the weights roughly", () => {
    const rng = new Random(11);
    const items = [{ v: "a", w: 9 }, { v: "b", w: 1 }];
    let a = 0;
    for (let i = 0; i < 10_000; i++) if (rng.weighted(items, (x) => x.w).v === "a") a++;
    expect(a / 10_000).toBeGreaterThan(0.87);
    expect(a / 10_000).toBeLessThan(0.93);
  });

  it("weighted() never picks a zero-weight item", () => {
    const rng = new Random(5);
    const items = [{ v: "a", w: 0 }, { v: "b", w: 1 }];
    for (let i = 0; i < 1_000; i++) expect(rng.weighted(items, (x) => x.w).v).toBe("b");
  });

  it("sample() picks distinct items", () => {
    const rng = new Random(9);
    const picked = rng.sample([1, 2, 3, 4, 5, 6, 7, 8], 5);
    expect(picked).toHaveLength(5);
    expect(new Set(picked).size).toBe(5);
    expect(rng.sample([1, 2], 5)).toHaveLength(2);
  });

  it("pick() refuses an empty list", () => {
    expect(() => new Random(1).pick([])).toThrow(RangeError);
  });

  it("fork() is repeatable and differs by label", () => {
    const x1 = new Random(4).fork(1).next();
    const x2 = new Random(4).fork(1).next();
    const y = new Random(4).fork(2).next();
    expect(x1).toEqual(x2);
    expect(x1).not.toEqual(y);
  });
});

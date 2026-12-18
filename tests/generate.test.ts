import { describe, expect, it } from "vitest";
import { DATA_EPOCH, generateSeedData, rowCounts, sizesFor } from "../src/seed/generate.js";

describe("sizesFor", () => {
  it("gives about 10,000 tickets at scale 1", () => {
    const sizes = sizesFor(1);
    expect(sizes.tickets).toBe(10_000);
    expect(sizes.customers).toBe(2_000);
  });

  it("never drops below one row or one agent per team", () => {
    const sizes = sizesFor(0.0001);
    expect(sizes.tickets).toBe(1);
    expect(sizes.agents).toBeGreaterThanOrEqual(sizes.teams);
  });

  it("rejects a scale of zero or below", () => {
    expect(() => sizesFor(0)).toThrow(RangeError);
    expect(() => sizesFor(-1)).toThrow(RangeError);
    expect(() => sizesFor(Number.NaN)).toThrow(RangeError);
  });
});

describe("generateSeedData", () => {
  const data = generateSeedData(42, 0.1);

  it("is the same for the same seed", () => {
    expect(generateSeedData(42, 0.1)).toEqual(data);
  });

  it("differs for another seed", () => {
    const other = generateSeedData(43, 0.1);
    expect(other.tickets.map((t) => t.subject)).not.toEqual(data.tickets.map((t) => t.subject));
  });

  it("does not depend on the current time", () => {
    const latest = Math.max(...data.comments.map((c) => c.created_at.getTime()));
    // Fixed epoch plus at most about two years of made-up activity.
    expect(latest).toBeLessThan(DATA_EPOCH + 2 * 365 * 24 * 3600 * 1000);
  });

  it("gives every table rows", () => {
    for (const [table, n] of Object.entries(rowCounts(data))) expect(n, table).toBeGreaterThan(0);
  });

  it("only points at rows that exist", () => {
    const teams = new Set(data.teams.map((t) => t.id));
    const agents = new Map(data.agents.map((a) => [a.id, a]));
    const customers = new Set(data.customers.map((c) => c.id));
    const tickets = new Set(data.tickets.map((t) => t.id));
    const tags = new Set(data.tags.map((t) => t.id));
    for (const a of data.agents) expect(teams.has(a.team_id)).toBe(true);
    for (const t of data.tickets) {
      expect(customers.has(t.customer_id)).toBe(true);
      expect(teams.has(t.team_id)).toBe(true);
      if (t.assignee_id !== null) expect(agents.get(t.assignee_id)?.team_id).toBe(t.team_id);
    }
    for (const c of data.comments) expect(tickets.has(c.ticket_id)).toBe(true);
    for (const tt of data.ticketTags) {
      expect(tickets.has(tt.ticket_id)).toBe(true);
      expect(tags.has(tt.tag_id)).toBe(true);
    }
  });

  it("keeps unique columns unique", () => {
    expect(new Set(data.agents.map((a) => a.email)).size).toBe(data.agents.length);
    expect(new Set(data.customers.map((c) => c.email)).size).toBe(data.customers.length);
    const pairs = data.ticketTags.map((tt) => `${tt.ticket_id}:${tt.tag_id}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("gives each comment exactly one author", () => {
    for (const c of data.comments) expect((c.author_agent_id === null) !== (c.author_customer_id === null)).toBe(true);
  });

  it("keeps time moving forward", () => {
    const tickets = new Map(data.tickets.map((t) => [t.id, t]));
    for (const t of data.tickets) expect(t.updated_at.getTime()).toBeGreaterThan(t.created_at.getTime());
    for (const c of data.comments) {
      expect(c.created_at.getTime()).toBeGreaterThan(tickets.get(c.ticket_id)!.created_at.getTime());
    }
  });

  it("uses made-up example domains for every email", () => {
    for (const p of [...data.agents, ...data.customers]) expect(p.email).toMatch(/@[a-z]+\.example$/);
  });

  it("uses every status and priority", () => {
    expect(new Set(data.tickets.map((t) => t.status))).toEqual(new Set(["open", "pending", "solved", "closed"]));
    expect(new Set(data.tickets.map((t) => t.priority))).toEqual(new Set([1, 2, 3, 4]));
  });
});

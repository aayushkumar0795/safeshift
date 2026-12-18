import type { Queryable } from "../db.js";
import type { Random } from "../random.js";

/** What a running load needs to know about the data to pick real ids and names. */
export interface WorkloadContext {
  maxTicketId: number;
  customerCount: number;
  agentCount: number;
  teamCount: number;
  tagNames: string[];
}

export interface WorkloadQuery {
  name: string;
  /** How often this query runs compared with the others. */
  weight: number;
  sql: string;
  params: (rng: Random, ctx: WorkloadContext) => unknown[];
}

const STATUSES = ["open", "pending", "solved", "closed"] as const;

/**
 * The fixed list of queries the help desk app sends. Mostly reads, as in a real desk:
 * agents open tickets and queues far more often than they write.
 */
export const HELPDESK_WORKLOAD: readonly WorkloadQuery[] = [
  {
    name: "ticket_by_id",
    weight: 30,
    sql: `SELECT t.id, t.subject, t.status, t.priority, c.full_name AS customer
          FROM tickets t JOIN customers c ON c.id = t.customer_id
          WHERE t.id = $1`,
    params: (rng, ctx) => [rng.int(1, ctx.maxTicketId)],
  },
  {
    name: "team_open_queue",
    weight: 15,
    sql: `SELECT id, subject, priority, created_at FROM tickets
          WHERE team_id = $1 AND status = 'open'
          ORDER BY created_at DESC LIMIT 20`,
    params: (rng, ctx) => [rng.int(1, ctx.teamCount)],
  },
  {
    name: "customer_history",
    weight: 12,
    sql: `SELECT id, subject, status, created_at FROM tickets
          WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 10`,
    params: (rng, ctx) => [rng.int(1, ctx.customerCount)],
  },
  {
    name: "ticket_comments",
    weight: 20,
    sql: `SELECT id, author_agent_id, author_customer_id, body, created_at FROM comments
          WHERE ticket_id = $1 ORDER BY created_at`,
    params: (rng, ctx) => [rng.int(1, ctx.maxTicketId)],
  },
  {
    name: "agent_workload",
    weight: 5,
    sql: `SELECT status, count(*)::int AS n FROM tickets WHERE assignee_id = $1 GROUP BY status`,
    params: (rng, ctx) => [rng.int(1, ctx.agentCount)],
  },
  {
    name: "tickets_by_tag",
    weight: 5,
    sql: `SELECT t.id, t.subject FROM ticket_tags tt
          JOIN tags g ON g.id = tt.tag_id
          JOIN tickets t ON t.id = tt.ticket_id
          WHERE g.name = $1 ORDER BY t.id DESC LIMIT 20`,
    params: (rng, ctx) => [rng.pick(ctx.tagNames)],
  },
  {
    name: "add_comment",
    weight: 8,
    sql: `INSERT INTO comments (ticket_id, author_agent_id, body, created_at)
          SELECT id, assignee_id, $2, now() FROM tickets
          WHERE id = $1 AND assignee_id IS NOT NULL`,
    params: (rng, ctx) => [rng.int(1, ctx.maxTicketId), `Load test note ${rng.int(1, 1_000_000)}`],
  },
  {
    name: "set_status",
    weight: 5,
    sql: `UPDATE tickets SET status = $2, updated_at = now() WHERE id = $1`,
    params: (rng, ctx) => [rng.int(1, ctx.maxTicketId), rng.pick(STATUSES)],
  },
];

/** Reads the id ranges and tag names from a seeded database. */
export async function loadWorkloadContext(client: Queryable): Promise<WorkloadContext> {
  const res = await client.query<{ max_ticket: string | null; customers: number; agents: number; teams: number }>(
    `SELECT (SELECT max(id) FROM tickets) AS max_ticket,
            (SELECT count(*)::int FROM customers) AS customers,
            (SELECT count(*)::int FROM agents) AS agents,
            (SELECT count(*)::int FROM teams) AS teams`,
  );
  const row = res.rows[0];
  const tags = await client.query<{ name: string }>("SELECT name FROM tags ORDER BY id");
  const ctx: WorkloadContext = {
    maxTicketId: Number(row?.max_ticket ?? 0),
    customerCount: row?.customers ?? 0,
    agentCount: row?.agents ?? 0,
    teamCount: row?.teams ?? 0,
    tagNames: tags.rows.map((r) => r.name),
  };
  if (ctx.maxTicketId < 1 || ctx.customerCount < 1 || ctx.agentCount < 1 || ctx.teamCount < 1 || ctx.tagNames.length < 1) {
    throw new Error("the database has no help desk data: run `safeshift seed` first");
  }
  return ctx;
}

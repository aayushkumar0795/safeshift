import { readFile } from "node:fs/promises";
import type pg from "pg";
import { BASE_SCHEMA_FILE } from "../config.js";
import { inTransaction, quoteIdent, resetPublicSchema, type Queryable } from "../db.js";
import { generateSeedData, rowCounts, type SeedData } from "./generate.js";

/** PostgreSQL allows at most 65,535 parameters in one statement. */
const MAX_PARAMS = 60_000;

/** Inserts rows with multi-row INSERT statements, as many rows per statement as fit. */
export async function insertRows(
  client: Queryable,
  table: string,
  columns: readonly string[],
  rows: ReadonlyArray<readonly unknown[]>,
): Promise<number> {
  if (columns.length === 0) throw new Error("no columns given");
  const perBatch = Math.max(1, Math.floor(MAX_PARAMS / columns.length));
  const columnList = columns.map(quoteIdent).join(", ");
  let inserted = 0;
  for (let start = 0; start < rows.length; start += perBatch) {
    const batch = rows.slice(start, start + perBatch);
    const params: unknown[] = [];
    const tuples = batch.map((row) => {
      if (row.length !== columns.length) {
        throw new Error(`row for ${table} has ${row.length} values, expected ${columns.length}`);
      }
      const marks = row.map((value) => {
        params.push(value);
        return `$${params.length}`;
      });
      return `(${marks.join(", ")})`;
    });
    const res = await client.query(`INSERT INTO ${quoteIdent(table)} (${columnList}) VALUES ${tuples.join(", ")}`, params);
    inserted += res.rowCount ?? 0;
  }
  return inserted;
}

export async function insertSeedData(client: Queryable, data: SeedData): Promise<void> {
  await insertRows(client, "teams", ["id", "name", "created_at"], data.teams.map((r) => [r.id, r.name, r.created_at]));
  await insertRows(
    client,
    "agents",
    ["id", "team_id", "full_name", "email", "is_active", "created_at"],
    data.agents.map((r) => [r.id, r.team_id, r.full_name, r.email, r.is_active, r.created_at]),
  );
  await insertRows(
    client,
    "customers",
    ["id", "full_name", "email", "company", "created_at"],
    data.customers.map((r) => [r.id, r.full_name, r.email, r.company, r.created_at]),
  );
  await insertRows(
    client,
    "tickets",
    ["id", "customer_id", "team_id", "assignee_id", "subject", "status", "priority", "created_at", "updated_at"],
    data.tickets.map((r) => [
      r.id, r.customer_id, r.team_id, r.assignee_id, r.subject, r.status, r.priority, r.created_at, r.updated_at,
    ]),
  );
  await insertRows(
    client,
    "comments",
    ["id", "ticket_id", "author_agent_id", "author_customer_id", "body", "is_internal", "created_at"],
    data.comments.map((r) => [
      r.id, r.ticket_id, r.author_agent_id, r.author_customer_id, r.body, r.is_internal, r.created_at,
    ]),
  );
  await insertRows(client, "tags", ["id", "name"], data.tags.map((r) => [r.id, r.name]));
  await insertRows(client, "ticket_tags", ["ticket_id", "tag_id"], data.ticketTags.map((r) => [r.ticket_id, r.tag_id]));
  // Comments were given explicit ids, so move the identity past them for rows the app adds later.
  await client.query(
    "SELECT setval(pg_get_serial_sequence('comments', 'id'), GREATEST((SELECT max(id) FROM comments), 1))",
  );
}

export interface SeedResult {
  seed: number;
  scale: number;
  counts: Record<keyof SeedData, number>;
  millis: number;
}

/**
 * Wipes the public schema, creates the base help desk schema and fills it.
 * Everything runs in one transaction, so a failed seed leaves the old database as it was.
 */
export async function seedDatabase(client: pg.Client, seed: number, scale = 1): Promise<SeedResult> {
  const started = performance.now();
  const data = generateSeedData(seed, scale);
  const schemaSql = await readFile(BASE_SCHEMA_FILE, "utf8");
  await inTransaction(client, async () => {
    await resetPublicSchema(client);
    await client.query(schemaSql);
    await insertSeedData(client, data);
  });
  // Fresh statistics so the planner picks the same plans on every run.
  await client.query("ANALYZE");
  return { seed, scale, counts: rowCounts(data), millis: performance.now() - started };
}

/** Tables of the base schema, in the order the fingerprint reads them. */
export const BASE_TABLES = ["teams", "agents", "customers", "tickets", "comments", "tags", "ticket_tags"] as const;

/**
 * An md5 over every row of the base tables, read in key order.
 * Two databases seeded with the same seed and scale have the same fingerprint.
 */
export async function databaseFingerprint(client: Queryable): Promise<string> {
  // Timestamps print in the session time zone, so fix it to keep fingerprints comparable.
  await client.query("SET TIME ZONE 'UTC'");
  const parts: string[] = [];
  for (const table of BASE_TABLES) {
    const orderBy = table === "ticket_tags" ? "ticket_id, tag_id" : "id";
    const res = await client.query<{ hash: string | null }>(
      `SELECT md5(string_agg(t::text, '|' ORDER BY ${orderBy})) AS hash FROM ${quoteIdent(table)} t`,
    );
    parts.push(`${table}:${res.rows[0]?.hash ?? "empty"}`);
  }
  const res = await client.query<{ hash: string }>("SELECT md5($1) AS hash", [parts.join(",")]);
  return res.rows[0]!.hash;
}

import type pg from "pg";
import { connect } from "../db.js";
import { Random } from "../random.js";
import { QueryTally, summarize, type LatencySummary } from "./stats.js";
import { HELPDESK_WORKLOAD, loadWorkloadContext, type WorkloadContext, type WorkloadQuery } from "./workload.js";

export interface LoadOptions {
  url: string;
  workers: number;
  durationSeconds: number;
  seed: number;
  queries?: readonly WorkloadQuery[];
  /** Server-side limit per statement, in milliseconds. 0 means no limit. */
  statementTimeoutMs?: number;
  /** Called about once a second while the load runs. */
  onTick?: (elapsedSeconds: number, ok: number, errors: number) => void;
}

export interface QueryReport {
  name: string;
  ok: number;
  errors: number;
  errorCodes: Array<{ code: string; count: number; example: string }>;
  latency: LatencySummary;
}

export interface LoadReport {
  workers: number;
  seed: number;
  durationSeconds: number;
  ok: number;
  errors: number;
  /** Successful queries per second over the whole run. */
  throughput: number;
  latency: LatencySummary;
  queries: QueryReport[];
}

export function validateLoadOptions(options: LoadOptions): void {
  if (!Number.isInteger(options.workers) || options.workers < 1 || options.workers > 256) {
    throw new RangeError(`workers must be a whole number from 1 to 256, got ${options.workers}`);
  }
  if (!(options.durationSeconds > 0) || options.durationSeconds > 3600) {
    throw new RangeError(`duration must be above 0 and at most 3600 seconds, got ${options.durationSeconds}`);
  }
  if ((options.queries ?? HELPDESK_WORKLOAD).length === 0) throw new RangeError("the workload has no queries");
}

/**
 * Runs the workload from N workers for T seconds. Each worker has its own connection and
 * its own random stream (from the seed and its number) and sends the next query as soon
 * as the last one returns. Errors are counted by their SQLSTATE code and the run goes on.
 */
export async function runLoad(options: LoadOptions): Promise<LoadReport> {
  validateLoadOptions(options);
  const queries = options.queries ?? HELPDESK_WORKLOAD;
  const clients: pg.Client[] = [];
  try {
    for (let i = 0; i < options.workers; i++) {
      const client = await connect(options.url, {
        application_name: `safeshift-load-${i + 1}`,
        statement_timeout: options.statementTimeoutMs ?? 0,
      });
      // A dropped connection shows up as failed queries; without a listener it would crash the process.
      client.on("error", () => undefined);
      clients.push(client);
    }
    const ctx = await loadWorkloadContext(clients[0]!);
    const tallies = clients.map(() => new Map<string, QueryTally>(queries.map((q) => [q.name, new QueryTally()])));

    const started = performance.now();
    const deadline = started + options.durationSeconds * 1000;
    const ticker = options.onTick ? startTicker(options.onTick, started, tallies) : undefined;
    const root = new Random(options.seed);
    try {
      await Promise.all(
        clients.map((client, i) => runWorker(client, root.fork(i), queries, ctx, deadline, tallies[i]!)),
      );
    } finally {
      if (ticker) clearInterval(ticker);
    }
    const elapsed = (performance.now() - started) / 1000;
    return buildReport(options, queries, tallies, elapsed);
  } finally {
    await Promise.all(clients.map((c) => c.end().catch(() => undefined)));
  }
}

async function runWorker(
  client: pg.Client,
  rng: Random,
  queries: readonly WorkloadQuery[],
  ctx: WorkloadContext,
  deadline: number,
  tallies: Map<string, QueryTally>,
): Promise<void> {
  while (performance.now() < deadline) {
    const query = rng.weighted(queries, (q) => q.weight);
    const tally = tallies.get(query.name)!;
    const params = query.params(rng, ctx);
    const t0 = performance.now();
    try {
      await client.query(query.sql, params);
      tally.recordOk(performance.now() - t0);
    } catch (err) {
      const e = err as { code?: string; message?: string };
      tally.recordError(e.code ?? "client", e.message ?? String(err));
    }
  }
}

function startTicker(
  onTick: NonNullable<LoadOptions["onTick"]>,
  started: number,
  tallies: Array<Map<string, QueryTally>>,
): NodeJS.Timeout {
  return setInterval(() => {
    let ok = 0;
    let errors = 0;
    for (const worker of tallies) {
      for (const t of worker.values()) {
        ok += t.ok;
        errors += t.errors;
      }
    }
    onTick((performance.now() - started) / 1000, ok, errors);
  }, 1000);
}

function buildReport(
  options: LoadOptions,
  queries: readonly WorkloadQuery[],
  tallies: Array<Map<string, QueryTally>>,
  elapsed: number,
): LoadReport {
  const all = new QueryTally();
  const reports: QueryReport[] = queries.map((query) => {
    const merged = new QueryTally();
    for (const worker of tallies) merged.merge(worker.get(query.name)!);
    all.merge(merged);
    return {
      name: query.name,
      ok: merged.ok,
      errors: merged.errors,
      errorCodes: [...merged.errorCodes].map(([code, info]) => ({ code, ...info })).sort((a, b) => b.count - a.count),
      latency: summarize(merged.latencies),
    };
  });
  return {
    workers: options.workers,
    seed: options.seed,
    durationSeconds: elapsed,
    ok: all.ok,
    errors: all.errors,
    throughput: elapsed > 0 ? all.ok / elapsed : 0,
    latency: summarize(all.latencies),
    queries: reports,
  };
}

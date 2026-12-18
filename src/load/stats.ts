/** Latency numbers for one query or for a whole run, all in milliseconds. */
export interface LatencySummary {
  count: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export const EMPTY_SUMMARY: LatencySummary = { count: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };

/**
 * Nearest-rank percentile of an already sorted list: the smallest value with at least
 * `p` percent of the values at or below it.
 */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (p <= 0) return sorted[0] as number;
  if (p >= 100) return sorted[sorted.length - 1] as number;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.max(0, rank - 1)] as number;
}

export function summarize(values: readonly number[]): LatencySummary {
  if (values.length === 0) return { ...EMPTY_SUMMARY };
  const sorted = Float64Array.from(values).sort();
  let total = 0;
  for (const v of sorted) total += v;
  const list = Array.from(sorted);
  return {
    count: list.length,
    mean: total / list.length,
    p50: percentile(list, 50),
    p95: percentile(list, 95),
    p99: percentile(list, 99),
    max: list[list.length - 1] as number,
  };
}

/** Collects the outcome of every call to one query. */
export class QueryTally {
  readonly latencies: number[] = [];
  ok = 0;
  errors = 0;
  readonly errorCodes = new Map<string, { count: number; example: string }>();

  recordOk(millis: number): void {
    this.ok++;
    this.latencies.push(millis);
  }

  recordError(code: string, message: string): void {
    this.errors++;
    const seen = this.errorCodes.get(code);
    if (seen) seen.count++;
    else this.errorCodes.set(code, { count: 1, example: message });
  }

  /** Adds another tally's numbers into this one. */
  merge(other: QueryTally): void {
    for (const v of other.latencies) this.latencies.push(v);
    this.ok += other.ok;
    this.errors += other.errors;
    for (const [code, info] of other.errorCodes) {
      const seen = this.errorCodes.get(code);
      if (seen) seen.count += info.count;
      else this.errorCodes.set(code, { ...info });
    }
  }
}

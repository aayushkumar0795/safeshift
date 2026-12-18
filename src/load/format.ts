import type { LoadReport } from "./runner.js";

function ms(value: number): string {
  return value < 10 ? value.toFixed(2) : value < 100 ? value.toFixed(1) : value.toFixed(0);
}

/** Lays out rows as a plain text table with columns padded to the widest cell. */
export function table(header: string[], rows: string[][], rightAlignFrom = 1): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) =>
    cells
      .map((cell, i) => (i >= rightAlignFrom ? cell.padStart(widths[i]!) : cell.padEnd(widths[i]!)))
      .join("  ")
      .trimEnd();
  return [line(header), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

export function formatLoadReport(report: LoadReport): string {
  const rows = report.queries.map((q) => [
    q.name,
    String(q.ok),
    String(q.errors),
    ms(q.latency.p50),
    ms(q.latency.p95),
    ms(q.latency.p99),
    ms(q.latency.max),
  ]);
  rows.push([
    "all",
    String(report.ok),
    String(report.errors),
    ms(report.latency.p50),
    ms(report.latency.p95),
    ms(report.latency.p99),
    ms(report.latency.max),
  ]);
  const lines = [
    `${report.workers} workers for ${report.durationSeconds.toFixed(1)} s, seed ${report.seed}`,
    "",
    table(["query", "ok", "errors", "p50 ms", "p95 ms", "p99 ms", "max ms"], rows),
    "",
    `throughput: ${report.throughput.toFixed(0)} queries/s`,
  ];
  const errors = report.queries.flatMap((q) => q.errorCodes.map((e) => `  ${q.name}: ${e.count} x ${e.code} (${e.example})`));
  if (errors.length > 0) lines.push("errors:", ...errors);
  return lines.join("\n");
}

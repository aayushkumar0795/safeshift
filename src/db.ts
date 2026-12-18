import pg from "pg";

export type Queryable = Pick<pg.Client, "query">;

export async function connect(url: string, options: Partial<pg.ClientConfig> = {}): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url, application_name: "safeshift", ...options });
  await client.connect();
  return client;
}

export async function withClient<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = await connect(url);
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Runs `fn` inside BEGIN / COMMIT and rolls back if it throws. */
export async function inTransaction<T>(client: pg.Client, fn: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    const result = await fn();
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  }
}

/** Splits a URL into the database name and a URL for the server's maintenance database. */
export function splitDatabaseUrl(url: string): { name: string; adminUrl: string } {
  const parsed = new URL(url);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!name) throw new Error(`no database name in ${url}`);
  parsed.pathname = "/postgres";
  return { name, adminUrl: parsed.toString() };
}

export function withDatabaseName(url: string, name: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${encodeURIComponent(name)}`;
  return parsed.toString();
}

export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

export async function databaseExists(url: string): Promise<boolean> {
  const { name, adminUrl } = splitDatabaseUrl(url);
  return withClient(adminUrl, async (client) => {
    const res = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    return (res.rowCount ?? 0) > 0;
  });
}

/** Creates the database named in the URL. Returns false if it was already there. */
export async function createDatabase(url: string): Promise<boolean> {
  const { name, adminUrl } = splitDatabaseUrl(url);
  return withClient(adminUrl, async (client) => {
    const res = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if ((res.rowCount ?? 0) > 0) return false;
    await client.query(`CREATE DATABASE ${quoteIdent(name)}`);
    return true;
  });
}

/** Drops the database named in the URL, closing other sessions on it first. */
export async function dropDatabase(url: string): Promise<boolean> {
  const { name, adminUrl } = splitDatabaseUrl(url);
  return withClient(adminUrl, async (client) => {
    const res = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if ((res.rowCount ?? 0) === 0) return false;
    await client.query(`DROP DATABASE ${quoteIdent(name)} WITH (FORCE)`);
    return true;
  });
}

/** Drops every table, view and function in the public schema and starts it empty. */
export async function resetPublicSchema(client: Queryable): Promise<void> {
  await client.query("DROP SCHEMA IF EXISTS public CASCADE");
  await client.query("CREATE SCHEMA public");
}

import { describe, expect, it } from "vitest";
import { databaseUrl, DEFAULT_DATABASE_URL, redactUrl } from "../src/config.js";
import { quoteIdent, splitDatabaseUrl, withDatabaseName } from "../src/db.js";

describe("databaseUrl", () => {
  it("reads DATABASE_URL and falls back to the default", () => {
    expect(databaseUrl({ DATABASE_URL: "postgres://db:5433/x" })).toBe("postgres://db:5433/x");
    expect(databaseUrl({ DATABASE_URL: "  " })).toBe(DEFAULT_DATABASE_URL);
    expect(databaseUrl({})).toBe(DEFAULT_DATABASE_URL);
  });
});

describe("URL helpers", () => {
  it("splits out the database name and an admin URL", () => {
    expect(splitDatabaseUrl("postgres://u:p@h:5432/desk?sslmode=disable")).toEqual({
      name: "desk",
      adminUrl: "postgres://u:p@h:5432/postgres?sslmode=disable",
    });
    expect(() => splitDatabaseUrl("postgres://h:5432/")).toThrow(/no database name/);
  });

  it("swaps the database name", () => {
    expect(withDatabaseName("postgres://h:5432/a", "b")).toBe("postgres://h:5432/b");
  });

  it("hides the password", () => {
    expect(redactUrl("postgres://u:secret@h/db")).toBe("postgres://u:****@h/db");
    expect(redactUrl("postgres://h/db")).toBe("postgres://h/db");
  });

  it("quotes identifiers", () => {
    expect(quoteIdent('we"ird')).toBe('"we""ird"');
  });
});

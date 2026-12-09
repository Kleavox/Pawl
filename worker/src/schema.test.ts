import { describe, expect, it } from "vitest";

import { migratedDb } from "./oidc/db.testkit";

function columns(table: string): string[] {
  return (
    migratedDb()
      .sqlite.prepare(`SELECT name FROM pragma_table_info('${table}')`)
      .all() as { name: string }[]
  ).map((row) => row.name);
}

describe("the schema", () => {
  it("keeps no column nothing reads or writes", () => {
    expect(columns("users")).not.toContain("name");
    expect(columns("identities")).not.toContain("password_hash");
  });

  it("keeps the columns an account is read by", () => {
    expect(columns("users")).toEqual(
      expect.arrayContaining(["email", "username", "disabled_at"]),
    );
  });
});

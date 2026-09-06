import { describe, it, expect } from "vitest";
import { db } from "./client";
import { sql } from "drizzle-orm";

describe("schema migration", () => {
  it("creates all expected tables", async () => {
    const rows = await db.execute(sql`
      select tablename from pg_tables where schemaname = 'public'
    `);
    const names = rows.map((r) => (r as { tablename: string }).tablename).sort();
    for (const expected of [
      "domains", "addresses", "signatures", "labels", "threads",
      "messages", "message_labels", "attachments", "webhook_events",
    ]) {
      expect(names).toContain(expected);
    }
  });
});

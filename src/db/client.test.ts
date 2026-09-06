import { describe, it, expect } from "vitest";
import { db } from "./client";
import { sql } from "drizzle-orm";

describe("db client", () => {
  it("connects to Postgres", async () => {
    const result = await db.execute(sql`select 1 as one`);
    expect(result[0]).toEqual({ one: 1 });
  });
});

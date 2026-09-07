import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "./client";
import { labels, domains, addresses } from "./schema";
import { SYSTEM_LABEL_NAMES } from "../lib/mail/labels";
import { seedSystemLabels, seedDefaultDomainAndAddress } from "./seed";

describe("seedSystemLabels", () => {
  beforeEach(async () => {
    await db.delete(labels);
  });

  it("creates all system labels on a clean install", async () => {
    await seedSystemLabels();
    const rows = await db.query.labels.findMany();
    expect(rows.map((r) => r.name).sort()).toEqual([...SYSTEM_LABEL_NAMES].sort());
    expect(rows.every((r) => r.isSystem)).toBe(true);
  });

  it("is idempotent: running twice does not duplicate or error", async () => {
    await seedSystemLabels();
    await expect(seedSystemLabels()).resolves.not.toThrow();
    const rows = await db.query.labels.findMany();
    expect(rows).toHaveLength(SYSTEM_LABEL_NAMES.length);
  });
});

describe("seedDefaultDomainAndAddress", () => {
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    await db.delete(domains); // cascades addresses
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("does nothing when MAIL_DOMAIN/MAIL_LOCAL_PART are not set", async () => {
    delete process.env.MAIL_DOMAIN;
    delete process.env.MAIL_LOCAL_PART;
    await seedDefaultDomainAndAddress();
    const rows = await db.query.domains.findMany();
    expect(rows).toHaveLength(0);
  });

  it("provisions a domain and default address from env vars on a clean install", async () => {
    process.env.MAIL_DOMAIN = "m.example.com";
    process.env.MAIL_LOCAL_PART = "hello";
    process.env.MAIL_DISPLAY_NAME = "Hello Team";

    await seedDefaultDomainAndAddress();

    const domain = await db.query.domains.findFirst({ where: eq(domains.hostname, "m.example.com") });
    expect(domain).toBeTruthy();
    expect(domain?.displayName).toBe("Hello Team");

    const address = await db.query.addresses.findFirst({ where: eq(addresses.domainId, domain!.id) });
    expect(address).toMatchObject({ localPart: "hello", displayName: "Hello Team", isDefault: true });
  });

  it("defaults displayName to the hostname when MAIL_DISPLAY_NAME is not set", async () => {
    process.env.MAIL_DOMAIN = "m.example.com";
    process.env.MAIL_LOCAL_PART = "hello";
    delete process.env.MAIL_DISPLAY_NAME;

    await seedDefaultDomainAndAddress();

    const domain = await db.query.domains.findFirst({ where: eq(domains.hostname, "m.example.com") });
    expect(domain?.displayName).toBe("m.example.com");
  });

  it("is idempotent: does not duplicate when a domain already exists", async () => {
    process.env.MAIL_DOMAIN = "m.example.com";
    process.env.MAIL_LOCAL_PART = "hello";

    await seedDefaultDomainAndAddress();
    await expect(seedDefaultDomainAndAddress()).resolves.not.toThrow();

    const rows = await db.query.domains.findMany();
    expect(rows).toHaveLength(1);
  });
});

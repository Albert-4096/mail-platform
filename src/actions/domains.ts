"use server";
import { z } from "zod";
import { asc } from "drizzle-orm";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { domains } from "@/db/schema";

const HOSTNAME_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

const CreateDomainInput = z.object({
  hostname: z.string().min(1).max(255).regex(HOSTNAME_RE, "invalid_hostname"),
  displayName: z.string().min(1).max(100),
}).strict();

export interface DomainSummary {
  id: string;
  hostname: string;
  displayName: string;
}

// Only records a hostname you've already verified for receiving in Resend
// (MX records etc.) — this app never talks to Resend's domain API.
export async function createDomain(input: unknown): Promise<DomainSummary> {
  await requireVerifiedSession();
  const parsed = CreateDomainInput.parse(input);

  try {
    const [domain] = await db.insert(domains).values({
      hostname: parsed.hostname.toLowerCase(),
      displayName: parsed.displayName,
    }).returning();
    return { id: domain!.id, hostname: domain!.hostname, displayName: domain!.displayName };
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === "23505") {
      throw new Error("domain_exists");
    }
    throw err;
  }
}

export async function getDomains(): Promise<DomainSummary[]> {
  await requireVerifiedSession();
  const rows = await db.query.domains.findMany({ orderBy: [asc(domains.createdAt)] });
  return rows.map((d) => ({ id: d.id, hostname: d.hostname, displayName: d.displayName }));
}

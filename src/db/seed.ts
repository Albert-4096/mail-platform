import { db } from "./client";
import { labels, domains, addresses } from "./schema";
import { SYSTEM_LABEL_NAMES } from "../lib/mail/labels";
import { and, eq } from "drizzle-orm";

export async function seedSystemLabels() {
  for (const name of SYSTEM_LABEL_NAMES) {
    const existing = await db.query.labels.findFirst({ where: and(eq(labels.name, name), eq(labels.isSystem, true)) });
    if (!existing) {
      await db.insert(labels).values({ name, isSystem: true });
    }
  }
}

// Provisions a single domain + default send-as address from env vars, so a fresh
// install has something Compose can send from. Only runs on a clean install (no
// domains yet) — safe to call on every container start without duplicating rows.
export async function seedDefaultDomainAndAddress() {
  const hostname = process.env.MAIL_DOMAIN;
  const localPart = process.env.MAIL_LOCAL_PART;
  if (!hostname || !localPart) {
    console.log("MAIL_DOMAIN/MAIL_LOCAL_PART not set, skipping default domain/address provisioning.");
    return;
  }

  const existingDomain = await db.query.domains.findFirst();
  if (existingDomain) return;

  const displayName = process.env.MAIL_DISPLAY_NAME ?? hostname;
  const [domain] = await db.insert(domains).values({ hostname, displayName }).returning();
  await db.insert(addresses).values({
    domainId: domain!.id,
    localPart,
    displayName,
    isDefault: true,
  });
}

if (require.main === module) {
  seedSystemLabels()
    .then(() => seedDefaultDomainAndAddress())
    .then(() => {
      console.log("Seed complete.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}

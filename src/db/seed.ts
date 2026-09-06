import { db } from "./client";
import { labels } from "./schema";
import { SYSTEM_LABEL_NAMES } from "../lib/mail/labels";
import { eq } from "drizzle-orm";

export async function seedSystemLabels() {
  for (const name of SYSTEM_LABEL_NAMES) {
    const existing = await db.query.labels.findFirst({ where: eq(labels.name, name) });
    if (!existing) {
      await db.insert(labels).values({ name, isSystem: true });
    }
  }
}

if (require.main === module) {
  seedSystemLabels()
    .then(() => {
      console.log("System labels seeded.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}

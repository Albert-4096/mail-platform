"use server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { requireVerifiedSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { addresses } from "@/db/schema";

const CreateAddressInput = z.object({
  domainId: z.string().uuid(),
  localPart: z.string().min(1).max(64).regex(/^[a-z0-9._%+-]+$/i, "invalid_local_part"),
  displayName: z.string().min(1).max(100),
  isDefault: z.boolean().optional(),
}).strict();

export interface AddressSummary {
  id: string;
  domainId: string;
  localPart: string;
  displayName: string;
  isDefault: boolean;
}

export async function createAddress(input: unknown): Promise<AddressSummary> {
  await requireVerifiedSession();
  const parsed = CreateAddressInput.parse(input);

  try {
    return await db.transaction(async (tx) => {
      // Only one address should ever be the default (seed.ts and the compose
      // "from" picker both assume a single default), so promoting a new one
      // demotes whichever address held it before.
      if (parsed.isDefault) {
        await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.isDefault, true));
      }
      const [address] = await tx.insert(addresses).values({
        domainId: parsed.domainId,
        localPart: parsed.localPart.toLowerCase(),
        displayName: parsed.displayName,
        isDefault: parsed.isDefault ?? false,
      }).returning();
      return {
        id: address!.id,
        domainId: address!.domainId,
        localPart: address!.localPart,
        displayName: address!.displayName,
        isDefault: address!.isDefault,
      };
    });
  } catch (err) {
    if ((err as { cause?: { code?: string } }).cause?.code === "23505") {
      throw new Error("address_exists");
    }
    throw err;
  }
}

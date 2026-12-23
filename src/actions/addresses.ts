"use server";
import { z } from "zod";
import { inArray } from "drizzle-orm";
import { requireAdminSession } from "@/lib/require-session";
import { db } from "@/db/client";
import { addresses } from "@/db/schema";
import { getUserAddresses } from "@/lib/mail/owners";

const CreateAddressInput = z.object({
  domainId: z.string().uuid(),
  localPart: z.string().min(1).max(64).regex(/^[a-z0-9._%+-]+$/i, "invalid_local_part"),
  displayName: z.string().min(1).max(100),
  isDefault: z.boolean().optional(),
  // Whose mailbox it is. Left out: the admin's own.
  userId: z.string().min(1).optional(),
}).strict();

export interface AddressSummary {
  id: string;
  domainId: string;
  localPart: string;
  displayName: string;
  isDefault: boolean;
}

export async function createAddress(input: unknown): Promise<AddressSummary> {
  const { user } = await requireAdminSession();
  const parsed = CreateAddressInput.parse(input);
  const userId = parsed.userId ?? user.id;
  const siblings = await getUserAddresses(userId);
  const isDefault = parsed.isDefault ?? false;

  try {
    return await db.transaction(async (tx) => {
      // Each user has one default address (the compose "from" picker assumes it), so promoting a new one
      // demotes whichever address held it before.
      if (isDefault && siblings.length > 0) {
        await tx.update(addresses).set({ isDefault: false }).where(inArray(addresses.id, siblings.map((a) => a.id)));
      }
      const [address] = await tx.insert(addresses).values({
        domainId: parsed.domainId,
        localPart: parsed.localPart.toLowerCase(),
        displayName: parsed.displayName,
        isDefault,
        userId,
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

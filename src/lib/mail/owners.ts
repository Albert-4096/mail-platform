import { asc } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/auth-schema";

// The admin is the account from first-run setup, i.e. the oldest one.
export async function getAdminUserId(): Promise<string | null> {
  const first = await db.query.user.findFirst({ columns: { id: true }, orderBy: [asc(user.createdAt)] });
  return first?.id ?? null;
}

export interface OwnedAddress {
  id: string;
  email: string;
  localPart: string;
  hostname: string;
  displayName: string;
  isDefault: boolean;
  canSend: boolean;
  ownerId: string | null;
}

export async function getAllAddresses(): Promise<OwnedAddress[]> {
  const [adminId, rows] = await Promise.all([
    getAdminUserId(),
    db.query.addresses.findMany({ with: { domain: true } }),
  ]);
  return rows.map((a) => ({
    id: a.id,
    email: `${a.localPart}@${a.domain.hostname}`.toLowerCase(),
    localPart: a.localPart,
    hostname: a.domain.hostname,
    displayName: a.displayName,
    isDefault: a.isDefault,
    canSend: a.domain.isActive,
    ownerId: a.userId ?? adminId,
  }));
}

export async function getUserAddresses(userId: string): Promise<OwnedAddress[]> {
  return (await getAllAddresses()).filter((a) => a.ownerId === userId);
}

// The From identity of an outgoing message, or an error if it is not this user's.
export async function getSendingAddress(userId: string, addressId: string): Promise<OwnedAddress> {
  const address = (await getUserAddresses(userId)).find((a) => a.id === addressId);
  if (!address) throw new Error("unknown_address");
  if (!address.canSend) throw new Error("domain_cannot_send");
  return address;
}

// Which mailboxes an inbound message belongs to. Mail to an unregistered address
// at one of our domains (or to nothing we recognize) goes to the admin.
export async function getRecipientUserIds(recipients: string[]): Promise<string[]> {
  const [adminId, all, domainRows] = await Promise.all([
    getAdminUserId(),
    getAllAddresses(),
    db.query.domains.findMany({ columns: { hostname: true } }),
  ]);
  const hostnames = new Set(domainRows.map((d) => d.hostname.toLowerCase()));
  const owners = new Set<string>();
  for (const recipient of recipients) {
    const [local, hostname] = recipient.toLowerCase().split("@");
    if (!hostname || !hostnames.has(hostname)) continue;
    const match = all.find((a) => a.email === `${local}@${hostname}`)
      ?? all.find((a) => a.email === `${local!.split("+")[0]}@${hostname}`);
    const owner = match?.ownerId ?? adminId;
    if (owner) owners.add(owner);
  }
  if (owners.size === 0 && adminId) owners.add(adminId);
  return [...owners];
}

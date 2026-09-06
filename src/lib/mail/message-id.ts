import { randomUUID } from "node:crypto";

export function generateMessageId(domain: string): string {
  return `<${randomUUID()}@${domain}>`;
}

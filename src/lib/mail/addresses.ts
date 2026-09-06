export interface ParsedAddress {
  name?: string;
  email: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email);
}

export function formatAddress(addr: ParsedAddress): string {
  return addr.name ? `${addr.name} <${addr.email}>` : addr.email;
}

export function parseAddressList(input: string): ParsedAddress[] {
  return splitOnUnquotedCommas(input)
    .map((part) => parseSingleAddress(part.trim()))
    .filter((a): a is ParsedAddress => a !== null);
}

function splitOnUnquotedCommas(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  for (const char of input) {
    if (char === '"') inQuotes = !inQuotes;
    if (char === "," && !inQuotes) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current);
  return parts;
}

function parseSingleAddress(part: string): ParsedAddress | null {
  if (!part) return null;
  const angleMatch = part.match(/^"?([^"<]*)"?\s*<([^>]+)>$/);
  if (angleMatch) {
    const name = angleMatch[1]!.trim();
    const email = angleMatch[2]!.trim();
    return isValidEmail(email) ? { name: name || undefined, email } : null;
  }
  return isValidEmail(part) ? { email: part } : null;
}

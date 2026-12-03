// Turns a raw header value like `Mara Chen <mara@example.com>` into the parts
// the UI shows: a display name, the bare address, initials and an avatar hue.

export interface Mailbox {
  name: string;
  email: string;
}

export function parseMailbox(raw: string): Mailbox {
  const match = raw.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (match) {
    const email = match[2]!.trim();
    return { name: match[1]!.trim() || email, email };
  }
  const email = raw.trim();
  return { name: email, email };
}

export function initials(name: string): string {
  const base = name.includes("@") ? name.split("@")[0]! : name;
  const words = base.split(/[\s._-]+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[words.length - 1]![0]!).toUpperCase();
}

// Stable hue per address, so one sender keeps one colour everywhere.
export function avatarHue(email: string): number {
  let hash = 0;
  for (const char of email.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 360;
}

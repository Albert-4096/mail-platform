import { replySubject, forwardSubject, stripSubjectPrefixes } from "./subject";

export interface ThreadableMessage {
  id: string;
  threadId: string;
  messageIdHeader: string;
  referencesHeader: string | null;
  subject: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  createdAt: Date;
}

export interface ReplyHeaders {
  subject: string;
  inReplyTo: string;
  references: string;
}

export function buildReplyHeaders(
  parent: Pick<ThreadableMessage, "subject" | "messageIdHeader" | "referencesHeader">,
): ReplyHeaders {
  const references = parent.referencesHeader
    ? `${parent.referencesHeader} ${parent.messageIdHeader}`
    : parent.messageIdHeader;
  return {
    subject: replySubject(parent.subject),
    inReplyTo: parent.messageIdHeader,
    references,
  };
}

export function buildForwardSubject(parentSubject: string): string {
  return forwardSubject(parentSubject);
}

export interface InboundThreadCandidate {
  inReplyTo: string | null;
  references: string | null;
  subject: string;
  from: string;
  to: string[];
  receivedAt: Date;
}

const LOOKBACK_MS = 1000 * 60 * 60 * 24 * 180; // ~6 months

export function findMatchingThread(
  inbound: InboundThreadCandidate,
  candidates: ThreadableMessage[],
  ownAddresses: Iterable<string>,
): string | null {
  const referencedIds = [
    inbound.inReplyTo,
    ...(inbound.references?.split(/\s+/).filter(Boolean) ?? []),
  ].filter((v): v is string => Boolean(v));

  for (const id of referencedIds) {
    const match = candidates.find((c) => c.messageIdHeader === id);
    if (match) return match.threadId;
  }

  const normalizedSubject = stripSubjectPrefixes(inbound.subject).toLowerCase();
  if (!normalizedSubject) return null;

  // The mailbox's own configured addresses are excluded from both sides before the
  // overlap check: "to" on an inbound message is always the mailbox owner's own
  // address, which is present on virtually every existing thread. Without this
  // exclusion, the overlap check always trivially passes on that shared address —
  // turning the fallback into "any inbound mail with a matching normalized subject
  // joins that thread," letting an attacker who knows a subject line graft a message
  // into an unrelated, legitimate thread. A match now requires an actual external
  // participant in common with the candidate thread.
  const owned = new Set(ownAddresses);
  const participants = new Set([inbound.from, ...inbound.to].filter((a) => !owned.has(a)));
  if (participants.size === 0) return null;

  const fallback = candidates.find((c) => {
    if (stripSubjectPrefixes(c.subject).toLowerCase() !== normalizedSubject) return false;
    const withinWindow = Math.abs(inbound.receivedAt.getTime() - c.createdAt.getTime()) <= LOOKBACK_MS;
    if (!withinWindow) return false;
    const candidateParticipants = new Set(
      [c.fromAddress, ...c.toAddresses, ...c.ccAddresses].filter((a) => !owned.has(a)),
    );
    return [...participants].some((p) => candidateParticipants.has(p));
  });

  return fallback ? fallback.threadId : null;
}

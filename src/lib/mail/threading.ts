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

  const participants = new Set([inbound.from, ...inbound.to]);
  const fallback = candidates.find((c) => {
    if (stripSubjectPrefixes(c.subject).toLowerCase() !== normalizedSubject) return false;
    const withinWindow = Math.abs(inbound.receivedAt.getTime() - c.createdAt.getTime()) <= LOOKBACK_MS;
    if (!withinWindow) return false;
    const candidateParticipants = new Set([c.fromAddress, ...c.toAddresses, ...c.ccAddresses]);
    return [...participants].some((p) => candidateParticipants.has(p));
  });

  return fallback ? fallback.threadId : null;
}

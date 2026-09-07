import { describe, it, expect } from "vitest";
import { buildReplyHeaders, buildForwardSubject, findMatchingThread, type ThreadableMessage } from "./threading";

function makeMessage(overrides: Partial<ThreadableMessage>): ThreadableMessage {
  return {
    id: "msg-1",
    threadId: "thread-1",
    messageIdHeader: "<parent@example.com>",
    referencesHeader: null,
    subject: "Hello",
    fromAddress: "a@example.com",
    toAddresses: ["b@example.com"],
    ccAddresses: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("buildReplyHeaders", () => {
  it("sets In-Reply-To to the parent's Message-Id", () => {
    const headers = buildReplyHeaders({ subject: "Hello", messageIdHeader: "<parent@example.com>", referencesHeader: null });
    expect(headers.inReplyTo).toBe("<parent@example.com>");
    expect(headers.subject).toBe("Re: Hello");
    expect(headers.references).toBe("<parent@example.com>");
  });

  it("appends to an existing References chain", () => {
    const headers = buildReplyHeaders({
      subject: "Re: Hello",
      messageIdHeader: "<second@example.com>",
      referencesHeader: "<first@example.com>",
    });
    expect(headers.references).toBe("<first@example.com> <second@example.com>");
  });
});

describe("buildForwardSubject", () => {
  it("prefixes with Fwd: after stripping existing prefixes", () => {
    expect(buildForwardSubject("Re: Hello")).toBe("Fwd: Hello");
  });
});

describe("findMatchingThread", () => {
  it("matches by In-Reply-To against a candidate's Message-Id", () => {
    const candidates = [makeMessage({ messageIdHeader: "<parent@example.com>", threadId: "thread-A" })];
    const result = findMatchingThread(
      { inReplyTo: "<parent@example.com>", references: null, subject: "Re: Hello", from: "x@example.com", to: ["a@example.com"], receivedAt: new Date() },
      candidates,
      [],
    );
    expect(result).toBe("thread-A");
  });

  it("matches by References when In-Reply-To is absent", () => {
    const candidates = [makeMessage({ messageIdHeader: "<mid@example.com>", threadId: "thread-B" })];
    const result = findMatchingThread(
      { inReplyTo: null, references: "<other@example.com> <mid@example.com>", subject: "Re: Hello", from: "x@example.com", to: ["a@example.com"], receivedAt: new Date() },
      candidates,
      [],
    );
    expect(result).toBe("thread-B");
  });

  it("falls back to normalized subject + overlapping participants within the lookback window", () => {
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-C",
      subject: "Weekly sync",
      fromAddress: "a@example.com",
      toAddresses: ["b@example.com"],
      createdAt: new Date("2026-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Weekly sync",
        from: "b@example.com",
        to: ["a@example.com"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
      [],
    );
    expect(result).toBe("thread-C");
  });

  it("does not fall back across the lookback window", () => {
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-D",
      subject: "Weekly sync",
      fromAddress: "a@example.com",
      toAddresses: ["b@example.com"],
      createdAt: new Date("2020-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Weekly sync",
        from: "b@example.com",
        to: ["a@example.com"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
      [],
    );
    expect(result).toBeNull();
  });

  it("does not fall back when the candidate is created well after the inbound message", () => {
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-E",
      subject: "Weekly sync",
      fromAddress: "a@example.com",
      toAddresses: ["b@example.com"],
      createdAt: new Date("2032-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Weekly sync",
        from: "b@example.com",
        to: ["a@example.com"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
      [],
    );
    expect(result).toBeNull();
  });

  it("returns null when nothing matches, so the caller starts a new thread", () => {
    const result = findMatchingThread(
      { inReplyTo: null, references: null, subject: "Completely new", from: "x@example.com", to: ["y@example.com"], receivedAt: new Date() },
      [],
      [],
    );
    expect(result).toBeNull();
  });

  it("does not graft an inbound message into an unrelated thread via the shared mailbox address alone", () => {
    // Both the inbound message and the candidate share only the mailbox's own address
    // ("me@m.a1024.dev") — no genuine external participant overlap. Without excluding
    // owned addresses from the overlap check, this would incorrectly match on the
    // subject line alone (a thread-injection vector).
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-F",
      subject: "Invoice",
      fromAddress: "someone-else@example.com",
      toAddresses: ["me@m.a1024.dev"],
      createdAt: new Date("2026-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Invoice",
        from: "attacker@example.com",
        to: ["me@m.a1024.dev"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
      ["me@m.a1024.dev"],
    );
    expect(result).toBeNull();
  });

  it("still matches when an actual external participant overlaps, after excluding owned addresses", () => {
    const candidates = [makeMessage({
      messageIdHeader: "<unrelated@example.com>",
      threadId: "thread-G",
      subject: "Invoice",
      fromAddress: "vendor@example.com",
      toAddresses: ["me@m.a1024.dev"],
      createdAt: new Date("2026-01-01T00:00:00Z"),
    })];
    const result = findMatchingThread(
      {
        inReplyTo: null,
        references: null,
        subject: "Re: Invoice",
        from: "vendor@example.com",
        to: ["me@m.a1024.dev"],
        receivedAt: new Date("2026-01-02T00:00:00Z"),
      },
      candidates,
      ["me@m.a1024.dev"],
    );
    expect(result).toBe("thread-G");
  });
});

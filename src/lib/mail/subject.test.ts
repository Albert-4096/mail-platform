import { describe, it, expect } from "vitest";
import { stripSubjectPrefixes, replySubject, forwardSubject } from "./subject";

describe("stripSubjectPrefixes", () => {
  it("strips a single Re: prefix", () => {
    expect(stripSubjectPrefixes("Re: Hello")).toBe("Hello");
  });

  it("strips repeated and mixed-case prefixes", () => {
    expect(stripSubjectPrefixes("re: Fwd: RE: Fw: Hello")).toBe("Hello");
  });

  it("leaves a subject with no prefix untouched", () => {
    expect(stripSubjectPrefixes("Hello")).toBe("Hello");
  });
});

describe("replySubject / forwardSubject", () => {
  it("adds exactly one Re: even to an already-prefixed subject", () => {
    expect(replySubject("Re: Hello")).toBe("Re: Hello");
  });

  it("adds Fwd: after stripping an existing Re:", () => {
    expect(forwardSubject("Re: Hello")).toBe("Fwd: Hello");
  });
});

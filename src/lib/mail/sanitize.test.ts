import { describe, it, expect } from "vitest";
import { sanitizeHtml, blockRemoteImages, allowRemoteImages } from "./sanitize";

describe("sanitizeHtml", () => {
  it("strips script tags", () => {
    expect(sanitizeHtml('<p>Hi</p><script>alert(1)</script>')).not.toContain("script");
  });

  it("strips inline event handlers", () => {
    expect(sanitizeHtml('<img src="x.png" onerror="alert(1)">')).not.toContain("onerror");
  });

  it("keeps ordinary formatting tags", () => {
    expect(sanitizeHtml("<p><strong>Hi</strong></p>")).toContain("<strong>");
  });

  it("strips remote url() references from style attributes", () => {
    const out = sanitizeHtml(
      `<div style="background-image:url('https://evil.example/track.png')">hi</div>`
    );
    expect(out).not.toContain("evil.example");
  });
});

describe("blockRemoteImages / allowRemoteImages", () => {
  it("rewrites a remote img src to data-blocked-src", () => {
    const blocked = blockRemoteImages('<img src="https://evil.example/track.png">');
    expect(blocked).toContain('data-blocked-src="https://evil.example/track.png"');
    expect(blocked).not.toMatch(/<img[^>]*\ssrc=/);
  });

  it("leaves data: URIs alone", () => {
    const html = '<img src="data:image/png;base64,AAAA">';
    expect(blockRemoteImages(html)).toBe(html);
  });

  it("allowRemoteImages reverses blockRemoteImages", () => {
    const original = '<img src="https://example.com/a.png">';
    expect(allowRemoteImages(blockRemoteImages(original))).toBe(original);
  });

  it("blocks the <img/src=...> whitespace-equivalent bypass form", () => {
    const blocked = blockRemoteImages('<img/src="https://evil.example/track.png">');
    expect(blocked).toContain('data-blocked-src="https://evil.example/track.png"');
    expect(blocked).not.toMatch(/<img[^>]*[\s/]src=/);
  });
});

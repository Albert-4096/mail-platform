import { describe, it, expect } from "vitest";
import { encodeAttachment } from "./attachments";

describe("encodeAttachment", () => {
  it("base64-encodes a File's content and carries over its filename and content type", async () => {
    const file = new File(["hello"], "greeting.txt", { type: "text/plain" });

    const result = await encodeAttachment(file);

    expect(result.filename).toBe("greeting.txt");
    expect(result.contentType).toBe("text/plain");
    expect(Buffer.from(result.content, "base64").toString("utf-8")).toBe("hello");
  });

  it("encodes binary content correctly, not just text", async () => {
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
    const file = new File([bytes], "data.bin", { type: "application/octet-stream" });

    const result = await encodeAttachment(file);

    expect(Buffer.from(result.content, "base64")).toEqual(Buffer.from(bytes));
  });
});

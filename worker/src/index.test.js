// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import worker from "./index.js";

const env = {
  INBOUND_URL: "https://app.test/api/inbound",
  INBOUND_SECRET: "s",
  FORWARDS: JSON.stringify({ "ale@d.test": ["ale@inbox.test"], "*@d.test": ["owner@inbox.test"] }),
};
const mail = (to, forward = vi.fn().mockResolvedValue(undefined)) =>
  ({ to, from: "x@example.com", raw: new Blob(["raw mail"]).stream(), forward });

describe("email worker", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockReset().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);
  });

  it.each([
    ["Ale@d.test", ["ale@inbox.test"]],
    ["ale+shop@d.test", ["ale@inbox.test"]],
    ["info@d.test", ["owner@inbox.test"]],
    ["me@other.test", []],
  ])("%s goes to %j and to the app", async (to, expected) => {
    const message = mail(to);
    await worker.email(message, env);
    expect(message.forward.mock.calls.map(([d]) => d)).toEqual(expected);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers).toMatchObject({ authorization: "Bearer s", "x-envelope-to": to });
    expect(new TextDecoder().decode(init.body)).toBe("raw mail");
  });

  it("accepts the mail when either the app or the forward fails, and fails when both do", async () => {
    const broken = () => vi.fn().mockRejectedValue(new Error("not verified"));
    await expect(worker.email(mail("ale@d.test", broken()), env)).resolves.toBeUndefined();
    fetchMock.mockResolvedValue({ ok: false, status: 502 });
    await expect(worker.email(mail("ale@d.test"), env)).resolves.toBeUndefined();
    await expect(worker.email(mail("ale@d.test", broken()), env)).rejects.toThrow("no copy delivered");
  });
});

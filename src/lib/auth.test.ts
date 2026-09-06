import { describe, it, expect } from "vitest";
import { auth } from "./auth";

describe("auth", () => {
  it("creates a user and returns a session on sign-in", async () => {
    const email = `test-${Date.now()}@example.com`;
    const password = "a-very-long-test-password-123";

    await auth.api.signUpEmail({ body: { email, password, name: "Test Admin" } });

    const signIn = await auth.api.signInEmail({ body: { email, password } });
    expect(signIn.user.email).toBe(email);
    expect(signIn.token).toBeTruthy();
  });
});

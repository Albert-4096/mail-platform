import { describe, it, expect, vi } from "vitest";
import { redirect } from "next/navigation";
import Home from "./page";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

describe("Home", () => {
  it("redirects to /mail instead of rendering create-next-app boilerplate", () => {
    Home();
    expect(redirect).toHaveBeenCalledWith("/mail");
  });
});

import { describe, it, expect } from "vitest";
import { assertLabelMutable } from "./labels";

describe("assertLabelMutable", () => {
  it("throws for system labels", () => {
    expect(() => assertLabelMutable({ isSystem: true })).toThrow("system_label_immutable");
  });

  it("allows non-system labels", () => {
    expect(() => assertLabelMutable({ isSystem: false })).not.toThrow();
  });
});

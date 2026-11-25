import { describe, expect, it } from "vitest";
import { canonicalSetupGeometryId, canonicalSourceSetupId, isMirroredRuntimeVariant } from "./setupIdentity";

describe("canonicalSourceSetupId", () => {
  it("normalizes both policy-source and geometry IDs", () => {
    expect(canonicalSourceSetupId({ id: "base--mirror--box-r0-x2" })).toBe("base");
    const setup = {
      id: "variant",
      policySourceId: "source--mirror--box-minimal-m1-x0",
    };
    expect(canonicalSourceSetupId(setup)).toBe("source");
    expect(canonicalSetupGeometryId(setup.id)).toBe("variant");
    expect(canonicalSourceSetupId({ id: "base--placement-shift" })).toBe("base--placement-shift");
  });
});

describe("isMirroredRuntimeVariant", () => {
  it("uses the runtime geometry suffix or marker, not the policy-source ID", () => {
    const setup = { id: "base--box-r0-x2", policySourceId: "base--mirror" };
    expect(isMirroredRuntimeVariant({ id: "base--mirror--box-r0-x2", derivedVariant: "translation" })).toBe(true);
    expect(isMirroredRuntimeVariant({ id: "base--placement-shift", derivedVariant: "mirror" })).toBe(true);
    expect(isMirroredRuntimeVariant({ id: "base--mirror-explanation" })).toBe(false);
    expect(isMirroredRuntimeVariant(setup)).toBe(false);
  });
});

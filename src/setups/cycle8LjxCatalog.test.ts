import { describe, expect, it } from "vitest";
import { canonicalSourceSetupId } from "./core/setupIdentity";
import {
  cycle8LjxAllRuntimeCatalog,
  cycle8LjxExactClass,
  cycle8LjxRuntimeBundle,
} from "./cycle8LjxCatalog";

describe("Cycle 8 L/J>X runtime catalog", () => {
  it("classifies only exact duplicate-L/J replacement classes", () => {
    expect(cycle8LjxExactClass("L", "O")).toBe("L>O");
    expect(cycle8LjxExactClass("J", "Z")).toBe("J>Z");
    expect(cycle8LjxExactClass("T", "O")).toBeNull();
    expect(cycle8LjxExactClass("L", "L")).toBeNull();
  });

  it("activates all 123 canonical source records and their declared mirrors", () => {
    expect(cycle8LjxRuntimeBundle()?.policy.runtimePolicy.entries).toHaveLength(123);
    const catalog = cycle8LjxAllRuntimeCatalog();
    expect(catalog.filter(({ displayName }) => displayName.startsWith("L>O 4P")).length).toBeGreaterThan(0);
    expect(catalog.filter(({ displayName }) => displayName.startsWith("J>O 4P")).length).toBeGreaterThan(0);
    expect(catalog.filter(({ displayName }) => displayName.startsWith("L>Z 3P"))).toHaveLength(1);
    expect(catalog.filter(({ displayName }) => displayName.startsWith("J>S 3P"))).toHaveLength(1);
  });

  it("does not copy an absent mirror-direction rate", () => {
    const mirrors = cycle8LjxAllRuntimeCatalog().filter(({ displayName }) => displayName.startsWith("J>T "));
    const mirrored = mirrors.find((setup) => canonicalSourceSetupId(setup).endsWith("001-f000"))!;
    const explicit = mirrors.find((setup) => canonicalSourceSetupId(setup).endsWith("002-f000"))!;
    expect(mirrored.solveRate).toBeUndefined();
    expect(explicit.solveRate).toBe(96.98);
  });
});

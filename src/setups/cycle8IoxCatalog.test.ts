import { describe, expect, it } from "vitest";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "./core/setupIdentity";
import {
  cycle8IoxAllRuntimeCatalog,
  cycle8IoxExactClass,
  cycle8IoxRuntimeBundle,
  cycle8IoxTwoLinePcPlanForSetup,
} from "./cycle8IoxCatalog";

describe("Cycle 8 I>X and O>X runtime catalogs", () => {
  it("activates every reviewed source record under its exact replacement class", () => {
    expect(cycle8IoxRuntimeBundle("I")?.policy.runtimePolicy.entries).toHaveLength(77);
    expect(cycle8IoxRuntimeBundle("O")?.policy.runtimePolicy.entries).toHaveLength(62);
    expect(cycle8IoxExactClass("I", "Z")).toBe("I>Z");
    expect(cycle8IoxExactClass("O", "J")).toBe("O>J");
    expect(cycle8IoxExactClass("T", "J")).toBeNull();
  });

  it("maps exact-class mirrors without inventing missing direction metrics", () => {
    const catalog = cycle8IoxAllRuntimeCatalog();
    const item33 = catalog.filter((setup) => canonicalSourceSetupId(setup) === "geometry-cycle-8-ix-item-033-f000");
    const iSource = item33.find(({ displayName }) => displayName.startsWith("I>L "));
    const iMirror = item33.find(({ displayName }) => displayName.startsWith("I>J "));
    expect(iSource?.solveRate).toBeDefined();
    expect(iMirror?.solveRate).toBeDefined();

    const noPublishedMirrorRate = catalog.find(({ displayName }) => displayName.startsWith("O>J "))!;
    expect(noPublishedMirrorRate.solveRate).toBeUndefined();
  });

  it("uses the one explicit within-class mirror rate and leaves the others undefined", () => {
    const catalog = cycle8IoxAllRuntimeCatalog();
    const item13 = catalog.filter((setup) => canonicalSourceSetupId(setup) === "geometry-cycle-8-ix-item-013-f000"
      && isMirroredRuntimeVariant(setup));
    expect(item13.some(({ solveRate }) => solveRate === 56.43)).toBe(true);
    const item12 = catalog.filter((setup) => canonicalSourceSetupId(setup) === "geometry-cycle-8-ix-item-012-f000"
      && isMirroredRuntimeVariant(setup));
    expect(item12.some(({ solveRate }) => solveRate === undefined)).toBe(true);
  });

  it("keeps 2L separate from solve rate and mirrors its next-cycle class", () => {
    const twoLine = cycle8IoxAllRuntimeCatalog().filter(({ displayName }) => displayName === "2L");
    const source = twoLine.find((setup) => !isMirroredRuntimeVariant(setup))!;
    const mirrored = twoLine.find(isMirroredRuntimeVariant)!;
    expect(source.placements).toHaveLength(5);
    expect(source.solveRate).toBeUndefined();
    expect(mirrored.solveRate).toBeUndefined();
    expect(cycle8IoxTwoLinePcPlanForSetup(source, "O>S")?.direction.nextClass).toBe("TZ");
    expect(cycle8IoxTwoLinePcPlanForSetup(mirrored, "O>Z")?.direction.nextClass).toBe("TS");
  });
});

import { describe, expect, it } from "vitest";
import { createBoard } from "../../../src/engine/board";
import { canonicalSourceSetupId } from "../../../src/setups/core/setupIdentity";
import { cycle8IoxTwoLinePcPlanForSetup } from "../../../src/setups/cycle8IoxCatalog";
import { querySetups } from "../../../src/setups/query";
import { promotedRegistry } from "../../../src/setups/registry/promoted";

describe("Cycle 8 I>X and O>X recommendation integration", () => {
  it.each([
    ["I>L", "I", "I", ["T", "O", "J", "S", "Z"]],
    ["I>J", "I", "I", ["T", "O", "L", "S", "Z"]],
    ["O>S", "O", "O", ["T", "I", "L", "J", "Z"]],
    ["O>Z", "O", "O", ["T", "I", "L", "J", "S"]],
  ] as const)("routes the exact %s replacement class without Cycle 1 fallback", (exactClass, hold, active, next) => {
    const candidates = querySetups({
      cycle: 1,
      board: createBoard(),
      hold,
      active,
      next: [...next],
      maxCandidates: 100,
    });
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every(({ setup }) => setup.cycle === 8)).toBe(true);
    expect(candidates.every(({ setup }) => setup.displayName === "2L"
      ? cycle8IoxTwoLinePcPlanForSetup(setup, exactClass)?.direction.exactClass === exactClass
      : setup.displayName.startsWith(`${exactClass} `))).toBe(true);
    const bundle = promotedRegistry().find((b) => b.kind === "cycle8-iox" && b.extraPiece === hold);
    if (bundle?.kind !== "cycle8-iox") throw new Error(`Missing Cycle 8 bundle for ${hold}`);
    const orders = new Map(bundle.policy.runtimePolicy.entries.map(({ setupId, sourceOrder }) => [setupId, sourceOrder]));
    const actual = candidates.map(({ setup }) => orders.get(canonicalSourceSetupId(setup)));
    expect(actual.every((order) => order !== undefined)).toBe(true);
    expect(actual).toEqual([...actual].sort((a, b) => a! - b!));
  });

  it("recommends 2L by source order without flattening its probability into solveRate", () => {
    const candidates = querySetups({
      cycle: 1,
      board: createBoard(),
      hold: "O",
      active: "O",
      next: ["T", "L", "I", "J", "Z"],
      maxCandidates: 100,
    });
    const twoLine = candidates.find(({ setup }) => setup.displayName === "2L");
    expect(twoLine).toBeDefined();
    expect(twoLine?.setup.solveRate).toBeUndefined();
    expect(twoLine?.setup.placements).toHaveLength(5);
    expect(cycle8IoxTwoLinePcPlanForSetup(twoLine!.setup, "O>S")?.direction)
      .toEqual({ exactClass: "O>S", nextCycle: 5, nextClass: "TZ" });
    expect(twoLine?.reasons.join(" ")).toContain("33.33%");
  });
});

import { expect, it } from "vitest";
import { convertCycle2Qb } from "../setups/policy/convert/cycle2Qb";
import { groupedConditions } from "./policyDisplay";

it("displays the extra Cycle 2 next-bag order separately from an order pattern", () => {
  const { entries: [entry] } = convertCycle2Qb({
    kind: "cycle2-qb", cycle: 2, bundleId: "test", active: true, catalog: [],
    policy: {
      cycle: 2, reviewStatus: "reviewed",
      entries: [{
        id: "rule", setupId: "setup", sourcePool: "TOIJ", conditionLabel: "QB",
        sourceOrder: 0, setupBuildPieceCount: 3, saveTargets: ["T"], saveTargetMode: "fixed",
        runtimeCondition: { includeNextBagPatterns: ["L<S"], nextBagOrderBefore: ["S", "Z"] },
      }],
    },
  });

  expect(groupedConditions(entry).slice(2)).toEqual(["Next bag: L<S", "Next bag order: S → Z"]);
});

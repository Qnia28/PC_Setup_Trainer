import { describe, expect, it } from "vitest";
import type { BuildPlan } from "./reachability";
import {
  cycle8TxExactClass,
  cycle8TxPostBuildPredicateMatches,
  cycle8TxQueueAfterBuildPlan,
  type Cycle8TxQueueState,
} from "./cycle8TxCatalog";

describe("Cycle 8 T>X runtime conditions", () => {
  it("keeps T>X split into exact replacement classes", () => {
    expect(cycle8TxExactClass("T", "S")).toBe("T>S");
    expect(cycle8TxExactClass("T", "Z")).toBe("T>Z");
    expect(cycle8TxExactClass("L", "S")).toBeNull();
    expect(cycle8TxExactClass("T", "T")).toBeNull();
  });

  it("advances the live queue after the 1P checkpoint", () => {
    const state: Cycle8TxQueueState = {
      hold: "T",
      active: "T",
      next: ["J", "Z", "L", "O", "I", "S", "T"],
    };
    const buildPlan: BuildPlan = {
      steps: [{ action: "place", piece: "T", placementId: "t" }],
      holds: 0,
    };
    expect(cycle8TxQueueAfterBuildPlan(state, buildPlan)).toEqual({
      hold: "T",
      active: "J",
      next: ["Z", "L", "O", "I", "S", "T"],
    });
  });

  it("matches only lossless after-3P seven-piece predicates", () => {
    expect(cycle8TxPostBuildPredicateMatches("to-iz-xyo", {
      hold: "O", active: "T", next: ["Z", "I", "L", "S", "O"],
    })).toBe(true);
    expect(cycle8TxPostBuildPredicateMatches("to-iz-xyo", {
      hold: "O", active: "T", next: ["Z", "I", "L", "L", "O"],
    })).toBe(false);
    expect(cycle8TxPostBuildPredicateMatches("ti-oz-sio", {
      hold: "T", active: "I", next: ["Z", "O", "S", "I", "O"],
    })).toBe(true);
    expect(cycle8TxPostBuildPredicateMatches("tz-oi-iox", {
      hold: "T", active: "Z", next: ["I", "O", "I", "O", "L"],
    })).toBe(true);
  });
});

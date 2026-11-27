import { describe, expect, it } from "vitest";
import type { Piece } from "../engine/types";
import {
  cycle5AdvancedQueuePatternMatches,
  cycle5AdvancedRecommendationLabel,
  cycle5AdvancedSetupDisplayName,
  type Cycle5AdvancedPolicyBundle,
  type Cycle5AdvancedQueuePattern,
  type Cycle5AdvancedQueueState,
} from "./cycle5AdvancedPolicy";
import { convertCycle5Advanced } from "./policy/convert/cycle5Advanced";
import { evaluateCondition } from "./policy/evaluateCondition";

const ordered = (...symbols: Array<Piece | "X">) => ({ kind: "ordered" as const, symbols });
const permutation = (...symbols: Array<Piece | "X">) => ({ kind: "permutation" as const, symbols });
const pattern = (
  scope: Cycle5AdvancedQueuePattern["scope"],
  ...parts: Cycle5AdvancedQueuePattern["parts"]
): Cycle5AdvancedQueuePattern => ({ scope, parts });

function matchingDirectRules(policy: Cycle5AdvancedPolicyBundle, { hold, active, next }: Cycle5AdvancedQueueState) {
  const { entries } = convertCycle5Advanced({
    bundleId: "cycle5-test", kind: "cycle5-advanced", cycle: 5, active: true, catalog: [], policy,
  });
  const windows = { "visible-seven": [hold, active, ...next] };
  return entries.flatMap(({ id, alternatives }) => {
    const setupRefs = alternatives.filter(({ when }) => evaluateCondition(when, windows) === "matched")
      .flatMap(({ targets }) => targets.map(({ setupId, annotate }) => ({
        setupId, ...(annotate?.displayHoldPiece && { displayHoldPiece: annotate.displayHoldPiece }),
      })));
    return setupRefs.length > 0 ? [{ id, setupRefs }] : [];
  });
}

describe("Cycle 5 advanced QB/OQB policy", () => {
  it("matches ordered and permutation segments against the declared queue scope", () => {
    const state: Cycle5AdvancedQueueState = {
      hold: "O",
      active: "I",
      next: ["O", "T", "I", "S", "Z"],
    };
    expect(cycle5AdvancedQueuePatternMatches(
      pattern("visible-seven", ordered("O", "I"), permutation("T", "I", "O")),
      state,
    )).toBe(true);
    expect(cycle5AdvancedQueuePatternMatches(
      pattern("next-bag-five", permutation("T", "I", "O")),
      state,
    )).toBe(true);
    expect(cycle5AdvancedQueuePatternMatches(
      pattern("next-bag-five", permutation("O", "I", "S")),
      state,
    )).toBe(false);
  });

  it("supports one-piece X wildcards and explicit exclusions without parsing source prose", () => {
    const state: Cycle5AdvancedQueueState = {
      hold: "O",
      active: "I",
      next: ["T", "Z", "L", "J", "S"],
    };
    const queuePattern: Cycle5AdvancedQueuePattern = {
      scope: "next-bag-five",
      parts: [permutation("T", "Z"), ordered("L"), permutation("S", "X")],
      excludes: [{ parts: [permutation("T", "Z"), ordered("L", "J", "S")] }],
    };
    expect(cycle5AdvancedQueuePatternMatches(queuePattern, state)).toBe(false);
    expect(cycle5AdvancedQueuePatternMatches(
      { ...queuePattern, excludes: undefined },
      state,
    )).toBe(true);
  });

  it("keeps Hold-X as presentation metadata only", () => {
    expect(cycle5AdvancedSetupDisplayName("OI-OI", {
      setupId: "oi-oi",
      displayHoldPiece: "S",
    })).toBe("OI-OI (Hold S)");
    expect(cycle5AdvancedSetupDisplayName("OI-OL", { setupId: "oi-ol" })).toBe("OI-OL");
  });

  it("uses the explicit OI queue pattern instead of Hold-S display metadata", () => {
    const leftPattern = pattern("visible-seven", ordered("O", "I"), permutation("T", "I", "O"));
    const rightPattern = pattern("visible-seven", ordered("O", "I"), permutation("O", "I", "S"));
    const policy: Cycle5AdvancedPolicyBundle = {
      schemaVersion: 1,
      cycle: 5,
      classId: "oi",
      entries: [
        {
          id: "oi-left",
          kind: "direct",
          sourceOrder: 1,
          alternatives: [{ pattern: leftPattern, setupRefs: [{ setupId: "left" }] }],
        },
        {
          id: "oi-right",
          kind: "direct",
          sourceOrder: 2,
          alternatives: [{
            pattern: rightPattern,
            setupRefs: [{ setupId: "right", displayHoldPiece: "S" }],
          }],
        },
      ],
    };
    expect(matchingDirectRules(policy, { hold: "O", active: "I", next: ["O", "T", "I", "S", "Z"] }))
      .toEqual([{ id: "oi-left", setupRefs: [{ setupId: "left" }] }]);
  });

  it("does not widen a TL rule through Hold-T H/A exchange", () => {
    const policy: Cycle5AdvancedPolicyBundle = {
      schemaVersion: 1,
      cycle: 5,
      classId: "tltj",
      entries: [{
        id: "tl-explicit",
        kind: "direct",
        sourceOrder: 1,
        alternatives: [{
          pattern: pattern("visible-seven", permutation("T", "L"), permutation("T", "L"), ordered("I")),
          setupRefs: [{ setupId: "tl-setup", displayHoldPiece: "T" }],
        }],
      }],
    };
    expect(matchingDirectRules(policy, { hold: "T", active: "L", next: ["L", "O", "T", "I", "S"] }))
      .toEqual([]);
  });

  it("formats the matched normalized queue pattern as a human QB/OQB name", () => {
    expect(cycle5AdvancedRecommendationLabel(
      ["I", "L"],
      pattern("visible-seven", ordered("I", "L"), permutation("O", "I", "Z")),
      "QB",
    )).toBe("IL - [OIZ]! QB");
    expect(cycle5AdvancedRecommendationLabel(
      ["I", "L"],
      pattern("next-bag-five", ordered("Z"), permutation("T", "I"), permutation("O", "L")),
      "OQB",
    )).toBe("IL - Z[TI]![OL]! OQB");
    expect(cycle5AdvancedRecommendationLabel(
      ["I", "J"],
      pattern("next-bag-five", ordered("Z"), permutation("T", "I"), permutation("O", "L")),
      "OQB",
      true,
    )).toBe("IJ - S[TI]![OJ]! OQB");
  });
});

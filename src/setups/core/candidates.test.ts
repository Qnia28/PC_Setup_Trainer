import { describe, expect, it } from "vitest";
import type { SetupCandidate } from "../query";
import { createStageOperation, deduplicateCandidates, rankAndLimitCandidates } from "./candidates";

function candidate(id: string, recommendationGroup?: string, autoSelect?: boolean): SetupCandidate {
  return {
    setup: {
      id,
      cycle: 5,
      family: "setup",
      displayName: id,
      recommendationGroup,
      pieceSignature: [],
      placements: [],
      difficulty: 1,
      reviewStatus: "reviewed",
    },
    plan: { steps: [], holds: 0 },
    score: [],
    reasons: [],
    autoSelect,
  };
}

describe("deduplicateCandidates", () => {
  it("keeps ordered first matches by ID and group without counting rejected forms", () => {
    const first = candidate("1", "ordinary");
    const second = candidate("2");
    const third = candidate("3", "other");
    const candidates = [first, candidate("2", "ordinary"), second, candidate("1", "other"), third];
    expect(deduplicateCandidates(candidates, {})).toEqual([first, second, third]);
    expect(deduplicateCandidates(candidates, { includeAllForms: true })).toEqual([first, candidates[1], third]);
  });

  it("optionally exempts highest-buildable stage groups from group collapsing", () => {
    const first = candidate("1", "stage:hierarchy");
    const second = candidate("2", "stage:hierarchy");
    const candidates = [first, second, candidate("1", "stage:hierarchy")];
    expect(deduplicateCandidates(candidates, {})).toEqual([first]);
    expect(deduplicateCandidates(candidates, { preserveHighestBuildableStages: true })).toEqual([first, second]);
  });
});

describe("createStageOperation", () => {
  it("retains the stage order and optionally omits manual-only preference", () => {
    const manual = candidate("manual", undefined, false);
    const automatic = candidate("automatic");
    const candidates = [manual, automatic];
    expect(createStageOperation("primary", candidates, false)).toEqual({
      type: "stage",
      result: { stage: "primary", candidates, preferredCandidateId: "manual", complete: false },
    });
    expect(createStageOperation("secondary", candidates, true, { autoSelectOnly: true }).result).toEqual({
      stage: "secondary", candidates, preferredCandidateId: "automatic", complete: true,
    });
    expect(createStageOperation("secondary", [manual], true, { autoSelectOnly: true }).result.preferredCandidateId).toBeNull();
    expect(createStageOperation("primary", [], true).result.preferredCandidateId).toBeNull();
  });
});

it("ranks by the setup metrics before applying an explicit maximum", () => {
  const lower = candidate("a");
  const higher = candidate("b");
  higher.setup.solveRate = 100;
  lower.score = [-10];
  expect(rankAndLimitCandidates([lower, higher], 1)).toEqual([higher]);
});

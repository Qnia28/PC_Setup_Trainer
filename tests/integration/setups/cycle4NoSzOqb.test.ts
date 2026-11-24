import { describe, expect, it } from "vitest";
import { loadDictionary } from "../../../src/dictionary/data";
import { createBoard, placeCells } from "../../../src/engine/board";
import type { Board, Piece } from "../../../src/engine/types";
import { loadSetupTestCatalog, promotedSetupTestCatalogs, setupTestRecommendationBundle } from "../../../src/setupTest/catalogSources";
import { selectedCatalogOqbSource } from "../../../src/setupTest/oqbPractice";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import { setupsForCycle4Class } from "../../../src/setups/cycle4Catalog";
import { CYCLE4_NO_SZ_OQB_SETUP_PATH } from "../../../src/setups/cycle4NoSzOqbPolicy";
import { oqbContinuationCandidates, resolveOqbProgress } from "../../../src/setups/oqbProgress";
import { querySetups, type SetupCandidate, type SetupQuery } from "../../../src/setups/query";

const initial: SetupQuery = {
  cycle: 4, board: createBoard(), hold: "O", active: "T", next: ["I", "J", "L", "I", "J"],
};

function boardFor(candidate: SetupCandidate, count: number): Board {
  return candidate.setup.placements.slice(0, count).reduce((board, { piece, cells }) =>
    placeCells(board, cells, piece), createBoard());
}

describe("Cycle 4 No SZ staged OQB", () => {
  it("adds only OI 2P after real Box reachability fails, preserving normal candidates", () => {
    const noBox = querySetups(initial);
    const precondition = noBox.find(({ qbCondition }) => qbCondition === "No SZ OQB");
    expect(precondition?.setup.pieceSignature).toEqual(["I", "O"]);
    expect(precondition?.setup.solveRate).toBeUndefined();
    expect(noBox.filter(({ qbCondition }) => qbCondition)).toEqual([precondition]);
    expect(noBox.some(({ setup }) => setup.displayName === "Box")).toBe(false);

    const withBox = querySetups({ ...initial, hold: "I", active: "J", next: ["L", "O", "T", "I", "J"] });
    expect(withBox.some(({ setup }) => setup.displayName === "Box")).toBe(true);
    expect(setupsForCycle4Class(["S", "Z"]).find(({ displayName }) => displayName === "PCO")?.solveRate)
      .toBe(99.96);
    expect(withBox.every(({ qbCondition }) => !qbCondition)).toBe(true);
  });

  it("orders both eligible options at the 2P checkpoint and never observes hidden NEXT", () => {
    const selectedCandidate = querySetups(initial).find(({ qbCondition }) => qbCondition === "No SZ OQB")!;
    expect(resolveOqbProgress({ selectedCandidate, query: initial })).toMatchObject({
      status: "precondition", progress: { completedPlacements: 0, checkpointPlacements: 2 },
    });
    expect(resolveOqbProgress({ selectedCandidate, query: { ...initial, board: boardFor(selectedCandidate, 1) } }))
      .toMatchObject({ status: "precondition", progress: { completedPlacements: 1, checkpointPlacements: 2 } });
    const live = { ...initial, hold: "T" as const, active: "J" as const, board: boardFor(selectedCandidate, 2) };
    const cases: Array<[Piece[], string[]]> = [
      [["L", "I", "J", "S", "Z"], ["s-visible", "z-visible"]],
      [["L", "I", "J", "Z", "S"], ["z-visible", "s-visible"]],
      [["L", "I", "J", "O", "S", "Z"], ["s-visible"]],
      [["L", "I", "Z", "J", "O", "S"], ["z-visible"]],
      [["L", "I", "J", "O", "T", "S", "Z"], ["neither-visible"]],
    ];
    for (const [next, branches] of cases) {
      const query = { ...live, next };
      const progress = resolveOqbProgress({ selectedCandidate, query });
      expect(progress).toMatchObject({ status: "continuation",
        observation: { pieces: next.slice(1, 5) } });
      const choices = oqbContinuationCandidates(progress);
      expect(choices.map(({ policy }) => [policy?.branchId, policy?.preferred]))
        .toEqual(branches.map((branch, index) => [branch, index === 0]));
      for (const choice of choices) {
        expect(choice.setup.placements).toHaveLength(4);
        expect(choice.plan.steps).toEqual([]);
        expect(resolveOqbProgress({ selectedCandidate: choice, query: { ...query, board: boardFor(choice, 4) } }))
          .toMatchObject({ status: "terminal", branchId: choice.policy?.branchId });
      }
    }
    expect(resolveOqbProgress({
      selectedCandidate, query: { ...live, hold: null, next: ["L", "T", "I", "Z", "J"] },
    })).toMatchObject({ status: "continuation", branchId: "z-visible", observation: { pieces: ["I", "Z", "J"] } });
    expect(resolveOqbProgress({ selectedCandidate, query: { ...live, next: ["L", "I", "J"] } }))
      .toMatchObject({ status: "unresolved", reason: "cycle4-oqb-preview-incomplete" });
  });

  it("uses the selected diagnostic policy through cooperative search and projects one Dictionary plan", async () => {
    const descriptor = promotedSetupTestCatalogs.find(({ setupPath }) => setupPath === CYCLE4_NO_SZ_OQB_SETUP_PATH)!;
    const normal = promotedSetupTestCatalogs.find(({ setupPath }) => setupPath === "cycle-4-no-sz-setups.json")!;
    const loaded = await loadSetupTestCatalog(descriptor);
    const oqb = setupTestRecommendationBundle(descriptor, loaded);
    const general = setupTestRecommendationBundle(normal, await loadSetupTestCatalog(normal));
    expect(querySetups(initial, { mode: "selected-bundles", bundles: [oqb] })).toEqual([]);

    let candidates: SetupCandidate[] = [];
    await querySetupsStagedCooperative(initial, { onNode() {} }, (stage) => {
      candidates = stage.candidates;
    }, { mode: "selected-bundles", bundles: [general, oqb] });
    const selectedCandidate = candidates.find(({ recommendationSource }) =>
      recommendationSource?.bundleId === descriptor.id)!;
    expect(selectedCandidate.recommendationSource?.kind).toBe("cycle4-no-sz-oqb");
    expect(resolveOqbProgress({
      selectedCandidate,
      policyOverride: selectedCatalogOqbSource(loaded.policy, loaded.catalog, descriptor.id),
      query: { ...initial, board: boardFor(selectedCandidate, 2), hold: "T", active: "J", next: ["L", "I", "J", "Z", "S"] },
    })).toMatchObject({ status: "continuation", branchId: "z-visible" });

    const entries = await loadDictionary(4);
    expect(entries.filter(({ planId }) => planId === selectedCandidate.policy?.ruleId)).toEqual([
      expect.objectContaining({ kind: "OQB", branches: [
        expect.objectContaining({ condition: "S visible" }),
        expect.objectContaining({ condition: "Z visible" }),
        expect.objectContaining({ condition: "Neither visible" }),
      ] }),
    ]);
  });
});

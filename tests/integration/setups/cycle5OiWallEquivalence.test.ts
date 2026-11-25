import { describe, expect, it } from "vitest";
import { createBoard, placeCells } from "../../../src/engine/board";
import type { Piece } from "../../../src/engine/types";
import { loadSetupTestCatalog, promotedSetupTestCatalogs, setupTestRecommendationBundle } from "../../../src/setupTest/catalogSources";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import { promotedCycle5AdvancedBundleForPair } from "../../../src/setups/cycle5AdvancedCatalog";
import { oqbContinuationCandidates, resolveOqbProgress } from "../../../src/setups/oqbProgress";
import { promotedOqbProgressProvider } from "../../../src/setups/promotedOqbProgressProvider";
import { querySetups, type SetupQuery } from "../../../src/setups/query";
import type { SelectedRecommendationScope } from "../../../src/setups/recommendationScope";
import type { SetupVariant } from "../../../src/setups/schema";
import { setupGeometryProgress } from "../../../src/setups/setupGeometryProgress";

const planId = "oi5-advanced-oqb-tsz-lj-tip";

function wallX(setup: SetupVariant): number {
  const cells = setup.placements.find(({ piece }) => piece === "I")!.cells;
  expect(new Set(cells.map(({ x }) => x)).size).toBe(1);
  expect(cells.map(({ y }) => y).sort()).toEqual([0, 1, 2, 3]);
  return cells[0]!.x;
}

function areaGeometry(setup: SetupVariant): string[] {
  const offset = wallX(setup) === 0 ? 1 : 0;
  return setup.placements.filter(({ piece }) => piece !== "I").flatMap(({ piece, cells }) =>
    cells.map(({ x, y }) => `${piece}:${x - offset},${y}`)).sort();
}

describe("Cycle 5 OI equivalent wall-I play areas", () => {
  it.each([["O", "I"], ["I", "O"]] as const)(
    "keeps both walls and every O/I reveal outcome for HOLD=%s ACTIVE=%s",
    async (hold, active) => {
      const bundle = promotedCycle5AdvancedBundleForPair(["O", "I"])!;
      const scope: SelectedRecommendationScope = { mode: "selected-bundles", bundles: [bundle] };
      const initialQuery: SetupQuery = {
        cycle: 5,
        board: createBoard(),
        hold,
        active,
        next: ["T", "S", "Z", "L", "J"],
        includeAllForms: true,
      };
      const initial = querySetups(initialQuery, scope).filter(({ policy }) => policy?.ruleId === planId);
      expect(initial.map(({ setup }) => wallX(setup)).sort()).toEqual([0, 9]);
      expect(new Set(initial.map(({ setup }) => setup.policySourceId ?? setup.id)))
        .toEqual(new Set(["cycle5-advanced-oi-i1p-wall-vertical"]));
      expect(new Set(initial.map(({ setup }) => setup.recommendationGroup)).size).toBe(1);
      const operational = querySetups(initialQuery).filter(({ policy }) => policy?.ruleId === planId);
      expect(operational.map(({ setup }) => setup.id)).toEqual(initial.map(({ setup }) => setup.id));
      const defaultCandidates = querySetups({ ...initialQuery, includeAllForms: false }, scope)
        .filter(({ policy }) => policy?.ruleId === planId);
      expect(defaultCandidates).toHaveLength(1);
      let cooperativeIds: string[] = [];
      await querySetupsStagedCooperative(initialQuery, { onNode() {} }, (result) => {
        if (result.complete) cooperativeIds = result.candidates
          .filter(({ policy }) => policy?.ruleId === planId).map(({ setup }) => setup.id);
      }, scope);
      expect(cooperativeIds).toEqual(initial.map(({ setup }) => setup.id));

      for (const selected of initial) {
        const x = wallX(selected.setup);
        const board = selected.setup.placements.reduce(
          (current, placement) => placeCells(current, placement.cells, placement.piece),
          createBoard(),
        );
        expect(resolveOqbProgress({
          selectedCandidate: selected,
          query: initialQuery,
          policyProvider: promotedOqbProgressProvider,
        }).status).toBe("precondition");

        for (const reveal of ["O", "I"] as const) {
          const liveQuery = {
            ...initialQuery,
            board,
            hold: "O" as const,
            active: "T" as const,
            next: [..."SZLJ", reveal] as Piece[],
          };
          const result = resolveOqbProgress({
            selectedCandidate: selected,
            query: liveQuery,
            policyProvider: promotedOqbProgressProvider,
          });
          expect(result, `wall=${x} reveal=${reveal}`).toMatchObject({
            status: "continuation",
            planId,
            observation: { piece: reveal, source: "reveal", uiSlot: "NEXT[4]" },
          });
          if (result.status !== "continuation") throw new Error(`wall=${x} reveal=${reveal}`);
          const expectedIds = (reveal === "O" ? ["006"] : ["035", "036"])
            .map((suffix) => `cycle5-advanced-oi-${suffix}-f000`);
          expect(result.continuations.map(({ sourceSetupId }) => sourceSetupId)).toEqual(expectedIds);

          for (const continuation of result.continuations) {
            const source = bundle.catalog.find(({ id }) => id === continuation.sourceSetupId)!;
            expect(continuation.transform).toBe("identity");
            expect(wallX(continuation.setup)).toBe(x);
            expect(areaGeometry(continuation.setup)).toEqual(areaGeometry(source));
            expect(setupGeometryProgress(continuation.setup, board).status).toBe("in-progress");
          }
          for (const candidate of oqbContinuationCandidates(result)) {
            const completedBoard = candidate.setup.placements.reduce(
              (current, placement) => placeCells(current, placement.cells, placement.piece),
              createBoard(),
            );
            expect(resolveOqbProgress({
              selectedCandidate: candidate,
              query: { ...liveQuery, board: completedBoard },
              policyProvider: promotedOqbProgressProvider,
            })).toMatchObject({ status: "terminal", planId, branchId: result.branchId });
          }
        }
      }
    },
  );

  it("accepts the Setup Test catalog, which is already expanded at load", async () => {
    const descriptor = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "QB/cycle-5-advanced-oi-setups.json")!;
    const bundle = setupTestRecommendationBundle(descriptor, await loadSetupTestCatalog(descriptor));
    const query: SetupQuery = {
      cycle: 5, board: createBoard(), hold: "O", active: "I", next: ["T", "S", "Z", "L", "J"], includeAllForms: true,
    };
    const initial = querySetups(query, { mode: "selected-bundles", bundles: [bundle] })
      .filter(({ policy }) => policy?.ruleId === planId);
    expect(initial.map(({ setup }) => wallX(setup)).sort()).toEqual([0, 9]);
  });

  it("does not apply the selected OI file to a queue routed to another class", async () => {
    const descriptor = promotedSetupTestCatalogs.find(({ setupPath }) =>
      setupPath === "QB/cycle-5-advanced-oi-setups.json")!;
    const bundle = setupTestRecommendationBundle(descriptor, await loadSetupTestCatalog(descriptor));
    const query: SetupQuery = { cycle: 5, board: createBoard(), hold: "T", active: "O", next: ["O", "T", "S", "L", "J"] };
    expect(querySetups(query, { mode: "selected-bundles", bundles: [bundle] })).toEqual([]);
  });
});

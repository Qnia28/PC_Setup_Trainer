import { describe, expect, it } from "vitest";
import { createBoard, placeCells } from "../../../src/engine/board";
import type { Piece } from "../../../src/engine/types";
import { mirrorSetup } from "../../../src/setups/mirror";
import { oqbPoliciesForRegistry, resolveOqbProgress } from "../../../src/setups/oqbProgress";
import { querySetups } from "../../../src/setups/query";
import { selectPromotedFile } from "../../../src/setups/registry/promoted";
import { setupGeometryProgress } from "../../../src/setups/setupGeometryProgress";

describe("Cycle 5 OI hidden-piece OQB direction", () => {
  it.each([
    {
      pattern: "tos",
      initialNext: "TOSLJ",
      mirrored: false,
      cases: [["I", "OSLJZ", "009"], ["L", "OSIJZ", "009"],
        ["J", "OSILZ", "010"], ["Z", "OSILJ", "011"]],
    },
    {
      pattern: "toz",
      initialNext: "TOZJL",
      mirrored: true,
      cases: [["I", "OZJLS", "009"], ["J", "OZILS", "009"],
        ["L", "OZIJS", "010"], ["S", "OZIJL", "011"]],
    },
  ])("keeps $pattern initial BFS and every hidden-piece continuation in one direction", ({
    pattern, initialNext, mirrored, cases,
  }) => {
    const registry = selectPromotedFile("QB/cycle-5-advanced-oi-setups.json");
    const [bundle] = registry;
    const planId = `oi5-advanced-oqb-${pattern}-hidden-last`;
    const initialQuery = {
      cycle: 5 as const,
      board: createBoard(),
      hold: "I" as const,
      active: "O" as const,
      next: [...initialNext] as Piece[],
      holdAvailable: true,
    };
    const candidate = querySetups(initialQuery, registry).find(({ policy }) => policy?.ruleId === planId)!;
    expect(candidate).toBeDefined();
    const source = bundle.catalog.find(({ id }) => id === "cycle5-advanced-oi-008-f000")!;
    expect(candidate.setup.placements).toEqual(
      (mirrored ? mirrorSetup(source) : source).placements,
    );
    const plans = oqbPoliciesForRegistry(registry);
    expect(resolveOqbProgress({
      selectedCandidate: candidate, query: initialQuery, plans,
    })).toMatchObject({ status: "precondition", planId });
    const board = candidate.setup.placements.reduce(
      (current, placement) => placeCells(current, placement.cells, placement.piece),
      createBoard(),
    );

    for (const [hidden, next, suffix] of cases) {
      const result = resolveOqbProgress({
        selectedCandidate: candidate,
        query: { ...initialQuery, board, active: "T", next: [...next!] as Piece[] },
        plans,
      });
      expect(result, `${pattern}/${hidden}`).toMatchObject({
        status: "continuation",
        planId,
        observation: { piece: hidden, source: "hidden-bag-piece" },
      });
      if (result.status !== "continuation") throw new Error(`${pattern}/${hidden} did not continue`);
      expect(result.continuations).toHaveLength(1);
      const continuation = result.continuations[0]!;
      const targetId = `cycle5-advanced-oi-${suffix}-f000`;
      const target = bundle.catalog.find(({ id }) => id === targetId)!;
      expect(continuation.sourceSetupId).toBe(targetId);
      expect(continuation.transform).toBe(mirrored ? "mirror-x" : "identity");
      expect(continuation.setup.placements).toEqual(
        (mirrored ? mirrorSetup(target) : target).placements,
      );
      expect(setupGeometryProgress(continuation.setup, board).status).toBe("in-progress");
    }
  });
});

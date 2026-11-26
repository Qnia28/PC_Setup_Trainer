import { describe, expect, it } from "vitest";
import { createBoard } from "../../engine/board";
import { mirrorSetup } from "../mirror";
import type { SetupQuery } from "../query";
import type { SetupVariant } from "../schema";
import { searchCatalog } from "./search";

describe("recommendation catalog search", () => {
  it("keeps equal-rate mirrors when observation is unavailable", () => {
    const query: SetupQuery = { cycle: 1, board: createBoard(), active: "O", hold: null, next: [] };
    const source: SetupVariant = {
      cycle: 1, id: "source", family: "O", displayName: "O",
      pieceSignature: ["O"], difficulty: 1, reviewStatus: "reviewed", solveRate: 80, mirroredVariantId: "source--mirror",
      placements: [{ id: "o", piece: "O", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }],
    };
    const catalog = [source, mirrorSetup(source)];
    expect(searchCatalog({ catalog, query })).toHaveLength(1);
    const annotated = searchCatalog({
      catalog, query, annotate: () => ({ ruleId: "rule", branchId: "unobserved", preferred: false, reason: "hidden" }),
    });
    expect(annotated.map(({ setup }) => setup.id)).toEqual(catalog.map(({ id }) => id));
    expect(annotated.every(({ reasons }) => reasons.includes("hidden"))).toBe(true);
  });

  it("does not stop at the candidate limit before selecting the highest buildable stage, even with all forms", () => {
    const query: SetupQuery = { cycle: 1, board: createBoard(), active: "O", hold: null, next: ["O"], includeAllForms: true };
    const first: SetupVariant = {
      cycle: 1, id: "short", family: "O", displayName: "O",
      pieceSignature: ["O"], difficulty: 1, reviewStatus: "reviewed", solveRate: 100, recommendationGroup: "stage:O",
      placements: [{ id: "o", piece: "O", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }],
    };
    const second: SetupVariant = {
      ...first, id: "long", solveRate: 80, pieceSignature: ["O", "O"],
      placements: [...first.placements, { ...first.placements[0], id: "o2",
        cells: first.placements[0].cells.map(({ x, y }) => ({ x: x + 3, y })) }],
    };
    const result = searchCatalog({ catalog: [first, second], query, candidateLimit: 1 });
    expect(result.map(({ setup }) => setup.id)).toEqual(["long"]);
  });
});

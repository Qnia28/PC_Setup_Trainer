import { describe, expect, it } from "vitest";
import { createBoard } from "../../../src/engine/board";
import { PIECES, type Piece } from "../../../src/engine/types";
import { querySetups, recommendationProgram } from "../../../src/setups/query";
import { selectPromotedFile } from "../../../src/setups/registry/promoted";

function qbSearch(last: Piece, hidden: Piece) {
  const [hold, active, ...buildNext] = PIECES.filter((piece) => piece !== last && piece !== hidden);
  const registry = selectPromotedFile("QB/cycle-1-advanced-qb-setups.json");
  const step = recommendationProgram({
    cycle: 1, board: createBoard(), hold, active, next: [...buildNext, last, hidden],
  }, registry).next();
  if (step.done || step.value.type !== "search") throw new Error(`Missing Cycle 1 QB search for ${last}${hidden}`);
  return step.value.search;
}

describe("Cycle 1 advanced QB recommendation integration", () => {
  it("shows an exact occupied-HOLD TO branch in the separate QB section", () => {
    const candidates = querySetups({
      cycle: 1,
      board: createBoard(),
      hold: "I",
      active: "L",
      next: ["S", "Z", "J", "T", "O"],
    });
    const qb = candidates.filter(({ qbCondition }) => qbCondition !== undefined);
    expect(qb.length).toBeGreaterThan(0);
    expect(qb.every(({ qbCondition, policy }) =>
      qbCondition === "Cycle 1 TO QB" && policy?.ruleId === "cycle1-advanced-qb-to")).toBe(true);
    expect(qb.every(({ plan }) => plan.steps
      .filter(({ action }) => action === "place")
      .every(({ piece }) => piece !== "T" && piece !== "O"))).toBe(true);
  });

  it("routes the same TO condition from a distinct HOLD-empty prefix", () => {
    const candidates = querySetups({
      cycle: 1,
      board: createBoard(),
      hold: null,
      active: "I",
      next: ["L", "S", "Z", "J", "T"],
    });
    expect(candidates.some(({ qbCondition }) => qbCondition === "Cycle 1 TO QB")).toBe(true);
    expect(candidates.filter(({ qbCondition }) => qbCondition !== undefined)
      .every(({ plan }) => plan.steps
        .filter(({ action }) => action === "place")
        .every(({ piece }) => piece !== "T" && piece !== "O"))).toBe(true);
  });

  it("does not infer an advanced QB branch from a duplicate HOLD-empty prefix", () => {
    const candidates = querySetups({
      cycle: 1,
      board: createBoard(),
      hold: null,
      active: "I",
      next: ["L", "S", "Z", "J", "I"],
    });
    expect(candidates.some(({ qbCondition }) => qbCondition?.startsWith("Cycle 1 "))).toBe(false);
  });

  it("keeps fixed-left geometry, Box variants and independent source forms in the search", () => {
    const fixedLeftId = "cycle1-advanced-qb-014-f000";
    const source = selectPromotedFile("QB/cycle-1-advanced-qb-setups.json")[0]
      .catalog.find(({ id }) => id === fixedLeftId);
    const fixedLeft = qbSearch("O", "J").catalog.find(({ id }) => id === fixedLeftId);
    expect(fixedLeft).toBeDefined();
    expect(fixedLeft?.placements).toEqual(source?.placements);
    expect(qbSearch("O", "Z").catalog.filter(({ id }) =>
      id.startsWith("cycle1-advanced-qb-072-f000--mirror--box-")).length).toBeGreaterThan(1);
    expect(qbSearch("I", "S").catalog.map(({ id }) => id)).toEqual(expect.arrayContaining([
      "cycle1-advanced-qb-051-f000", "cycle1-advanced-qb-051-f001",
    ]));
  });

  it("scores shared geometry separately for each observed order", () => {
    for (const [last, hidden, rank] of [["T", "O", 3], ["O", "T", 1]] as const) {
      const search = qbSearch(last, hidden);
      const setup = search.catalog.find(({ id }) => id === "cycle1-advanced-qb-004-f000");
      expect(setup).toBeDefined();
      expect(search.scoreForSetup?.(setup!)[0]).toBe(rank);
    }
  });
});

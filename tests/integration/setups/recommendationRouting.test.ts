import { describe, expect, it } from "vitest";
import rawClassIndex from "../../../setups/cycle-5-class-index.json";
import { createBoard } from "../../../src/engine/board";
import { PIECES, type Piece } from "../../../src/engine/types";
import {
  promotedCycle5AdvancedBundleForPair,
  promotedCycle5AdvancedSources,
} from "../../../src/setups/cycle5AdvancedCatalog";
import { setupsForCycle5Class } from "../../../src/setups/cycle5Catalog";
import { cycle5PiecePairKey, fitsCycle5BuildPool } from "../../../src/setups/cycle5Context";
import { querySetups, recommendationProgram, type SetupQuery } from "../../../src/setups/query";
import { promotedRegistry } from "../../../src/setups/registry/promoted";

function queryForPair(hold: Piece, active: Piece): SetupQuery {
  const next = PIECES.filter((piece) => piece !== hold && piece !== active);
  return {
    cycle: 5,
    board: createBoard(),
    active,
    hold,
    next,
    holdAvailable: true,
  };
}

describe("Cycle 5 recommendation routing", () => {
  it("routes every distinct HOLD+ACTIVE pair through only its normal class catalog", () => {
    const normal = promotedRegistry().filter(({ kind, cycle }) => kind === "structured" && cycle === 5);
    for (let left = 0; left < PIECES.length; left += 1) {
      for (let right = left + 1; right < PIECES.length; right += 1) {
        const hold = PIECES[left]!;
        const active = PIECES[right]!;
        const query = queryForPair(hold, active);
        const expected = setupsForCycle5Class([hold, active])
          .filter((setup) => fitsCycle5BuildPool(setup, [hold, active, ...query.next]));
        const program = recommendationProgram(query, normal);
        const operation = program.next();
        if (operation.done || operation.value.type !== "search") throw new Error(`Missing search for ${hold}${active}`);
        expect(operation.value.search.catalog.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
        expect(program.next([]).value).toMatchObject({ type: "stage", result: { complete: true } });
      }
    }
  });

  it("fails closed for duplicate HOLD+ACTIVE pairs", () => {
    for (const piece of PIECES) {
      const candidates = querySetups({
        cycle: 5,
        board: createBoard(),
        active: piece,
        hold: piece,
        next: PIECES.filter((candidate) => candidate !== piece).slice(0, 5),
        holdAvailable: true,
      });
      expect(candidates).toEqual([]);
    }
  });

  it("matches Advanced availability and mirror direction to current promoted data", () => {
    const activeClassIds = new Set(promotedCycle5AdvancedSources().map(({ classId }) => classId));
    const classes = Object.values(rawClassIndex.classes) as unknown as Array<{
      sourceFileClass: string;
      firstBagPieces: [Piece, Piece];
      sourceDirection: "source-basis" | "horizontal-runtime-mirror";
    }>;
    const expectedAvailable = classes.filter(({ sourceFileClass }) => activeClassIds.has(sourceFileClass)).length;
    let available = 0;
    let unavailable = 0;
    for (const descriptor of classes) {
      const bundle = promotedCycle5AdvancedBundleForPair(descriptor.firstBagPieces);
      if (!activeClassIds.has(descriptor.sourceFileClass)) {
        expect(bundle).toBeNull();
        unavailable += 1;
        continue;
      }
      expect(bundle).not.toBeNull();
      expect(bundle!.bundleId).toBe(`promoted:cycle5-advanced-${descriptor.sourceFileClass}`);
      expect(bundle!.runtimeMirror).toBe(descriptor.sourceDirection === "horizontal-runtime-mirror");
      available += 1;
    }
    expect(available).toBe(expectedAvailable);
    expect(unavailable).toBe(classes.length - expectedAvailable);
    expect(available + unavailable).toBe(classes.length);
  });

  it("fails closed for duplicate pairs in Advanced routing", () => {
    for (const piece of PIECES) {
      expect(cycle5PiecePairKey([piece, piece])).toBe("");
      expect(promotedCycle5AdvancedBundleForPair([piece, piece])).toBeNull();
    }
  });
});

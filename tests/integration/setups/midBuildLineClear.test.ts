import { describe, expect, it } from "vitest";
import { boardHash, createBoard } from "../../../src/engine/board";
import { occupiedCells, spawnPiece } from "../../../src/engine/pieces";
import { applyUnlimitedHold, lockGameState } from "../../../src/engine/placement";
import type { Cycle, GameState, Piece } from "../../../src/engine/types";
import { visibleSetupShadowCells } from "../../../src/render/canvas";
import { targetCompleted } from "../../../src/setups/liveSetupGeometry";
import { mirrorSetup } from "../../../src/setups/mirror";
import { sharedPlacementSearch } from "../../../src/setups/placementSearch";
import { findBuildPlan, findBuildPlanCooperative } from "../../../src/setups/reachability";
import { promotedRegistry } from "../../../src/setups/registry/promoted";
import type { SetupVariant } from "../../../src/setups/schema";
import { shouldAutoHideSetupShadow } from "../../../src/setups/shadow";
import { findBuildPlan as baselinePlan } from "./fixtures/reachabilityBaseline";

const cases = [
  {
    id: "geometry-cycle-8-ox-item-040-f000", cycle: 1, hold: "O", queue: "ZOJLIT", cap: 5,
    firstClearAt: 4, removedRow: 0, firstClearBoard: "OOJ....LOO", firstClearShadow: "...IIII...",
    finalBoard: "", pc: 1,
  },
  {
    id: "cycle3-extra-i-001-f000", cycle: 3, hold: "I", queue: "JILSZOT", cap: 6,
    firstClearAt: 5, removedRow: 1, firstClearBoard: "JJJ...ZZSL/.......SLL",
    firstClearShadow: "........../OO......../OO....IIII", finalBoard: "JJJ...ZZSL/OO.....SLL/OO....IIII", pc: 0,
  },
  {
    id: "cycle4-no-osoz-004-f000", cycle: 4, hold: "J", queue: "TILZOI", cap: 3,
    firstClearAt: 3, removedRow: 0, firstClearBoard: "J........L", firstClearShadow: "........Z./........ZZ/.........Z",
    finalBoard: "J.......ZL/........ZZ/.........Z", pc: 0,
  },
  {
    id: "cycle5-oi-008-f000", cycle: 5, hold: "O", queue: "IOIJLS", cap: 5,
    firstClearAt: 3, removedRow: 0, firstClearBoard: "OO........", firstClearShadow: "........../OO......../OO........",
    finalBoard: "OO......../OO......../OO........", pc: 0,
  },
  {
    id: "cycle7-4p-072-f000", cycle: 7, hold: "J", queue: "LIIOJL", cap: 2,
    firstClearAt: 3, removedRow: 0, firstClearBoard: "L........./L.........",
    firstClearShadow: "........JJ/.........J/.........J", finalBoard: "L.......JJ/L........J/.........J", pc: 0,
  },
  {
    id: "geometry-cycle-8-ix-item-009-f000", cycle: 1, hold: "I", queue: "JIOSLZ", cap: 5,
    firstClearAt: 3, removedRow: 0, firstClearBoard: "........OO", firstClearShadow: "......SS../.......SS.",
    finalBoard: "......SSOO/.......SS.", pc: 0,
  },
  {
    id: "cycle3-extra-o-017-f000", cycle: 3, hold: "O", queue: "SOLJIZT", cap: 6,
    firstClearAt: 4, removedRow: 1, firstClearBoard: "OOL....JOO", firstClearShadow: "...IIII...",
    finalBoard: "", pc: 1,
  },
  {
    id: "cycle3-extra-o-017-f000--mirror", cycle: 3, hold: "O", queue: "ZOJLIST", cap: 6,
    firstClearAt: 4, removedRow: 1, firstClearBoard: "OOL....JOO", firstClearShadow: "...IIII...",
    finalBoard: "", pc: 1,
  },
] as const satisfies ReadonlyArray<{
  id: string; cycle: Cycle; hold: Piece; queue: string; cap: number;
  firstClearAt: number; removedRow: number; firstClearBoard: string; firstClearShadow: string; finalBoard: string; pc: number;
}>;

const finite = { refillBag: false };
const control = { onNode() {} };
const catalog = promotedRegistry().filter(({ active }) => active).flatMap(({ catalog }) => catalog);

function occupiedRows(board: GameState["board"]): string {
  return boardHash(board).replace(/(?:^|\/)\.{10}(?:\/\.{10})*$/, "");
}

describe("clear-aware setup build plans", () => {
  it.each(cases)("$id builds on the engine board for $hold | $queue", async (test) => {
    const mirrored = test.id.endsWith("--mirror");
    const source = catalog.find(({ id }) => id === test.id.replace(/--mirror$/, ""))!;
    expect(source).toBeDefined();
    const setup = mirrored ? mirrorSetup(source) : source;
    const [active, ...next] = [...test.queue] as Piece[];
    const board = createBoard(24);
    const args = [setup, board, active, test.hold, next, true, test.cap] as const;
    const plan = findBuildPlan(...args);
    expect(plan).not.toBeNull();
    expect(await findBuildPlanCooperative(...args, new Map(), control)).toEqual(plan);

    let game: GameState = {
      board, active: spawnPiece(active, board.length), hold: test.hold, holdUsedThisTurn: false,
      bag: { queue: [...next, "I"], rngState: 0 }, seed: "",
      run: {
        cycle: test.cycle, pcCount: 0, linesSinceLastPc: 0, piecesLockedSinceLastPc: 0,
        status: "playing", message: "",
      },
    };
    const remaining = new Map(setup.placements.map((placement) => [placement.id, placement]));
    let locks = 0;
    for (const step of plan!.steps) {
      expect(game.active.piece).toBe(step.piece);
      if (step.action === "hold") {
        game = applyUnlimitedHold(game, finite);
        continue;
      }
      const target = remaining.get(step.placementId!)!;
      expect(target.piece).toBe(step.piece);
      remaining.delete(target.id);
      const cells = locks < test.firstClearAt ? target.cells
        : target.cells.map(({ x, y }) => ({ x, y: y - Number(y > test.removedRow) }));
      const search = sharedPlacementSearch(game.board, step.piece);
      const targets = search.targets({ ...target, cells });
      while (targets.length && !search.reached(targets) && !search.exhausted) search.step();
      const pose = search.reachedPlacement(targets);
      expect(pose, `lock ${locks + 1}: ${target.id}`).toBeDefined();
      game = lockGameState({ ...game, active: pose! }, finite);
      expect(game.run.status).toBe("playing");
      locks++;
      if (locks <= test.firstClearAt) {
        expect(game.run.linesSinceLastPc).toBe(Number(locks === test.firstClearAt));
      }
      if (locks === test.firstClearAt) {
        expect(occupiedRows(game.board)).toBe(test.firstClearBoard);
        const shadow = createBoard(game.board.length);
        const cells = visibleSetupShadowCells(game, setup);
        for (const { cell: { x, y }, piece } of cells) shadow[y][x] = piece;
        expect(occupiedRows(shadow)).toBe(test.firstClearShadow);
        expect(cells).toHaveLength(test.firstClearShadow.replace(/[./]/g, "").length);
        expect(shouldAutoHideSetupShadow(game.board, setup, locks, game.run.linesSinceLastPc)).toBe(false);
        expect(targetCompleted(game, setup)).toBe(false);
      }
    }
    expect(remaining.size).toBe(0);
    expect(occupiedRows(game.board)).toBe(test.finalBoard);
    expect(game.run.pcCount).toBe(test.pc);
    if (test.pc === 0) {
      expect(targetCompleted(game, setup)).toBe(true);
      expect(visibleSetupShadowCells(game, setup)).toEqual([]);
    }
  });

  it("keeps a setup without full rows byte-identical to the static search", async () => {
    const setup: SetupVariant = {
      id: "no-full-row", cycle: 1, family: "test", displayName: "No full row", difficulty: 1,
      reviewStatus: "reviewed", pieceSignature: ["O", "O"],
      placements: [0, 2].map((x) => ({
        id: `o${x}`, piece: "O", cells: occupiedCells({ piece: "O", orientation: "N", x, y: 0 }),
      })),
    };
    const args = [setup, createBoard(10), "O", "O", ["J"] as Piece[], true, 1] as const;
    const expected = baselinePlan(...args);
    expect(expected?.holds).toBe(1);
    expect(JSON.stringify(findBuildPlan(...args))).toBe(JSON.stringify(expected));
    expect(JSON.stringify(await findBuildPlanCooperative(...args, new Map(), control))).toBe(JSON.stringify(expected));
  });
});

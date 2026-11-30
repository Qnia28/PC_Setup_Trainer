import { boardHash, isBoardEmpty, lockPiece } from "../../engine/board";
import { spawnPiece } from "../../engine/pieces";
import { applyUnlimitedHold, lockGameState } from "../../engine/placement";
import { PIECES, type GameState, type Piece } from "../../engine/types";
import { sortedSignature } from "../core/pieces";
import { cycle1QueueContext } from "../cycle1Context";
import { sharedPlacementSearch } from "../placementSearch";
import type { Cycle4DuplicateTwoLinePc } from "../policy/schema/cycle4Duplicate";
import type { SetupQuery } from "../query";
import type { BuildPlan, BuildStep } from "../reachability";
import type { SetupVariant, TargetPlacement } from "../schema";

interface SearchState {
  game: GameState;
  /** Slot IDs: -2 is initial HOLD, -1 is initial ACTIVE, and 0+ indexes the starting NEXT. */
  activeSlot: number;
  holdSlot: number | null;
  nextSlot: number;
  remaining: TargetPlacement[];
  /** Original target row at each surviving live row index. */
  liveRows: number[];
  usedF1: boolean;
  steps: BuildStep[];
  holds: number;
}

const finite = { refillBag: false };

/** This search only verifies the five locks of an authored Cycle 4 2L target. */
export function* searchCycle4TwoLine(
  setup: SetupVariant, query: SetupQuery, placeableNextCount: number, { next }: Cycle4DuplicateTwoLinePc,
): Generator<void, BuildPlan | null> {
  const f1Slot = placeableNextCount - Number(next.cycle === 8);
  const following = query.next.slice(f1Slot, f1Slot + 7);
  if (!isBoardEmpty(query.board) || setup.placements.length !== 5
    || !matchesSupply(setup, query, f1Slot, next) || new Set(following).size !== following.length) return null;

  // Complete the known seven-bag prefix for the engine's draw/spawn. Unknown tokens
  // are outside the placement cap; their order cannot affect the proved destination.
  const queue = [...query.next.slice(0, f1Slot), ...following, ...PIECES.filter(piece => !following.includes(piece))];
  const pending: SearchState[] = [{
    game: {
      board: query.board, active: spawnPiece(query.active, query.board.length), hold: query.hold, holdUsedThisTurn: false,
      bag: { queue, rngState: 0 }, seed: "",
      run: { cycle: 4, pcCount: 0, piecesLockedSinceLastPc: 0, linesSinceLastPc: 0, status: "playing", message: "" },
    },
    activeSlot: -1, holdSlot: query.hold === null ? null : -2, nextSlot: 0,
    remaining: setup.placements, liveRows: [0, 1], usedF1: false, steps: [], holds: 0,
  }];
  const seen = new Set<string>();
  const cache = new Map<string, boolean>();
  for (let i = 0; i < pending.length; i++) {
    yield;
    const state = pending[i];
    const { game, activeSlot, holdSlot, nextSlot, remaining, liveRows, usedF1, steps, holds } = state;
    const key = `${boardHash(game.board)}|${activeSlot}|${holdSlot}|${nextSlot}|${liveRows}|${usedF1}|${remaining.map(({ id }) => id)}`;
    if (seen.has(key) || game.run.status !== "playing") continue;
    seen.add(key);

    if (activeSlot < placeableNextCount) {
      for (const target of remaining) {
        if (target.piece !== game.active.piece) continue;
        const graph = sharedPlacementSearch(game.board, target.piece, cache);
        const targets = graph.targets({ ...target, cells: target.cells.map(({ x, y }) => ({ x, y: liveRows.indexOf(y) })) });
        while (targets.length && !graph.reached(targets) && !graph.exhausted) {
          yield;
          graph.step();
        }
        const pose = graph.reachedPlacement(targets);
        if (!pose) continue;
        const locked = lockPiece(game.board, pose);
        const rows = liveRows.filter((_, y) => locked[y].some(cell => cell === null));
        const after = lockGameState({ ...game, active: pose }, finite);
        const placed: SearchState = {
          ...state, game: after, liveRows: rows, activeSlot: nextSlot, nextSlot: nextSlot + 1,
          usedF1: usedF1 || activeSlot === f1Slot, remaining: remaining.filter(item => item !== target),
          steps: [...steps, { action: "place", piece: target.piece, placementId: target.id }],
        };
        if (!placed.remaining.length) {
          if (matchesDestination(placed, f1Slot, next)) return { steps: placed.steps, holds };
        } else if (after.run.pcCount === 0) pending.push(placed);
      }
    }

    pending.push({
      ...state, game: applyUnlimitedHold(game, finite), holdSlot: activeSlot,
      activeSlot: holdSlot ?? nextSlot, nextSlot: nextSlot + Number(holdSlot === null), holds: holds + 1,
      steps: [...steps, { action: "hold", piece: game.active.piece,
        source: activeSlot < query.next.length ? "visible" : "synthetic-next-bag-buffer" }],
    });
  }
  return null;
}

function matchesSupply(
  setup: SetupVariant, { hold, active, next }: SetupQuery, f1Slot: number, destination: Cycle4DuplicateTwoLinePc["next"],
): boolean {
  const pool = [...(hold === null ? [] : [hold]), active, ...next.slice(0, f1Slot)];
  if (pool.length !== 5) return false;
  if (destination.cycle === 8) {
    const extra = pool.indexOf(destination.extraPiece);
    if (extra === -1 || next[f1Slot] !== destination.replacedPiece) return false;
    pool.splice(extra, 1, next[f1Slot]);
  }
  return sortedSignature(setup.placements.map(({ piece }) => piece)) === sortedSignature(pool);
}

function matchesDestination(
  { game, activeSlot, holdSlot, liveRows, usedF1 }: SearchState,
  f1Slot: number, next: Cycle4DuplicateTwoLinePc["next"],
): boolean {
  if (game.run.pcCount !== 1 || game.run.cycle !== 1 || game.run.status !== "playing"
    || liveRows.length || !isBoardEmpty(game.board)) return false;
  if (next.cycle === 1) {
    if (usedF1 || (holdSlot === null ? activeSlot !== f1Slot : holdSlot !== f1Slot || activeSlot !== f1Slot + 1)) return false;
  } else if (!usedF1 || holdSlot === null || holdSlot >= f1Slot || game.hold !== next.extraPiece || activeSlot !== f1Slot + 1) {
    return false;
  }
  const context = cycle1QueueContext({ cycle: game.run.cycle, board: game.board,
    hold: game.hold, active: game.active.piece, next: game.bag.queue });
  return next.cycle === 1
    ? context?.classificationMode === (holdSlot === null ? "normal-seven-bag-prefix" : "normal-seven-bag")
    : context?.replacement?.label === `${next.extraPiece}>${next.replacedPiece}`;
}

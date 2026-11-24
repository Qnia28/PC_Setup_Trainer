import { createBoard } from "../engine/board";
import { spawnPiece } from "../engine/pieces";
import { createBagState, ensureQueue } from "../engine/randomizer";
import { BOARD_HEIGHT, type GameState, type Piece } from "../engine/types";
import {
  hasDuplicatePiece,
  isReplacementSeven,
  realizePracticeQueue,
  type PracticeDisplayCycle,
  type PracticeExpression,
} from "./expression";

export interface PracticeStart {
  state: GameState;
  /** User-facing PC#; Cycle 8 runs as engine Cycle 1 with HOLD filled. */
  displayCycle: PracticeDisplayCycle;
}

/**
 * Builds the playable start of one practice queue. The start pieces are the
 * remainder of the current bag: the first is HOLD and the second ACTIVE, except
 * that a seven-distinct Cycle 1 bag starts with an empty HOLD like a new game.
 * A seven-piece start containing a duplicate keeps its first piece in HOLD so
 * the live Cycle 1 context sees the complete replacement window (Cycle 8).
 */
export function createPracticeStart(expression: PracticeExpression, seed: string, boardHeight = BOARD_HEIGHT): PracticeStart {
  const { start, nextBag } = realizePracticeQueue(expression, seed);
  const tail = ensureQueue(createBagState(`${seed}:practice-tail`), 14);
  const following: Piece[] = [...(nextBag ?? []), ...tail.queue];
  const emptyHold = start.length === 7 && !hasDuplicatePiece(start);

  let hold: Piece | null;
  let active: Piece;
  let queue: Piece[];
  if (emptyHold) {
    hold = null;
    active = start[0]!;
    queue = [...start.slice(1), ...following];
  } else if (start.length === 1) {
    hold = start[0]!;
    active = following[0]!;
    queue = following.slice(1);
  } else {
    hold = start[0]!;
    active = start[1]!;
    queue = [...start.slice(2), ...following];
  }

  const displayCycle: PracticeDisplayCycle = expression.countCycle === 1 && isReplacementSeven(start)
    ? 8
    : expression.countCycle;
  const engineCycle = expression.countCycle;
  return {
    displayCycle,
    state: {
      board: createBoard(boardHeight),
      active: spawnPiece(active, boardHeight),
      hold,
      holdUsedThisTurn: false,
      bag: { rngState: tail.rngState, queue },
      run: {
        cycle: engineCycle,
        pcCount: 0,
        piecesLockedSinceLastPc: 0,
        linesSinceLastPc: 0,
        status: "playing",
        message: `PC# ${displayCycle} practice.`,
      },
      seed,
    },
  };
}

export function randomPracticeSeed(): string {
  return Math.random().toString(36).slice(2, 10);
}

export type PracticeLockOutcome = "success" | "failed" | "continue";

/** A practice attempt ends at its first Perfect Clear (2L or 4L) or at failure. */
export function practiceLockOutcome(before: GameState, after: GameState): PracticeLockOutcome {
  if (after.run.pcCount > before.run.pcCount) return "success";
  if (after.run.status === "failed" && before.run.status !== "failed") return "failed";
  return "continue";
}

/** Hard drop restarts a failed attempt only after this guard, so a repeated drop cannot skip the failure screen. */
export const PRACTICE_FAILURE_RESTART_GUARD_MS = 200;

export function canRestartFromFailure(failedAt: number | null, now: number): boolean {
  return failedAt !== null && now - failedAt >= PRACTICE_FAILURE_RESTART_GUARD_MS;
}

export interface PracticeLink {
  expression: string;
  seed: string;
}

export function practiceLinkSearch({ expression, seed }: PracticeLink): string {
  const params = new URLSearchParams({ q: expression, seed });
  return `?${params.toString()}`;
}

export function readPracticeLink(search: string): Partial<PracticeLink> {
  const params = new URLSearchParams(search);
  return {
    expression: params.get("q") ?? undefined,
    seed: params.get("seed") ?? undefined,
  };
}

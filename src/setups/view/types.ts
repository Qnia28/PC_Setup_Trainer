import type { Cycle, Piece } from "../../engine/types";

/**
 * Named queue windows, always in observed (unreflected) orientation.
 * A rule path reflects a window itself when its basis requires it.
 *
 * - `hold`, `active`, `next`: raw slots (`hold` is empty when HOLD is empty).
 * - `active-next`: ACTIVE followed by NEXT.
 * - `build`: the cycle's ordered build pool (the context's buildPieces).
 * - `following-bag`: visible pieces after the placeable build window, never inferred.
 * - `current-pool-stream`: Cycle 4 duplicate pool in ACTIVE/NEXT order, excluding start HOLD.
 * - `new-bag`: the visible pieces of the bag that started this cycle, plus the inferred final piece
 *   when the context infers one (Cycle 1 HOLD-empty, Cycle 3). Cycle 5: NEXT[0:5].
 * - `visible-seven`: HOLD, ACTIVE, NEXT[0:5] (Cycle 5).
 * - `last-two`: Cycle 1 ordered last two (NEXT[3:5], or NEXT[4] + inferred piece).
 */
export type BaseWindow =
  | "hold"
  | "active"
  | "next"
  | "active-next"
  | "build"
  | "following-bag"
  | "current-pool-stream"
  | "new-bag"
  | "visible-seven"
  | "last-two";

/** A window slice. A condition on a slice that is not fully visible is unobservable, not false. */
export interface WindowRef {
  base: BaseWindow;
  start?: number;
  length?: number;
}

export interface QueueView {
  /** Data-domain cycle; a Cycle 1 replacement window is 8. */
  dataCycle: Cycle | 8;
  /** Class key used by the registry to pick class bundles. */
  classKey?: string;
  build: {
    pieces: readonly Piece[];
    searchNext: readonly Piece[];
    placeableNextCount: number;
  };
  windows: Partial<Record<BaseWindow, readonly Piece[]>>;
  replacement?: { extraPiece: Piece; replacedPiece: Piece };
}

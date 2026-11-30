import type { Board } from "../engine/types";
import type { TargetPlacement } from "./schema";

export function remapPlacementRows(target: TargetPlacement, liveRows: readonly number[]): TargetPlacement {
  return { ...target, cells: target.cells.map(({ x, y }) => ({ x, y: liveRows.indexOf(y) })) };
}

/** Newly added empty rows have no authored counterpart. */
export function authoredRowsAfterLock(liveRows: number[], lockedBoard: Board): number[] {
  return liveRows.filter((_, y) => lockedBoard[y].some((cell) => cell === null));
}

import { BOARD_WIDTH, type Board, type GameState } from "../engine/types";
import { remapPlacementRows } from "./liveRows";
import { isSolutionShadowSetup, type SetupVariant } from "./schema";
import { setupGeometryProgress } from "./setupGeometryProgress";

export function liveSetupGeometry(setup: SetupVariant, board: Board, linesSinceLastPc: number): SetupVariant {
  if (linesSinceLastPc === 0 || isSolutionShadowSetup(setup)) return setup;

  const cellsByRow = new Map<number, number>();
  for (const placement of setup.placements) {
    for (const { y } of placement.cells) cellsByRow.set(y, (cellsByRow.get(y) ?? 0) + 1);
  }
  const fullRows = [...cellsByRow].flatMap(([y, count]) => count === BOARD_WIDTH ? [y] : []).sort((a, b) => a - b);
  if (fullRows.length < linesSinceLastPc) return setup;

  const authoredRows = Array.from({ length: Math.max(...cellsByRow.keys()) + 1 }, (_, y) => y);
  const removed = new Set<number>();
  return chooseRows(0) ?? setup;

  function chooseRows(start: number): SetupVariant | null {
    const count = linesSinceLastPc - removed.size;
    if (!count) return project();
    for (let i = start; i <= fullRows.length - count; i++) {
      removed.add(fullRows[i]);
      const projected = chooseRows(i + 1);
      if (projected) return projected;
      removed.delete(fullRows[i]);
    }
    return null;
  }

  function project(): SetupVariant | null {
    const liveRows = authoredRows.filter((y) => !removed.has(y));
    const placements = setup.placements.map((placement) => {
      const mapped = remapPlacementRows(placement, liveRows);
      return { ...mapped, cells: mapped.cells.filter(({ y }) => y >= 0) };
    });
    const projected = { ...setup, placements };
    const progress = setupGeometryProgress(projected, board);
    if (progress.status === "invalid") return null;
    // Pieces that filled a cleared row must have locked, even if none of their cells survived.
    if (placements.some(({ id, cells }, i) => cells.length < setup.placements[i].cells.length
      && !progress.completedPlacementIds.includes(id))) return null;
    return projected;
  }
}

export function targetCompleted({ board, run }: Pick<GameState, "board" | "run">, setup: SetupVariant): boolean {
  return liveSetupGeometry(setup, board, run.linesSinceLastPc).placements.every(({ piece, cells }) =>
    cells.every(({ x, y }) => board[y]?.[x] === piece));
}

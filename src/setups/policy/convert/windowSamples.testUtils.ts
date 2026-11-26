import { PIECES, type Piece } from "../../../engine/types";
import type { SetupQuery } from "../../query";
import type { QueueView } from "../../view/types";
import { resolveWindow } from "../evaluateCondition";
import type { SelectionApplicability } from "../selectionIr";

export function pieceSequences(length: number, distinct = true, pieces: readonly Piece[] = PIECES): Piece[][] {
  if (length === 0) return [[]];
  return pieces.flatMap((piece) =>
    pieceSequences(length - 1, distinct, distinct ? pieces.filter((other) => other !== piece) : pieces)
      .map((tail) => [piece, ...tail]));
}

export function hasRequiredWindows(applicability: SelectionApplicability | undefined, windows: QueueView["windows"]): boolean {
  return applicability?.requiredWindows?.every(({ window, distinct }) => {
    const pieces = resolveWindow(windows, window);
    return pieces !== undefined && (!distinct || new Set(pieces).size === pieces.length);
  }) ?? true;
}

export function cycle7Query(prior: Piece[], following: Piece[], withHold = true): SetupQuery {
  const [first, second, ...tail] = prior;
  return withHold
    ? { cycle: 7, hold: first, active: second, next: [...tail, ...following], board: [] }
    : { cycle: 7, hold: null, active: first, next: [second, ...tail, ...following], board: [] };
}

export function* cycle7TwoSlotQueries(): Generator<SetupQuery> {
  const priorClasses = pieceSequences(3, false).filter(([a, b, c]) => a <= b && b <= c);
  const following = [[], ...pieceSequences(1), ...pieceSequences(2, false)];
  for (const prior of priorClasses) {
    for (const next of following) {
      yield cycle7Query(prior, next);
      yield cycle7Query(prior, next, false);
    }
  }
}

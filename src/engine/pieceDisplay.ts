import type { Piece } from "./types";

/** Canonical order for unordered tetromino sets shown to the user. */
export const PIECE_DISPLAY_ORDER = ["T", "O", "I", "L", "J", "S", "Z"] as const satisfies readonly Piece[];

const displayRank = new Map<Piece, number>(
  PIECE_DISPLAY_ORDER.map((piece, index) => [piece, index]),
);
const PIECE_NOTATION_TOKEN = /(?<![A-Z])([TOILJSZ]{2,})(?![A-Z])/g;

export function sortPiecesForDisplay<T extends Piece>(pieces: readonly T[]): T[] {
  return [...pieces].sort((left, right) => displayRank.get(left)! - displayRank.get(right)!);
}

export function formatPieceSetForDisplay(
  pieces: readonly Piece[],
  separator = "",
): string {
  return sortPiecesForDisplay(pieces).join(separator);
}

/** A duplicated pair leads, as in the source notation: `IIOL`, `TTOS`. */
export function formatDuplicatePairForDisplay(pieces: readonly Piece[]): string {
  const pair = pieces.find((piece, index) => pieces.indexOf(piece) !== index)!;
  const rest = [...pieces];
  rest.splice(rest.indexOf(pair), 1);
  rest.splice(rest.indexOf(pair), 1);
  return `${pair}${pair}${formatPieceSetForDisplay(rest)}`;
}

/**
 * Normalizes only standalone uppercase tetromino tokens inside a UI label.
 * Callers must not pass queue/order-sensitive strings to this function.
 * A token with a repeated piece is a duplicate class (`IIOL`) and keeps its pair-first order.
 */
export function normalizePieceNotationForDisplay(label: string): string {
  return label.replace(PIECE_NOTATION_TOKEN, (token) =>
    new Set(token).size < token.length ? token : formatPieceSetForDisplay([...token] as Piece[]));
}

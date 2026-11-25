import { PIECES, type Piece } from "../../engine/types";

export function pieceCounts(pieces: readonly Piece[]): Map<Piece, number> {
  const counts = new Map<Piece, number>();
  for (const piece of pieces) counts.set(piece, (counts.get(piece) ?? 0) + 1);
  return counts;
}

export function fitsPieceMultiset(signature: readonly Piece[], pool: readonly Piece[]): boolean {
  const available = pieceCounts(pool);
  for (const [piece, count] of pieceCounts(signature)) {
    if ((available.get(piece) ?? 0) < count) return false;
  }
  return true;
}

const pieceOrder = new Map(PIECES.map((piece, index) => [piece, index]));

export function piecePairKey(pieces: readonly Piece[]): string {
  if (pieces.length !== 2 || pieces[0] === pieces[1]) return "";
  return [...pieces].sort((left, right) => pieceOrder.get(left)! - pieceOrder.get(right)!).join("");
}

export function sortedSignature(pieces: readonly Piece[]): string {
  return [...pieces].sort().join("");
}

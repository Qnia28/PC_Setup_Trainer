import { PIECES, type Piece } from "../../engine/types";
import { pieceCounts, piecePairKey, sortedSignature } from "../core/pieces";
import type { SetupQuery } from "../query";
import type { QueueView } from "./types";

export function queueViewFor(query: SetupQuery): QueueView | null {
  const { cycle, hold } = query;
  switch (cycle) {
    case 1: return cycle1View(query);
    case 2: return cycle2View(query);
    case 3: return cycle3View(query);
    case 4: return cycle4View(query);
    case 5: return cycle5View(query);
    case 6: return cycle6View(query);
    case 7: return viewWithFollowingBag(query, hold === null ? 2 : 1);
  }
}

function cycle1View(query: SetupQuery): QueueView | null {
  const { hold, next } = query;
  if (next.length < 5) return null;

  const visible = buildPool(query, 5);
  if (hold === null) {
    const inferred = inferredLastPiece(visible);
    if (inferred) {
      const newBag = [...visible, inferred];
      const view = buildView(query, newBag, [...next.slice(0, 5), inferred], 6);
      view.windows["new-bag"] = newBag;
      view.windows["last-two"] = [next[4], inferred];
      view.windows["following-bag"] = next.slice(6);
      return view;
    }
    const view = buildView(query, visible, next.slice(0, 5), 5);
    view.windows["following-bag"] = next.slice(5);
    return view;
  }

  const view = buildView(query, visible, next, 5);
  view.windows["following-bag"] = next.slice(5);
  const counts = pieceCounts(visible);
  if (counts.size === 7) {
    view.windows["new-bag"] = visible;
    view.windows["last-two"] = next.slice(3, 5);
  } else if (counts.size === 6) {
    const extraPiece = PIECES.find((piece) => counts.get(piece) === 2)!;
    const replacedPiece = PIECES.find((piece) => !counts.has(piece))!;
    view.dataCycle = 8;
    view.replacement = { extraPiece, replacedPiece };
  }
  return view;
}

function cycle3View(query: SetupQuery): QueueView | null {
  const { hold, active, next } = query;
  if (hold === null || next.length < 5) return null;

  const visibleNext = next.slice(0, 5);
  const visible = [active, ...visibleNext];
  const inferred = inferredLastPiece(visible);
  if (!inferred) return null;

  const newBag = [...visible, inferred];
  const view = buildView(query, [hold, ...newBag], [...visibleNext, inferred], 6);
  view.classKey = hold;
  view.windows["new-bag"] = newBag;
  return view;
}

function cycle2View(query: SetupQuery): QueueView | null {
  const view = viewWithFollowingBag(query, query.hold === null ? 3 : 2);
  // Only one duplicated pair (2,1,1) is a duplicate class; distinct pools keep the unclassified view.
  if (view && new Set(view.build.pieces).size === 3) view.classKey = sortedSignature(view.build.pieces);
  return view;
}

function cycle4View(query: SetupQuery): QueueView | null {
  const { hold, active, next } = query;
  const count = hold === null ? 4 : 3;
  if (next.length < count) return null;

  const pieces = buildPool(query, count);
  const distinct = new Set(pieces);
  if (distinct.size !== 4 && next.length === count) return null;
  const view = buildView(query, pieces, next, count);
  if (distinct.size === 5) {
    view.classKey = piecePairKey(PIECES.filter((piece) => !distinct.has(piece)));
  } else if (distinct.size === 4) {
    view.classKey = sortedSignature(pieces);
    view.windows["following-bag"] = next.slice(count);
    view.windows["current-pool-stream"] = [active, ...next.slice(0, count)];
  }
  return view;
}

function cycle5View(query: SetupQuery): QueueView | null {
  const { hold, active, next } = query;
  if (hold === null || next.length < 5) return null;
  const newBag = next.slice(0, 5);
  if (new Set(newBag).size !== 5) return null;

  const pieces = [hold, active, ...newBag];
  const view = buildView(query, pieces, next, 5);
  if (hold !== active) view.classKey = piecePairKey([hold, active]);
  view.windows["visible-seven"] = pieces;
  view.windows["new-bag"] = newBag;
  return view;
}

function cycle6View(query: SetupQuery): QueueView | null {
  const view = viewWithFollowingBag(query, query.hold === null ? 5 : 4, 5);
  if (!view) return null;
  const distinct = new Set(view.build.pieces);
  if (distinct.size === 6) view.classKey = PIECES.find((piece) => !distinct.has(piece));
  return view;
}

function inferredLastPiece(visible: Piece[]): Piece | undefined {
  if (new Set(visible).size === 6) return PIECES.find((piece) => !visible.includes(piece));
}

function buildPool({ hold, active, next }: SetupQuery, count: number): Piece[] {
  const visible = [active, ...next.slice(0, count)];
  if (hold !== null) visible.unshift(hold);
  return visible;
}

function viewWithFollowingBag(query: SetupQuery, count: number, minimum = count): QueueView | null {
  const { next } = query;
  if (next.length < minimum) return null;
  const view = buildView(query, buildPool(query, count), next, count);
  view.windows["following-bag"] = next.slice(count);
  return view;
}

function buildView(
  { cycle, hold, active, next }: SetupQuery,
  pieces: Piece[],
  searchNext: Piece[],
  placeableNextCount: number,
): QueueView {
  return {
    dataCycle: cycle,
    build: { pieces, searchNext, placeableNextCount },
    windows: { hold: hold === null ? [] : [hold], active: [active], next, "active-next": [active, ...next], build: pieces },
  };
}

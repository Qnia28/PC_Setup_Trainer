import type { Piece } from "../../engine/types";
import { fitsPieceMultiset } from "../core/pieces";
import { mirrorPiece } from "../mirror";
import type { QueueView, WindowRef } from "../view/types";
import type { PatternPart, QueueCondition, QueueConditionResult } from "./queueCondition";

export function resolveWindow(
  windows: QueueView["windows"],
  { base, start = 0, length }: WindowRef,
  reflect = false,
): readonly Piece[] | undefined {
  const pieces = windows[base];
  if (!pieces) return undefined;

  const end = length === undefined ? pieces.length : start + length;
  if (start < 0 || end < start || end > pieces.length) return undefined;

  const slice = start === 0 && end === pieces.length ? pieces : pieces.slice(start, end);
  return reflect ? slice.map(mirrorPiece) : slice;
}

export function evaluateCondition(
  condition: QueueCondition,
  windows: QueueView["windows"],
  options?: { reflect?: boolean },
): QueueConditionResult {
  switch (condition.op) {
    case "always": return "matched";
    case "not": {
      const result = evaluateCondition(condition.of, windows, options);
      return result === "unobservable" ? result : matchResult(result === "not-matched");
    }
    case "all":
    case "any": {
      const decisive = condition.op === "all" ? "not-matched" : "matched";
      let unobservable = false;
      for (const child of condition.of) {
        const result = evaluateCondition(child, windows, options);
        if (result === decisive) return result;
        if (result === "unobservable") unobservable = true;
      }
      return unobservable ? "unobservable" : matchResult(condition.op === "all");
    }
  }

  const window = resolveWindow(windows, condition.window, options?.reflect);
  if (!window) return "unobservable";
  switch (condition.op) {
    case "prefix-in": return matchResult(condition.values.includes(window.join("")));
    case "multiset": return matchResult(
      condition.pieces.length === window.length && fitsPieceMultiset(condition.pieces, window),
    );
    case "contains": return matchResult(condition.pieces.every((piece) => window.includes(piece)));
    case "before": {
      const a = window.indexOf(condition.a);
      const b = window.indexOf(condition.b);
      return matchResult(a >= 0 && b >= 0 && a < b);
    }
    case "pattern": {
      const result = evaluatePattern(condition.parts, window);
      return result === "matched" && condition.excludes?.some((parts) => evaluatePattern(parts, window) === "matched")
        ? "not-matched"
        : result;
    }
  }
}

function matchResult(matches: boolean): "matched" | "not-matched" {
  return matches ? "matched" : "not-matched";
}

function evaluatePattern(parts: readonly PatternPart[], window: readonly Piece[]): QueueConditionResult {
  let offset = 0;
  let matches = true;
  for (const { kind, symbols } of parts) {
    const end = offset + symbols.length;
    if (end > window.length) return "unobservable";
    // Even a known miss must account for the visibility of the remaining parts.
    if (matches) {
      matches = kind === "ordered"
        ? symbols.every((symbol, index) => symbol === "X" || symbol === window[offset + index])
        : permutationMatches(symbols, window.slice(offset, end));
    }
    offset = end;
  }
  return matchResult(matches);
}

function permutationMatches(symbols: PatternPart["symbols"], remaining: Piece[]): boolean {
  for (const symbol of symbols) {
    if (symbol === "X") continue;
    const index = remaining.indexOf(symbol);
    if (index < 0) return false;
    remaining.splice(index, 1);
  }
  return true;
}

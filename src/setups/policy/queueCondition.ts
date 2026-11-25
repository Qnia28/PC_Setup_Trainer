import type { Piece } from "../../engine/types";
import type { WindowRef } from "../view/types";

export interface PatternPart {
  readonly kind: "ordered" | "permutation";
  readonly symbols: readonly (Piece | "X")[];
}

export type QueueCondition =
  | { readonly op: "prefix-in"; readonly window: WindowRef; readonly values: readonly string[] }
  | { readonly op: "multiset" | "contains"; readonly window: WindowRef; readonly pieces: readonly Piece[] }
  | { readonly op: "before"; readonly window: WindowRef; readonly a: Piece; readonly b: Piece }
  | {
      readonly op: "pattern";
      readonly window: WindowRef;
      readonly parts: readonly PatternPart[];
      readonly excludes?: readonly (readonly PatternPart[])[];
    }
  | { readonly op: "all"; readonly of: readonly QueueCondition[] }
  | { readonly op: "any"; readonly of: readonly QueueCondition[] }
  | { readonly op: "not"; readonly of: QueueCondition }
  | { readonly op: "always" };

/**
 * Resolve the window in the rule's basis first. Missing base or incomplete
 * requested slice is unobservable; a present empty window is observable.
 * `prefix-in` compares the whole resolved string. `multiset` requires exact
 * length and multiplicity; `contains` only checks membership. `before` uses
 * the first occurrence of each piece and needs both.
 *
 * Pattern parts consume consecutive fixed widths from the start of the slice.
 * `X` consumes one visible piece in either kind of part. An incomplete main
 * pattern is unobservable. Excludes are independent prefixes of that same
 * slice: only a fully matching exclude rejects the main pattern.
 *
 * `not` preserves unobservable. `all` is false on a known miss; `any` is true
 * on a known match. Otherwise an unobservable child propagates. Empty `all`
 * matches; empty `any` does not. Unobservable is not a miss that licenses a
 * fallback: resolve its required observation before applying fallback policy.
 */
export type QueueConditionResult = "matched" | "not-matched" | "unobservable";

export type GeometryDirection = "source" | "mirror";

/**
 * All indices are first occurrences, zero-based. `ready` is the maximum
 * index of the listed pieces, or ineligible if any is absent. `min` takes
 * the lower eligible rank. For `l-before-j` only, absent L/J count as
 * `window.length`. `all-other`'s 100 is a real, eligible rank.
 *
 * - `oz-or-iz-early`: min(ready(O,Z), ready(I,Z)).
 * - `oj-early`, `ti-early`, `ts-early`: ready(O,J), ready(T,I), ready(T,S).
 * - `l-early-o-visible`: L index if both L and O are visible.
 * - `l-early-o-not-visible`: 20 + L index if L is visible and O is absent.
 * - `l-before-j`: earlier L/J index; source if L wins, mirror if J wins.
 *   Equal indices (both absent) and the other geometry direction are ineligible.
 * - `o-before-sz`: O index whenever visible, including fourth.
 * - `tsz-early`: ready(T,S,Z).
 * - `i-early`: I index when visible.
 * - `jls-or-jlz-early`: with I absent, min(ready(J,L,S), ready(J,L,Z)).
 * - `all-other`: reject visible I or J+L+(S or Z). Emit mirror iff J is
 *   visible and L is absent/later. Rank by T index, or 100 if T is absent.
 */
export type Cycle7QbRankerId =
  | "oz-or-iz-early"
  | "oj-early"
  | "ti-early"
  | "ts-early"
  | "l-early-o-visible"
  | "l-early-o-not-visible"
  | "l-before-j"
  | "o-before-sz"
  | "tsz-early"
  | "i-early"
  | "jls-or-jlz-early"
  | "all-other";

export interface Cycle7QbRankerInput {
  readonly rankerId: Cycle7QbRankerId;
  /** Already in condition basis; the ranker must not reflect it again. */
  readonly window: readonly Piece[];
  readonly direction: GeometryDirection;
}

export type Cycle7QbRank = number | "ineligible";

/**
 * Dictionary text is rendered from the authored condition, not from a live
 * match. Keep authored piece/operand order (even in permutation parts).
 * - `structured`: Prefix/Contains/Order with legacy separators and AND/OR/NOT.
 * - `cycle5-pattern`: H+A+N or Next bag (5), ordered/[permutation]! notation
 *   and the authored excludes in `(except: ...)`.
 * - `cycle8-tx`: `HOLD T · [TJZ]!O` shape; HOLD, ACTIVE+NEXT permutation and
 *   optional following slot stay separate. Post-build HOLD text is metadata.
 */
export type QueueConditionText =
  | { readonly format: "structured"; readonly condition: QueueCondition }
  | { readonly format: "cycle5-pattern"; readonly condition: Extract<QueueCondition, { op: "pattern" }> }
  | { readonly format: "cycle8-tx"; readonly condition: Extract<QueueCondition, { op: "all" }> };

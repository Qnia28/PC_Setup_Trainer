import type { Piece } from "../../engine/types";
import type { PatternPart } from "./queueCondition";

export type Cycle2DuplicatePage = "t" | "o" | "i" | "lj" | "sz";

export const CYCLE2_DUPLICATE_FOLLOWING_THREE = { base: "following-bag", length: 3 } as const;

type FollowingThree = typeof CYCLE2_DUPLICATE_FOLLOWING_THREE;

export type Cycle2DuplicateCondition =
  | { readonly op: "contains" | "multiset"; readonly window: FollowingThree; readonly pieces: readonly Piece[] }
  | { readonly op: "before"; readonly window: FollowingThree; readonly a: Piece; readonly b: Piece }
  | { readonly op: "pattern"; readonly window: FollowingThree; readonly parts: readonly PatternPart[] }
  | { readonly op: "all" | "any"; readonly of: readonly Cycle2DuplicateCondition[] };

interface Cycle2DuplicateEntryBase {
  readonly id: string;
  readonly sourceOrder: number;
  readonly classKey: string;
  readonly setupId: string;
  readonly transform: "identity" | "mirror-x";
  readonly requiredSavedPiece?: Piece;
  readonly saveTargets?: readonly Piece[];
  readonly saveTargetMode?: "fixed" | "solution-dependent";
  readonly sourceRecommended?: true;
}

export type Cycle2DuplicateEntry = Cycle2DuplicateEntryBase & (
  | { readonly kind: "qb"; readonly when: Cycle2DuplicateCondition }
  | { readonly kind: "direct"; readonly fallback?: true; readonly requiresUnbuildableSetupIds?: readonly string[] }
);

export type Cycle2DuplicateMetricValues = { readonly solveRate?: number } & (
  | { readonly saves: number; readonly saveMetricKind: "authored-t-percentage" }
  | { readonly saves?: never; readonly saveMetricKind?: never }
);

export interface Cycle2DuplicatePolicy {
  readonly id: string;
  readonly schemaVersion: 3;
  readonly cycle: 2;
  readonly classId: Cycle2DuplicatePage;
  readonly reviewStatus: "reviewed" | "draft";
  readonly entries: readonly Cycle2DuplicateEntry[];
  readonly metrics: readonly {
    readonly setupId: string;
    readonly direction: `source-basis-${string}` | `mirror-class-${string}`;
    readonly values: Cycle2DuplicateMetricValues;
  }[];
}

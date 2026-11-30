import type { Piece } from "../../../engine/types";
import type { QueueCondition } from "../queueCondition";

export const CYCLE4_DUPLICATE_PAGES = ["t", "o", "i", "lj", "sz"] as const;
export type Cycle4DuplicatePage = typeof CYCLE4_DUPLICATE_PAGES[number];

type FollowingPrefix<N extends 1 | 2 | 3> = Extract<QueueCondition, { op: "prefix-in" }> & {
  readonly window: { readonly base: "following-bag"; readonly length: N };
};

type FollowingProof = FollowingPrefix<1 | 2> | {
  readonly op: "any";
  readonly of: readonly [FollowingPrefix<1 | 2>, FollowingPrefix<1 | 2>];
};

export type Cycle4DuplicateOrder = {
  readonly op: "before";
  readonly window: { readonly base: "current-pool-stream" };
  readonly a: Piece;
  readonly b: Piece;
};

export type Cycle4DuplicateCondition = FollowingProof | {
  readonly op: "all";
  readonly of: readonly [Cycle4DuplicateOrder, FollowingProof];
};

export type Cycle4DuplicateTwoLinePc = {
  readonly lineCount: 2;
  readonly probabilityPercent?: number;
  readonly next: { readonly cycle: 1 } | {
    readonly cycle: 8;
    readonly extraPiece: Piece;
    readonly replacedPiece: Piece;
  };
};

interface EntryBase {
  readonly id: string;
  readonly sourceOrder: number;
  readonly classKey: string;
  readonly setupId: string;
  readonly transform: "identity" | "mirror-x";
}

interface AuthoredStart extends EntryBase {
  readonly requiresUnbuildableSetupIds?: readonly string[];
  readonly requiredSavedPiece?: Piece;
  readonly sourceRecommended?: true;
}

export type Cycle4DuplicateEntry =
  | (AuthoredStart & { readonly kind: "direct"; readonly when?: Cycle4DuplicateCondition; readonly routeScope?: never })
  | (AuthoredStart & { readonly kind: "qb"; readonly when: Cycle4DuplicateCondition })
  | (EntryBase & { readonly kind: "direct"; readonly routeScope: "exact"; readonly requiredSavedPiece: Piece })
  | (EntryBase & {
    readonly kind: "oqb";
    readonly requiresUnbuildableSetupIds?: readonly string[];
    readonly checkpoint: {
      readonly special: { readonly id: string; readonly when: FollowingPrefix<3>; readonly setupIds: readonly string[] };
      readonly other: { readonly id: string; readonly setupIds: readonly string[] };
    };
  })
  | (EntryBase & {
    readonly kind: "two-line-pc";
    readonly when?: FollowingPrefix<1>;
    readonly twoLinePc: Cycle4DuplicateTwoLinePc;
  });

export interface Cycle4DuplicatePolicy {
  readonly id: string;
  readonly schemaVersion: 3;
  readonly cycle: 4;
  readonly classId: Cycle4DuplicatePage;
  readonly reviewStatus: "draft" | "reviewed";
  readonly entries: readonly Cycle4DuplicateEntry[];
  readonly metrics: readonly {
    readonly setupId: string;
    readonly direction: string;
    readonly entryIds: readonly string[];
    readonly values: { readonly solveRate: number };
  }[];
}

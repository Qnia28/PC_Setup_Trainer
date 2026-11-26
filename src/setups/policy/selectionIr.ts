import type { Piece } from "../../engine/types";
import type { BundleClassRoute } from "../registry/types";
import type { WindowRef } from "../view/types";
import type { OqbPlan } from "./oqbIr";
import type {
  Cycle7QbRankerId, GeometryDirection, QueueCondition, QueueConditionText,
} from "./queueCondition";

type ExactClass = `${Piece}>${Piece}`;

export interface SelectionApplicability {
  readonly classKeys?: readonly string[];
  readonly exactClasses?: readonly ExactClass[];
  /** Matches the bundle's actual route, not just its ID (which may be shared). */
  readonly route?: BundleClassRoute;
  readonly requiredWindows?: readonly { readonly window: WindowRef; readonly distinct?: true }[];
}

export interface SelectionQueueBasis {
  readonly direction: "observed" | "reflected";
  /** Cycle 5: after reflection, use the first authored matching unordered pair for visible-seven only. */
  readonly visibleSevenClassPrefixes?: readonly (readonly [Piece, Piece])[];
}

export type SelectionRank =
  | number
  | { readonly kind: "cycle7-qb"; readonly id: Cycle7QbRankerId; readonly window: WindowRef };

export type SelectionSearchPath =
  /** Cycle 1 QB: use only this observed NEXT slice, with its length as the placement cap. */
  | {
      readonly kind: "limited-next-window";
      readonly window: WindowRef;
      readonly observationBasis?: "hold-occupied" | "hold-empty-inferred-complement";
    }
  | {
      readonly kind: "extend-placeable-next";
      readonly additional: 1 | 2;
      /** Read in observed orientation; not a piece inferred from the resulting geometry. */
      readonly savedPieceWindow?: WindowRef;
    };

export interface SelectionTargetPath {
  readonly setupId: string;
  /** Match inherited policy ID, canonical geometry ID, or exact physical ID respectively. */
  readonly binding: "source" | "geometry" | "exact";
  /** Additional canonical physical geometry check after projecting a source record. */
  readonly geometryId?: string;
  readonly applicability?: SelectionApplicability;
  readonly queueBasis: SelectionQueueBasis;
  readonly direction: GeometryDirection;
  /** Ref transform relative to bundle basis. Projected targets are matched, not mirrored again. */
  readonly transform?: "identity" | "mirror-x";
  readonly transformException?: "fixed-left-srs-exception";
  readonly boxMode?: "all-wall-minimals";
  readonly when?: QueueCondition;
  readonly expectedPlacementCount?: number;
  /** Cycle 5 OQB precondition: check the placement count and piece multiset, not the ordinary build-pool gate. */
  readonly buildPool?: "piece-multiset-only";
  readonly search?: SelectionSearchPath;
  readonly priority?: number;
  readonly solveRate?: number;
  readonly sourceOrder?: number;
  readonly family?: "general-4p" | "general-3p" | "qb" | "oqb" | "two-line-pc";
  readonly cycle1RefRank?: {
    readonly rankGroup: number;
    readonly pieceCount: 3 | 4;
    readonly itemOrder: number;
    readonly frameOrder: number;
  };
  readonly annotate?: SelectionAnnotations;
}

export interface SelectionAnnotations {
  readonly displayName?: string;
  readonly conditionLabel?: string;
  readonly guidance?: string;
  readonly recommendationLabel?: string;
  readonly displayHoldPiece?: Piece;
  readonly saveTargets?: readonly Piece[];
  readonly saveTargetMode?: "fixed" | "solution-dependent";
  readonly bestsave?: boolean | null;
  readonly goodSavePercent?: number;
  readonly goodCycle8EntryRate?: number;
  readonly sourceRecommended?: boolean;
  readonly autoSelect?: false;
  readonly postBuildHold?: Piece;
  readonly postBuildAvailability?: {
    readonly checkpointPlacedCount: number;
    readonly pieces: readonly Piece[];
    readonly acceptedLocations: readonly ("HOLD" | "ACCESS")[];
    readonly locationsInterchangeable: boolean;
    readonly canonicalEligibilityUnaffected: boolean;
  };
  readonly twoLinePc?: {
    readonly lineCount: 2;
    readonly probabilityPercent: number;
    readonly directions: readonly {
      readonly exactClass: ExactClass;
      readonly nextCycle: 5;
      readonly nextClass: "TZ" | "TS";
    }[];
  };
}

export interface SelectionAlternative {
  /** Evaluate in each target path's queue basis; a ranker also sees the emitted direction. */
  readonly when: QueueCondition;
  /** Basis for a condition with no geometry target, e.g. a terminal queue annotation. */
  readonly queueBasis?: SelectionQueueBasis;
  readonly rank: SelectionRank;
  readonly fallback?: true;
  /** Source order matters: if two paths for one geometry match, the first supplies its search path. */
  readonly targets: readonly SelectionTargetPath[];
  /** Search shared by the alternative, even if it materializes no targets. */
  readonly search?: SelectionSearchPath;
  readonly dictionaryFormat?: QueueConditionText["format"];
}

export interface SelectionEntry {
  readonly id: string;
  readonly branchId?: string;
  readonly sourceOrder: number;
  /** Cycle 5 dictionary position before sorting by recommendation priority. */
  readonly dictionaryOrder?: number;
  /** Cycle 2 source spelling, before class and condition normalization. */
  readonly dictionary?: {
    readonly sourcePool: string;
    readonly includeNextBagPatterns: readonly string[];
  };
  readonly applicability?: SelectionApplicability;
  /** Keep targets attached to alternatives. Cycle 2 uses minimum matching rank and all-matching fallback. */
  readonly alternatives: readonly SelectionAlternative[];
  readonly annotate?: SelectionAnnotations;
  readonly then?: OqbPlan;
  /** Cycle 5 terminal annotation: legacy matching lists it even with no matching ref; never search or select it. */
  readonly directTwoLinePc?: true;
  /** Cycle 4: empty board, Box present in the ordinary search catalog but absent from raw results. */
  readonly gate?: { readonly kind: "box-family-unbuildable"; readonly family: string };
}

interface StructuredPreference {
  /** Preferred exact or inherited IDs; the projected policy catalog also supplies the side fallback. */
  readonly preferSetupIds: readonly string[];
  readonly solveRate?: number;
}

export interface StructuredAnnotationRule {
  readonly id: string;
  readonly candidateSetupIds: readonly string[];
  /** Read in observed orientation. Cycle 6 supplies no policy observation, even with a long NEXT buffer. */
  readonly observation: WindowRef | "after-checkpoint" | "not-observed";
  /** An empty HOLD makes the observation unavailable; it does not affect search eligibility. */
  readonly requiresHold?: true;
  /** For staged branches, the `next` condition window is the tail read at this checkpoint. */
  readonly then?: OqbPlan;
  readonly branches: readonly (StructuredPreference & {
    readonly id: string;
    readonly when: QueueCondition;
  })[];
  readonly fallback?: StructuredPreference;
}

export interface StructuredInitialEligibility {
  readonly setupIds: readonly string[];
  /** Evaluate in the selected geometry's source basis. Multiple rules for the same setup are ORed. */
  readonly when: QueueCondition;
  /** Independently suppress after search if any of these canonical setups returned. */
  readonly requiresUnbuildableSetupIds?: readonly string[];
}

export interface StructuredSelection {
  /** First associated rule claims the candidate, even if unobserved. Annotation never controls BFS eligibility. */
  readonly annotations: readonly StructuredAnnotationRule[];
  readonly initialEligibility?: readonly StructuredInitialEligibility[];
  readonly continuationOnlySetupIds?: readonly string[];
  readonly buildConstraints?: readonly {
    readonly id: string;
    readonly candidateSetupIds: readonly string[];
    readonly requiredSavedPiece: Piece;
    readonly exactPoolSignature: string;
  }[];
}

export interface SelectionPolicy {
  /** Owned by a registry bundle; routing, activation and catalog remain on that bundle. */
  readonly entries: readonly SelectionEntry[];
  /** Override the data cycle passed to search, not the live cycle used for finalization. */
  readonly setupCycle?: 8;
  readonly structured?: StructuredSelection;
}

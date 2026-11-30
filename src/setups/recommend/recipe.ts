/**
 * Recipe sketches (search order left to right; emit lists are display order).
 * `sort`, `limit`, `rankLimit`, and `slice8` are existing candidate operations;
 * `limit` uses the live game cycle, including when the data cycle is 8.
 *
 * 1. replacement → named route to 8; otherwise advanced QB (matching last-two,
 *    ref score inside the search tuple), standard (sort → limit), primary
 *    [advanced, standard] (sort → limit if advanced applies, complete).
 * 2. duplicate-pair view → terminal class route (specific-else-fallback, raw
 *    canonical-ID guard, all authored forms, duplicate score tuple; complete
 *    primary). Otherwise structured in registry order → standard / advanced-3p (early cap 4 on
 *    advanced, sort → limit each); named OISZ priority QB opens each QB plan.
 *    Primary [standard, advanced, QB] (rankLimit, incomplete); resume QB plans
 *    with cached priority results, then secondary [standard, advanced, QB]
 *    (rankLimit, complete). QB uses specific-else-fallback and sort → slice8
 *    per search plan at each emit, with the cycle2-qb score prefix.
 * 3. class structured (initial eligibility and continuation exclusion before
 *    search, canonical-ID fallback suppression against combined raw results,
 *    sort → limit); complete primary [standard].
 * 4. duplicate-pair view → terminal class route (physical-ID guards per match,
 *    all authored forms, duplicate score tuple; complete primary). Otherwise
 *    class structured (sort → slice8); first No SZ OQB bundle, only if empty
 *    board and Box was present in standard search inputs but absent from raw
 *    results; complete primary [standard, OQB] (slice8 if OQB applies, no re-sort).
 * 5. class advanced (first-buildable-matching-rule per bundle, cycle5-advanced
 *    prefix for direct/OQB), class standard (sort → dedupe preserving stage
 *    groups); complete primary [advanced, standard] (Bestsave ranking within
 *    legacy section slots, even when no advanced bundle applies).
 * 6. structured class then route-less structured QB in one tier (no policy
 *    observation; sort → dedupe without stage preservation → limit);
 *    complete primary [standard-and-QB].
 * 7. QB (first-buildable-rank globally, cycle7-qb prefix, sort), 2+2 (inner
 *    Good Save score, cycle7-2plus2 prefix, sort per search and then combined),
 *    standard (sort); primary [QB, standard, 2+2] (limit, incomplete).
 *    Advanced 4P (split searches by NEXT cap, inner Good Cycle 8 score,
 *    cycle7-advanced-4p prefix, sort); secondary [QB, standard, advanced, 2+2]
 *    (limit, complete). Both emits are autoSelectOnly; 2+2 is manual only.
 * 8. Named exact-class priority Iox (terminal even without a bundle), then
 *    Ljx if its bundle exists, otherwise Tx. Iox picks the first bundle for
 *    the replacement's extra piece and searches once (inner source
 *    order, no family prefix); Ljx searches 4P → 3P (family and source metrics
 *    inside the tuple); Tx searches 4P → 3P → QB → OQB (tx-* outer prefixes;
 *    OQB decorates or drops the actual built plan, retaining the precondition
 *    cursor when pending is requested). Complete primary in family order (limit).
 */
import type { Cycle4DuplicateSelectionEntry } from "../policy/convert/cycle4Duplicate";
import type { SelectionEntry, SelectionTargetPath, StructuredInitialEligibility } from "../policy/selectionIr";
import type { RecommendationStage, SetupCandidate, SetupQuery } from "../query";
import type { BundleOf, RecommendationBundle } from "../registry/types";
import type { QueueView } from "../view/types";
import type { RecommendationCatalogSearch } from "./search";

export type FinalizeOperation =
  | { op: "sort" }
  | { op: "deduplicate"; preserveHighestBuildableStages?: boolean }
  | { op: "limit-for-cycle" }
  | { op: "rank-and-limit" }
  | { op: "rank-cycle5-bestsave" }
  | { op: "rank-duplicate" }
  | { op: "slice"; defaultLimit: number }
  | { op: "retain-highest-buildable-stages" };

export interface BundleSelector {
  kind: RecommendationBundle["kind"];
  role?: "standard" | "advanced-3p";
  route: "none" | "class" | "class-or-none" | "class-then-none";
  take?: "first";
}

export type SelectMode =
  | "all-buildable"
  | "first-buildable-rank"
  | "specific-else-fallback"
  | "first-buildable-matching-rule"
  | { mode: "only-if-unbuildable"; fromTier: string };

export type ScorePrefixId =
  | "cycle2-qb"
  | "cycle5-advanced"
  | "cycle7-qb"
  | "cycle7-2plus2"
  | "cycle7-advanced-4p"
  | "tx-4p" | "tx-3p" | "tx-qb" | "tx-oqb";

export interface TierStep {
  tier: string;
  from: BundleSelector;
  family?: SelectionTargetPath["family"];
  select: SelectMode;
  scorePrefix?: ScorePrefixId;
  finalizePerSearch?: readonly FinalizeOperation[];
  finalize?: readonly FinalizeOperation[];
  /** Cycle 2 preserves registry search order but limits these two outputs separately. */
  advanced3p?: { tier: string; defaultSearchLimit: number };
}

interface EmitStep {
  emit: RecommendationStage;
  tiers: readonly string[];
  complete: boolean;
  autoSelectOnly?: boolean;
  finalize?: readonly FinalizeOperation[];
  finalizeIfApplicable?: string;
}

type NamedStep =
  | { named: "cycle2-oisz-priority-qb"; priority: TierStep & { select: "specific-else-fallback" } }
  /** Terminal for a classified (duplicate-pair) view; distinct views continue with the next step. */
  | { named: "cycle2-duplicate" | "cycle4-duplicate"; recipe: CycleRecipe }
  | {
      named: "cycle1-replacement";
      route: (
        context: TierContext,
        registry: RecipeRegistry,
      ) => { recipe: CycleRecipe; view: QueueView; registry?: RecipeRegistry } | null;
    };

export type RecipeStep = TierStep | EmitStep | NamedStep;

export interface CycleRecipe {
  view: (query: SetupQuery) => QueueView | null;
  steps: readonly RecipeStep[];
}

export interface TierContext {
  query: SetupQuery;
  view: QueueView;
}

/** A matched IR entry bound to a projected physical ID in its search plan. */
export interface TierMatch {
  setupId: string;
  entry: SelectionEntry | Cycle4DuplicateSelectionEntry;
  rank: number;
  fallback?: true;
  /** Exact physical IDs tested against this plan's raw search, not canonical IDs. */
  requiresUnbuildableSetupIds?: readonly string[];
}

export interface TierSearch {
  search: RecommendationCatalogSearch;
  /**
   * In selection order: the first surviving match supplies the metadata for each physical target.
   */
  matches?: readonly TierMatch[];
  gate?: SelectionEntry["gate"];
  initialEligibility?: readonly StructuredInitialEligibility[];
  /** Add policy-specific metadata or reject a Tx OQB whose built plan has no branch. */
  decorate?: (candidate: SetupCandidate, match: TierMatch | undefined) => SetupCandidate | null;
}

/** Projection and IR matching are provided at the registry boundary, not by the recipe. */
export interface RecipeBundle extends Pick<RecommendationBundle, "kind" | "cycle" | "active" | "route" | "bundleId" | "reportSource"> {
  role?: "advanced-3p";
  extraPiece?: BundleOf<"cycle8-iox">["extraPiece"];
  /** Null means inapplicable; an applicable bundle can have no plans. */
  prepare: (context: TierContext, family: TierStep["family"]) => readonly TierSearch[] | null;
}

export type RecipeRegistry = readonly RecipeBundle[];
export type RecipeFor = (query: SetupQuery) => CycleRecipe;

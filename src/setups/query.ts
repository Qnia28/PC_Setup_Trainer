import type { Board, Cycle, Piece } from "../engine/types";
import { formatPieceSetForDisplay } from "../engine/pieceDisplay";
import { compareScores, deduplicateCandidates } from "./core/candidates";
import type { Cycle5AdvancedDirectRule } from "./cycle5AdvancedPolicy";
import { fitsCycle5BuildPool } from "./cycle5Context";
import type { Cycle4DuplicateTwoLinePc } from "./policy/schema/cycle4Duplicate";
import type { BuildPlan, CooperativeSearchControl } from "./reachability";
import { finalizeCycle5Candidates } from "./recommend/cycle5Ranking";
import { querySetupsWith, runRecipe, type RecommendationProgram } from "./recommend/executor";
import { recipeForQuery } from "./recommend/recipes";
import { adaptRegistry } from "./recommend/registryAdapter";
import { searchCatalog, searchCatalogCooperative } from "./recommend/search";
import { promotedRegistry } from "./registry/promoted";
import type { BundleRegistry, RecommendationSourceIdentity } from "./registry/types";
import type { SetupVariant } from "./schema";
import { queueViewFor } from "./view/queueView";

export {
  candidateScore,
  compareScores,
  HIGHEST_BUILDABLE_STAGE_GROUP_PREFIX,
  isHighestBuildableStageRecommendationGroup,
  limitSetupCandidatesForCycle,
  retainHighestBuildableRecommendationStages,
  splitsSetupCandidatesByPieceCount,
  THREE_P_CANDIDATE_LIMIT,
} from "./core/candidates";
export { resolveCycle3StagedSetup, type StagedSetupResolution } from "./oqb/progress";
export type { RecommendationProgram, RecommendationProgramOperation } from "./recommend/executor";
export type { RecommendationCatalogSearch } from "./recommend/search";

export interface SetupQuery {
  cycle: Cycle;
  board: Board;
  active: Piece;
  hold: Piece | null;
  next: Piece[];
  /** @deprecated Practice mode always permits HOLD; retained for replay/query compatibility. */
  holdAvailable?: boolean;
  /** 전수조사 등에서 전체 반환 수를 명시적으로 제한한다. UI 기본 그룹 한도보다 우선한다. */
  maxCandidates?: number;
  /** Dictionary search: retain buildable physical alternatives; eligibility rules are unchanged. */
  includeAllForms?: boolean;
  /** Dictionary preview may list a valid OQB precondition before future pieces are visible. */
  includePendingOqb?: boolean;
}

export interface SetupCandidate {
  setup: SetupVariant;
  plan: BuildPlan;
  score: readonly number[];
  reasons: string[];
  policy?: {
    ruleId: string;
    branchId: string;
    preferred: boolean;
  };
  /** Original bag boundary for a Cycle 4 duplicate OQB opener. */
  cycle4DuplicateOqb?: { startPlaceableNextCount: number };
  cycle4TwoLinePc?: Cycle4DuplicateTwoLinePc;
  qbCondition?: string;
  /** False keeps the candidate available for manual selection only. */
  autoSelect?: boolean;
  /** Exact human-facing queue label. It bypasses unordered piece-name normalization. */
  recommendationLabel?: string;
  /** Final PC save targets attached to a Cycle-2 advanced QB recommendation. */
  qbSaveTargets?: Piece[];
  /** Runtime-direction post-build HOLD/ACCESS availability, not initial HOLD eligibility. */
  postBuildAvailability?: Cycle5AdvancedDirectRule["postBuildAvailability"];
  /** Source-defined chance of entering a good Cycle 8; this is not a PC solve rate. */
  goodCycle8EntryRate?: number;
  /** Source-entry Good Save percentage; never an inferred PC solve rate. */
  goodSavePercent?: number;
  /** Non-persisted source identity, when exposed by the registry entry. */
  recommendationSource?: RecommendationSourceIdentity;
}

export type RecommendationStage = "primary" | "secondary";

export interface StagedRecommendationResult {
  stage: RecommendationStage;
  candidates: SetupCandidate[];
  preferredCandidateId: string | null;
  complete: boolean;
}

export function recommendationProgram(
  query: SetupQuery,
  registry: BundleRegistry = promotedRegistry(),
): RecommendationProgram {
  return runRecipe(query, adaptRegistry(registry), recipeForQuery(query));
}

export function querySetups(query: SetupQuery, registry: BundleRegistry = promotedRegistry()): SetupCandidate[] {
  return querySetupsWith(recipeForQuery, query, adaptRegistry(registry));
}

/** Queries an already selected Cycle 5 class catalog, including eligible draft geometries. */
export function queryCycle5ClassCatalog(
  classCatalog: readonly SetupVariant[],
  query: SetupQuery,
): SetupCandidate[] {
  if (query.cycle !== 5) return [];
  const view = queueViewFor(query);
  if (!view?.classKey) return [];
  const { pieces, searchNext, placeableNextCount } = view.build;

  const catalog = classCatalog.filter((setup) =>
    setup.cycle === 5
      && setup.runtimeEligible !== false
      && fitsCycle5BuildPool(setup, pieces));
  const classLabel = formatPieceSetForDisplay(pieces.slice(0, 2), "/");
  const candidates = searchCatalog({
    catalog,
    query: { ...query, next: [...searchNext] },
    placeableNextCount,
  }).map((candidate) => ({
    ...candidate,
    reasons: [
      `Classified as Cycle 5 ${classLabel} from HOLD + ACTIVE.`,
      ...(candidate.setup.bestsave
        ? ["The source marks this as an unconditional Bestsave setup, so it always avoids Cycle 6 No T."]
        : []),
      ...candidate.reasons,
    ],
  })).sort(compareScores);

  const uniqueCandidates = deduplicateCandidates(candidates, {
    includeAllForms: query.includeAllForms,
    preserveHighestBuildableStages: true,
  });
  return finalizeCycle5Candidates(uniqueCandidates, query.maxCandidates);
}

export function queryCatalog(catalog: readonly SetupVariant[], query: SetupQuery): SetupCandidate[] {
  return searchCatalog({ catalog, query });
}

export function queryCatalogCooperative(
  catalog: readonly SetupVariant[],
  query: SetupQuery,
  control: CooperativeSearchControl,
): Promise<SetupCandidate[]> {
  return searchCatalogCooperative({ catalog, query }, control);
}

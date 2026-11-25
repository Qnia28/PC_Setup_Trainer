import type { Board, Cycle, Piece } from "../engine/types";
import { isBoardEmpty } from "../engine/board";
import { formatPieceSetForDisplay } from "../engine/pieceDisplay";
import {
  candidateScore,
  compareScores,
  compareScoreValues,
  createStageOperation,
  deduplicateCandidates,
  isHighestBuildableStageRecommendationGroup,
  limitSetupCandidatesForCycle,
  rankAndLimitCandidates,
  retainHighestBuildableRecommendationStages,
  THREE_P_CANDIDATE_LIMIT,
} from "./core/candidates";
import { fitsPieceMultiset, sortedSignature } from "./core/pieces";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "./core/setupIdentity";
import { setupPolicyForCycle, setupsForCycle3Class } from "./catalog";
import { cycle1QueueContext, isNormalCycle1Context } from "./cycle1Context";
import {
  cycle1AdvancedQbCatalogForEntry,
  cycle1AdvancedQbConditionLabel,
  cycle1AdvancedQbMetaForSetup,
  cycle1AdvancedQbObservation,
  cycle1AdvancedQbEntryForObservation,
  cycle1AdvancedQbScoreForSetup,
} from "./cycle1AdvancedQbCatalog";
import { cycle2AdvancedQbConditionLabel, cycle2AdvancedQbSaveTargets, selectCycle2AdvancedQbSetups } from "./cycle2AdvancedQb";
import { cycle2QueueContext, fitsCycle2BuildPool } from "./cycle2Context";
import { cycle3QueueContext, fitsCycle3BuildPool } from "./cycle3Context";
import { cycle4ClassLabel, cycle4PiecePairKey } from "./cycle4Catalog";
import { cycle4QueueContext, fitsCycle4BuildPool } from "./cycle4Context";
import { cycle5PiecePairKey, cycle5QueueContext, fitsCycle5BuildPool } from "./cycle5Context";
import {
  cycle5AdvancedInitialBfsSetupIds,
  cycle5AdvancedQueuePatternMatches,
  cycle5AdvancedRecommendationLabel,
  matchingCycle5AdvancedEntries,
  selectCycle5AdvancedInitialDecision,
  type Cycle5AdvancedSetupRef,
  type Cycle5AdvancedQueuePattern,
  type Cycle5AdvancedDirectRule,
} from "./cycle5AdvancedPolicy";
import { cycle6QueueContext, fitsCycle6BuildPool } from "./cycle6Context";
import { cycle7Advanced4pGoodCycle8Rate, cycle7Advanced4pMatches } from "./cycle7Advanced4pCatalog";
import { cycle7QueueContext, fitsCycle7BuildPool } from "./cycle7Context";
import { cycle7TwoPlusTwoLabel, cycle7TwoPlusTwoMatches } from "./cycle7TwoPlusTwoPolicy";
import { cycle7QbCatalogForClass, cycle7QbClass, cycle7QbDisplayName, cycle7QbNextBag, cycle7QbPolicyEntryForSetup, cycle7QbRecommendationRank } from "./cycle7QbCatalog";
import { conditionMatches, evaluateSelectionPolicy, type PolicyEvaluation, type SetupSelectionRule, type StructuredSetupPolicy } from "./policy";
import { findBuildPlan, findBuildPlanCooperative, type BuildPlan, type CooperativeSearchControl, type ReachabilityCache } from "./reachability";
import { canonicalLabeledMirrorGeometryKey } from "./logicalGrouping";
import { mirrorPiece, mirrorSetup } from "./mirror";
import { expandEquivalentPlacementVariants } from "./placementVariants";
import { isSolutionShadowSetup, type SetupVariant } from "./schema";
import { setupGeometryProgress } from "./setupGeometryProgress";
import { promotedRegistry } from "./registry/promoted";
import { catalogForBundle } from "./registry/projection";
import {
  bundlesFor,
  recommendationSourceForBundle,
  type BundleOf,
  type BundleRegistry,
  type RecommendationSourceIdentity,
} from "./registry/types";
import { normalizeSelectedCycle5AdvancedPolicy } from "./selectedCycle5AdvancedPolicyAdapter";
import {
  canonicalCycle8TxSetupId,
  cycle8TxCatalogForClass,
  cycle8TxConditionLabel,
  cycle8TxExactClass,
  cycle8TxOqbBranch,
  cycle8TxRuntimeEntryForSetup,
  matchingCycle8TxDirectQbEntries,
  matchingCycle8TxOqbPlans,
  type Cycle8TxFamilyKind,
  type Cycle8TxQueueState,
} from "./cycle8TxCatalog";
import {
  cycle8LjxCatalogForClass,
  cycle8LjxExactClass,
  cycle8LjxRuntimeEntryForSetup,
  cycle8LjxScoreForSetup,
  type Cycle8LjxFamilyKind,
} from "./cycle8LjxCatalog";
import {
  cycle8IoxCatalogForClass,
  cycle8IoxExactClass,
  cycle8IoxRuntimeEntryForSetup,
  cycle8IoxScoreForSetup,
  cycle8IoxTwoLinePcPlan,
} from "./cycle8IoxCatalog";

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

export interface StagedSetupResolution {
  ruleId: string;
  branchId: string;
  observation: Piece[];
  action: "extend-setup" | "solve-from-precondition";
  instruction: string;
  /** Policy-selected authoritative full geometry. No placement-order plan is derived here. */
  continuation?: SetupVariant;
}

/**
 * 같은 원본에서 파생된 좌우 미러가 동일한 확률로 추천될 때는 위치만 다른
 * 선택지이므로 UI에 하나만 노출한다. 확률이 없거나 서로 다르면 별도 후보로
 * 유지해 방향별 도달성/퍼클률 차이를 숨기지 않는다.
 */
function equalRateMirrorRecommendationKey(
  setup: SetupVariant,
  policyEvaluation?: PolicyEvaluation | null,
): string | null {
  const hasMirrorRelation = setup.mirrorOf !== undefined
    || setup.mirroredVariantId !== undefined
    || isMirroredRuntimeVariant(setup);
  if (!hasMirrorRelation || setup.solveRate === undefined) return null;
  // A conditional orientation must not be chosen arbitrarily before its observation is visible.
  if (policyEvaluation?.branchId === "unobserved") return null;
  const policyScope = policyEvaluation
    ? `${policyEvaluation.ruleId}|${policyEvaluation.branchId}`
    : "unconditional";
  return `${setup.cycle}|${setup.family}|${canonicalLabeledMirrorGeometryKey(setup)}|${setup.solveRate}|${policyScope}`;
}

function stagedRules(policy?: StructuredSetupPolicy): SetupSelectionRule[] {
  return policy?.selectionRules.filter((rule) =>
    rule.observation.runtimeSource === "visible-next-tail-after-precondition"
      && (rule.preconditionSetupIds?.length ?? 0) > 0) ?? [];
}

function cycle3InitialStageCatalog(
  catalog: readonly SetupVariant[],
  policy?: StructuredSetupPolicy,
  policyPrefix?: Piece[],
): SetupVariant[] {
  const rules = policy?.selectionRules ?? [];
  const continuationIds = new Set(stagedRules(policy).flatMap((rule) => [
    ...rule.branches.flatMap((branch) => branch.continuationSetupIds ?? []),
    ...(rule.default?.continuationSetupIds ?? []),
  ]));
  return catalog.filter((setup) => {
    const sourceId = canonicalSourceSetupId(setup);
    if (continuationIds.has(sourceId)) return false;
    const eligibilityRules = rules.filter((rule) => {
      if (!rule.initialEligibility) return false;
      const initialIds = rule.preconditionSetupIds ?? rule.candidateSetupIds;
      return initialIds.includes(sourceId);
    });
    if (eligibilityRules.length === 0) return true;
    if (!policyPrefix) return false;
    const sourcePrefix = isMirroredRuntimeVariant(setup)
      ? policyPrefix.map(mirrorPiece)
      : policyPrefix;
    return eligibilityRules.some((rule) => {
      const eligibility = rule.initialEligibility!;
      if (sourcePrefix.length < eligibility.observation.length) return false;
      return conditionMatches(
        eligibility.when,
        sourcePrefix.slice(0, eligibility.observation.length),
      );
    });
  });
}

/** Source says the TILS OQB fallback is used only when the earlier normal T+ILS is unreachable. */
function enforceCycle3BuildabilityFallback(
  candidates: SetupCandidate[],
  policies: Array<StructuredSetupPolicy | undefined>,
): SetupCandidate[] {
  const buildableIds = new Set(candidates.map(({ setup }) => canonicalSourceSetupId(setup)));
  return candidates.filter(({ setup }) => {
    const sourceId = canonicalSourceSetupId(setup);
    const rules = policies.flatMap((policy) => policy?.selectionRules ?? []).filter((rule) => {
      if (!rule.initialEligibility?.requiresUnbuildableSetupIds?.length) return false;
      return (rule.preconditionSetupIds ?? rule.candidateSetupIds).includes(sourceId);
    });
    return rules.every((rule) =>
      !rule.initialEligibility!.requiresUnbuildableSetupIds!.some((id) => buildableIds.has(id)));
  });
}

function compatibleContinuationGeometry(setup: SetupVariant, board: Board): SetupVariant | null {
  if (isSolutionShadowSetup(setup)) return setup;
  const progress = setupGeometryProgress(setup, board);
  return progress.status === "in-progress" ? setup : null;
}

export function cycle3StagedPreconditionRule(
  query: SetupQuery,
  precondition: SetupVariant,
): SetupSelectionRule | null {
  if (query.cycle !== 3) return null;
  const sourceId = canonicalSourceSetupId(precondition);
  const classPiece: Piece | null = sourceId.startsWith("cycle3-extra-t-") ? "T" : query.hold;
  if (!classPiece) return null;
  const policy = setupPolicyForCycle(3, classPiece);
  return stagedRules(policy).find((candidate) => candidate.preconditionSetupIds?.includes(sourceId)) ?? null;
}

/**
 * 공통 2P/3P 선행 셋업이 완성된 직후, 현재 보이는 NEXT 꼬리에서 다음 가방
 * prefix를 읽어 QB/OQB의 연장 geometry 또는 즉시 해법 전환을 결정한다.
 */
export function resolveCycle3StagedSetup(
  query: SetupQuery,
  precondition: SetupVariant,
): StagedSetupResolution | null {
  const sourceId = canonicalSourceSetupId(precondition);
  const classPiece: Piece | null = sourceId.startsWith("cycle3-extra-t-") ? "T" : query.hold;
  if (!classPiece) return null;
  const rule = cycle3StagedPreconditionRule(query, precondition);
  if (!rule || query.next.length < rule.observation.length) return null;

  const visibleObservation = query.next.slice(-rule.observation.length);
  const sourceObservation = isMirroredRuntimeVariant(precondition)
    ? visibleObservation.map(mirrorPiece)
    : visibleObservation;
  const branch = rule.branches.find(({ when }) => conditionMatches(when, sourceObservation));
  const outcome = branch ?? rule.default;
  if (!outcome?.stagedAction) return null;
  const instruction = outcome.instruction
    ?? (outcome.stagedAction === "extend-setup" ? "Continue to the conditional setup." : "Use the solve from the completed base setup.");
  const base = {
    ruleId: rule.id,
    branchId: branch?.id ?? "default",
    observation: visibleObservation,
    action: outcome.stagedAction,
    instruction,
  } as const;
  if (outcome.stagedAction === "solve-from-precondition") return base;

  const continuationIds = new Set(outcome.continuationSetupIds ?? []);
  const classCatalog = setupsForCycle3Class(classPiece);
  const continuations: SetupVariant[] = [];
  for (const setup of classCatalog) {
    if (!continuationIds.has(canonicalSourceSetupId(setup))) continue;
    const continuation = compatibleContinuationGeometry(setup, query.board);
    if (continuation) continuations.push(continuation);
  }
  const continuation = continuations.sort((left, right) =>
    compareScoreValues(candidateScore(left), candidateScore(right))
      || left.id.localeCompare(right.id))[0];
  return { ...base, continuation };
}

export interface RecommendationCatalogSearch {
  catalog: readonly SetupVariant[];
  query: SetupQuery;
  policy?: StructuredSetupPolicy;
  policyPrefix?: Piece[];
  policyCatalog?: readonly SetupVariant[];
  placeableNextCount?: number;
  candidateLimit?: number;
  scoreForSetup?: (setup: SetupVariant) => readonly number[];
  /** Data-domain cycle when it differs from the live game phase (Cycle 8 uses game Cycle 1). */
  setupCycle?: number;
  source?: RecommendationSourceIdentity;
}

export interface SingleStageRecommendationPlan {
  searches: RecommendationCatalogSearch[];
  finalize: (batches: SetupCandidate[][]) => SetupCandidate[];
}

export type RecommendationStage = "primary" | "secondary";

export interface StagedRecommendationResult {
  stage: RecommendationStage;
  candidates: SetupCandidate[];
  preferredCandidateId: string | null;
  complete: boolean;
}

export type RecommendationProgramOperation =
  | { type: "search"; search: RecommendationCatalogSearch }
  | ReturnType<typeof createStageOperation>;

export type RecommendationProgram = Generator<
  RecommendationProgramOperation,
  SetupCandidate[],
  SetupCandidate[]
>;

export function singleStageRecommendationPlan(
  query: SetupQuery,
  registry: BundleRegistry = promotedRegistry(),
): SingleStageRecommendationPlan | null {
  const empty = { searches: [], finalize: () => [] };
  if (query.cycle === 1) {
    const context = cycle1QueueContext(query);
    if (!context || !isNormalCycle1Context(context)) return empty;
    return {
      searches: bundlesFor(registry, 1, "structured").map((bundle) => ({
        catalog: catalogForBundle(bundle),
        query: { ...query, next: context.searchNext },
        policy: bundle.policy,
        placeableNextCount: context.placeableNextCount,
        source: recommendationSourceForBundle(bundle),
      })),
      finalize: (batches) => limitSetupCandidatesForCycle(batches.flat().sort(compareScores), 1, query.maxCandidates),
    };
  }

  if (query.cycle === 3) {
    const context = cycle3QueueContext(query);
    if (!context) return empty;
    const bundles = bundlesFor(registry, 3, "structured", context.classPiece);
    return {
      searches: bundles.map((bundle) => {
        const initialCatalog = cycle3InitialStageCatalog(catalogForBundle(bundle), bundle.policy, context.policyPrefix);
        return {
          catalog: initialCatalog.filter((setup) => fitsCycle3BuildPool(setup, context.buildPieces)),
          query: { ...query, next: context.searchNext },
          policy: bundle.policy,
          policyPrefix: context.policyPrefix,
          policyCatalog: initialCatalog,
          placeableNextCount: context.placeableNextCount,
          source: recommendationSourceForBundle(bundle),
        };
      }),
      finalize: (batches) => limitSetupCandidatesForCycle(
        enforceCycle3BuildabilityFallback(batches.flat(), bundles.map(({ policy }) => policy)).sort(compareScores),
        3, query.maxCandidates,
      ),
    };
  }

  if (query.cycle === 4) {
    const context = cycle4QueueContext(query);
    if (!context || context.classificationMode === "duplicate-pool-unsupported") return empty;
    const classLabel = cycle4ClassLabel(context.missingPieces) ?? formatPieceSetForDisplay(context.missingPieces);
    return {
      searches: bundlesFor(registry, 4, "structured", cycle4PiecePairKey(context.missingPieces)).map((bundle) => {
        const classCatalog = catalogForBundle(bundle);
        return {
          catalog: classCatalog.filter((setup) => fitsCycle4BuildPool(setup, context.buildPieces)),
          query: { ...query, next: context.searchNext },
          policy: bundle.policy,
          policyCatalog: classCatalog,
          placeableNextCount: context.placeableNextCount,
          source: recommendationSourceForBundle(bundle),
        };
      }),
      finalize: (batches) => batches.flat().map((candidate) => ({
        ...candidate,
        reasons: [`Classified as Cycle 4 No ${classLabel} from the first five pieces.`, ...candidate.reasons],
      })).sort(compareScores).slice(0, query.maxCandidates ?? 8),
    };
  }

  if (query.cycle === 5) {
    const context = cycle5QueueContext(query);
    if (!context || context.classificationMode === "duplicate-pair-unsupported") return empty;
    const classLabel = formatPieceSetForDisplay(context.classPieces, "/");
    return {
      searches: bundlesFor(registry, 5, "structured", cycle5PiecePairKey(context.classPieces)).map((bundle) => {
        const classCatalog = catalogForBundle(bundle);
        return {
          catalog: classCatalog.filter((setup) => setup.cycle === 5 && fitsCycle5BuildPool(setup, context.buildPieces)),
          query: { ...query, next: context.searchNext },
          policy: bundle.policy,
          policyCatalog: classCatalog,
          placeableNextCount: context.placeableNextCount,
          source: recommendationSourceForBundle(bundle),
        };
      }),
      finalize: (batches) => {
        const candidates = batches.flat().map((candidate) => ({
          ...candidate,
          reasons: [
            `Classified as Cycle 5 ${classLabel} from HOLD + ACTIVE.`,
            ...(candidate.setup.bestsave
              ? ["The source marks this as an unconditional Bestsave setup, so it always avoids Cycle 6 No T."]
              : []),
            ...candidate.reasons,
          ],
        })).sort(compareScores);
        return limitSetupCandidatesForCycle(deduplicateCandidates(candidates, {
          includeAllForms: query.includeAllForms, preserveHighestBuildableStages: true,
        }), 5, query.maxCandidates);
      },
    };
  }

  if (query.cycle === 6) {
    const context = cycle6QueueContext(query);
    if (!context || context.classificationMode === "duplicate-pool-unsupported") return empty;
    const bundles = [
      ...context.classPieces.flatMap((piece) => bundlesFor(registry, 6, "structured", piece)
        .filter(({ route }) => route)),
      ...bundlesFor(registry, 6, "structured"),
    ];
    return {
      searches: bundles.map((bundle) => {
        const classCatalog = catalogForBundle(bundle);
        return {
          catalog: classCatalog.filter((setup) => fitsCycle6BuildPool(setup, context.buildPieces)),
          query: { ...query, next: context.searchNext },
          policy: bundle.policy,
          policyCatalog: classCatalog,
          placeableNextCount: context.placeableNextCount,
          source: recommendationSourceForBundle(bundle),
        };
      }),
      finalize: (batches) => {
        const candidates = batches.flatMap((batch, index) => {
          const classPiece = bundles[index].route?.classKey;
          return classPiece ? batch.map((candidate) => ({
            ...candidate,
            reasons: [`Classified as Cycle 6 No ${classPiece} from the first six pieces.`, ...candidate.reasons],
          })) : batch;
        }).sort(compareScores);
        return limitSetupCandidatesForCycle(deduplicateCandidates(candidates, {
          includeAllForms: query.includeAllForms,
        }), 6, query.maxCandidates);
      },
    };
  }

  return null;
}

function executeRecommendationSearchSync(search: RecommendationCatalogSearch): SetupCandidate[] {
  const candidates = queryCatalogInternal(
    search.catalog,
    search.query,
    search.policy,
    search.policyPrefix,
    search.policyCatalog,
    search.placeableNextCount,
    search.candidateLimit,
    search.scoreForSetup,
    search.setupCycle,
  );
  return search.source
    ? candidates.map((candidate) => ({ ...candidate, recommendationSource: search.source }))
    : candidates;
}

function cycle2QbSearchPlan(
  query: SetupQuery,
  context: NonNullable<ReturnType<typeof cycle2QueueContext>>,
  bundle: BundleOf<"cycle2-qb">,
) {
  if (!context.policyPrefix) return null;
  const selections = selectCycle2AdvancedQbSetups(
    bundle.catalog,
    bundle.policy,
    context.buildPieces,
    context.policyPrefix,
    {
      deferRankSelectionUntilBuildable: true,
      includeRuntimeDisabled: bundle.includeRuntimeDisabled,
    },
  );
  if (selections.length === 0) return null;
  const selectionById = new Map(selections.map((selection) => [selection.setup.id, selection]));
  const catalog = selections.map(({ setup }) => setup);
  return {
    catalog,
    searchFor(selectedCatalog: readonly SetupVariant[]): RecommendationCatalogSearch {
      return {
        catalog: selectedCatalog,
        query: { ...query, next: context.searchNext },
        policyCatalog: selectedCatalog,
        placeableNextCount: context.placeableNextCount,
        source: recommendationSourceForBundle(bundle),
      };
    },
    finalize(buildable: SetupCandidate[]): SetupCandidate[] {
      const mapped = buildable.map((candidate) => {
        const selection = selectionById.get(candidate.setup.id);
        if (!selection) return candidate;
        const conditionLabel = cycle2AdvancedQbConditionLabel(selection.entry, selection.mirroredGeometry);
        return {
          ...candidate,
          score: [-2, selection.conditionRank, selection.entry.sourceOrder, ...candidate.score],
          reasons: [
            `${selection.classInfo.actualPool} Cycle 2 QB · ${conditionLabel}`,
            ...(selection.entry.runtimeCondition?.guidance ? [selection.entry.runtimeCondition.guidance] : []),
            "Builds only the source QB's initial 3P/4P baseline; continuation guidance is currently deferred.",
            ...candidate.reasons,
          ],
          qbCondition: conditionLabel,
          qbSaveTargets: cycle2AdvancedQbSaveTargets(selection.entry, selection.mirroredGeometry),
        };
      });
      const specific = mapped.filter(({ setup }) => selectionById.get(setup.id)?.fallbackCondition === false);
      return (specific.length > 0
        ? specific
        : mapped.filter(({ setup }) => selectionById.get(setup.id)?.fallbackCondition === true))
        .sort(compareScores)
        .slice(0, query.maxCandidates ?? 8);
    },
  };
}

function setupMatchesCycle5AdvancedRef(
  setup: SetupVariant,
  ref: Cycle5AdvancedSetupRef,
  runtimeMirror = false,
): boolean {
  return canonicalSourceSetupId(setup) === ref.setupId
    && isMirroredRuntimeVariant(setup) === (runtimeMirror !== ((ref.transform ?? "identity") === "mirror-x"));
}

function cycle5AdvancedSearchPlan(
  query: SetupQuery,
  context: NonNullable<ReturnType<typeof cycle5QueueContext>>,
  bundle: BundleOf<"cycle5-advanced">,
) {
  if (query.hold === null) return null;
  const executablePolicy = normalizeSelectedCycle5AdvancedPolicy(bundle.policy, bundle.bundleId);
  const runtimeMirror = bundle.route?.sourceDirection === "horizontal-runtime-mirror";
  const observedSourceState = runtimeMirror ? {
    hold: mirrorPiece(query.hold),
    active: mirrorPiece(query.active),
    next: query.next.map(mirrorPiece),
  } : {
    hold: query.hold,
    active: query.active,
    next: query.next,
  };
  // Cycle 5's two-piece class is unordered. A visible-seven policy writes the
  // canonical source class prefix (for example TO), not a required UI
  // HOLD/ACTIVE orientation. Canonicalize only those first two class slots;
  // the next-bag observation remains exact and ordered as authored.
  const sourceClassPrefix = executablePolicy.entries.flatMap((entry) =>
    (entry.kind === "direct" ? entry.alternatives.map(({ pattern }) => pattern) : entry.initialPatterns))
    .filter((pattern) => pattern.scope === "visible-seven")
    .map((pattern) => pattern.parts[0])
    .find((part) => part?.kind === "ordered"
      && part.symbols.length === 2
      && part.symbols.every((symbol) => symbol !== "X")
      && cycle5PiecePairKey(part.symbols as Piece[]) === cycle5PiecePairKey([
        observedSourceState.hold,
        observedSourceState.active,
      ]));
  const sourceState = sourceClassPrefix ? {
    ...observedSourceState,
    hold: sourceClassPrefix.symbols[0] as Piece,
    active: sourceClassPrefix.symbols[1] as Piece,
  } : observedSourceState;
  const matchingPatternLabel = (
    patterns: readonly Cycle5AdvancedQueuePattern[],
    kind: "QB" | "OQB",
  ): string | undefined => {
    const pattern = patterns.find((candidate) =>
      cycle5AdvancedQueuePatternMatches(candidate, sourceState));
    return pattern
      ? cycle5AdvancedRecommendationLabel(
        context.classPieces,
        pattern,
        kind,
         runtimeMirror,
      ) ?? undefined
      : undefined;
  };
  const matches = matchingCycle5AdvancedEntries(executablePolicy, {
    ...sourceState,
  });
  // A directTwoLinePc entry is a terminal queue annotation, not a geometry
  // recommendation. It must not prevent a later executable OQB/direct entry
  // from reaching BFS.
  const actionableMatches = matches.filter((match) =>
    match.entry.kind !== "direct" || match.entry.directTwoLinePc !== true);
  const targetIds = new Set(cycle5AdvancedInitialBfsSetupIds(actionableMatches));
  if (targetIds.size === 0) return null;
  const directRefs = actionableMatches.flatMap((match) => match.entry.kind === "direct" ? match.setupRefs : []);
  const oqbRefs = actionableMatches.flatMap((match) =>
    match.entry.kind === "oqb" && match.entry.preconditionSetupId
      ? [{ setupId: match.entry.preconditionSetupId, transform: match.entry.preconditionTransform,
        placedCount: match.entry.checkpoint.placedCount }]
      : []);
  const expandedCatalog = expandEquivalentPlacementVariants(bundle.catalog);
  const defaultRuntimeCatalog = runtimeMirror ? expandedCatalog.map(mirrorSetup) : expandedCatalog;
  // A self-mirroring Cycle 5 class (for example T/O) can bind one queue
  // alternative to source geometry and another to its horizontal mirror.
  // Materialize only the direct/precondition variants selected by matched refs;
  // the promoted setup file remains the single source-basis geometry authority.
  const referencedDirectCatalog = [...directRefs, ...oqbRefs].flatMap((ref) => expandedCatalog
    .filter((setup) => canonicalSourceSetupId(setup) === ref.setupId)
    .map((setup) => runtimeMirror !== ((ref.transform ?? "identity") === "mirror-x")
      ? mirrorSetup(setup)
      : setup));
  const runtimeCatalog = [...new Map(
    [...defaultRuntimeCatalog, ...referencedDirectCatalog].map((setup) => [setup.id, setup]),
  ).values()];
  const catalog = runtimeCatalog.filter((setup) => {
    const canonicalId = canonicalSourceSetupId(setup);
    if (!targetIds.has(canonicalId)) return false;
    if (bundle.requireReviewed
      && (setup.reviewStatus !== "reviewed" || setup.runtimeEligible !== true)) return false;
    if (oqbRefs.some((ref) => setupMatchesCycle5AdvancedRef(setup, ref, runtimeMirror)
      && ref.placedCount === setup.placements.length)
      && fitsPieceMultiset(setup.pieceSignature, context.buildPieces)) return true;
    if (!fitsCycle5BuildPool(setup, context.buildPieces)) return false;
    return directRefs.some((ref) => setupMatchesCycle5AdvancedRef(setup, ref, runtimeMirror));
  });
  return {
    search: {
      catalog,
      query: { ...query, next: context.searchNext },
      policyCatalog: runtimeCatalog,
      placeableNextCount: context.placeableNextCount,
      source: recommendationSourceForBundle(bundle),
    } satisfies RecommendationCatalogSearch,
    finalize(buildable: SetupCandidate[]): SetupCandidate[] {
      const buildableIds = new Set(buildable.map(({ setup }) => canonicalSourceSetupId(setup)));
      // Canonical IDs alone cannot prove the requested orientation reached BFS.
      const reachableMatches = actionableMatches.filter((match) => match.entry.kind === "direct"
        ? match.setupRefs.some((ref) => buildable.some(({ setup }) => setupMatchesCycle5AdvancedRef(setup, ref, runtimeMirror)))
        : buildable.some(({ setup }) => setupMatchesCycle5AdvancedRef(setup, {
          setupId: match.entry.kind === "oqb" ? match.entry.preconditionSetupId! : "",
          transform: match.entry.kind === "oqb" ? match.entry.preconditionTransform : undefined,
        }, runtimeMirror)));
      const decision = selectCycle5AdvancedInitialDecision(reachableMatches, buildableIds);
      if (!decision || decision.kind === "two-line-pc") return [];
      if (decision.kind === "oqb") {
        const recommendationLabel = matchingPatternLabel(decision.plan.initialPatterns, "OQB");
        return buildable.filter(({ setup }) =>
          setupMatchesCycle5AdvancedRef(setup, { setupId: decision.preconditionSetupId,
            transform: decision.plan.preconditionTransform }, runtimeMirror)).map((candidate) => ({
          ...candidate,
          setup: typeof decision.bestsave === "boolean"
            ? { ...candidate.setup, bestsave: decision.bestsave }
            : candidate.setup,
          score: [-3, decision.plan.sourceOrder, ...candidate.score],
          reasons: [
            `Cycle 5 OQB precondition · ${decision.plan.id}`,
            `Observe the policy checkpoint after ${decision.plan.checkpoint.placedCount} placement(s).`,
            ...candidate.reasons,
          ],
          policy: {
            ruleId: decision.plan.id,
            branchId: "precondition",
            preferred: true,
          },
          qbCondition: decision.plan.id,
          ...(recommendationLabel ? { recommendationLabel } : {}),
        }));
      }
      const entry = executablePolicy.entries.find((candidate) =>
        candidate.kind === "direct" && candidate.id === decision.ruleId);
      return buildable.filter(({ setup }) =>
        decision.setupRefs.some((ref) => setupMatchesCycle5AdvancedRef(setup, ref, runtimeMirror))).map((candidate) => {
        const patterns = entry?.kind === "direct"
          ? entry.alternatives.filter((alternative) =>
            alternative.setupRefs.some((ref) =>
              setupMatchesCycle5AdvancedRef(candidate.setup, ref, runtimeMirror)))
            .map(({ pattern }) => pattern)
          : [];
        const recommendationLabel = matchingPatternLabel(patterns, "QB");
        return {
          ...candidate,
          setup: typeof decision.bestsave === "boolean"
            ? { ...candidate.setup, bestsave: decision.bestsave }
            : candidate.setup,
          score: [-3, ...candidate.score],
          reasons: [`Cycle 5 advanced queue rule · ${decision.ruleId}`, ...candidate.reasons],
          policy: {
            ruleId: decision.ruleId,
            branchId: "initial",
            preferred: true,
          },
          qbCondition: decision.ruleId,
          ...(entry?.kind === "direct" && entry.postBuildAvailability ? { postBuildAvailability: {
            ...entry.postBuildAvailability,
            pieces: runtimeMirror ? entry.postBuildAvailability.pieces.map(mirrorPiece) : entry.postBuildAvailability.pieces,
          } } : {}),
          ...(recommendationLabel ? { recommendationLabel } : {}),
        };
      });
    },
  };
}

/** One orchestration program shared by the synchronous API and Worker API. */
function* cycle7TwoPlusTwoProgram(
  query: SetupQuery,
  bundle: BundleOf<"cycle7-2plus2-qb">,
): RecommendationProgram {
  const match = cycle7TwoPlusTwoMatches(query, bundle);
  if (!match || match.catalog.length === 0) return [];
  const candidates = yield { type: "search", search: {
    catalog: match.catalog, query, policy: bundle.policy, policyCatalog: bundle.catalog,
    placeableNextCount: match.placeableNextCount, source: recommendationSourceForBundle(bundle),
    scoreForSetup: setup => {
      const entry = match.entryBySetupId.get(setup.id)!;
      return [-(setup.priority ?? 0), -entry.goodSavePercent, entry.order, ...candidateScore(setup)];
    },
  } };
  return candidates.map(candidate => {
    const entry = match.entryBySetupId.get(candidate.setup.id)!;
    const label = cycle7TwoPlusTwoLabel(entry);
    return {
      ...candidate, setup: { ...candidate.setup, displayName: label },
      score: [Number.MAX_SAFE_INTEGER, ...candidate.score], qbCondition: entry.id,
      autoSelect: false,
      recommendationLabel: label, goodSavePercent: entry.goodSavePercent,
      reasons: [label, "Cycle 7 QB: 2 prior pieces + 2 next-bag pieces; retain prior T.",
        `Source-entry Good Save: ${entry.goodSavePercent}%.`, ...candidate.reasons],
    };
  }).sort(compareScores);
}

export function* recommendationProgram(
  query: SetupQuery,
  registry: BundleRegistry = promotedRegistry(),
): RecommendationProgram {
  if (query.cycle === 1) {
    const context = cycle1QueueContext(query);
    if (context?.classificationMode === "replacement-cycle" && context.replacement) {
      const ioxExactClass = cycle8IoxExactClass(
        context.replacement.extraPiece,
        context.replacement.replacedPiece,
      );
      if (ioxExactClass) {
        const bundle = bundlesFor(registry, 8, "cycle8-iox").find(({ extraPiece }) => extraPiece === ioxExactClass[0]);
        if (!bundle) {
          yield createStageOperation("primary", [], true);
          return [];
        }
        const raw = yield {
          type: "search" as const,
          search: {
            catalog: cycle8IoxCatalogForClass(ioxExactClass, bundle),
            query: { ...query, next: context.searchNext },
            policyCatalog: bundle.catalog,
            source: recommendationSourceForBundle(bundle),
            placeableNextCount: context.placeableNextCount,
            setupCycle: 8 as const,
            scoreForSetup: (setup: SetupVariant) => [
              ...cycle8IoxScoreForSetup(setup, bundle.policy),
              ...candidateScore(setup),
            ],
          },
        };
        const candidates = limitSetupCandidatesForCycle(raw.map((candidate) => {
          const entry = cycle8IoxRuntimeEntryForSetup(candidate.setup, bundle.policy);
          const twoLine = cycle8IoxTwoLinePcPlan(candidate.setup, ioxExactClass, bundle.policy);
          const family = entry?.familyKind === "general-3p"
            ? "General 3P"
            : entry?.familyKind === "two-line-pc"
              ? "2L"
              : "General 4P";
          return {
            ...candidate,
            reasons: [
              `Classified as Cycle 8 ${ioxExactClass} from the exact seven-piece replacement window.`,
              `${family} source family; ranked by source order.`,
              ...(entry?.sourceRecommended === false
                ? ["The source marks this exact class as non-recommended."]
                : []),
              ...(twoLine
                ? [`2L occurs with ${twoLine.plan.probabilityPercent}% source probability and proceeds to Cycle ${twoLine.direction.nextCycle} ${twoLine.direction.nextClass}.`]
                : []),
              ...candidate.reasons,
            ],
          };
        }), 1, query.maxCandidates);
        yield createStageOperation("primary", candidates, true);
        return candidates;
      }
      const ljxExactClass = cycle8LjxExactClass(
        context.replacement.extraPiece,
        context.replacement.replacedPiece,
      );
      const ljxBundle = bundlesFor(registry, 8, "cycle8-ljx")[0];
      if (ljxExactClass && ljxBundle) {
        const familyRank = new Map<Cycle8LjxFamilyKind, number>([
          ["general-4p", 0],
          ["general-3p", 1],
        ]);
        const search = (
          catalog: readonly SetupVariant[],
          familyKind: Cycle8LjxFamilyKind,
        ): RecommendationCatalogSearch => ({
          catalog,
          query: { ...query, next: context.searchNext },
          policyCatalog: ljxBundle.catalog,
          source: recommendationSourceForBundle(ljxBundle),
          placeableNextCount: context.placeableNextCount,
          setupCycle: 8,
          scoreForSetup: (setup) => [
            familyRank.get(familyKind)!,
            ...cycle8LjxScoreForSetup(setup, ljxExactClass, ljxBundle.policy),
            ...candidateScore(setup),
          ],
        });
        const annotate = (candidates: SetupCandidate[], familyKind: Cycle8LjxFamilyKind) =>
          candidates.map((candidate) => {
            const entry = cycle8LjxRuntimeEntryForSetup(candidate.setup, ljxBundle.policy);
            return {
              ...candidate,
              reasons: [
                `Classified as Cycle 8 ${ljxExactClass} from the exact seven-piece replacement window.`,
                `${familyKind === "general-4p" ? "General 4P" : "General 3P"} source family.`,
                ...(entry?.sourceRecommended === false ? ["The source marks this exact class as non-recommended."] : []),
                ...candidate.reasons,
              ],
            };
          });
        const general4 = annotate(yield {
          type: "search",
          search: search(cycle8LjxCatalogForClass(ljxExactClass, "general-4p", ljxBundle), "general-4p"),
        }, "general-4p");
        const general3 = annotate(yield {
          type: "search",
          search: search(cycle8LjxCatalogForClass(ljxExactClass, "general-3p", ljxBundle), "general-3p"),
        }, "general-3p");
        const candidates = limitSetupCandidatesForCycle([...general4, ...general3], 1, query.maxCandidates);
        yield createStageOperation("primary", candidates, true);
        return candidates;
      }
      const exactClass = cycle8TxExactClass(
        context.replacement.extraPiece,
        context.replacement.replacedPiece,
      );
      const bundle = bundlesFor(registry, 8, "cycle8-tx")[0];
      if (!exactClass || !bundle) {
        yield createStageOperation("primary", [], true);
        return [];
      }

      const state: Cycle8TxQueueState = { hold: query.hold, active: query.active, next: query.next };
      const familyRank = new Map<Cycle8TxFamilyKind, number>([
        ["general-4p", 0],
        ["general-3p", 1],
        ["qb", 2],
        ["oqb", 3],
      ]);
      const search = (catalog: readonly SetupVariant[], familyKind: Cycle8TxFamilyKind): RecommendationCatalogSearch => ({
        catalog,
        query: { ...query, next: context.searchNext },
        policyCatalog: bundle.catalog,
        source: recommendationSourceForBundle(bundle),
        placeableNextCount: context.placeableNextCount,
        setupCycle: 8,
        scoreForSetup: (setup) => [
          cycle8TxRuntimeEntryForSetup(setup, bundle.policy)?.sourceOrder ?? Number.MAX_SAFE_INTEGER,
          ...candidateScore(setup),
        ],
      });
      const annotateGeneral = (candidates: SetupCandidate[], familyKind: Cycle8TxFamilyKind) =>
        candidates.map((candidate) => ({
          ...candidate,
          score: [familyRank.get(familyKind)!, ...candidate.score],
          reasons: [
            `Classified as Cycle 8 ${exactClass} from the exact seven-piece replacement window.`,
            `${familyKind === "general-4p" ? "General 4P" : "General 3P"} source family.`,
            ...candidate.reasons,
          ],
        }));

      const general4 = annotateGeneral(yield {
        type: "search",
        search: search(cycle8TxCatalogForClass(exactClass, "general-4p", bundle), "general-4p"),
      }, "general-4p");
      const general3 = annotateGeneral(yield {
        type: "search",
        search: search(cycle8TxCatalogForClass(exactClass, "general-3p", bundle), "general-3p"),
      }, "general-3p");

      const directEntries = matchingCycle8TxDirectQbEntries(exactClass, state, bundle.policy);
      const directBySetup = new Map(directEntries.flatMap((entry) =>
        entry.setupIds.map((setupId) => [setupId, entry] as const)));
      const directCatalog = cycle8TxCatalogForClass(exactClass, "qb", bundle).filter((setup) =>
        directBySetup.has(canonicalCycle8TxSetupId(setup)));
      const directRaw = directCatalog.length > 0
        ? yield { type: "search", search: search(directCatalog, "qb") }
        : [];
      const direct = directRaw.flatMap((candidate) => {
        const entry = directBySetup.get(canonicalCycle8TxSetupId(candidate.setup));
        if (!entry) return [];
        return [{
          ...candidate,
          score: [familyRank.get("qb")!, ...candidate.score],
          reasons: [
            `Cycle 8 ${exactClass} direct QB · exact HOLD/ACTIVE/NEXT condition.`,
            ...(entry.postBuildHold ? [`The normalized queue window preserves ${entry.postBuildHold} in HOLD after the 3P build.`] : []),
            ...candidate.reasons,
          ],
          policy: { ruleId: entry.id, branchId: "direct", preferred: true },
          qbCondition: cycle8TxConditionLabel(entry, exactClass, "QB"),
          recommendationLabel: cycle8TxConditionLabel(entry, exactClass, "QB"),
        }];
      });

      const oqbPlans = matchingCycle8TxOqbPlans(exactClass, state, bundle.policy);
      const oqbBySetup = new Map(oqbPlans.map((plan) => [plan.preconditionSetupId, plan]));
      const oqbCatalog = cycle8TxCatalogForClass(exactClass, "oqb", bundle).filter((setup) =>
        oqbBySetup.has(canonicalCycle8TxSetupId(setup)));
      const oqbRaw = oqbCatalog.length > 0
        ? yield { type: "search", search: search(oqbCatalog, "oqb") }
        : [];
      const oqb = oqbRaw.flatMap((candidate) => {
        const plan = oqbBySetup.get(canonicalCycle8TxSetupId(candidate.setup));
        if (!plan) return [];
        const branch = cycle8TxOqbBranch(plan, exactClass, state, candidate.plan);
        if (!branch && !query.includePendingOqb) return [];
        return [{
          ...candidate,
          score: [familyRank.get("oqb")!, plan.checkpoint.placedCount, ...candidate.score],
          reasons: [
            `Cycle 8 ${exactClass} OQB precondition · exact staged queue policy.`,
            query.includePendingOqb
              ? `Observe the continuation after ${plan.checkpoint.placedCount} placement(s).`
              : `Observe the selected ${branch!.id} branch after ${plan.checkpoint.placedCount} placement(s).`,
            ...candidate.reasons,
          ],
          policy: { ruleId: plan.id, branchId: query.includePendingOqb ? "precondition" : branch!.id, preferred: true },
          qbCondition: cycle8TxConditionLabel(plan, exactClass, "OQB"),
          recommendationLabel: cycle8TxConditionLabel(plan, exactClass, "OQB"),
        }];
      });
      const ordered = [...general4, ...general3, ...direct, ...oqb];
      const candidates = limitSetupCandidatesForCycle(ordered, 1, query.maxCandidates);
      yield createStageOperation("primary", candidates, true);
      return candidates;
    }
    const observation = context ? cycle1AdvancedQbObservation(query, context) : null;
    const advancedPlans = observation ? bundlesFor(registry, 1, "cycle1-advanced-qb").flatMap((bundle) => {
      const entry = cycle1AdvancedQbEntryForObservation(observation, bundle);
      return entry ? [{ bundle, entry }] : [];
    }) : [];
    if (observation && advancedPlans.length > 0) {
      const advanced: SetupCandidate[] = [];
      for (const { bundle, entry } of advancedPlans) {
        const advancedRaw = yield {
          type: "search",
          search: {
            catalog: cycle1AdvancedQbCatalogForEntry(entry, bundle.catalog),
            query: { ...query, next: observation.buildNext },
            policyCatalog: bundle.catalog,
            placeableNextCount: observation.placeableNextCount,
            source: recommendationSourceForBundle(bundle),
            scoreForSetup: (setup) => [
              ...cycle1AdvancedQbScoreForSetup(setup),
              ...candidateScore(setup),
            ],
          },
        };
        const conditionLabel = cycle1AdvancedQbConditionLabel(entry);
        advanced.push(...advancedRaw.map((candidate) => {
          const meta = cycle1AdvancedQbMetaForSetup(candidate.setup);
          return {
            ...candidate,
            reasons: [
              `${conditionLabel} · exact ${observation.basis === "hold-occupied" ? "NEXT[3:4]" : "NEXT[4] + inferred complement"} order.`,
              ...(meta?.ref.transformRule === "fixed-left-srs-exception"
                ? ["Uses the source-authored fixed-left SRS exception without mirroring geometry."]
                : []),
              ...candidate.reasons,
            ],
            policy: { ruleId: entry.id, branchId: entry.orderedLastTwo.join(""), preferred: true },
            qbCondition: conditionLabel,
            recommendationLabel: conditionLabel,
          };
        }));
      }
      const standardPlan = singleStageRecommendationPlan(query, registry);
      const standardBatches: SetupCandidate[][] = [];
      for (const search of standardPlan?.searches ?? []) {
        standardBatches.push(yield { type: "search", search });
      }
      const standard = standardPlan?.finalize(standardBatches) ?? [];
      const candidates = limitSetupCandidatesForCycle(
        [...advanced, ...standard].sort(compareScores), 1, query.maxCandidates);
      yield createStageOperation("primary", candidates, true);
      return candidates;
    }
  }
  if (query.cycle === 4 && isBoardEmpty(query.board)) {
    const oqbBundle = bundlesFor(registry, 4, "cycle4-no-sz-oqb")[0];
    const oqb = oqbBundle?.policy;
    const context = oqb ? cycle4QueueContext(query) : null;
    if (oqbBundle && oqb && context && cycle4PiecePairKey(context.missingPieces) === cycle4PiecePairKey(["S", "Z"])) {
      const standardPlan = singleStageRecommendationPlan(query, registry)!;
      const batches: SetupCandidate[][] = [];
      for (const search of standardPlan.searches) {
        batches.push(yield { type: "search", search });
      }
      const standard = standardPlan.finalize(batches);
      const isBox = (setup: SetupVariant) => setup.family === oqb.boxFamily;
      const oqbCandidates = standardPlan.searches.some(({ catalog }) => catalog.some(isBox))
        && !batches.some((batch) => batch.some(({ setup }) => isBox(setup)))
        ? yield {
            type: "search",
            search: {
              catalog: [oqb.precondition],
              query: { ...query, next: context.searchNext },
              placeableNextCount: context.placeableNextCount,
              source: recommendationSourceForBundle(oqbBundle),
            },
          }
        : [];
      const candidates = [...standard, ...oqbCandidates.map((candidate) => ({
        ...candidate,
        reasons: ["The Cycle 4 No SZ Box is not buildable.", ...candidate.reasons],
        policy: { ruleId: oqb.id, branchId: "precondition", preferred: true },
        qbCondition: "No SZ OQB",
      }))].slice(0, query.maxCandidates ?? 8);
      yield createStageOperation("primary", candidates, true);
      return candidates;
    }
  }
  if (query.cycle === 5) {
    const context = cycle5QueueContext(query);
    if (context?.classificationMode === "normal-distinct-pair") {
      const bundles = bundlesFor(registry, 5, "cycle5-advanced", cycle5PiecePairKey(context.classPieces));
      if (bundles.length > 0) {
        const advanced: SetupCandidate[] = [];
        for (const bundle of bundles) {
          const plan = cycle5AdvancedSearchPlan(query, context, bundle);
          if (plan) advanced.push(...plan.finalize(yield { type: "search", search: plan.search }));
        }
        const standardPlan = singleStageRecommendationPlan(query, registry)!;
        const batches: SetupCandidate[][] = [];
        for (const search of standardPlan.searches) batches.push(yield { type: "search", search });
        const standard = standardPlan.finalize(batches);
        const candidates = limitSetupCandidatesForCycle(
          [...advanced, ...standard].sort(compareScores), 5, query.maxCandidates);
        yield createStageOperation("primary", candidates, true);
        return candidates;
      }
    }
  }
  const singleStagePlan = singleStageRecommendationPlan(query, registry);
  if (singleStagePlan) {
    const batches: SetupCandidate[][] = [];
    for (const search of singleStagePlan.searches) {
      batches.push(yield { type: "search", search });
    }
    const candidates = singleStagePlan.finalize(batches);
    yield createStageOperation("primary", candidates, true);
    return candidates;
  }

  if (query.cycle === 2) {
    const context = cycle2QueueContext(query);
    if (!context) {
      yield createStageOperation("primary", [], true);
      return [];
    }
    const general: SetupCandidate[] = [];
    const advanced: SetupCandidate[] = [];
    for (const bundle of bundlesFor(registry, 2, "structured")) {
      const target = bundle.role === "advanced-3p" ? advanced : general;
      const catalog = catalogForBundle(bundle);
      target.push(...(yield {
        type: "search",
        search: {
          catalog: catalog.filter((setup) =>
            fitsCycle2BuildPool(setup, context.buildPieces, bundle.policy)),
          query: { ...query, next: context.searchNext },
          policy: bundle.policy,
          policyPrefix: context.policyPrefix,
          policyCatalog: catalog,
          placeableNextCount: context.placeableNextCount,
          candidateLimit: bundle.role === "advanced-3p"
            ? query.maxCandidates ?? THREE_P_CANDIDATE_LIMIT
            : undefined,
          source: recommendationSourceForBundle(bundle),
        },
      }));
    }
    const limitedGeneral = limitSetupCandidatesForCycle(general.sort(compareScores), 2, query.maxCandidates);
    const limitedAdvanced = limitSetupCandidatesForCycle(advanced.sort(compareScores), 2, query.maxCandidates);
    const qbPlans = bundlesFor(registry, 2, "cycle2-qb").flatMap((bundle) => cycle2QbSearchPlan(query, context, bundle) ?? []);
    const isOisz = formatPieceSetForDisplay(context.buildPieces) === "OISZ";
    const priorityRawByPlan: SetupCandidate[][] = [];
    const priorityCatalogs = qbPlans.map((plan) =>
      isOisz ? plan.catalog.filter((setup) => setup.priority === 100) : []);
    for (let index = 0; index < qbPlans.length; index += 1) {
      const catalog = priorityCatalogs[index];
      priorityRawByPlan.push(catalog.length > 0
        ? yield { type: "search", search: qbPlans[index].searchFor(catalog) }
        : []);
    }
    const priorityQb = qbPlans.flatMap((plan, index) => plan.finalize(priorityRawByPlan[index]));
    const primary = rankAndLimitCandidates([
      ...limitedGeneral,
      ...limitedAdvanced,
      ...priorityQb,
    ], query.maxCandidates);
    yield createStageOperation("primary", primary, false);
    const completedQb: SetupCandidate[] = [];
    for (const [index, plan] of qbPlans.entries()) {
      const priorityIds = new Set(priorityCatalogs[index].map(({ id }) => id));
      const remaining = plan.catalog.filter(({ id }) => !priorityIds.has(id));
      const remainingRaw = remaining.length > 0
        ? yield { type: "search", search: plan.searchFor(remaining) }
        : [];
      completedQb.push(...plan.finalize([...priorityRawByPlan[index], ...remainingRaw]));
    }
    const candidates = rankAndLimitCandidates([...limitedGeneral, ...limitedAdvanced, ...completedQb], query.maxCandidates);
    yield createStageOperation("secondary", candidates, true);
    return candidates;
  }

  if (query.cycle === 7) {
    const context = cycle7QueueContext(query);
    if (!context) {
      yield createStageOperation("primary", [], true);
      return [];
    }
    const qbClass = cycle7QbClass(context.buildPieces);
    const nextBag = query.hold === null ? null : cycle7QbNextBag(query.next);
    let qb: SetupCandidate[] = [];
    if (qbClass && nextBag) {
      const rankedByBundle = bundlesFor(registry, 7, "cycle7-qb")
        .map((bundle) => ({
          bundle,
          ranked: cycle7QbCatalogForClass(qbClass, bundle).flatMap((setup) => {
            const entry = cycle7QbPolicyEntryForSetup(setup, bundle.policy);
            if (!entry) return [];
            const conditionRank = cycle7QbRecommendationRank(qbClass, entry, nextBag, setup, bundle.policy);
            return Number.isFinite(conditionRank) ? [{ setup, conditionRank }] : [];
          }),
        }));
      const ranks = [...new Set(rankedByBundle.flatMap(({ ranked }) =>
        ranked.map(({ conditionRank }) => conditionRank)))].sort((left, right) => left - right);
      for (const conditionRank of ranks) {
        const buildableAtRank: SetupCandidate[] = [];
        for (const { bundle, ranked } of rankedByBundle) {
          const catalog = ranked.filter((candidate) => candidate.conditionRank === conditionRank)
            .map(({ setup }) => setup);
          if (catalog.length === 0) continue;
          const buildable = yield {
            type: "search",
            search: {
              catalog,
              query,
              policyCatalog: catalog,
              placeableNextCount: context.placeableNextCount,
              source: recommendationSourceForBundle(bundle),
            },
          };
          buildableAtRank.push(...buildable.map((candidate) => {
            const entry = cycle7QbPolicyEntryForSetup(candidate.setup, bundle.policy);
            return {
              ...candidate,
              setup: entry
                ? { ...candidate.setup, displayName: cycle7QbDisplayName(qbClass, entry, candidate.setup) }
                : candidate.setup,
              score: [-2, conditionRank, ...candidate.score],
              reasons: [
                `${qbClass} Cycle 7 QB · ${entry?.runtimeDescription ?? entry?.conditionLabel ?? "QB condition"}`,
                "Builds only the source QB's initial 3P baseline; continuation guidance is currently deferred.",
                ...candidate.reasons,
              ],
              qbCondition: entry?.conditionLabel,
            };
          }));
        }
        if (buildableAtRank.length > 0) {
          qb = buildableAtRank.sort(compareScores);
          break;
        }
      }
    }

    const twoPlusTwo: SetupCandidate[] = [];
    for (const bundle of bundlesFor(registry, 7, "cycle7-2plus2-qb")) {
      twoPlusTwo.push(...(yield* cycle7TwoPlusTwoProgram(query, bundle)));
    }
    const standard: SetupCandidate[] = [];
    for (const bundle of bundlesFor(registry, 7, "structured")) {
      const catalog = catalogForBundle(bundle);
      standard.push(...(yield {
        type: "search",
        search: {
          catalog: catalog.filter((setup) =>
            fitsCycle7BuildPool(setup, context.buildPieces, bundle.policy)),
          query: { ...query, next: context.searchNext },
          policy: bundle.policy,
          policyCatalog: catalog,
          placeableNextCount: context.placeableNextCount,
          source: recommendationSourceForBundle(bundle),
        },
      }));
    }
    const primary = limitSetupCandidatesForCycle(
      [...qb, ...standard.sort(compareScores), ...twoPlusTwo.sort(compareScores)], 7, query.maxCandidates);
    yield createStageOperation("primary", primary, false, { autoSelectOnly: true });
    const advanced: SetupCandidate[] = [];
    for (const bundle of bundlesFor(registry, 7, "cycle7-advanced-4p")) {
      const catalog = catalogForBundle(bundle);
      const matches = cycle7Advanced4pMatches(
        context.buildPieces,
        context.searchNext,
        context.placeableNextCount,
        { setups: catalog, policy: bundle.policy },
      );
      for (const placeableNextCount of [...new Set(matches.map((match) => match.placeableNextCount))]) {
        const atWindow = matches.filter((match) => match.placeableNextCount === placeableNextCount);
        const matchById = new Map(atWindow.map((match) => [match.setup.id, match]));
        const buildable = yield {
          type: "search",
          search: {
            catalog: atWindow.map(({ setup }) => setup),
            query: { ...query, next: context.searchNext },
            policy: bundle.policy,
            policyCatalog: catalog,
            placeableNextCount,
            source: recommendationSourceForBundle(bundle),
            scoreForSetup: (setup) => [
              -(cycle7Advanced4pGoodCycle8Rate(setup, bundle.policy) ?? 0),
              ...candidateScore(setup),
            ],
          },
        };
        advanced.push(...buildable.map((candidate) => {
          const savedPiece = matchById.get(candidate.setup.id)?.savedPieceAfterBuild;
          const goodCycle8EntryRate = cycle7Advanced4pGoodCycle8Rate(candidate.setup, bundle.policy);
          return {
            ...candidate,
            score: [-1, ...candidate.score],
            reasons: [
              "Advanced 4P setup built from the previous bag's three pieces and the selected fourth piece.",
              ...(savedPiece
                ? [`HOLD the first ${savedPiece} from the next bag and place NEXT[1].`]
                : []),
              ...(goodCycle8EntryRate === undefined
                ? []
                : [`Documented good Cycle 8 entry rate: ${goodCycle8EntryRate}%.`]),
              ...candidate.reasons,
            ],
            goodCycle8EntryRate,
          };
        }));
      }
    }
    const candidates = limitSetupCandidatesForCycle(
      [...qb, ...standard, ...advanced.sort(compareScores), ...twoPlusTwo], 7, query.maxCandidates);
    yield createStageOperation("secondary", candidates, true, { autoSelectOnly: true });
    return candidates;
  }

  return [];
}

export function querySetups(
  query: SetupQuery,
  registry?: BundleRegistry,
): SetupCandidate[] {
  const program = recommendationProgram(query, registry);
  let cursor = program.next();
  while (!cursor.done) {
    cursor = cursor.value.type === "search"
      ? program.next(executeRecommendationSearchSync(cursor.value.search))
      : program.next([]);
  }
  return cursor.value;
}

/**
 * 승격 전/후의 5회차 class catalog를 주입해 실시간 BFS로 조회한다.
 *
 * class 파일 선택은 geometry record가 아니라 HOLD+ACTIVE의 순서 없는 두 미노로
 * 먼저 끝내야 한다. 이 함수는 선택된 한 class catalog만 받으므로, draft를 운영
 * catalog에 섞지 않고도 알고리즘을 검증할 수 있다. 정식 승격 후에는 catalog
 * router가 이 함수에 해당 pair의 source/mirror class만 전달한다.
 */
export function queryCycle5ClassCatalog(
  classCatalog: readonly SetupVariant[],
  query: SetupQuery,
): SetupCandidate[] {
  if (query.cycle !== 5) return [];
  const context = cycle5QueueContext(query);
  if (!context || context.classificationMode === "duplicate-pair-unsupported") return [];

  const buildableSignatures = classCatalog.filter((setup) =>
    setup.cycle === 5
      && setup.runtimeEligible !== false
      && fitsCycle5BuildPool(setup, context.buildPieces));
  const classLabel = formatPieceSetForDisplay(context.classPieces, "/");
  const candidates = queryCatalogInternal(
    buildableSignatures,
    { ...query, next: context.searchNext },
    undefined,
    undefined,
    classCatalog,
    context.placeableNextCount,
  ).map((candidate) => ({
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
  return limitSetupCandidatesForCycle(uniqueCandidates, 5, query.maxCandidates);
}

/**
 * 아직 런타임 catalog에 통합하지 않은 외부 후보 배열을 조회한다.
 * 외부 후보는 이 함수를 사용하면 승격된 런타임 데이터를 수정하지 않고 검사할 수 있다.
 */
export function queryCatalog(catalog: readonly SetupVariant[], query: SetupQuery): SetupCandidate[] {
  return queryCatalogInternal(catalog, query);
}

function queryCatalogInternal(
  catalog: readonly SetupVariant[],
  query: SetupQuery,
  policy?: StructuredSetupPolicy,
  policyPrefix?: Piece[],
  policyCatalog: readonly SetupVariant[] = catalog,
  placeableNextCount?: number,
  candidateLimit?: number,
  scoreForSetup?: (setup: SetupVariant) => readonly number[],
  setupCycle: number = query.cycle,
): SetupCandidate[] {
  const reachabilityCache: ReachabilityCache = new Map();
  const search = prepareCatalogQuery({ catalog, query, policy, policyPrefix, policyCatalog, candidateLimit, scoreForSetup, setupCycle });
  for (const entry of search.rankedSetups) {
    if (!search.shouldSearch(entry.setup)) continue;
    const plan = findBuildPlan(
      entry.setup,
      query.board,
      query.active,
      query.hold,
      query.next,
      query.holdAvailable ?? true,
      placeableNextCount,
      reachabilityCache,
    );
    if (plan && search.recordBuildable(entry, plan)) break;
  }
  return search.finish();
}

/** Cooperative counterpart used only by browser recommendation Workers. */
export async function queryCatalogCooperative(
  catalog: readonly SetupVariant[],
  query: SetupQuery,
  control: CooperativeSearchControl,
  policy?: StructuredSetupPolicy,
  policyPrefix?: Piece[],
  policyCatalog: readonly SetupVariant[] = catalog,
  placeableNextCount?: number,
  candidateLimit?: number,
  scoreForSetup?: (setup: SetupVariant) => readonly number[],
  setupCycle: number = query.cycle,
): Promise<SetupCandidate[]> {
  const reachabilityCache: ReachabilityCache = new Map();
  const search = prepareCatalogQuery({ catalog, query, policy, policyPrefix, policyCatalog, candidateLimit, scoreForSetup, setupCycle });
  for (const entry of search.rankedSetups) {
    if (!search.shouldSearch(entry.setup)) continue;
    const plan = await findBuildPlanCooperative(
      entry.setup,
      query.board,
      query.active,
      query.hold,
      query.next,
      query.holdAvailable ?? true,
      placeableNextCount,
      reachabilityCache,
      control,
    );
    if (plan && search.recordBuildable(entry, plan)) break;
  }
  return search.finish();
}

interface RankedCatalogSetup {
  setup: SetupVariant;
  effectiveSetup: SetupVariant;
  policyEvaluation: PolicyEvaluation | null;
  score: readonly number[];
}

function prepareCatalogQuery({
  catalog,
  query,
  policy,
  policyPrefix,
  policyCatalog = catalog,
  candidateLimit,
  scoreForSetup,
  setupCycle = query.cycle,
}: RecommendationCatalogSearch) {
  const rankedSetups = catalog
    .filter((setup) => setup.cycle === setupCycle && !isSolutionShadowSetup(setup))
    .map<RankedCatalogSetup>((setup) => {
      const policyEvaluation = evaluateSelectionPolicy(policy, setup, policyCatalog, policyPrefix);
      const effectiveSetup = policyEvaluation?.solveRate === undefined
        ? setup
        : { ...setup, solveRate: policyEvaluation.solveRate };
      return {
        setup,
        effectiveSetup,
        policyEvaluation,
        score: [
          policyEvaluation?.preferred ? -1 : 0,
          ...(scoreForSetup?.(effectiveSetup) ?? candidateScore(effectiveSetup)),
        ],
      };
    })
    .sort((left, right) =>
      compareScoreValues(candidateScore(left.effectiveSetup), candidateScore(right.effectiveSetup))
      || left.setup.id.localeCompare(right.setup.id));

  const ranked: SetupCandidate[] = [];
  const seenRecommendationGroups = new Set<string>();
  const seenEqualRateMirrorRecommendations = new Set<string>();
  const hasHighestBuildableStageGroups = rankedSetups.some(({ setup }) =>
    isHighestBuildableStageRecommendationGroup(setup.recommendationGroup));
  return {
    rankedSetups,
    shouldSearch({ recommendationGroup }: SetupVariant): boolean {
      // Once an ordinary group has a buildable form, skip BFS for its other forms.
      return query.includeAllForms
        || !recommendationGroup
        || isHighestBuildableStageRecommendationGroup(recommendationGroup)
        || !seenRecommendationGroups.has(recommendationGroup);
    },
    recordBuildable(entry: RankedCatalogSetup, plan: BuildPlan): boolean {
      const { setup, effectiveSetup, policyEvaluation } = entry;
      const mirrorKey = equalRateMirrorRecommendationKey(effectiveSetup, policyEvaluation);
      if (!query.includeAllForms && mirrorKey && seenEqualRateMirrorRecommendations.has(mirrorKey)) return false;
      const group = setup.recommendationGroup;
      if (group && !isHighestBuildableStageRecommendationGroup(group)) seenRecommendationGroups.add(group);
      if (mirrorKey) seenEqualRateMirrorRecommendations.add(mirrorKey);
      ranked.push(buildableCandidate(entry, plan, policy));
      return !hasHighestBuildableStageGroups && candidateLimit !== undefined && ranked.length >= candidateLimit;
    },
    finish(): SetupCandidate[] {
      const projected = retainHighestBuildableRecommendationStages(ranked).sort(compareScores);
      return candidateLimit === undefined ? projected : projected.slice(0, candidateLimit);
    },
  };
}

function buildableCandidate(
  { setup, effectiveSetup, policyEvaluation, score }: RankedCatalogSetup,
  plan: BuildPlan,
  policy?: StructuredSetupPolicy,
): SetupCandidate {
  const reasons = [`User priority: ${setup.priority ?? 0}.`];
  if (policyEvaluation) reasons.push(policyEvaluation.reason);
  else if (!policy) reasons.push("Candidate before cycle-specific recommendation policy.");
  reasons.push(plan.holds === 0 ? "Buildable without HOLD." : `Buildable with ${plan.holds} HOLD${plan.holds === 1 ? "" : "s"}.`);
  if (effectiveSetup.solveRate !== undefined) {
    reasons.push(`${policyEvaluation?.solveRate !== undefined ? "Conditional" : "Documented"} PC rate: ${effectiveSetup.solveRate}%.`);
  }
  if (effectiveSetup.nextPcGPercent !== undefined) {
    reasons.push(`Computed next-PC G rate: ${effectiveSetup.nextPcGPercent}%.`);
  }
  if (effectiveSetup.nextPcTPercent !== undefined) {
    reasons.push(`Computed next-PC T rate: ${effectiveSetup.nextPcTPercent}%.`);
  }
  if (effectiveSetup.saves !== undefined) {
    reasons.push(effectiveSetup.saveMetricKind === "project-priority"
      ? `Project default save priority: ${effectiveSetup.saves}.`
      : `Documented Saves: ${effectiveSetup.saves}%.`);
  }
  if (setup.reviewStatus === "draft") reasons.push("Geometry data is an unreviewed draft.");
  return {
    setup: effectiveSetup,
    plan,
    score,
    reasons,
    policy: policyEvaluation ? {
      ruleId: policyEvaluation.ruleId,
      branchId: policyEvaluation.branchId,
      preferred: policyEvaluation.preferred,
    } : undefined,
  };
}

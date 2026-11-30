import {
  candidateScore,
  compareScores,
  compareScoreValues,
  isHighestBuildableStageRecommendationGroup,
  retainHighestBuildableRecommendationStages,
} from "../core/candidates";
import { isMirroredRuntimeVariant } from "../core/setupIdentity";
import { canonicalLabeledMirrorGeometryKey } from "../logicalGrouping";
import type { PolicyEvaluation } from "../policy";
import type { Cycle4DuplicateTwoLinePc } from "../policy/schema/cycle4Duplicate";
import type { SetupCandidate, SetupQuery } from "../query";
import {
  findBuildPlan,
  findBuildPlanCooperative,
  type BuildPlan,
  type CooperativeSearchControl,
  type ReachabilityCache,
} from "../reachability";
import type { RecommendationSourceIdentity } from "../registry/types";
import { isSolutionShadowSetup, type SetupVariant } from "../schema";
import { searchCycle4TwoLine } from "./cycle4TwoLineSearch";

export interface RecommendationCatalogSearch {
  catalog: readonly SetupVariant[];
  query: SetupQuery;
  /** Present for a policy even when it has no annotation for this geometry. */
  annotate?: (setup: SetupVariant) => PolicyEvaluation | null;
  placeableNextCount?: number;
  cycle4TwoLinePc?: Cycle4DuplicateTwoLinePc;
  candidateLimit?: number;
  scoreForSetup?: (setup: SetupVariant) => readonly number[];
  setupCycle?: number;
  source?: RecommendationSourceIdentity;
}

export function searchCatalog(search: RecommendationCatalogSearch): SetupCandidate[] {
  const { query, placeableNextCount, cycle4TwoLinePc } = search;
  const prepared = prepareCatalogQuery(search);
  const cache: ReachabilityCache = new Map();
  for (const entry of prepared.rankedSetups) {
    if (!prepared.shouldSearch(entry.setup)) continue;
    const plan = cycle4TwoLinePc ? drainTwoLineSearch(searchCycle4TwoLine(
      entry.setup, query, placeableNextCount!, cycle4TwoLinePc,
    )) : findBuildPlan(
      entry.setup, query.board, query.active, query.hold, query.next,
      query.holdAvailable ?? true, placeableNextCount, cache,
    );
    if (plan && prepared.recordBuildable(entry, plan)) break;
  }
  return prepared.finish();
}

export async function searchCatalogCooperative(
  search: RecommendationCatalogSearch,
  control: CooperativeSearchControl,
): Promise<SetupCandidate[]> {
  const { query, placeableNextCount, cycle4TwoLinePc } = search;
  const prepared = prepareCatalogQuery(search);
  const cache: ReachabilityCache = new Map();
  for (const entry of prepared.rankedSetups) {
    if (!prepared.shouldSearch(entry.setup)) continue;
    const plan = cycle4TwoLinePc ? await drainTwoLineSearchCooperatively(searchCycle4TwoLine(
      entry.setup, query, placeableNextCount!, cycle4TwoLinePc,
    ), control) : await findBuildPlanCooperative(
      entry.setup, query.board, query.active, query.hold, query.next,
      query.holdAvailable ?? true, placeableNextCount, cache, control,
    );
    if (plan && prepared.recordBuildable(entry, plan)) break;
  }
  return prepared.finish();
}

function drainTwoLineSearch(search: Generator<void, BuildPlan | null>): BuildPlan | null {
  let step = search.next();
  while (!step.done) step = search.next();
  return step.value;
}

async function drainTwoLineSearchCooperatively(
  search: Generator<void, BuildPlan | null>, control: CooperativeSearchControl,
): Promise<BuildPlan | null> {
  let step = search.next();
  while (!step.done) {
    const pause = control.onNode();
    if (pause) await pause;
    step = search.next();
  }
  return step.value;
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
  annotate,
  candidateLimit,
  scoreForSetup,
  setupCycle = query.cycle,
  source,
}: RecommendationCatalogSearch) {
  const rankedSetups = catalog
    .filter((setup) => setup.cycle === setupCycle && !isSolutionShadowSetup(setup))
    .map<RankedCatalogSetup>((setup) => {
      const policyEvaluation = annotate?.(setup) ?? null;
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
      ranked.push(buildableCandidate(entry, plan, annotate !== undefined));
      return !hasHighestBuildableStageGroups && candidateLimit !== undefined && ranked.length >= candidateLimit;
    },
    finish(): SetupCandidate[] {
      const sorted = retainHighestBuildableRecommendationStages(ranked).sort(compareScores);
      const limited = candidateLimit === undefined ? sorted : sorted.slice(0, candidateLimit);
      return source ? limited.map((candidate) => ({ ...candidate, recommendationSource: source })) : limited;
    },
  };
}

function equalRateMirrorRecommendationKey(
  setup: SetupVariant,
  policyEvaluation: PolicyEvaluation | null,
): string | null {
  const hasMirrorRelation = setup.mirrorOf !== undefined
    || setup.mirroredVariantId !== undefined
    || isMirroredRuntimeVariant(setup);
  if (!hasMirrorRelation || setup.solveRate === undefined) return null;
  // Before observation, do not choose a conditional orientation arbitrarily.
  if (policyEvaluation?.branchId === "unobserved") return null;
  const policyScope = policyEvaluation
    ? `${policyEvaluation.ruleId}|${policyEvaluation.branchId}`
    : "unconditional";
  return `${setup.cycle}|${setup.family}|${canonicalLabeledMirrorGeometryKey(setup)}|${setup.solveRate}|${policyScope}`;
}

function buildableCandidate(
  { setup, effectiveSetup, policyEvaluation, score }: RankedCatalogSetup,
  plan: BuildPlan,
  hasPolicy: boolean,
): SetupCandidate {
  const reasons = [`User priority: ${setup.priority ?? 0}.`];
  if (policyEvaluation) reasons.push(policyEvaluation.reason);
  else if (!hasPolicy) reasons.push("Candidate before cycle-specific recommendation policy.");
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
      : effectiveSetup.saveMetricKind === "authored-t-percentage"
        ? `Documented T-save rate: ${effectiveSetup.saves}%.`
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

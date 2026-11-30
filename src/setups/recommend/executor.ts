import { isBoardEmpty } from "../../engine/board";
import { formatPieceSetForDisplay } from "../../engine/pieceDisplay";
import {
  compareScores,
  compareScoreValues,
  createStageOperation,
  deduplicateCandidates,
  limitSetupCandidatesForCycle,
  rankAndLimitCandidates,
  retainHighestBuildableRecommendationStages,
} from "../core/candidates";
import { canonicalSourceSetupId } from "../core/setupIdentity";
import type { SetupCandidate, SetupQuery, StagedRecommendationResult } from "../query";
import type { CooperativeSearchControl } from "../reachability";
import type { SetupVariant } from "../schema";
import { selectRecipeBundles } from "./classSelection";
import { finalizeCycle5Candidates } from "./cycle5Ranking";
import type {
  CycleRecipe, FinalizeOperation, RecipeBundle, RecipeFor, RecipeRegistry, ScorePrefixId,
  TierContext, TierMatch, TierSearch, TierStep,
} from "./recipe";
import { searchCatalog, searchCatalogCooperative, type RecommendationCatalogSearch } from "./search";

export type RecommendationProgramOperation =
  | { type: "search"; search: RecommendationCatalogSearch }
  | ReturnType<typeof createStageOperation>;

export type RecommendationProgram = Generator<
  RecommendationProgramOperation, SetupCandidate[], SetupCandidate[]
>;

type SearchProgram<T> = Generator<
  Extract<RecommendationProgramOperation, { type: "search" }>, T, SetupCandidate[]
>;

interface PreparedSearch extends TierSearch {
  bundle: RecipeBundle;
  tier: string;
}

interface Batch {
  plan: PreparedSearch;
  catalog: readonly SetupVariant[];
  raw: SetupCandidate[];
}

interface TierResult {
  applicable: boolean;
  candidates: SetupCandidate[];
  batches: Batch[];
}

export function* runRecipe(
  query: SetupQuery,
  registry: RecipeRegistry,
  recipe: CycleRecipe,
): RecommendationProgram {
  const view = recipe.view(query);
  if (!view) {
    yield createStageOperation("primary", [], true);
    return [];
  }
  return yield* runSteps({ query, view }, registry, recipe);
}

export function querySetupsWith(
  recipeFor: RecipeFor,
  query: SetupQuery,
  registry: RecipeRegistry,
): SetupCandidate[] {
  const program = runRecipe(query, registry, recipeFor(query));
  let cursor = program.next();
  while (!cursor.done) {
    cursor = program.next(cursor.value.type === "search" ? searchCatalog(cursor.value.search) : []);
  }
  return cursor.value;
}

export async function querySetupsStagedCooperativeWith(
  recipeFor: RecipeFor,
  query: SetupQuery,
  control: CooperativeSearchControl,
  receive: (result: StagedRecommendationResult) => void,
  registry: RecipeRegistry,
): Promise<void> {
  const program = runRecipe(query, registry, recipeFor(query));
  let cursor = program.next();
  while (!cursor.done) {
    if (cursor.value.type === "stage") {
      receive(cursor.value.result);
      cursor = program.next([]);
    } else {
      cursor = program.next(await searchCatalogCooperative(cursor.value.search, control));
    }
  }
}

function* runSteps(
  context: TierContext,
  registry: RecipeRegistry,
  recipe: CycleRecipe,
): RecommendationProgram {
  const tiers = new Map<string, TierResult>();
  const priorityBatches = new Map<string, { batches: Batch[]; applicable: boolean }>();
  let emitted: SetupCandidate[] = [];
  for (const step of recipe.steps) {
    if ("emit" in step) {
      const candidates = step.tiers.flatMap((id) => tiers.get(id)?.candidates ?? []);
      const finalizeHere = step.finalizeIfApplicable === undefined || tiers.get(step.finalizeIfApplicable)?.applicable;
      emitted = finalize(candidates, finalizeHere ? step.finalize : undefined, context.query);
      yield createStageOperation(step.emit, emitted, step.complete, { autoSelectOnly: step.autoSelectOnly });
    } else if ("tier" in step) {
      const priority = priorityBatches.get(step.tier);
      if (priority) {
        const batches = yield* finishPrioritySearch(priority.batches);
        priorityBatches.delete(step.tier);
        storeTier(step, batches, tiers, context.query, priority.applicable);
      } else {
        const { plans, applicable } = prepareTier(step, context, registry);
        const batches = yield* searchTier(step, plans, tiers);
        storeTier(step, batches, tiers, context.query, applicable);
      }
    } else if (step.named === "cycle2-oisz-priority-qb") {
      const { plans, applicable } = prepareTier(step.priority, context, registry);
      const batches = yield* searchOiszPriority(plans, context);
      priorityBatches.set(step.priority.tier, { batches, applicable });
      storeTier(step.priority, batches, tiers, context.query, applicable);
    } else if ("recipe" in step) {
      const duplicate = step.named === "cycle2-duplicate"
        ? context.view.classKey : context.view.windows["current-pool-stream"];
      if (duplicate) return yield* runSteps(context, registry, step.recipe);
    } else if (context.view.replacement) {
      const route = step.route(context, registry);
      if (route) return yield* runSteps({ ...context, view: route.view }, route.registry ?? registry, route.recipe);
      yield createStageOperation("primary", [], true);
      return [];
    }
  }
  return emitted;
}

function prepareTier(
  step: TierStep,
  context: TierContext,
  registry: RecipeRegistry,
): { plans: PreparedSearch[]; applicable: boolean } {
  const { from, tier, advanced3p } = step;
  const { view, query } = context;
  if (typeof step.select === "object" && !isBoardEmpty(query.board)) return { plans: [], applicable: false };
  const bundles = selectRecipeBundles(registry, view.dataCycle, from, view.classKey);
  const prepared = bundles.flatMap((bundle) => {
    const plans = bundle.prepare(context, step.family);
    return plans ? [{ bundle, plans }] : [];
  });
  const plans = prepared.flatMap(({ bundle, plans }) => plans.map((plan) => {
    const advanced = bundle.role === "advanced-3p" ? advanced3p : undefined;
    return {
      ...plan,
      bundle,
      tier: advanced?.tier ?? tier,
      search: {
        ...plan.search,
        ...(advanced ? { candidateLimit: query.maxCandidates ?? advanced.defaultSearchLimit } : {}),
        ...(bundle.reportSource ? { source: { bundleId: bundle.bundleId, kind: bundle.kind } } : {}),
      },
    };
  }));
  return { plans, applicable: prepared.length > 0 };
}

function* searchTier(
  step: TierStep,
  plans: PreparedSearch[],
  tiers: ReadonlyMap<string, TierResult>,
): SearchProgram<Batch[]> {
  const { select } = step;
  if (select === "first-buildable-rank") return yield* searchRanks(plans);

  const batches: Batch[] = [];
  for (const plan of plans) {
    let catalog = plan.search.catalog;
    if (select === "first-buildable-matching-rule") {
      const targets = new Set(plan.matches?.filter(({ entry }) => !entry.directTwoLinePc).map(({ setupId }) => setupId));
      catalog = catalog.filter(({ id }) => targets.has(id));
      if (catalog.length === 0 && plan.matches?.length && plan.matches.every(({ entry }) => entry.directTwoLinePc)) continue;
    }
    if (typeof select === "object" && !boxFamilyUnbuildable(plan, tiers.get(select.fromTier))) continue;
    batches.push(yield* searchBatch(plan, catalog));
  }
  return batches;
}

function boxFamilyUnbuildable(plan: PreparedSearch, prior: TierResult | undefined): boolean {
  if (!plan.gate || !prior) return false;
  const { family } = plan.gate;
  return prior.batches.some(({ catalog }) => catalog.some((setup) => setup.family === family))
    && !prior.batches.some(({ raw }) => raw.some(({ setup }) => setup.family === family));
}

function* searchRanks(plans: PreparedSearch[]): SearchProgram<Batch[]> {
  const ranks = [...new Set(plans.flatMap(({ matches }) => matches?.map(({ rank }) => rank) ?? []))]
    .filter(Number.isFinite).sort((a, b) => a - b);
  for (const rank of ranks) {
    const atRank: Batch[] = [];
    for (const plan of plans) {
      const ids = new Set(plan.matches?.filter((match) => match.rank === rank).map(({ setupId }) => setupId));
      const catalog = plan.search.catalog.filter(({ id }) => ids.has(id));
      if (catalog.length > 0) atRank.push(yield* searchBatch(plan, catalog));
    }
    if (atRank.some(({ raw }) => raw.length > 0)) return atRank;
  }
  return [];
}

function* searchOiszPriority(plans: PreparedSearch[], { view }: TierContext): SearchProgram<Batch[]> {
  const isOisz = formatPieceSetForDisplay(view.build.pieces) === "OISZ";
  const priority: Batch[] = [];
  for (const plan of plans) {
    const catalog = isOisz ? plan.search.catalog.filter((setup) => setup.priority === 100) : [];
    priority.push(catalog.length > 0 ? yield* searchBatch(plan, catalog) : { plan, catalog, raw: [] });
  }
  return priority;
}

function* finishPrioritySearch(priority: Batch[]): SearchProgram<Batch[]> {
  const completed: Batch[] = [];
  for (const { plan, catalog, raw } of priority) {
    const priorityIds = new Set(catalog.map(({ id }) => id));
    const remaining = plan.search.catalog.filter(({ id }) => !priorityIds.has(id));
    const later = remaining.length > 0 ? yield* searchBatch(plan, remaining) : undefined;
    completed.push({ plan, catalog: [...catalog, ...remaining], raw: [...raw, ...(later?.raw ?? [])] });
  }
  return completed;
}

function* searchBatch(plan: PreparedSearch, catalog: readonly SetupVariant[]): SearchProgram<Batch> {
  const raw = yield {
    type: "search",
    search: { ...plan.search, catalog },
  };
  return { plan, catalog, raw };
}

function storeTier(
  step: TierStep,
  batches: Batch[],
  tiers: Map<string, TierResult>,
  query: SetupQuery,
  applicable: boolean,
): void {
  const winners = new Map<RecipeBundle, TierMatch["entry"]>();
  if (step.select === "first-buildable-matching-rule") {
    for (const { plan, raw } of batches) {
      const ids = new Set(raw.map(({ setup }) => setup.id));
      for (const { entry, setupId } of plan.matches ?? []) {
        if (entry.directTwoLinePc || !ids.has(setupId)) continue;
        const previous = winners.get(plan.bundle);
        if (!previous || entry.sourceOrder < previous.sourceOrder) winners.set(plan.bundle, entry);
      }
    }
  }
  const returnedIds = new Set(batches.flatMap(({ raw }) => raw.map(({ setup }) => canonicalSourceSetupId(setup))));
  const suppressedIds = new Set(batches.flatMap(({ plan }) => (plan.initialEligibility ?? [])
    .filter(({ requiresUnbuildableSetupIds }) => requiresUnbuildableSetupIds?.some((id) => returnedIds.has(id)))
    .flatMap(({ setupIds }) => setupIds)));

  for (const id of [step.tier, ...(step.advanced3p ? [step.advanced3p.tier] : [])]) {
    const output = batches.filter(({ plan }) => plan.tier === id);
    const candidates = output.flatMap((batch) => finalize(
      selectCandidates(batch, step, winners.get(batch.plan.bundle), suppressedIds),
      step.finalizePerSearch,
      query,
    ));
    tiers.set(id, { applicable, batches: output, candidates: finalize(candidates, step.finalize, query) });
  }
}

function selectCandidates(
  { plan, raw }: Batch,
  { select, scorePrefix }: TierStep,
  winner: TierMatch["entry"] | undefined,
  suppressedIds: ReadonlySet<string>,
): SetupCandidate[] {
  const matchById = new Map<string, TierMatch>();
  const suppressedMatchIds = new Set<string>();
  for (const match of plan.matches ?? []) {
    if (select === "first-buildable-matching-rule" && match.entry !== winner) continue;
    if (matchById.has(match.setupId)) continue;
    if (match.requiresUnbuildableSetupIds?.some((id) => raw.some(({ setup }) => setup.id === id))) {
      suppressedMatchIds.add(match.setupId);
      continue;
    }
    matchById.set(match.setupId, match);
  }
  const useFallback = select === "specific-else-fallback" && !raw.some(({ setup }) => {
    const match = matchById.get(setup.id);
    return match && !match.fallback;
  });

  return raw.flatMap((candidate) => {
    const match = matchById.get(candidate.setup.id);
    if (!match && (select === "first-buildable-matching-rule" || suppressedMatchIds.has(candidate.setup.id))) return [];
    if (select === "specific-else-fallback" && (!match || (match.fallback === true) !== useFallback)) return [];
    if (suppressedIds.has(canonicalSourceSetupId(candidate.setup))) return [];
    const decorated = plan.decorate ? plan.decorate(candidate, match) : candidate;
    if (!decorated) return [];
    return [scorePrefix ? { ...decorated, score: [...prefixFor(scorePrefix, decorated, match), ...decorated.score] } : decorated];
  });
}

function prefixFor(prefix: ScorePrefixId, candidate: SetupCandidate, match: TierMatch | undefined): readonly number[] {
  switch (prefix) {
    case "cycle2-qb": return [-2, match!.rank, match!.entry.sourceOrder];
    case "cycle5-advanced": return match!.entry.then ? [-3, match!.entry.sourceOrder] : [-3];
    case "cycle7-qb": return [-2, match!.rank];
    case "cycle7-2plus2": return [Number.MAX_SAFE_INTEGER];
    case "cycle7-advanced-4p": return [-1];
    case "tx-4p": return [0];
    case "tx-3p": return [1];
    case "tx-qb": return [2];
    case "tx-oqb": {
      const { placedCount } = match!.entry.then!.checkpoint;
      return [3, placedCount === "selected-geometry" ? candidate.setup.placements.length : placedCount];
    }
  }
}

function finalize(
  candidates: SetupCandidate[],
  operations: readonly FinalizeOperation[] = [],
  { cycle, maxCandidates, includeAllForms }: SetupQuery,
): SetupCandidate[] {
  for (const operation of operations) {
    switch (operation.op) {
      case "sort": candidates.sort(compareScores); break;
      case "deduplicate": candidates = deduplicateCandidates(candidates, {
        includeAllForms, preserveHighestBuildableStages: operation.preserveHighestBuildableStages,
      }); break;
      case "limit-for-cycle": candidates = limitSetupCandidatesForCycle(candidates, cycle, maxCandidates); break;
      case "rank-and-limit": candidates = rankAndLimitCandidates(candidates, maxCandidates); break;
      case "rank-cycle5-bestsave": candidates = finalizeCycle5Candidates(candidates, maxCandidates); break;
      case "rank-duplicate": candidates = [...candidates]
        .sort((a, b) => compareScoreValues(a.score, b.score) || a.setup.id.localeCompare(b.setup.id))
        .slice(0, maxCandidates); break;
      case "slice": candidates = candidates.slice(0, maxCandidates ?? operation.defaultLimit); break;
      case "retain-highest-buildable-stages": candidates = retainHighestBuildableRecommendationStages(candidates); break;
    }
  }
  return candidates;
}

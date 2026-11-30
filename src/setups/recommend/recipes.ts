import type { SetupQuery } from "../query";
import { THREE_P_CANDIDATE_LIMIT } from "../core/candidates";
import { queueViewFor } from "../view/queueView";
import { cycle2QbSelector, cycle5AdvancedSelector } from "./classSelection";
import type { CycleRecipe, FinalizeOperation, TierContext, RecipeFor, RecipeRegistry, TierStep } from "./recipe";

const sort = { op: "sort" } as const;
const limit = { op: "limit-for-cycle" } as const;
const slice8 = { op: "slice", defaultLimit: 8 } as const;
const primary = { emit: "primary", tiers: ["standard"], complete: true } as const;

const cycle8Iox = replacementRecipe([replacementTier("cycle8-iox", "iox")]);
const cycle8Ljx = replacementRecipe([
  replacementTier("cycle8-ljx", "ljx-4p", "general-4p"),
  replacementTier("cycle8-ljx", "ljx-3p", "general-3p"),
]);
const cycle8Tx = replacementRecipe([
  replacementTier("cycle8-tx", "tx-4p", "general-4p", "tx-4p"),
  replacementTier("cycle8-tx", "tx-3p", "general-3p", "tx-3p"),
  replacementTier("cycle8-tx", "tx-qb", "qb", "tx-qb"),
  replacementTier("cycle8-tx", "tx-oqb", "oqb", "tx-oqb"),
]);

const cycle1: CycleRecipe = {
  view: (query) => {
    const view = queueViewFor(query);
    return view?.replacement || view?.windows["new-bag"] ? view : null;
  },
  steps: [
    { named: "cycle1-replacement", route: routeReplacement },
    { tier: "advanced", from: { kind: "cycle1-advanced-qb", route: "none" }, select: "all-buildable" },
    { tier: "standard", from: { kind: "structured", route: "none" }, select: "all-buildable", finalize: [sort, limit] },
    { ...primary, tiers: ["advanced", "standard"], finalize: [sort, limit], finalizeIfApplicable: "advanced" },
  ],
};

const cycle2Qb = {
  tier: "qb",
  from: cycle2QbSelector,
  select: "specific-else-fallback",
  scorePrefix: "cycle2-qb",
  finalizePerSearch: [sort, slice8],
} as const satisfies TierStep;

const cycle2Primary = {
  emit: "primary", tiers: ["standard", "advanced-3p", "qb"], complete: false,
  finalize: [{ op: "rank-and-limit" }],
} as const;

const cycle2Duplicate: CycleRecipe = {
  view: queueViewFor,
  steps: [
    {
      tier: "duplicate",
      from: { kind: "cycle2-duplicate", route: "class" },
      select: "specific-else-fallback",
      finalize: [{ op: "rank-duplicate" }],
    },
    { emit: "primary", tiers: ["duplicate"], complete: true },
  ],
};

const cycle2: CycleRecipe = {
  view: queueViewFor,
  steps: [
    { named: "cycle2-duplicate", recipe: cycle2Duplicate },
    {
      tier: "standard",
      from: { kind: "structured", route: "none" },
      select: "all-buildable",
      advanced3p: { tier: "advanced-3p", defaultSearchLimit: THREE_P_CANDIDATE_LIMIT },
      finalize: [sort, limit],
    },
    { named: "cycle2-oisz-priority-qb", priority: cycle2Qb },
    cycle2Primary,
    cycle2Qb,
    { ...cycle2Primary, emit: "secondary", complete: true },
  ],
};

const cycle3: CycleRecipe = {
  view: queueViewFor,
  steps: [
    { tier: "standard", from: { kind: "structured", route: "class-or-none" }, select: "all-buildable", finalize: [sort, limit] },
    primary,
  ],
};

const cycle4Duplicate: CycleRecipe = {
  view: queueViewFor,
  steps: [
    {
      tier: "duplicate",
      from: { kind: "cycle4-duplicate", route: "class" },
      select: "all-buildable",
      finalize: [{ op: "rank-duplicate" }],
    },
    {
      tier: "two-line-pc",
      from: { kind: "cycle4-duplicate", route: "class" },
      family: "two-line-pc",
      select: "all-buildable",
      finalize: [sort],
    },
    { emit: "primary", tiers: ["duplicate", "two-line-pc"], complete: true, autoSelectOnly: true },
  ],
};

const cycle4: CycleRecipe = {
  view: classifiedView,
  steps: [
    { named: "cycle4-duplicate", recipe: cycle4Duplicate },
    { tier: "standard", from: { kind: "structured", route: "class-or-none" }, select: "all-buildable", finalize: [sort, slice8] },
    {
      tier: "oqb",
      from: { kind: "cycle4-no-sz-oqb", route: "none", take: "first" },
      select: { mode: "only-if-unbuildable", fromTier: "standard" },
    },
    { ...primary, tiers: ["standard", "oqb"], finalize: [slice8], finalizeIfApplicable: "oqb" },
  ],
};

const cycle6: CycleRecipe = {
  view: classifiedView,
  steps: [
    {
      tier: "standard",
      from: { kind: "structured", route: "class-then-none" },
      select: "all-buildable",
      finalize: [sort, { op: "deduplicate" }, limit] satisfies FinalizeOperation[],
    },
    primary,
  ],
};

const cycle5: CycleRecipe = {
  view: classifiedView,
  steps: [
    {
      tier: "advanced",
      from: cycle5AdvancedSelector,
      select: "first-buildable-matching-rule",
      scorePrefix: "cycle5-advanced",
    },
    {
      tier: "standard",
      from: { kind: "structured", route: "class-or-none" },
      select: "all-buildable",
      finalize: [sort, { op: "deduplicate", preserveHighestBuildableStages: true }],
    },
    { ...primary, tiers: ["advanced", "standard"], finalize: [{ op: "rank-cycle5-bestsave" }] },
  ],
};

const cycle7: CycleRecipe = {
  view: queueViewFor,
  steps: [
    {
      tier: "qb", from: { kind: "cycle7-qb", route: "none" },
      select: "first-buildable-rank", scorePrefix: "cycle7-qb", finalize: [sort],
    },
    {
      tier: "2plus2", from: { kind: "cycle7-2plus2-qb", route: "none" },
      select: "all-buildable", scorePrefix: "cycle7-2plus2", finalizePerSearch: [sort], finalize: [sort],
    },
    { tier: "standard", from: { kind: "structured", route: "none" }, select: "all-buildable", finalize: [sort] },
    { emit: "primary", tiers: ["qb", "standard", "2plus2"], complete: false, autoSelectOnly: true, finalize: [limit] },
    {
      tier: "advanced", from: { kind: "cycle7-advanced-4p", route: "none" },
      select: "all-buildable", scorePrefix: "cycle7-advanced-4p", finalize: [sort],
    },
    {
      emit: "secondary", tiers: ["qb", "standard", "advanced", "2plus2"],
      complete: true, autoSelectOnly: true, finalize: [limit],
    },
  ],
};

export const cycleRecipes = { 1: cycle1, 2: cycle2, 3: cycle3, 4: cycle4, 5: cycle5, 6: cycle6, 7: cycle7 };

export const recipeForQuery: RecipeFor = ({ cycle }) => cycleRecipes[cycle];

function replacementTier(
  kind: "cycle8-iox" | "cycle8-ljx" | "cycle8-tx",
  tier: string,
  family?: TierStep["family"],
  scorePrefix?: TierStep["scorePrefix"],
): TierStep {
  return { tier, from: { kind, route: "none", take: "first" }, family, select: "all-buildable", scorePrefix };
}

function replacementRecipe(tiers: readonly TierStep[]): CycleRecipe {
  return {
    view: queueViewFor,
    steps: [...tiers, { ...primary, tiers: tiers.map(({ tier }) => tier), finalize: [limit] }],
  };
}

function routeReplacement({ view }: TierContext, registry: RecipeRegistry) {
  const { extraPiece } = view.replacement!;
  switch (extraPiece) {
    case "I":
    case "O": return { view, recipe: cycle8Iox, registry: registry.filter((bundle) => bundle.extraPiece === extraPiece) };
    case "L":
    case "J": return { view, recipe: cycle8Ljx };
    case "T": return { view, recipe: cycle8Tx };
    default: return null;
  }
}

function classifiedView(query: SetupQuery) {
  const view = queueViewFor(query);
  return view?.classKey ? view : null;
}

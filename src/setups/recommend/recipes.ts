import type { SetupQuery } from "../query";
import { THREE_P_CANDIDATE_LIMIT } from "../core/candidates";
import { queueViewFor } from "../view/queueView";
import type { CycleRecipe, FinalizeOperation, TierStep } from "./recipe";

const sort = { op: "sort" } as const;
const limit = { op: "limit-for-cycle" } as const;
const slice8 = { op: "slice", defaultLimit: 8 } as const;
const primary = { emit: "primary", tiers: ["standard"], complete: true } as const;

const cycle1: CycleRecipe = {
  view: (query) => {
    const view = queueViewFor(query);
    return view?.windows["new-bag"] ? view : null;
  },
  steps: [
    { tier: "standard", from: { kind: "structured", route: "none" }, select: "all-buildable", finalize: [sort, limit] },
    primary,
  ],
};

const cycle2Qb = {
  tier: "qb",
  from: { kind: "cycle2-qb", route: "none" },
  select: "specific-else-fallback",
  scorePrefix: "cycle2-qb",
  finalizePerSearch: [sort, slice8],
} as const satisfies TierStep;

const cycle2Primary = {
  emit: "primary", tiers: ["standard", "advanced-3p", "qb"], complete: false,
  finalize: [{ op: "rank-and-limit" }],
} as const;

const cycle2: CycleRecipe = {
  view: queueViewFor,
  steps: [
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

const cycle4: CycleRecipe = {
  view: classifiedView,
  steps: [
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
      from: { kind: "cycle5-advanced", route: "class-or-none" },
      select: "first-buildable-matching-rule",
      scorePrefix: "cycle5-advanced",
    },
    {
      tier: "standard",
      from: { kind: "structured", route: "class-or-none" },
      select: "all-buildable",
      finalize: [sort, { op: "deduplicate", preserveHighestBuildableStages: true }, limit],
    },
    { ...primary, tiers: ["advanced", "standard"], finalize: [sort, limit], finalizeIfApplicable: "advanced" },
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

export const stageBRecipes = { 1: cycle1, 2: cycle2, 3: cycle3, 4: cycle4, 5: cycle5, 6: cycle6, 7: cycle7 };

function classifiedView(query: SetupQuery) {
  const view = queueViewFor(query);
  return view?.classKey ? view : null;
}

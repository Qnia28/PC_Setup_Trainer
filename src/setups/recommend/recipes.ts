import type { SetupQuery } from "../query";
import { queueViewFor } from "../view/queueView";
import type { CycleRecipe, FinalizeOperation } from "./recipe";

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

export const stageBRecipes = { 1: cycle1, 3: cycle3, 4: cycle4, 6: cycle6 };

function classifiedView(query: SetupQuery) {
  const view = queueViewFor(query);
  return view?.classKey ? view : null;
}

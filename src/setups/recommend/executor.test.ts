import { beforeEach, describe, expect, it, vi } from "vitest";
import { createBoard } from "../../engine/board";
import type { Piece } from "../../engine/types";
import type { SelectionEntry } from "../policy/selectionIr";
import type { SetupQuery, StagedRecommendationResult } from "../query";
import type { CooperativeSearchControl } from "../reachability";
import type { SetupVariant } from "../schema";
import { querySetupsStagedCooperativeWith, querySetupsWith } from "./executor";
import type { CycleRecipe, RecipeBundle, RecipeStep, TierMatch, TierSearch, TierStep } from "./recipe";

const bfs = vi.hoisted(() => ({
  buildable: new Set<string>(),
  calls: [] as string[],
}));

vi.mock("../reachability", () => {
  function plan({ id }: SetupVariant) {
    bfs.calls.push(id);
    return bfs.buildable.has(id) ? { holds: 0, steps: [] } : null;
  }
  return {
    findBuildPlan: plan,
    findBuildPlanCooperative: async (
      setup: SetupVariant, _board: unknown, _active: unknown, _hold: unknown, _next: unknown,
      _holdAvailable: unknown, _cap: unknown, _cache: unknown, control: CooperativeSearchControl,
    ) => {
      await control.onNode();
      return plan(setup);
    },
  };
});

const query: SetupQuery = { cycle: 7, board: createBoard(), active: "I", hold: "O", next: ["S", "Z"] };

function setup(id: string, props: Partial<SetupVariant> = {}, pieceCount = 3): SetupVariant {
  return {
    id, cycle: 7, family: "ordinary", displayName: id, reviewStatus: "reviewed", difficulty: 1,
    placements: Array.from({ length: pieceCount }, (_, index) => ({ id: `${index}`, piece: "O", cells: [] })),
    pieceSignature: Array<Piece>(pieceCount).fill("O"), ...props,
  };
}

function bundle(
  kind: RecipeBundle["kind"], catalog: SetupVariant[], options: Omit<TierSearch, "search"> = {},
  props: Partial<RecipeBundle> = {},
): RecipeBundle {
  return {
    kind, bundleId: catalog.map(({ id }) => id).join(","), cycle: catalog[0].cycle, active: true,
    prepare: ({ query }) => [{ search: { query, catalog }, ...options }],
    ...props,
  };
}

function match(setup: SetupVariant, rank: number, options: {
  entry?: SelectionEntry; fallback?: true; sourceOrder?: number;
} = {}): TierMatch {
  return {
    setupId: setup.id, rank, fallback: options.fallback,
    entry: options.entry ?? { id: setup.id, sourceOrder: options.sourceOrder ?? 0, alternatives: [] },
  };
}

function recipe(steps: RecipeStep[], build: Piece[] = []): CycleRecipe {
  return {
    view: ({ cycle, next }) => ({
      dataCycle: cycle, classKey: "SZ", windows: {},
      build: { pieces: build, searchNext: next, placeableNextCount: next.length },
    }),
    steps,
  };
}

function tier(id: string, kind: TierStep["from"]["kind"], select: TierStep["select"] = "all-buildable"): TierStep {
  return { tier: id, from: { kind, route: "none" }, select };
}

const primary = (...tiers: string[]): RecipeStep => ({ emit: "primary", tiers, complete: true });
const ids = (candidates: StagedRecommendationResult["candidates"]) => candidates.map(({ setup }) => setup.id);

beforeEach(() => {
  bfs.buildable.clear();
  bfs.calls.length = 0;
});

describe("recommendation recipe executor", () => {
  it("searches active class routes before route-less bundles and filters by role", () => {
    const ordinary = tier("standard", "structured");
    ordinary.from = { kind: "structured", route: "class-then-none", role: "standard" };
    const bundles = [
      bundle("structured", [setup("route-less")]),
      bundle("structured", [setup("wrong")], {}, { route: { classKey: "JL", sourceDirection: "source-basis" } }),
      bundle("structured", [setup("inactive")], {}, { active: false }),
      bundle("structured", [setup("advanced")], {}, { role: "advanced-3p" }),
      bundle("structured", [setup("class")], {}, { route: { classKey: "SZ", sourceDirection: "horizontal-runtime-mirror" }, reportSource: true }),
    ];
    ["route-less", "class"].forEach((id) => bfs.buildable.add(id));
    const result = querySetupsWith(() => recipe([ordinary, primary("standard")]), query, bundles);
    expect(bfs.calls).toEqual(["class", "route-less"]);
    expect(ids(result)).toEqual(bfs.calls);
    expect(result[0].recommendationSource).toEqual({ bundleId: "class", kind: "structured" });
  });

  it("limits advanced-3p BFS separately without reordering the structured searches", () => {
    const advanced = [setup("a", { cycle: 2 }), setup("b", { cycle: 2 }), setup("c", { cycle: 2 })];
    const standard = setup("s", { cycle: 2 });
    [...advanced.map(({ id }) => id), "s"].forEach((id) => bfs.buildable.add(id));
    const search = { ...tier("standard", "structured"), advanced3p: { tier: "3p", defaultSearchLimit: 2 } };
    const recipeFor = () => recipe([search, primary("standard", "3p")]);
    const bundles = [
      bundle("structured", advanced, {}, { role: "advanced-3p" }),
      bundle("structured", [standard]),
    ];
    expect(ids(querySetupsWith(recipeFor, { ...query, cycle: 2 }, bundles))).toEqual(["s", "a", "b"]);
    expect(bfs.calls).toEqual(["a", "b", "s"]);
    bfs.calls.length = 0;
    expect(ids(querySetupsWith(recipeFor, { ...query, cycle: 2, maxCandidates: 1 }, bundles))).toEqual(["s", "a"]);
    expect(bfs.calls).toEqual(["a", "s"]);
  });

  it("tries ranks globally and takes every buildable target at the first successful rank", () => {
    const a = setup("a");
    const b = setup("b");
    const c = setup("c");
    const d = setup("d");
    const e = setup("e");
    const bundles = [
      bundle("cycle7-qb", [a, b, c], { matches: [match(a, 0), match(b, 1), match(c, 2)] }),
      bundle("cycle7-qb", [d, e], { matches: [match(d, 1), match(e, 0)] }),
    ];
    ["b", "c", "d"].forEach((id) => bfs.buildable.add(id));
    const qb = { ...tier("qb", "cycle7-qb", "first-buildable-rank"), scorePrefix: "cycle7-qb" as const };
    const result = querySetupsWith(() => recipe([qb, primary("qb")]), query, bundles);
    expect(bfs.calls).toEqual(["a", "e", "b", "d"]);
    expect(ids(result)).toEqual(["b", "d"]);
    expect(result.map(({ score }) => score.slice(0, 3))).toEqual([[-2, 1, 0], [-2, 1, 0]]);
  });

  it("reuses OISZ priority BFS and reselects specific versus fallback per plan and stage", async () => {
    const fallbackA = setup("fallback-a", { cycle: 2, priority: 100 });
    const fallbackB = setup("fallback-b", { cycle: 2, priority: 100 });
    const specificA = setup("specific-a", { cycle: 2 });
    const specificA2 = setup("specific-a2", { cycle: 2 });
    const specificB = setup("specific-b", { cycle: 2 });
    const bundles = [
      bundle("cycle2-qb", [fallbackA, specificA, specificA2], { matches: [
        match(fallbackA, 100, { fallback: true }), match(specificA, 3, { sourceOrder: 6 }), match(specificA2, 1),
      ] }),
      bundle("cycle2-qb", [fallbackB, specificB], { matches: [match(fallbackB, 100, { fallback: true }), match(specificB, 0)] }),
    ];
    ["fallback-a", "fallback-b", "specific-a", "specific-a2"].forEach((id) => bfs.buildable.add(id));
    const qb = {
      ...tier("qb", "cycle2-qb"), select: "specific-else-fallback", scorePrefix: "cycle2-qb",
      finalizePerSearch: [{ op: "sort" }, { op: "slice", defaultLimit: 8 }],
    } satisfies TierStep;
    const recipeFor = () => recipe([
      { named: "cycle2-oisz-priority-qb", priority: qb },
      { emit: "primary", tiers: ["qb"], complete: false },
      qb,
      { emit: "secondary", tiers: ["qb"], complete: true, finalize: [{ op: "rank-and-limit" }] },
    ], ["S", "I", "Z", "O"]);
    const received: StagedRecommendationResult[] = [];
    await querySetupsStagedCooperativeWith(recipeFor, { ...query, cycle: 2 }, { onNode() {} }, (stage) => {
      if (!stage.complete) expect(bfs.calls).toEqual(["fallback-a", "fallback-b"]);
      received.push(stage);
    }, bundles);
    expect(bfs.calls).toEqual(["fallback-a", "fallback-b", "specific-a", "specific-a2", "specific-b"]);
    expect(received.map(({ candidates }) => ids(candidates))).toEqual([
      ["fallback-a", "fallback-b"], ["fallback-b", "specific-a", "specific-a2"],
    ]);
    expect(received[1].candidates[1].score.slice(0, 4)).toEqual([-2, 3, 6, 0]);
  });

  it("skips terminal entries before BFS and keeps all physical forms of each bundle's first buildable rule", () => {
    const entry = (id: string, sourceOrder: number): SelectionEntry => ({ id, sourceOrder, alternatives: [] });
    const first = entry("first-rule", 0);
    const winner = entry("winner", 2);
    const [terminal, unreachable, chosenA, chosenB, later, other] =
      ["terminal", "unreachable", "chosen-a", "chosen-b", "later", "other"].map((id) => setup(id, { cycle: 5 }));
    const bundles = [
      bundle("cycle5-advanced", [terminal, unreachable, chosenA, chosenB, later], {
        matches: [
          match(terminal, 0, { entry: { ...entry("terminal", 0), directTwoLinePc: true } }),
          match(later, 0, { entry: entry("later", 3) }),
          match(unreachable, 0, { entry: first }),
          match(chosenA, 0, { entry: winner }), match(chosenB, 0, { entry: winner }),
        ],
        decorate: (candidate, selected) => ({ ...candidate, qbCondition: selected?.entry.id }),
      }),
      bundle("cycle5-advanced", [other], { matches: [match(other, 0, { entry: first })] }),
    ];
    ["terminal", "chosen-a", "chosen-b", "later", "other"].forEach((id) => bfs.buildable.add(id));
    const advanced = { ...tier("advanced", "cycle5-advanced", "first-buildable-matching-rule"), scorePrefix: "cycle5-advanced" as const };
    const result = querySetupsWith(() => recipe([advanced, primary("advanced")]), { ...query, cycle: 5 }, bundles);
    expect(bfs.calls).not.toContain("terminal");
    expect(bfs.calls).toContain("unreachable");
    expect(ids(result)).toEqual(["chosen-a", "chosen-b", "other"]);
    expect(result[0].qbCondition).toBe("winner");
    expect(result[0].score.slice(0, 2)).toEqual([-3, 0]);
  });

  it.each([
    { present: true, buildable: false, empty: true, show: true },
    { present: false, buildable: false, empty: true, show: false },
    { present: true, buildable: true, empty: true, show: false },
    { present: true, buildable: false, empty: false, show: false },
  ])("gates OQB on raw Box evidence: %o", ({ present, buildable, empty, show }) => {
    const ordinary = { ...tier("standard", "structured"), finalize: [{ op: "slice", defaultLimit: 1 }] } satisfies TierStep;
    const oqb = tier("oqb", "cycle4-no-sz-oqb", { mode: "only-if-unbuildable", fromTier: "standard" });
    oqb.from.take = "first";
    const a = setup("a", { cycle: 4 });
    const box = setup("box", { cycle: 4, family: "Box" });
    const fallback = setup("oqb", { cycle: 4, solveRate: 100 });
    const bundles = [
      bundle("structured", present ? [a, box] : [a]),
      bundle("cycle4-no-sz-oqb", [fallback], { gate: { kind: "box-family-unbuildable", family: "Box" } }),
      bundle("cycle4-no-sz-oqb", [setup("ignored-oqb", { cycle: 4 })], { gate: { kind: "box-family-unbuildable", family: "Box" } }),
    ];
    bfs.buildable.add("a").add("oqb");
    if (buildable) bfs.buildable.add("box");
    const board = createBoard();
    if (!empty) board[0][0] = "I";
    const result = querySetupsWith(
      () => recipe([ordinary, oqb, primary("standard", "oqb")]),
      { ...query, cycle: 4, board }, bundles,
    );
    expect(bfs.calls.includes("oqb")).toBe(show);
    expect(bfs.calls).not.toContain("ignored-oqb");
    expect(ids(result)).toEqual(show ? ["a", "oqb"] : ["a"]);
  });

  it("suppresses a Cycle 3 fallback by canonical ID in combined raw batches before limiting", () => {
    const fallback = setup("fallback--mirror", { cycle: 3, solveRate: 100 });
    const normal = setup("normal--box-left", { cycle: 3, policySourceId: "normal" });
    bfs.buildable.add(fallback.id).add(normal.id);
    const bundles = [
      bundle("structured", [fallback], {
        initialEligibility: [{ setupIds: ["fallback"], when: { op: "always" }, requiresUnbuildableSetupIds: ["normal"] }],
      }),
      bundle("structured", [normal]),
    ];
    const recipeFor = () => recipe([
      { ...tier("standard", "structured"), finalize: [{ op: "limit-for-cycle" }] }, primary("standard"),
    ]);
    expect(ids(querySetupsWith(recipeFor, { ...query, cycle: 3, maxCandidates: 1 }, bundles))).toEqual([normal.id]);
    expect(bfs.calls).toEqual([fallback.id, normal.id]);
  });

  it("separates display order from search order and shares staged execution with the sync driver", async () => {
    const names = ["qb", "manual", "standard", "advanced"];
    names.forEach((id) => bfs.buildable.add(id));
    const bundles = [
      bundle("cycle7-qb", [setup("qb")]),
      bundle("cycle7-2plus2-qb", [setup("manual")], { decorate: (candidate) => ({ ...candidate, autoSelect: false }) }),
      bundle("structured", [setup("standard")]),
      bundle("cycle7-advanced-4p", [setup("advanced")]),
    ];
    const recipeFor = () => recipe([
      tier("qb", "cycle7-qb"), tier("manual", "cycle7-2plus2-qb"), tier("standard", "structured"),
      { emit: "primary", tiers: ["manual", "standard", "qb"], complete: false, autoSelectOnly: true },
      tier("advanced", "cycle7-advanced-4p"),
      { emit: "secondary", tiers: ["manual", "advanced", "standard", "qb"], complete: true },
    ]);
    const sync = querySetupsWith(recipeFor, query, bundles);
    expect(bfs.calls).toEqual(names);
    bfs.calls.length = 0;
    const received: StagedRecommendationResult[] = [];
    await querySetupsStagedCooperativeWith(recipeFor, query, { onNode() {} }, (stage) => {
      expect(bfs.calls).toEqual(stage.complete ? names : names.slice(0, 3));
      received.push(stage);
    }, bundles);
    expect(received.map(({ stage, complete, preferredCandidateId, candidates }) => (
      [stage, complete, preferredCandidateId, ids(candidates)]
    ))).toEqual([
      ["primary", false, "standard", ["manual", "standard", "qb"]],
      ["secondary", true, "manual", ["manual", "advanced", "standard", "qb"]],
    ]);
    expect(received[1].candidates).toEqual(sync);
  });

  it("executes the finalize list in order and respects stage and all-forms dedupe options", () => {
    const [small, large, g1, g2] = [
      setup("small", { recommendationGroup: "stage:shape", solveRate: 100 }, 2),
      setup("large", { recommendationGroup: "stage:shape", solveRate: 80 }, 4),
      setup("g1", { recommendationGroup: "group", solveRate: 70 }),
      setup("g2", { recommendationGroup: "group", solveRate: 60 }),
    ];
    [small, large, g1, g2].forEach(({ id }) => bfs.buildable.add(id));
    const bundles = [bundle("structured", [g2, small]), bundle("structured", [g1, large]), bundle("structured", [g1])];
    const run = (preserveHighestBuildableStages: boolean, includeAllForms = false, maxCandidates?: number) =>
      querySetupsWith(() => recipe([{
        ...tier("standard", "structured"),
        finalize: [
          { op: "sort" }, { op: "deduplicate", preserveHighestBuildableStages },
          { op: "retain-highest-buildable-stages" }, { op: "slice", defaultLimit: 2 },
        ],
      }, primary("standard")]), { ...query, includeAllForms, maxCandidates }, bundles);
    expect(ids(run(true))).toEqual(["large", "g1"]);
    expect(ids(run(false))).toEqual(["small", "g1"]);
    expect(ids(run(false, true, 3))).toEqual(["large", "g1", "g2"]);
    expect(ids(run(true, false, 1))).toEqual(["large"]);
  });

  it("runs an emit pipeline only when its branch applies, even if it has no searches", () => {
    bfs.buildable.add("a").add("b");
    const ordinary = bundle("structured", [setup("a"), setup("b")]);
    const branch = bundle("cycle7-qb", [setup("unneeded")], {}, { prepare: () => [] });
    const recipeFor = () => recipe([
      tier("qb", "cycle7-qb"), tier("standard", "structured"),
      { emit: "primary", complete: true, tiers: ["qb", "standard"], finalize: [{ op: "slice", defaultLimit: 1 }], finalizeIfApplicable: "qb" },
    ]);
    expect(ids(querySetupsWith(recipeFor, query, [ordinary]))).toEqual(["a", "b"]);
    expect(ids(querySetupsWith(recipeFor, query, [ordinary, branch]))).toEqual(["a"]);
  });

  it("routes a replacement to an 8 data-cycle recipe without falling back to normal Cycle 1", () => {
    const live = { ...query, cycle: 1 } satisfies SetupQuery;
    const normal = bundle("structured", [setup("normal", { cycle: 1 })]);
    const iox = bundle("cycle8-iox", [setup("iox", { cycle: 8 })], {}, {
      prepare: ({ query, view }) => [{ search: { catalog: [setup("iox", { cycle: 8 })], query, setupCycle: view.dataCycle } }],
    });
    bfs.buildable.add("iox").add("normal");
    const cycle8 = recipe([tier("iox", "cycle8-iox"), primary("iox")]);
    const cycle1 = recipe([
      { named: "cycle1-replacement", route: ({ view }, registry) =>
        registry.includes(iox) ? { recipe: cycle8, view } : null },
      tier("normal", "structured"), primary("normal"),
    ]);
    const recipeFor = () => ({
      ...cycle1,
      view: (query: SetupQuery) => ({
        ...cycle1.view(query)!, dataCycle: 8 as const, replacement: { extraPiece: "I" as const, replacedPiece: "T" as const },
      }),
    });
    expect(ids(querySetupsWith(recipeFor, live, [normal, iox]))).toEqual(["iox"]);
    expect(ids(querySetupsWith(recipeFor, live, [normal]))).toEqual([]);
    expect(bfs.calls).toEqual(["iox"]);
  });
});

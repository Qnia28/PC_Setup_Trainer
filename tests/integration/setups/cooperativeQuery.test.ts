import { describe, expect, it } from "vitest";
import { createBoard } from "../../../src/engine/board";
import { querySetupsStagedCooperative, type StagedRecommendationResult } from "../../../src/setups/cooperativeQuery";
import { canonicalSourceSetupId } from "../../../src/setups/core/setupIdentity";
import { queryCatalog, querySetups, recommendationProgram, type SetupQuery } from "../../../src/setups/query";
import type { Cycle5AdvancedDirectRule, Cycle5AdvancedPolicyBundle } from "../../../src/setups/cycle5AdvancedPolicy";
import { selectPromotedFile } from "../../../src/setups/registry/promoted";
import type { BundleOf, BundleRegistry } from "../../../src/setups/registry/types";
import rawCycle5AdvancedOiPolicy from "../../../setups/QB/cycle-5-advanced-oi-policy.json";
import rawCycle5AdvancedOiSetups from "../../../setups/QB/cycle-5-advanced-oi-setups.json";
import type { SetupVariant } from "../../../src/setups/schema";

const QUERIES: SetupQuery[] = [
  { cycle: 1, board: createBoard(), hold: null, active: "I", next: ["Z", "S", "O", "L", "J"], holdAvailable: true },
  { cycle: 2, board: createBoard(), hold: "I", active: "L", next: ["O", "T", "S", "Z", "J"], holdAvailable: true },
  { cycle: 3, board: createBoard(), hold: "T", active: "L", next: ["T", "I", "J", "S", "Z"], holdAvailable: true },
  { cycle: 4, board: createBoard(), hold: "J", active: "O", next: ["S", "T", "Z", "I", "L"], holdAvailable: true },
  { cycle: 5, board: createBoard(), hold: "T", active: "O", next: ["I", "L", "J", "S", "Z"], holdAvailable: true },
  { cycle: 6, board: createBoard(), hold: "T", active: "O", next: ["L", "J", "S", "Z", "I"], holdAvailable: true },
  { cycle: 7, board: createBoard(), hold: "T", active: "O", next: ["L", "S", "I", "J", "Z"], holdAvailable: true },
];

function cycle5Setup(id: string, x: number, iX: number, solveRate: number, bestsave: boolean): SetupVariant {
  return {
    id, cycle: 5, family: id, displayName: id, solveRate, bestsave, difficulty: 1, reviewStatus: "reviewed",
    pieceSignature: ["O", "I"],
    placements: [
      { id: `${id}-o`, piece: "O", cells: [{ x, y: 0 }, { x: x + 1, y: 0 }, { x, y: 1 }, { x: x + 1, y: 1 }] },
      { id: `${id}-i`, piece: "I", cells: Array.from({ length: 4 }, (_, offset) => ({ x: iX + offset, y: 0 })) },
    ],
  };
}

function cycle5AdvancedBundle(
  bundleId: string,
  rules: ReadonlyArray<[SetupVariant, boolean | null]>,
): BundleOf<"cycle5-advanced"> {
  const entries = rules.map<Cycle5AdvancedDirectRule>(([setup, bestsave], sourceOrder) => ({
    kind: "direct", id: `${setup.id}-rule`, sourceOrder, bestsave,
    alternatives: [{
      pattern: { scope: "next-bag-five", parts: [{ kind: "ordered", symbols: ["I", "L", "J", "S", "Z"] }] },
      setupRefs: [{ setupId: setup.id }],
    }],
  }));
  return {
    bundleId, kind: "cycle5-advanced", cycle: 5, active: true,
    catalog: rules.map(([setup]) => setup),
    policy: { schemaVersion: 3, cycle: 5, classId: "to", entries },
  };
}

describe("staged cooperative recommendation orchestration", () => {
  it.each(QUERIES.map((query) => [query.cycle, query] as const))(
    "matches the synchronous final result for Cycle %s",
    async (_cycle, query) => {
      const stages: StagedRecommendationResult[] = [];
      await querySetupsStagedCooperative(query, { onNode() {} }, (stage) => stages.push(stage));
      const final = stages.at(-1);
      expect(final?.complete).toBe(true);
      expect(final?.candidates).toEqual(querySetups(query));
      expect(stages.map(({ stage, complete }) => [stage, complete])).toEqual(
        query.cycle === 2 || query.cycle === 7
          ? [["primary", false], ["secondary", true]]
          : [["primary", true]],
      );
    },
  );

  it("uses the operational Cycle 1 QB policy when only its promoted file is selected", () => {
    const query: SetupQuery = {
      cycle: 1,
      board: createBoard(),
      hold: null,
      active: "O",
      next: ["J", "L", "T", "I", "Z"],
    };
    const path = "QB/cycle-1-advanced-qb-setups.json";
    const registry = selectPromotedFile(path);
    const selected = querySetups(query, registry);
    const operationalQb = querySetups(query).filter(({ qbCondition }) => qbCondition !== undefined);
    expect(selected.map(({ recommendationSource, ...candidate }) => {
      expect(recommendationSource).toEqual({ bundleId: `promoted:${path}`, kind: "cycle1-advanced-qb" });
      return candidate;
    })).toEqual(operationalQb);
    expect(selected.map(({ qbCondition }) => qbCondition)).toEqual(["Cycle 1 ZS QB"]);
  });

  it("keeps the Cycle 2 priority-100 choice separate from candidate section ordering", async () => {
    const query: SetupQuery = {
      cycle: 2,
      board: createBoard(),
      hold: "O",
      active: "I",
      next: ["S", "Z", "T", "L", "J"],
      holdAvailable: true,
    };
    const stages: StagedRecommendationResult[] = [];
    await querySetupsStagedCooperative(query, { onNode() {} }, (stage) => stages.push(stage));
    const primary = stages[0];
    const preferred = primary?.candidates.find(({ setup }) => setup.id === primary.preferredCandidateId);
    if (primary?.candidates.some(({ setup }) => setup.priority === 100)) expect(preferred?.setup.priority).toBe(100);
  });

  it("merges multiple selected bundles without consulting unselected production sources", () => {
    const query: SetupQuery = {
      cycle: 5,
      board: createBoard(),
      hold: "L",
      active: "J",
      next: ["I", "S", "Z", "T", "O"],
      holdAvailable: true,
    };
    const fixtures = querySetups({ ...query, maxCandidates: 8 })
      .filter(({ setup }) => !setup.id.includes("--mirror") && !setup.id.includes("--box-"))
      .slice(0, 2)
      .map(({ setup }) => setup);
    expect(fixtures).toHaveLength(2);
    const registry: BundleRegistry = fixtures.map((setup, index) => ({
      bundleId: `selected-${index}`,
      kind: "structured",
      cycle: 5,
      active: true,
      reportSource: true,
      catalog: [setup],
    }));
    const candidates = querySetups(query, registry);
    expect(new Set(candidates.map(({ setup }) => setup.id))).toEqual(
      new Set(fixtures.map(({ id }) => id)),
    );
    expect(new Set(candidates.map(({ recommendationSource }) => recommendationSource?.bundleId)))
      .toEqual(new Set(["selected-0", "selected-1"]));
  });

  it.each([
    { label: "explicit true", secondFlag: true, secondGeometryFlag: false, blocked: false, advanced: true,
      order: ["qb-second", "standard-marked", "qb-earlier", "standard-regular"] },
    { label: "null falls back to geometry", secondFlag: null, secondGeometryFlag: true, blocked: false, advanced: true,
      order: ["qb-second", "standard-marked", "qb-earlier", "standard-regular"] },
    { label: "earlier rule cannot build", secondFlag: true, secondGeometryFlag: false, blocked: true, advanced: true,
      order: ["standard-marked", "qb-later", "qb-second", "standard-regular"] },
    { label: "no advanced bundle applies", secondFlag: null, secondGeometryFlag: false, blocked: false, advanced: false,
      order: ["standard-marked", "standard-regular"] },
  ])("ranks the complete Cycle 5 primary within section slots: $label", async ({
    secondFlag, secondGeometryFlag, blocked, advanced, order,
  }) => {
    const board = createBoard();
    if (blocked) board[0][0] = "T";
    const query: SetupQuery = {
      cycle: 5, board, hold: "T", active: "O", next: ["I", "L", "J", "S", "Z"], holdAvailable: true,
    };
    const registry: BundleRegistry = [
      ...(advanced ? [
        cycle5AdvancedBundle("qb-first", [
          [cycle5Setup("qb-earlier", 0, 2, 100, true), false],
          [cycle5Setup("qb-later", 2, 4, 95, false), true],
        ]),
        cycle5AdvancedBundle("qb-second", [
          [cycle5Setup("qb-second", 4, 6, 90, secondGeometryFlag), secondFlag],
        ]),
      ] : []),
      {
        bundleId: "standard", kind: "structured", cycle: 5, active: true,
        catalog: [
          cycle5Setup("standard-regular", 6, 2, 98, false),
          cycle5Setup("standard-marked", 8, 2, 85, true),
        ],
      },
    ];
    const candidates = querySetups(query, registry);
    expect(candidates.map(({ setup }) => setup.id)).toEqual(order);
    if (advanced) {
      expect(candidates.filter(({ qbCondition }) => qbCondition !== undefined)
        .map(({ qbCondition, setup }) => [qbCondition, setup.bestsave]))
        .toEqual(blocked
          ? [["qb-later-rule", true], ["qb-second-rule", true]]
          : [["qb-second-rule", true], ["qb-earlier-rule", false]]);
    }

    const stages: StagedRecommendationResult[] = [];
    await querySetupsStagedCooperative(query, { onNode() {} }, (stage) => stages.push(stage), registry);
    expect(stages).toEqual([{ stage: "primary", complete: true, preferredCandidateId: order[0], candidates }]);
  });

  it("allows the promoted OI ISZTO policy to BFS only its exact 1P OQB precondition", async () => {
    const query: SetupQuery = {
      cycle: 5,
      board: createBoard(),
      hold: "I",
      active: "O",
      next: ["I", "S", "Z", "T", "O"],
      holdAvailable: true,
    };
    const registry: BundleRegistry = [{
      bundleId: "promoted-cycle5-advanced-oi",
      kind: "cycle5-advanced",
      cycle: 5,
      active: true,
      reportSource: true,
      catalog: rawCycle5AdvancedOiSetups as unknown as SetupVariant[],
      policy: rawCycle5AdvancedOiPolicy as unknown as Cycle5AdvancedPolicyBundle,
    }];
    const precondition = (rawCycle5AdvancedOiSetups as unknown as SetupVariant[])
      .find(({ id }) => id === "cycle5-advanced-oi-008-f000")!;
    const step = recommendationProgram(query, registry).next();
    if (step.done || step.value.type !== "search") throw new Error("Expected an OQB precondition search");
    expect(new Set(step.value.search.catalog.map(canonicalSourceSetupId)))
      .toEqual(new Set(["cycle5-advanced-oi-008-f000"]));
    expect(queryCatalog([precondition], query)).toHaveLength(1);
    const candidates = querySetups(query, registry);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      setup: {
        id: "cycle5-advanced-oi-008-f000",
        placements: [{ piece: "O" }],
      },
      qbCondition: "oi5-advanced-oqb-isz-to",
      recommendationSource: {
        bundleId: "promoted-cycle5-advanced-oi",
        kind: "cycle5-advanced",
      },
      policy: {
        ruleId: "oi5-advanced-oqb-isz-to",
        branchId: "precondition",
      },
    });
    const stages: StagedRecommendationResult[] = [];
    await querySetupsStagedCooperative(
      query,
      { onNode() {} },
      (stage) => stages.push(stage),
      registry,
    );
    expect(stages.at(-1)?.candidates).toEqual(candidates);
  });

  it("reports the promoted Cycle 5 OI source in sync and cooperative results", async () => {
    const query: SetupQuery = {
      cycle: 5,
      board: createBoard(),
      hold: "I",
      active: "O",
      next: ["I", "S", "Z", "T", "O"],
      holdAvailable: true,
    };
    const candidates = querySetups(query);
    expect(candidates.some(({ qbCondition }) => qbCondition === undefined)).toBe(true);
    expect(candidates.find(({ setup }) => setup.id === "cycle5-advanced-oi-008-f000")).toMatchObject({
      setup: { id: "cycle5-advanced-oi-008-f000" },
      qbCondition: "oi5-advanced-oqb-isz-to",
      recommendationSource: {
        bundleId: "promoted:cycle5-advanced-oi",
        kind: "cycle5-advanced",
      },
    });
    const stages: StagedRecommendationResult[] = [];
    await querySetupsStagedCooperative(query, { onNode() {} }, (stage) => stages.push(stage));
    expect(stages.at(-1)?.candidates).toEqual(candidates);
  });

});

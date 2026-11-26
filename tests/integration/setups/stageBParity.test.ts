import { deepStrictEqual } from "node:assert/strict";
import { expect, test } from "vitest";
import { createBoard } from "../../../src/engine/board";
import { PIECES, type Piece } from "../../../src/engine/types";
import { candidateScore } from "../../../src/setups/core/candidates";
import type { Cycle5AdvancedPolicyBundle } from "../../../src/setups/cycle5AdvancedPolicy";
import { fitsCycle5BuildPool } from "../../../src/setups/cycle5Context";
import { evaluateSelectionPolicy, type PolicyEvaluation } from "../../../src/setups/policy";
import {
  legacyRecommendationProgram, queryCatalog, querySetups, recommendationProgram,
  type RecommendationCatalogSearch, type SetupCandidate, type SetupQuery, type StagedRecommendationResult,
} from "../../../src/setups/query";
import { promotedRegistry } from "../../../src/setups/registry/promoted";
import type { BundleRegistry } from "../../../src/setups/registry/types";

const stageBCycles = [1, 3, 4, 6] as const;
type StageBCycle = (typeof stageBCycles)[number];
const holds = [null, ...PIECES];
const permutations = orderedBags();
const empty = createBoard();
const nonEmpty = createBoard();
nonEmpty[0][0] = "I";
const boards = [empty, nonEmpty];
const registry: BundleRegistry = promotedRegistry()
  .filter(({ kind, cycle }) =>
    (kind === "structured" || kind === "cycle4-no-sz-oqb" || kind === "cycle5-advanced")
    && (cycle === 5 || stageBCycles.some((value) => value === cycle)))
  .map((bundle) => ({ ...bundle, reportSource: true }));
const cycle5Classes = [...new Set(registry.flatMap(({ cycle, route }) => cycle === 5 && route ? [route.classKey] : []))];

test.each(stageBCycles)("Cycle %i searches and stages match on both boards without BFS", (cycle) => {
  const { searches, stages, oqb, queues } = compareQueues(cycle, enumerateStageB(cycle));
  expect(searches).toBeGreaterThan(0);
  if (cycle === 4) expect(oqb).toBeGreaterThan(0);
  console.info(`Cycle ${cycle}: ${queues} queues, ${stages} board/responder runs, ${searches} searches (${oqb} OQB searches).`);
}, 300_000);

test.each(cycle5Classes)("Cycle 5 %s searches and stages match on both boards without BFS", (classKey) => {
  const [hold, active] = [...classKey] as [Piece, Piece];
  const queues = new Map<string, Queue>();
  for (const [a, b, c, d, e, f] of permutations) {
    for (const [h, p] of [[hold, active], [active, hold]]) {
      recordQueue(queues, h, p, [a, b, c, d, e]);
      if (a === h) recordQueue(queues, h, p, [a, b, c, d, e, f]);
    }
  }
  const counts = compareQueues(5, queues);
  expect(counts.searches).toBeGreaterThan(0);
  if (classKey === "IO") {
    expect(counts.advanced).toBeGreaterThan(0);
    expect(counts.oqb).toBeGreaterThan(0);
  }
  console.info(`Cycle 5 ${classKey}: ${counts.queues} queues, ${counts.stages} board/responder runs, `
    + `${counts.searches} searches (${counts.advanced} advanced searches, ${counts.oqb} OQB candidates).`);
}, 180_000);

test("Cycle 5 rejects unsupported class and incomplete or invalid NEXT windows", () => {
  const queues = new Map<string, Queue>();
  recordUnsupportedWindows(queues);
  for (const active of PIECES) {
    recordQueue(queues, null, active, ["T", "I", "J", "Z", "S"]);
    recordQueue(queues, active, active, ["T", "I", "J", "Z", "S"]);
  }
  const counts = compareQueues(5, queues);
  expect(counts.searches).toBe(0);
  console.info(`Cycle 5 unsupported: ${counts.queues} queues, ${counts.stages} board/responder runs, 0 searches.`);
});

function compareQueues(cycle: StageBCycle | 5, queues: Map<string, Queue>) {
  let searches = 0;
  let stages = 0;
  let oqb = 0;
  let advanced = 0;
  for (const queue of queues.values()) {
    const salt = hash(`${queue.hold ?? "-"}/${queue.active}/${queue.next.join("")}`);
    for (const board of boards) {
      const query = { ...queue, board, cycle };
      for (const mode of ["empty", "subset"] as const) {
        const counts = comparePrograms(query, registry, mode, salt);
        searches += counts.searches;
        stages += counts.stages;
        oqb += counts.oqb;
        advanced += counts.advanced;
      }
    }
  }
  expect(stages).toBe(queues.size * boards.length * 2);
  return { searches, stages, oqb, advanced, queues: queues.size };
}

test("also agrees for board and limit edge cases with missing or single selected bundles", () => {
  const query: SetupQuery = { board: empty, cycle: 4, hold: "O", active: "I", next: ["J", "L", "T", "I", "Z"] };
  const noSz = registry.find((bundle) => bundle.kind === "structured" && bundle.cycle === 4 && bundle.route?.classKey === "SZ")!;
  const oqb = registry.find((bundle) => bundle.kind === "cycle4-no-sz-oqb")!;
  for (const selected of [[], [noSz], [oqb], [noSz, oqb]]) {
    for (const board of boards) {
      for (const maxCandidates of [0, 1, -1]) {
        comparePrograms({ ...query, board, maxCandidates, includeAllForms: true }, selected, "subset", 1);
      }
    }
  }
});

test("Cycle 5 selected bundles keep rich draft rules, tied priority and the opt-in review gate", () => {
  const query: SetupQuery = { cycle: 5, hold: "O", active: "I", next: ["T", "O", "I", "S", "Z"], board: empty };
  const standard = registry.find((bundle) => bundle.kind === "structured" && bundle.cycle === 5 && bundle.route?.classKey === "IO")!;
  const advanced = registry.find((bundle) => bundle.kind === "cycle5-advanced" && bundle.route?.classKey === "IO")!;
  if (advanced.kind !== "cycle5-advanced") throw new Error("Missing selected Cycle 5 advanced bundle");
  const setup = advanced.catalog.find((candidate) => fitsCycle5BuildPool(candidate, ["O", "I", ...query.next]))!;
  const draft = {
    ...advanced,
    active: true,
    bundleId: "draft:cycle5-stage-c",
    requireReviewed: undefined,
    catalog: [{ ...setup, reviewStatus: "draft" as const, runtimeEligible: false, bestsave: true }],
    // Setup Test passes the rich policy through the registry before normalization.
    policy: {
      cycle: 5, classId: "oi", oqbPlans: [],
      rules: [
        { ruleId: "terminal", sourceOrder: 0, condition: { expression: "[TOI]!" }, directTwoLinePc: true },
        { ruleId: "draft-target", sourceOrder: 1, condition: { expression: "[TOI]!" }, eligibleSetupIds: [setup.id], bestsave: false },
        { ruleId: "tied-target", sourceOrder: 1, condition: { expression: "[TOI]!" }, eligibleSetupIds: [setup.id] },
      ],
    } as unknown as Cycle5AdvancedPolicyBundle,
  };
  const gated = { ...draft, requireReviewed: true };
  const noRef = { ...draft, policy: { ...draft.policy, rules: [] } };
  for (const selected of [[], [standard], [draft], [gated], [standard, draft, gated], [standard, noRef], [standard, { ...draft, active: false }]]) {
    for (const board of boards) {
      for (const maxCandidates of [undefined, 0, 1, -1]) {
        comparePrograms({ ...query, board, maxCandidates, includeAllForms: true }, selected, "all", 0);
      }
    }
  }
  const allowedProgram = recommendationProgram(query, [draft]);
  const allowed = allowedProgram.next().value;
  expect(allowed).toMatchObject({ type: "search", search: { catalog: expect.arrayContaining([expect.objectContaining({ id: setup.id })]) } });
  if (!Array.isArray(allowed) && allowed.type === "search") {
    expect(allowedProgram.next(fakeSearch(allowed.search, [], "all", 0)).value).toMatchObject({
      type: "stage",
      result: {
        candidates: expect.arrayContaining([
          expect.objectContaining({ setup: expect.objectContaining({ bestsave: false }), qbCondition: "draft-target" }),
        ]),
      },
    });
  }
  expect(recommendationProgram(query, [gated]).next().value).toMatchObject({ type: "search", search: { catalog: [] } });
  expect(recommendationProgram(query, [noRef]).next().value).toMatchObject({ type: "stage" });
});

test("Cycle 5 selected draft keeps only the first buildable rule when rule IDs and source order tie", () => {
  const query: SetupQuery = { cycle: 5, hold: "O", active: "I", next: ["T", "O", "I", "S", "Z"], board: empty };
  const advanced = registry.find((bundle) => bundle.kind === "cycle5-advanced" && bundle.route?.classKey === "IO")!;
  if (advanced.kind !== "cycle5-advanced") throw new Error("Missing selected Cycle 5 advanced bundle");
  const setupIds = ["cycle5-advanced-oi-003-f000", "cycle5-advanced-oi-004-f000"];
  const selected: BundleRegistry = [{
    ...advanced,
    active: true,
    bundleId: "draft:cycle5-duplicate-rule-id",
    requireReviewed: undefined,
    catalog: advanced.catalog.filter(({ id }) => setupIds.includes(id)),
    policy: {
      cycle: 5, classId: "oi", oqbPlans: [],
      rules: setupIds.map((id) => ({
        ruleId: "tied-draft-rule", sourceOrder: 1, condition: { expression: "[TOI]!" }, eligibleSetupIds: [id],
      })),
    } as unknown as Cycle5AdvancedPolicyBundle,
  }];

  const legacy = legacyRecommendationProgram(query, selected);
  const search = legacy.next();
  if (search.done || search.value.type !== "search") throw new Error("Expected the draft search");
  const buildable = queryCatalog(search.value.search.catalog, search.value.search.query);
  expect(buildable.map(({ setup }) => setup.id).sort()).toEqual(setupIds);
  const stage = legacy.next(buildable);
  if (stage.done || stage.value.type !== "stage") throw new Error("Expected the legacy draft result");
  const winnerIds = stage.value.result.candidates.map(({ setup }) => setup.id);
  expect(winnerIds).toEqual([setupIds[0]]);
  expect(querySetups(query, selected).map(({ setup }) => setup.id)).toEqual(winnerIds);
});

test("production still uses the legacy searches for Cycle 1 advanced QB and Cycle 8 replacement", () => {
  const states = [
    { hold: "I", active: "O", next: ["J", "L", "S", "T", "Z"] },
    { hold: "I", active: "I", next: ["O", "T", "J", "S", "Z"] },
  ] as const;
  for (const { hold, active, next } of states) {
    const query: SetupQuery = { board: empty, cycle: 1, hold, active, next: [...next] };
    const first = recommendationProgram(query).next().value;
    expect(first).toMatchObject({ type: "search" });
    if (!Array.isArray(first) && first.type === "search") expect(first.search.runner).toBeUndefined();
  }
});

type Queue = Pick<SetupQuery, "hold" | "active" | "next">;
function recordQueue(queues: Map<string, Queue>, hold: Piece | null, active: Piece, next: Piece[]) {
  queues.set(`${hold ?? "-"}/${active}/${next.join("")}`, { hold, active, next });
}

function enumerateStageB(cycle: StageBCycle): Map<string, Queue> {
  const queues = new Map<string, Queue>();
  const record = (hold: Piece | null, active: Piece, next: Piece[]) => recordQueue(queues, hold, active, next);
  // Each ordered in-bag window is exhaustive. Where it crosses into a new bag,
  // take representative width-5/6 tails, including overlap across bags.
  for (const [a, b, c, d, e, f, g] of permutations) {
    if (cycle === 1) {
      record(null, a, [b, c, d, e, f]);
      record(null, a, [b, c, d, e, f, g]);
      record(a, b, [c, d, e, f, g]);
      record(a, b, [c, d, e, f, g, a]);
    } else if (cycle === 3) {
      for (const hold of holds) {
        record(hold, a, [b, c, d, e, f]);
        record(hold, a, [b, c, d, e, f, a]);
      }
    } else if (cycle === 4) {
      record(null, a, [b, c, d, e, f]);
      record(null, a, [b, c, d, e, f, a]);
      record(a, b, [c, d, e, f, a]);
      record(a, b, [c, d, e, f, a, b]);
    } else {
      record(null, a, [b, c, d, e, f]);
      record(null, a, [b, c, d, e, f, a]);
      record(a, b, [c, d, e, f, g]);
      record(a, b, [c, d, e, f, g, a]);
    }
  }
  recordUnsupportedWindows(queues);
  return queues;
}

function recordUnsupportedWindows(queues: Map<string, Queue>) {
  for (const hold of holds) {
    for (const active of PIECES) {
      recordQueue(queues, hold, active, []);
      recordQueue(queues, hold, active, [active, active, "I", "O", "S"]);
      recordQueue(queues, hold, active, ["T", "T", "T", "Z", "J", "O"]);
    }
  }
}

function orderedBags(prefix: Piece[] = [], remaining: readonly Piece[] = PIECES): Piece[][] {
  return remaining.length === 0 ? [prefix] : remaining.flatMap((piece) =>
    orderedBags([...prefix, piece], remaining.filter((candidate) => candidate !== piece)));
}

type ResponseMode = "empty" | "subset" | "all";

function comparePrograms(query: SetupQuery, selected: BundleRegistry, mode: ResponseMode, salt: number) {
  const legacy = legacyRecommendationProgram(query, selected);
  const recipe = recommendationProgram(query, selected);
  let old = legacy.next();
  let next = recipe.next();
  const counts = { searches: 0, stages: 0, oqb: 0, advanced: 0 };
  const label = `Cycle ${query.cycle} ${query.hold ?? "-"}/${query.active}/${query.next.join("")}, ${mode}`;
  while (!old.done && !next.done) {
    if (old.value.type === "search" && next.value.type === "search") {
      const oldSearch = old.value.search;
      const newSearch = next.value.search;
      deepStrictEqual(newSearch.runner, "recipe", label);
      const oldAnnotations = oldSearch.catalog.map((setup) =>
        evaluateSelectionPolicy(oldSearch.policy, setup, oldSearch.policyCatalog ?? oldSearch.catalog, oldSearch.policyPrefix));
      const newAnnotations = newSearch.catalog.map((setup) => newSearch.annotate?.(setup) ?? null);
      deepStrictEqual(searchFields(newSearch, newAnnotations), searchFields(oldSearch, oldAnnotations), label);
      if (query.cycle === 5) {
        deepStrictEqual(newSearch.policy, oldSearch.policy, label);
        deepStrictEqual(newSearch.policyPrefix, oldSearch.policyPrefix, label);
        deepStrictEqual(newSearch.policyCatalog?.map(({ id }) => id), oldSearch.policyCatalog?.map(({ id }) => id), label);
      }
      counts.searches++;
      if (oldSearch.source?.kind === "cycle4-no-sz-oqb") counts.oqb++;
      if (oldSearch.source?.kind === "cycle5-advanced") counts.advanced++;
      old = legacy.next(fakeSearch(oldSearch, oldAnnotations, mode, salt));
      next = recipe.next(fakeSearch(newSearch, newAnnotations, mode, salt));
    } else if (old.value.type === "stage" && next.value.type === "stage") {
      deepStrictEqual(stageFields(next.value.result), stageFields(old.value.result), label);
      counts.stages++;
      if (query.cycle === 5) {
        counts.oqb += next.value.result.candidates.filter(({ policy }) => policy?.branchId === "precondition").length;
      }
      old = legacy.next([]);
      next = recipe.next([]);
    } else {
      deepStrictEqual(next.value.type, old.value.type, label);
    }
  }
  deepStrictEqual(next.done, old.done, label);
  if (old.done && next.done) deepStrictEqual(candidateFields(next.value), candidateFields(old.value), label);
  return counts;
}

function searchFields(search: RecommendationCatalogSearch, annotations: (PolicyEvaluation | null)[]) {
  const { query, placeableNextCount, candidateLimit, setupCycle, source } = search;
  return {
    catalog: search.catalog.map(({ id, policySourceId, derivedVariant, mirrorOf }) => [id, policySourceId, derivedVariant, mirrorOf]),
    annotations, next: query.next, placeableNextCount, candidateLimit, setupCycle, source,
  };
}

function fakeSearch(
  search: RecommendationCatalogSearch,
  annotations: (PolicyEvaluation | null)[],
  mode: ResponseMode,
  salt: number,
): SetupCandidate[] {
  if (mode === "empty") return [];
  return search.catalog.flatMap((setup, index) => {
    if (mode === "subset" && (hash(setup.id) + salt) % 4 !== 0) return [];
    const annotation = annotations[index];
    const effectiveSetup = annotation?.solveRate === undefined ? setup : { ...setup, solveRate: annotation.solveRate };
    return [{
      setup: effectiveSetup,
      plan: { holds: 0, steps: [] },
      score: [annotation?.preferred ? -1 : 0, ...candidateScore(effectiveSetup)],
      reasons: annotation ? [annotation.reason] : [],
      policy: annotation ? { ruleId: annotation.ruleId, branchId: annotation.branchId, preferred: annotation.preferred } : undefined,
      recommendationSource: search.source,
      // The stage protocol exposes autoSelectOnly through preferredCandidateId.
      autoSelect: false,
    }];
  });
}

function candidateFields(candidates: SetupCandidate[]) {
  return candidates.map(({ setup, score, policy, reasons, qbCondition, recommendationLabel, postBuildAvailability, recommendationSource }) => ({
    id: setup.id, solveRate: setup.solveRate, bestsave: setup.bestsave, score, policy, reasons, qbCondition,
    recommendationLabel, postBuildAvailability, recommendationSource,
  }));
}

function stageFields({ candidates, ...fields }: StagedRecommendationResult) {
  return { ...fields, candidates: candidateFields(candidates) };
}

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index++) result = Math.imul(result, 31) + value.charCodeAt(index) | 0;
  return result >>> 0;
}

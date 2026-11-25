import { deepStrictEqual } from "node:assert/strict";
import { expect, test } from "vitest";
import { createBoard } from "../../../src/engine/board";
import { PIECES, type Piece } from "../../../src/engine/types";
import { candidateScore } from "../../../src/setups/core/candidates";
import { evaluateSelectionPolicy, type PolicyEvaluation } from "../../../src/setups/policy";
import {
  legacyRecommendationProgram, recommendationProgram,
  type RecommendationCatalogSearch, type SetupCandidate, type SetupQuery, type StagedRecommendationResult,
} from "../../../src/setups/query";
import { promotedRegistry } from "../../../src/setups/registry/promoted";
import type { BundleRegistry } from "../../../src/setups/registry/types";

const cycles = [1, 3, 4, 6] as const;
type StageBCycle = (typeof cycles)[number];
const holds = [null, ...PIECES];
const permutations = orderedBags();
const empty = createBoard();
const nonEmpty = createBoard();
nonEmpty[0][0] = "I";
const boards = [empty, nonEmpty];
const registry: BundleRegistry = promotedRegistry()
  .filter(({ kind, cycle }) => (kind === "structured" || kind === "cycle4-no-sz-oqb") && cycles.some((value) => value === cycle))
  .map((bundle) => ({ ...bundle, reportSource: true }));

test.each(cycles)("Cycle %i searches and stages match on both boards without BFS", (cycle) => {
  const queues = enumerate(cycle);
  let searches = 0;
  let stages = 0;
  let oqb = 0;
  for (const queue of queues.values()) {
    const salt = hash(`${queue.hold ?? "-"}/${queue.active}/${queue.next.join("")}`);
    for (const board of boards) {
      const query = { ...queue, board, cycle };
      for (const mode of ["empty", "subset"] as const) {
        const counts = comparePrograms(query, registry, mode, salt);
        searches += counts.searches;
        stages += counts.stages;
        oqb += counts.oqb;
      }
    }
  }
  expect(stages).toBe(queues.size * boards.length * 2);
  expect(searches).toBeGreaterThan(0);
  if (cycle === 4) expect(oqb).toBeGreaterThan(0);
  console.info(`Cycle ${cycle}: ${queues.size} queues, ${stages} board/responder runs, ${searches} searches (${oqb} OQB).`);
}, 180_000);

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
function enumerate(cycle: StageBCycle): Map<string, Queue> {
  const queues = new Map<string, Queue>();
  const record = (hold: Piece | null, active: Piece, next: Piece[]) => {
    queues.set(`${hold ?? "-"}/${active}/${next.join("")}`, { hold, active, next });
  };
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
  for (const hold of holds) {
    for (const active of PIECES) {
      record(hold, active, []);
      record(hold, active, [active, active, "I", "O", "S"]);
      record(hold, active, ["T", "T", "T", "Z", "J", "O"]);
    }
  }
  return queues;
}

function orderedBags(prefix: Piece[] = [], remaining: readonly Piece[] = PIECES): Piece[][] {
  return remaining.length === 0 ? [prefix] : remaining.flatMap((piece) =>
    orderedBags([...prefix, piece], remaining.filter((candidate) => candidate !== piece)));
}

function comparePrograms(query: SetupQuery, selected: BundleRegistry, mode: "empty" | "subset", salt: number) {
  const legacy = legacyRecommendationProgram(query, selected);
  const recipe = recommendationProgram(query, selected);
  let old = legacy.next();
  let next = recipe.next();
  const counts = { searches: 0, stages: 0, oqb: 0 };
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
      counts.searches++;
      if (oldSearch.source?.kind === "cycle4-no-sz-oqb") counts.oqb++;
      old = legacy.next(fakeSearch(oldSearch, oldAnnotations, mode, salt));
      next = recipe.next(fakeSearch(newSearch, newAnnotations, mode, salt));
    } else if (old.value.type === "stage" && next.value.type === "stage") {
      deepStrictEqual(stageFields(next.value.result), stageFields(old.value.result), label);
      counts.stages++;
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
  mode: "empty" | "subset",
  salt: number,
): SetupCandidate[] {
  if (mode === "empty") return [];
  return search.catalog.flatMap((setup, index) => {
    if ((hash(setup.id) + salt) % 4 !== 0) return [];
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
  return candidates.map(({ setup, score, policy, reasons, qbCondition }) => ({
    id: setup.id, solveRate: setup.solveRate, score, policy, reasons, qbCondition,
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

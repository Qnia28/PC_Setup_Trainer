import { deepStrictEqual } from "node:assert/strict";
import { expect, test } from "vitest";
import { createBoard } from "../../../src/engine/board";
import { PIECES, type Piece } from "../../../src/engine/types";
import { candidateScore } from "../../../src/setups/core/candidates";
import { sortedSignature } from "../../../src/setups/core/pieces";
import { canonicalSetupGeometryId, canonicalSourceSetupId, isMirroredRuntimeVariant } from "../../../src/setups/core/setupIdentity";
import { cycle1AdvancedQbMetaForSetup } from "../../../src/setups/cycle1AdvancedQbCatalog";
import type { Cycle5AdvancedPolicyBundle } from "../../../src/setups/cycle5AdvancedPolicy";
import { fitsCycle5BuildPool } from "../../../src/setups/cycle5Context";
import { mirrorPiece } from "../../../src/setups/mirror";
import { evaluateSelectionPolicy, type PolicyEvaluation } from "../../../src/setups/policy";
import { cycle7Query, cycle7TwoSlotQueries, pieceSequences } from "../../../src/setups/policy/convert/windowSamples.testUtils";
import {
  legacyRecommendationProgram, queryCatalog, querySetups, recommendationProgram,
  type RecommendationCatalogSearch, type SetupCandidate, type SetupQuery, type StagedRecommendationResult,
} from "../../../src/setups/query";
import { findBuildPlan } from "../../../src/setups/reachability";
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
    cycle === 7 || (
      (kind === "structured" || kind === "cycle2-qb" || kind === "cycle4-no-sz-oqb" || kind === "cycle5-advanced")
      && (cycle === 2 || cycle === 5 || stageBCycles.some((value) => value === cycle))))
  .map((bundle) => ({ ...bundle, reportSource: true }));
const cycle5Classes = [...new Set(registry.flatMap(({ cycle, route }) => cycle === 5 && route ? [route.classKey] : []))];
const stageFRegistry = promotedRegistry().filter(({ cycle }) => cycle === 1 || cycle === 8)
  .map((bundle) => ({ ...bundle, reportSource: true }));

test.each(stageBCycles)("Cycle %i searches and stages match on both boards without BFS", (cycle) => {
  const { searches, stages, oqb, queues } = compareQueues(cycle, enumerateStageB(cycle));
  expect(searches).toBeGreaterThan(0);
  if (cycle === 4) expect(oqb).toBeGreaterThan(0);
  console.info(`Cycle ${cycle}: ${queues} queues, ${stages} board/responder runs, ${searches} searches (${oqb} OQB searches).`);
}, 300_000);

test.each(["OISZ", "other"] as const)("Cycle 2 %s pools preserve both recommendation stages", (group) => {
  const { pools, queues } = enumerateCycle2(group === "OISZ");
  const counts = compareQueues(2, queues);
  expect(counts.qb).toBeGreaterThan(0);
  console.info(`Cycle 2 ${group}: ${pools} pools, ${counts.queues} queues, ${counts.runs} board/responder runs, `
    + `${counts.stages} stages, ${counts.searches} searches (${counts.qb} QB, ${counts.priorityQb} priority).`);
}, 180_000);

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

test.each([["occupied", true], ["empty", false]] as const)("Cycle 7 HOLD %s preserves search batches and both stages", (holdState, withHold) => {
  const queues = new Map<string, Queue>();
  const record = ({ hold, active, next }: Queue) => {
    if ((hold !== null) === withHold) recordQueue(queues, hold, active, next);
  };
  for (const query of cycle7TwoSlotQueries()) record(query);

  const qb = registry.find((bundle) => bundle.kind === "cycle7-qb")!;
  const formRule = qb.policy.runtimePolicy!.formSelectionRules![0];
  if (withHold) {
    const prefixes = pieceSequences(4);
    for (const pool of ["LSZ", "JSZ", "ISZ", "OSZ"]) {
      const orders = orderedBags([], [...pool] as Piece[]);
      for (const [index, following] of prefixes.entries()) {
        record(cycle7Query(orders[index % orders.length], following));
      }
    }
  }
  for (const prior of pieceSequences(3)) {
    record(cycle7Query(prior, [], withHold));
    record(cycle7Query(prior, ["I", "O", "J"], withHold));
    record(cycle7Query(prior, ["I", "J", "L", "L"], withHold));
    record(cycle7Query(prior, ["I", "J", "L", "O", "T"], withHold));
  }
  const unsupported = new Map<string, Queue>();
  recordUnsupportedWindows(unsupported);
  for (const queue of unsupported.values()) record(queue);
  if (!withHold) for (const active of PIECES) recordQueue(queues, null, active, ["I"]);

  const coverage = new Set<string>();
  const searchCounts = new Map<string, number>();
  const base = withHold ? 1 : 2;
  let stages = 0;
  let expectedStages = 0;
  for (const queue of queues.values()) {
    expectedStages += queue.next.length < base ? 1 : 2;
    const pool = sortedSignature(queue.hold === null ? [queue.active, ...queue.next.slice(0, base)]
      : [queue.hold, queue.active, ...queue.next.slice(0, base)]);
    const salt = hash(`${queue.hold ?? "-"}/${queue.active}/${queue.next.join("")}`);
    for (const board of boards) {
      for (const mode of ["empty", "subset"] as const) {
        const search = ({ source, placeableNextCount, catalog }: RecommendationCatalogSearch) => {
          const kind = source!.kind;
          searchCounts.set(kind, (searchCounts.get(kind) ?? 0) + 1);
          if (kind === "cycle7-advanced-4p" || kind === "cycle7-2plus2-qb") {
            coverage.add(`${kind}/${base}+${placeableNextCount! - base}`);
          }
          if (kind !== "cycle7-qb") return;
          for (const setup of catalog) {
            coverage.add(`${pool}/${isMirroredRuntimeVariant(setup) ? "mirror" : "source"}`);
            const geometry = canonicalSetupGeometryId(setup.id);
            if (geometry === formRule.selectSetupId || geometry === formRule.otherwiseSetupId) {
              coverage.add(`${pool}/${geometry}`);
            }
          }
        };
        stages += comparePrograms({ ...queue, cycle: 7, board }, registry, mode, salt, { search }).stages;
      }
    }
  }
  expect(stages).toBe(expectedStages * boards.length * 2);
  expect(coverage).toContain(`cycle7-advanced-4p/${base}+1`);
  expect(coverage).toContain(`cycle7-advanced-4p/${base}+2`);
  expect(coverage).toContain(`cycle7-2plus2-qb/${base}+2`);
  if (withHold) {
    for (const path of ["LSZ/source", "JSZ/mirror", "ISZ/source", "ISZ/mirror", "OSZ/source", "OSZ/mirror"]) {
      expect(coverage).toContain(path);
    }
    for (const pool of ["LSZ", "JSZ"]) {
      expect(coverage).toContain(`${pool}/${formRule.selectSetupId}`);
      expect(coverage).toContain(`${pool}/${formRule.otherwiseSetupId}`);
    }
  } else {
    expect(searchCounts.has("cycle7-qb")).toBe(false);
  }
  console.info(`Cycle 7 HOLD ${holdState}: ${queues.size} queues, ${queues.size * boards.length * 2} board/responder runs, `
    + `${stages} stages, searches ${JSON.stringify(Object.fromEntries(searchCounts))}.`);
}, 240_000);

test("Cycle 7 selected bundles retain global QB rank and manual-only 2+2", () => {
  const standard = registry.find((bundle) => bundle.kind === "structured" && bundle.cycle === 7)!;
  const qb = registry.find((bundle) => bundle.kind === "cycle7-qb")!;
  const twoPlusTwo = registry.find((bundle) => bundle.kind === "cycle7-2plus2-qb")!;
  const advanced = registry.find((bundle) => bundle.kind === "cycle7-advanced-4p")!;
  const { previousBagPieces, nextBagPrefixPieces } = twoPlusTwo.policy.entries[0];
  const fourth = advanced.policy.runtimePolicy.entries.find((entry) => entry.requiredHeldPieceAfterBuild === null)!;
  const invalid = { ...twoPlusTwo, policy: {
    ...twoPlusTwo.policy, runtimePolicy: { ...twoPlusTwo.policy.runtimePolicy, executable: false },
  } };
  const qbDraft = { ...qb, bundleId: "draft:cycle7-qb" };
  const cases: [SetupQuery, BundleRegistry[]][] = [
    [cycle7Query(["I", "S", "Z"], ["J", "O", "L", "T"]), [[], [standard], [qb], [qb, qbDraft, standard]]],
    [cycle7Query(previousBagPieces, [...nextBagPrefixPieces, "I", "O"], false),
      [[twoPlusTwo], [invalid], [twoPlusTwo, standard, advanced]]],
    [cycle7Query(fourth.previousBagPieces, [fourth.fourthPieceFromNextBag, fourth.fourthPieceFromNextBag]),
      [[advanced], [advanced, standard]]],
  ];
  let runs = 0;
  for (const [query, selections] of cases) {
    for (const selected of selections) {
      for (const board of boards) {
        for (const maxCandidates of [undefined, 0, 1, -1]) {
          const counts = comparePrograms({ ...query, board, maxCandidates, includeAllForms: true }, selected, "all", 0);
          expect(counts.stages).toBe(2);
          if (selected.includes(qbDraft)) expect(counts.searches).toBe(3);
          if (selected.includes(invalid)) expect(counts.searches).toBe(0);
          runs++;
        }
      }
    }
  }
  console.info(`Cycle 7 selected bundles: ${runs} runs.`);
});

function compareQueues(cycle: StageBCycle | 2 | 5, queues: Map<string, Queue>) {
  let searches = 0;
  let stages = 0;
  let expectedStages = 0;
  let oqb = 0;
  let advanced = 0;
  let qb = 0;
  let priorityQb = 0;
  for (const queue of queues.values()) {
    const twoStages = cycle === 2 && queue.next.length >= (queue.hold === null ? 3 : 2);
    expectedStages += twoStages ? 2 : 1;
    const salt = hash(`${queue.hold ?? "-"}/${queue.active}/${queue.next.join("")}`);
    for (const board of boards) {
      const query = { ...queue, board, cycle };
      for (const mode of ["empty", "subset"] as const) {
        const counts = comparePrograms(query, registry, mode, salt);
        searches += counts.searches;
        stages += counts.stages;
        oqb += counts.oqb;
        advanced += counts.advanced;
        qb += counts.qb;
        priorityQb += counts.priorityQb;
      }
    }
  }
  expect(stages).toBe(expectedStages * boards.length * 2);
  return { searches, stages, oqb, advanced, qb, priorityQb, queues: queues.size, runs: queues.size * boards.length * 2 };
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

test("Cycle 2 selected bundles preserve OISZ priority and reselect with runtime-disabled QB entries", () => {
  const query: SetupQuery = { cycle: 2, hold: "O", active: "I", next: ["S", "Z", "I", "O", "L"], board: empty };
  const standard = registry.find((bundle) => bundle.kind === "structured" && bundle.cycle === 2 && !bundle.role)!;
  const advanced = registry.find((bundle) => bundle.kind === "structured" && bundle.cycle === 2 && bundle.role === "advanced-3p")!;
  const promoted = registry.find((bundle) => bundle.kind === "cycle2-qb")!;
  const [priority, specific] = promoted.policy.entries.filter(({ sourcePool }) => sourcePool === "OISZ");
  const draft = {
    ...promoted,
    active: true,
    bundleId: "draft:cycle2-stage-d",
    catalog: promoted.catalog.filter(({ id }) => id === priority.setupId || id === specific.setupId)
      .map((setup) => setup.id === priority.setupId ? { ...setup, priority: 100 } : setup),
    policy: {
      ...promoted.policy,
      entries: [
        { ...priority, runtimeCondition: { automaticMirror: false, includeNextBagPatterns: ["All Other Cases"] } },
        { ...specific, runtimeEnabled: false, runtimeCondition: {
          automaticMirror: false, includeNextBagPatterns: ["I", "=IOL", "All Other Cases"], guidance: "Draft QB guidance.",
        } },
      ],
    },
  };
  const included = { ...draft, includeRuntimeDisabled: true };
  const excludedCounts = comparePrograms(query, [draft], "all", 0);
  const includedCounts = comparePrograms(query, [included], "all", 0);
  expect(excludedCounts).toMatchObject({ searches: 1, stages: 2, qb: 1, priorityQb: 1 });
  expect(includedCounts).toMatchObject({ searches: 2, stages: 2, qb: 2, priorityQb: 1 });
  for (const selected of [[], [standard], [advanced], [advanced, included, standard, draft]]) {
    for (const board of boards) {
      for (const maxCandidates of [undefined, 0, 1, -1]) {
        comparePrograms({ ...query, board, maxCandidates, includeAllForms: true }, selected, "all", 0);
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

test.each([["occupied", true], ["empty", false]] as const)("F1 Cycle 1 QB with HOLD %s preserves both searches", (basis, withHold) => {
  const pairs = new Set<string>();
  const fixedLeft = new Set<string>();
  let searches = 0;
  let stages = 0;
  for (const first of PIECES) for (const last of PIECES) {
    if (first === last) continue;
    const [a, b, c, d, e] = PIECES.filter((piece) => piece !== first && piece !== last);
    const queue: Queue = withHold ? { hold: a, active: b, next: [c, d, e, first, last, a] }
      : { hold: null, active: a, next: [b, c, d, e, first, b] };
    for (const board of boards) for (const mode of ["empty", "all"] as const) {
      const search = (request: RecommendationCatalogSearch) => {
        if (request.source?.kind !== "cycle1-advanced-qb") return;
        pairs.add(first + last);
        expect(request.query.next).toEqual(queue.next.slice(0, withHold ? 3 : 4));
        for (const setup of request.catalog) {
          if (cycle1AdvancedQbMetaForSetup(setup)?.ref.transformRule === "fixed-left-srs-exception") fixedLeft.add(setup.id);
        }
      };
      const counts = comparePrograms({ ...queue, cycle: 1, board }, stageFRegistry, mode, 0, { search });
      expect(counts).toMatchObject({ stages: 1, searches: 2 });
      searches += counts.searches;
      stages += counts.stages;
    }
  }
  expect(pairs.size).toBe(42);
  expect(fixedLeft.size).toBeGreaterThan(0);
  console.info(`F1 Cycle 1 QB HOLD ${basis}: ${pairs.size} queues, ${stages} stages, ${searches} searches, ${fixedLeft.size} fixed-left forms.`);
}, 180_000);

test.each([
  ["Iox", ["I", "O"], 1], ["Ljx", ["L", "J"], 2], ["Tx", ["T"], 2], ["unsupported", ["S", "Z"], 0],
] as const)("F1 Cycle 8 %s preserves exact replacement routing and projected search order", (family, extras, baseSearches) => {
  let classes = 0;
  let stages = 0;
  let searches = 0;
  const reasons = new Set<string>();
  for (const extra of extras) for (const replaced of PIECES) {
    if (extra === replaced) continue;
    classes++;
    const rest = PIECES.filter((piece) => piece !== extra && piece !== replaced);
    const states = [[extra, extra, ...rest], [rest[0], extra, ...rest.slice(1).reverse(), extra, replaced]];
    for (const [hold, active, ...next] of states) for (const board of boards) for (const mode of ["empty", "all"] as const) {
      const counts = comparePrograms({ cycle: 1, hold, active, next, board, maxCandidates: 1_000 }, stageFRegistry, mode, 0, {
        search: (request) => {
          expect(request.setupCycle).toBe(8);
          expect(request.placeableNextCount).toBe(5);
          expect(request.query.next).toEqual(next);
        },
        stage: ({ candidates }) => {
          for (const candidate of candidates) for (const reason of candidate.reasons) reasons.add(reason);
        },
      });
      expect(counts.stages).toBe(1);
      expect(counts.searches).toBeGreaterThanOrEqual(baseSearches);
      if (family !== "Tx") expect(counts.searches).toBe(baseSearches);
      stages += counts.stages;
      searches += counts.searches;
    }
  }
  if (family === "Iox") {
    expect(reasons).toContain("The source marks this exact class as non-recommended.");
    expect(reasons).toContain("2L occurs with 33.33% source probability and proceeds to Cycle 5 TZ.");
    expect(reasons).toContain("2L occurs with 33.33% source probability and proceeds to Cycle 5 TS.");
  }
  console.info(`F1 Cycle 8 ${family}: ${classes} classes, ${classes * 2} queues, ${stages} stages, ${searches} searches.`);
}, 180_000);

test("F1 Cycle 1 and replacement keep matched empty searches and first selected bundles", () => {
  const standard = stageFRegistry.find(({ kind }) => kind === "structured")!;
  const qb = stageFRegistry.find((bundle) => bundle.kind === "cycle1-advanced-qb")!;
  const first = qb.policy.entries.find(({ orderedLastTwo }) => orderedLastTwo.join("") === "TZ")!;
  const draft = { ...qb, bundleId: "draft:matched-empty-qb",
    policy: { ...qb.policy, entries: [{ ...first, candidateGroups: [] }, first] } };
  const noMatch = { ...draft, policy: { ...draft.policy, entries: [] } };
  const normal: Queue = { hold: "I", active: "O", next: ["J", "L", "S", "T", "Z"] };
  const iox = stageFRegistry.find((bundle) => bundle.kind === "cycle8-iox" && bundle.extraPiece === "I")!;
  const ox = stageFRegistry.find((bundle) => bundle.kind === "cycle8-iox" && bundle.extraPiece === "O")!;
  const ljx = stageFRegistry.find((bundle) => bundle.kind === "cycle8-ljx")!;
  const tx = stageFRegistry.find((bundle) => bundle.kind === "cycle8-tx")!;
  const emptyIox = { ...iox, catalog: [], bundleId: "draft:empty-iox" };
  const emptyLjx = { ...ljx, catalog: [], bundleId: "draft:empty-ljx" };
  const emptyTx = { ...tx, catalog: [], bundleId: "draft:empty-tx" };
  const ioxQueue: Queue = { hold: "I", active: "I", next: ["O", "T", "J", "S", "Z", "L"] };
  const ljxQueue: Queue = { hold: "L", active: "L", next: ["I", "T", "J", "S", "Z", "O"] };
  const txQueue: Queue = { hold: "T", active: "T", next: ["J", "Z", "L", "O", "I", "S"] };
  const cases: [Queue, BundleRegistry, string[]][] = [
    [normal, [], []],
    [normal, [standard, noMatch], [standard.bundleId]],
    [normal, [standard, draft, qb], [draft.bundleId, qb.bundleId, standard.bundleId]],
    [ioxQueue, [ox, ljx, tx, standard], []],
    [ioxQueue, [ox, emptyIox, iox], [emptyIox.bundleId]],
    [ljxQueue, [tx, standard], []],
    [ljxQueue, [emptyLjx, ljx], [emptyLjx.bundleId, emptyLjx.bundleId]],
    [txQueue, [ljx, standard], []],
    [txQueue, [{ ...tx, active: false }, emptyTx, tx], [emptyTx.bundleId, emptyTx.bundleId]],
  ];
  let stages = 0;
  let searches = 0;
  for (const [queue, selected, expected] of cases) for (const board of boards) {
    for (const maxCandidates of [undefined, 0, 1, -1]) {
      const observed: string[] = [];
      const counts = comparePrograms({ ...queue, cycle: 1, board, maxCandidates, includeAllForms: true }, selected, "all", 0, {
        search: ({ source, catalog }) => {
          observed.push(source!.bundleId);
          if ([draft, emptyIox, emptyLjx, emptyTx].some(({ bundleId }) => bundleId === source?.bundleId)) {
            expect(catalog).toEqual([]);
          }
        },
      });
      expect(observed).toEqual(expected);
      stages += counts.stages;
      searches += counts.searches;
    }
  }
  console.info(`F1 selected bundles: ${cases.length} selections, ${stages} stages, ${searches} searches.`);
}, 180_000);

test("F1 Tx keeps the last QB/OQB metadata and resolves branches on real built plans", () => {
  const tx = stageFRegistry.find((bundle) => bundle.kind === "cycle8-tx")!;
  const { directQb, oqbPlans } = tx.policy.runtimePolicy;
  const [slot, seven] = oqbPlans;
  const lastDirect = { ...directQb[1], id: "selected:last-direct", postBuildHold: undefined };
  const lastOqb = { ...slot, id: "selected:last-oqb", branches: slot.branches.filter(({ fallback }) => !fallback) };
  const selected = { ...tx, bundleId: "draft:tx-last-matching-rule", policy: {
    ...tx.policy, runtimePolicy: { ...tx.policy.runtimePolicy, directQb: [...directQb, lastDirect], oqbPlans: [...oqbPlans, lastOqb] },
  } };
  const targets = new Set([...directQb.flatMap(({ setupIds }) => setupIds), ...oqbPlans.map(({ preconditionSetupId }) => preconditionSetupId)]);
  const direct: Queue = { hold: "T", active: "I", next: ["L", "T", "O", "J", "Z", "S"] };
  const slotState: Queue = { hold: "T", active: "T", next: ["J", "Z", "L", "O", "I", "S", "T", "O"] };
  const reflected: Queue = { hold: "T", active: "T", next: slotState.next.map(mirrorPiece) };
  const noBranch: Queue = { ...slotState, next: slotState.next.slice(0, 5) };
  const sevenState: Queue = { hold: "T", active: "T", next: ["L", "J", "O", "Z", "I", "S", "T", "O"] };
  const cases = [
    [direct, selected, lastDirect.id, "direct"],
    [slotState, tx, slot.id, "next-bag-s"],
    [reflected, tx, slot.id, "next-bag-s"],
    [noBranch, tx, slot.id, "other"],
    [slotState, selected, lastOqb.id, "next-bag-s"],
    [noBranch, selected, lastOqb.id, null],
    [sevenState, tx, seven.id, "to-iz-xyo"],
  ] as const;
  let stages = 0;
  let searches = 0;
  for (const [queue, bundle, ruleId, branchId] of cases) for (const includePendingOqb of [false, true]) {
    const query: SetupQuery = { ...queue, cycle: 1, board: empty, includePendingOqb, includeAllForms: true };
    const counts = comparePrograms(query, [bundle], "all", 0, {
      respond: (request, annotations, mode, salt) => fakeSearch(request, annotations, mode, salt).flatMap((candidate) => {
        if (!targets.has(canonicalSourceSetupId(candidate.setup))) return [];
        const { board, active, hold, next } = request.query;
        const plan = findBuildPlan(candidate.setup, board, active, hold, next, true, request.placeableNextCount);
        return plan ? [{ ...candidate, plan }] : [];
      }),
      stage: ({ candidates }) => {
        const candidate = candidates.find(({ policy }) => policy?.ruleId === ruleId);
        const expected = includePendingOqb && branchId !== "direct" ? "precondition" : branchId;
        expect(candidate?.policy?.branchId ?? null, `${ruleId}/${query.next.join("")}`).toBe(expected);
      },
    });
    stages += counts.stages;
    searches += counts.searches;
  }
  console.info(`F1 Tx built plans: ${cases.length} cases, ${stages} stages, ${searches} searches.`);
}, 180_000);

type Queue = Pick<SetupQuery, "hold" | "active" | "next">;
function recordQueue(queues: Map<string, Queue>, hold: Piece | null, active: Piece, next: Piece[]) {
  queues.set(`${hold ?? "-"}/${active}/${next.join("")}`, { hold, active, next });
}

function enumerateCycle2(oisz: boolean) {
  const pools = new Set(permutations.map((bag) => sortedSignature(bag.slice(0, 4))));
  const prefixes = [...new Set(permutations.map((bag) => bag.slice(0, 3).join("")))].map((prefix) => [...prefix] as Piece[]);
  const queues = new Map<string, Queue>();
  let coveredPools = 0;
  for (const pool of pools) {
    if ((pool === "IOSZ") !== oisz) continue;
    coveredPools++;
    const orders = orderedBags([], [...pool] as Piece[]);
    // The converter already checks the full cross-product. Keep it for OISZ,
    // and rotate build order through every ordered prefix for the other pools.
    for (const [index, prefix] of prefixes.entries()) {
      for (const [hold, active, a, b] of oisz ? orders : [orders[index % orders.length]]) {
        recordQueue(queues, hold, active, [a, b, ...prefix]);
      }
    }
    for (const [index, [a, b, c, d]] of orders.entries()) {
      const prefix = prefixes[index];
      const extra = PIECES.find((piece) => !prefix.includes(piece))!;
      const withHold = [c, d, ...prefix, extra];
      const noHold = [b, c, d, ...prefix];
      for (let length = 0; length <= 6; length++) {
        recordQueue(queues, null, a, noHold.slice(0, length));
        if (length !== 5) recordQueue(queues, a, b, withHold.slice(0, length));
      }
      recordQueue(queues, a, b, [c, d, prefix[0], prefix[0], prefix[1]]);
      recordQueue(queues, a, b, [c, c, ...prefix]);
    }
  }
  return { pools: coveredPools, queues };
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

function comparePrograms(
  query: SetupQuery, selected: BundleRegistry, mode: ResponseMode, salt: number,
  { search, stage, respond = fakeSearch }: {
    search?: (search: RecommendationCatalogSearch) => void;
    stage?: (result: StagedRecommendationResult) => void;
    respond?: typeof fakeSearch;
  } = {},
) {
  const legacy = legacyRecommendationProgram(query, selected);
  const recipe = recommendationProgram(query, selected);
  let old = legacy.next();
  let next = recipe.next();
  const counts = { searches: 0, stages: 0, oqb: 0, advanced: 0, qb: 0, priorityQb: 0 };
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
      if (query.cycle === 1 || query.cycle === 2 || query.cycle === 5 || query.cycle === 7) {
        deepStrictEqual(newSearch.policy, oldSearch.policy, label);
        deepStrictEqual(newSearch.policyPrefix, oldSearch.policyPrefix, label);
        if (query.cycle === 1) deepStrictEqual(newSearch.policyCatalog === oldSearch.policyCatalog, true, label);
        else deepStrictEqual(newSearch.policyCatalog?.map(({ id }) => id), oldSearch.policyCatalog?.map(({ id }) => id), label);
      }
      if (query.cycle === 7 || (query.cycle === 1 && oldSearch.scoreForSetup)) {
        deepStrictEqual(newSearch.catalog, oldSearch.catalog, label);
        deepStrictEqual(newSearch.catalog.map((setup) => newSearch.scoreForSetup?.(setup)),
          oldSearch.catalog.map((setup) => oldSearch.scoreForSetup?.(setup)), label);
      }
      if (query.cycle === 7) {
        if (oldSearch.source?.kind === "cycle7-qb" || oldSearch.source?.kind === "cycle7-2plus2-qb") {
          expect(newSearch.query).toBe(query);
        }
      }
      search?.(oldSearch);
      counts.searches++;
      if (oldSearch.source?.kind === "cycle4-no-sz-oqb") counts.oqb++;
      if (oldSearch.source?.kind === "cycle5-advanced") counts.advanced++;
      if (oldSearch.source?.kind === "cycle2-qb") {
        counts.qb++;
        if (counts.stages === 0) counts.priorityQb++;
        deepStrictEqual(newSearch.catalog.map((setup) => [setup.priority, setup.recommendationGroup]),
          oldSearch.catalog.map((setup) => [setup.priority, setup.recommendationGroup]), label);
      }
      old = legacy.next(respond(oldSearch, oldAnnotations, mode, salt));
      next = recipe.next(respond(newSearch, newAnnotations, mode, salt));
    } else if (old.value.type === "stage" && next.value.type === "stage") {
      deepStrictEqual(stageFields(next.value.result), stageFields(old.value.result), label);
      stage?.(next.value.result);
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
      score: [annotation?.preferred ? -1 : 0, ...(search.scoreForSetup?.(effectiveSetup) ?? candidateScore(effectiveSetup))],
      reasons: annotation ? [annotation.reason] : [],
      policy: annotation ? { ruleId: annotation.ruleId, branchId: annotation.branchId, preferred: annotation.preferred } : undefined,
      recommendationSource: search.source,
      autoSelect: search.query.cycle === 7 ? undefined : false,
    }];
  });
}

function candidateFields(candidates: SetupCandidate[]) {
  return candidates.map(({ setup, score, policy, reasons, qbCondition, qbSaveTargets, recommendationLabel, postBuildAvailability,
    recommendationSource, autoSelect, goodCycle8EntryRate, goodSavePercent }) => ({
    id: setup.id, solveRate: setup.solveRate, bestsave: setup.bestsave, score, policy, reasons, qbCondition,
    qbSaveTargets, recommendationLabel, postBuildAvailability, recommendationSource,
    ...(setup.cycle === 7 ? { displayName: setup.displayName, autoSelect, goodCycle8EntryRate, goodSavePercent } : {}),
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

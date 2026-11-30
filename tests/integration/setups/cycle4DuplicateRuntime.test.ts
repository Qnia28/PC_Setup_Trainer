import { describe, expect, it } from "vitest";
import { searchDictionaryClass } from "../../../src/dictionary/classSearch";
import { projectCycle4DuplicateDictionarySource } from "../../../src/dictionary/cycle4Duplicate";
import { searchedEntries } from "../../../src/dictionary/model";
import { parseDictionarySearch } from "../../../src/dictionary/searchInput";
import { createBoard, placeCells } from "../../../src/engine/board";
import { createGameState, GameSession } from "../../../src/engine/game";
import { spawnPiece } from "../../../src/engine/pieces";
import type { Piece } from "../../../src/engine/types";
import { visibleSetupShadowCells } from "../../../src/render/canvas";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import { mirrorSetup } from "../../../src/setups/mirror";
import { oqbContinuationCandidates, oqbPoliciesForRegistry, resolveOqbProgress } from "../../../src/setups/oqbProgress";
import { queryCatalog, querySetups, type SetupCandidate, type SetupQuery, type StagedRecommendationResult } from "../../../src/setups/query";
import { promotedRegistry, selectPromotedFile } from "../../../src/setups/registry/promoted";
import type { BundleOf, BundleRegistry } from "../../../src/setups/registry/types";
import { queueViewFor } from "../../../src/setups/view/queueView";

const tPath = "cycle-4-duplicate-t-setups.json";
const primaryId = "cycle4-duplicate-t-002-f000";
const sharedId = "cycle4-duplicate-t-003-f000";
const importedId = "cycle4-duplicate-t-normal-fabc835c310d17acd3b8-f0";
const tRule = (suffix: string) => `cycle4-duplicate-t-rule-${suffix}`;

function route(classKey: string, ...orders: number[]): BundleOf<"cycle4-duplicate"> {
  const bundle = promotedRegistry().find((bundle): bundle is BundleOf<"cycle4-duplicate"> =>
    bundle.kind === "cycle4-duplicate" && bundle.route.classKey === classKey)!;
  return { ...bundle, active: true, policy: {
    ...bundle.policy, entries: bundle.policy.entries.filter(({ sourceOrder }) => orders.includes(sourceOrder)),
  } };
}

function query(hold: Piece | null, active: Piece, next: string, board = createBoard()): SetupQuery {
  return { cycle: 4, hold, active, next: [...next] as Piece[], board };
}

function rules(candidates: SetupCandidate[]) {
  return candidates.map(({ policy }) => policy?.ruleId);
}

describe("Cycle 4 duplicate recommendations", () => {
  it("offers ordinary starts while a QB waits for F1", () => {
    const bundles = [route("IOSTT", 2, 3, 8)];
    expect(rules(querySetups(query("T", "T", "OSI"), bundles))).toEqual([tRule("003-f000")]);
    expect(rules(querySetups(query("T", "T", "OSIJ"), bundles))).toEqual([tRule("003-f000"), tRule("008-f000")]);
  });

  it("decides an F1-only proof but waits for F2 when the prefix is ambiguous", () => {
    const bundles = [route("IOSTT", 2, 3, 4, 8)];
    const recommendations = (following: string) => rules(querySetups(query("T", "T", `OSI${following}`), bundles));
    expect(recommendations("J")).toEqual([tRule("003-f000"), tRule("008-f000")]);
    expect(recommendations("O")).toEqual([tRule("003-f000")]);
    expect(recommendations("OS")).toEqual([tRule("003-f000"), tRule("008-f000")]);
    expect(recommendations("OT")).toEqual([tRule("003-f000"), tRule("004-f000")]);
    expect(rules(querySetups(query(null, "T", "TOSIO"), bundles))).toEqual([tRule("003-f000")]);
    expect(rules(querySetups(query(null, "T", "TOSIOS"), bundles))).toEqual([tRule("003-f000"), tRule("008-f000")]);
  });

  it("reflects the conditions and geometry once for IOTTZ", () => {
    const bundles = [route("IOTTZ", 6)];
    const original = bundles[0].catalog.find(({ id }) => id === sharedId)!;
    const [candidate] = querySetups(query("T", "I", "OZTIZ"), bundles);
    expect(candidate.setup).toMatchObject({ id: `${sharedId}--mirror`, placements: mirrorSetup(original).placements });
    expect(candidate.qbCondition).toBe("Following bag: IZ / ZI");
    expect(querySetups(query("T", "I", "OZTIS"), bundles)).toEqual([]);
  });

  it("uses observed J/S order for TTLJS, without guessing the order of start HOLD", () => {
    const bundles = [route("JLSTT", 31, 34)];
    expect(rules(querySetups(query("T", "T", "JLSOZ"), bundles))).toEqual([tRule("031-f000")]);
    expect(rules(querySetups(query("T", "T", "SLJOZ"), bundles))).toEqual([tRule("034-f000")]);
    expect(querySetups(query("J", "T", "SLTOZ"), bundles)).toEqual([]);
  });

  it("applies the #2 guard to #6/#8 without suppressing or rerating #3", () => {
    const bundle = route("IOSTT", 2, 3, 6, 8);
    // #2 covers this cell; #3 and the shared QB forms do not.
    const blocked = placeCells(createBoard(), [{ x: 9, y: 2 }], "Z");
    const results = (following: string, board = createBoard()) =>
      querySetups(query("T", "I", `OST${following}`, board), [bundle]);
    for (const [following, guardedRule] of [["IS", "006-f000"], ["JL", "008-f001"]]) {
      const direct = { id: sharedId, solveRate: 99.7 };
      expect(results(following).filter(({ setup }) => setup.id === sharedId)).toMatchObject([
        { setup: direct, policy: { ruleId: tRule("003-f000") } },
      ]);
      expect(results(following).some(({ setup }) => setup.id === primaryId)).toBe(true);
      const withoutPrimary = results(following, blocked);
      expect(withoutPrimary.some(({ setup }) => setup.id === primaryId)).toBe(false);
      expect(withoutPrimary.filter(({ setup }) => setup.id === sharedId)).toMatchObject([
        { setup: direct, policy: { ruleId: tRule("003-f000") } },
      ]);

      // Keep #3's geometry-level rate in the projection, but make that entry ineligible.
      const qbOnly: typeof bundle = { ...bundle, policy: { ...bundle.policy, entries: bundle.policy.entries.map((entry) =>
        entry.id === tRule("003-f000") && entry.kind === "direct" ? {
          ...entry, when: { op: "prefix-in", window: { base: "following-bag", length: 1 }, values: ["Z"] },
        } : entry) } };
      const qbQuery = query("T", "I", `OST${following}`);
      expect(querySetups(qbQuery, [qbOnly]).some(({ setup }) => setup.id === sharedId)).toBe(false);
      const qb = querySetups({ ...qbQuery, board: blocked }, [qbOnly]).find(({ setup }) => setup.id === sharedId)!;
      expect(qb.policy?.ruleId).toBe(tRule(guardedRule));
      expect(qb.setup.solveRate).toBeUndefined();
      expect(qb.reasons.join(" ")).not.toContain("99.7");
    }
  });

  it("breaks physical matches by known rate before source order, but discards guarded matches first", () => {
    const bundle = route("IOSTT", 2, 3, 6);
    const reassigned: typeof bundle = { ...bundle, policy: { ...bundle.policy, metrics: bundle.policy.metrics.map((metric) =>
      metric.setupId === sharedId ? { ...metric, entryIds: [tRule("006-f000")] } : metric) } };
    const state = query("T", "I", "OSTIS");
    const [primary, shared] = querySetups(state, [reassigned]);
    expect(primary.setup.id).toBe(primaryId);
    expect(shared.policy?.ruleId).toBe(tRule("003-f000"));
    expect(shared.setup.solveRate).toBeUndefined();
    const blocked = placeCells(createBoard(), [{ x: 9, y: 2 }], "Z");
    expect(querySetups({ ...state, board: blocked }, [reassigned])).toMatchObject([
      { setup: { id: sharedId, solveRate: 99.7 }, policy: { ruleId: tRule("006-f000") } },
    ]);
  });

  it("offers a computed import with its computed rate only in its exact key", () => {
    const drawn = route("IOSTT", 69);
    const reflected = { ...route("IOTTZ"), policy: drawn.policy };
    const [candidate] = querySetups(query("T", "T", "OSIJ"), [drawn, reflected]);
    expect(candidate.setup).toMatchObject({ id: importedId, solveRate: 92.96, pieceSignature: ["O", "S", "T", "T"] });
    expect(candidate.reasons).toContain("SFinder-computed PC rate: 92.96%.");
    const other = query("T", "T", "OZIJ");
    expect(queryCatalog([mirrorSetup(candidate.setup)], other)).toHaveLength(1);
    expect(querySetups(other, [drawn, reflected])).toEqual([]);
  });

  it("offers only the OQB opener without F1", () => {
    const opener = route("IOOST", 3);
    const [candidate] = querySetups(query("O", "O", "IST"), [opener]);
    expect(candidate).toMatchObject({
      setup: { id: "cycle4-duplicate-o-003-f000", pieceSignature: ["O"] },
      policy: { ruleId: "IOOST:cycle4-duplicate-o-rule-003-f000", branchId: "precondition", preferred: true },
      cycle4DuplicateOqb: { startPlaceableNextCount: 3 },
    });
    expect(candidate.reasons).toContain("Build the opener, then read the following three pieces after one placement.");
  });

  it("uses the active IOSTT route and never falls back to standard or No SZ tiers when it is missing or inactive", async () => {
    const bundle = route("IOSTT", 3);
    const standard: BundleOf<"structured"> = { kind: "structured", cycle: 4, active: true, bundleId: "decoy",
      catalog: bundle.catalog.filter(({ id }) => id === sharedId) };
    const noSz = promotedRegistry().find(({ kind }) => kind === "cycle4-no-sz-oqb")!;
    const state = query("T", "I", "OSTIS");
    expect(queryCatalog(standard.catalog, state)).toHaveLength(1);
    const ids = querySetups(state).map(({ setup }) => setup.id);
    expect(ids).toEqual(expect.arrayContaining([primaryId, sharedId, importedId]));
    for (const registry of [[standard, noSz], [standard, noSz, { ...bundle, active: false }]]) {
      expect(querySetups(state, registry)).toEqual([]);
      expect(await stages(state, registry)).toEqual([
        { stage: "primary", candidates: [], preferredCandidateId: null, complete: true },
      ]);
    }
    const selected = selectPromotedFile(tPath).find((candidate) =>
      candidate.kind === "cycle4-duplicate" && candidate.route.classKey === "IOSTT")!;
    expect(querySetups(state, [selected]).find(({ setup }) => setup.id === sharedId)?.recommendationSource)
      .toEqual({ bundleId: `promoted:${tPath}`, kind: "cycle4-duplicate" });
  });

  it("preserves distinct Cycle 4 recommendations, including No SZ OQB and staged preferred IDs", async () => {
    const state = query("O", "T", "IJLIJ");
    const distinct = promotedRegistry().filter(({ cycle, kind }) => cycle === 4 && kind !== "cycle4-duplicate");
    const baseline = querySetups(state, distinct);
    expect(baseline.some(({ qbCondition }) => qbCondition === "No SZ OQB")).toBe(true);
    const withDuplicate = [...distinct, route("IOSTT", 2, 3, 6)];
    expect(querySetups(state, withDuplicate)).toEqual(baseline);
    expect(await stages(state, withDuplicate)).toEqual(await stages(state, distinct));
  });

  it.each(["OOSJL", "TOSJL"])("does not classify or recommend a two-pair/triple pool (%s)", (next) => {
    const state = query("T", "T", next);
    expect(queueViewFor(state)?.classKey).toBeUndefined();
    expect(querySetups(state, [route("IOSTT", 3)])).toEqual([]);
  });
});

describe("Cycle 4 duplicate dictionary", () => {
  it("keeps per-entry rates and reflected condition labels for the exact class", () => {
    const drawn = route("IOSTT", 3, 6);
    const reflected = route("IOTTZ", 3, 6);
    const bundles = [drawn, reflected];
    const entries = projectCycle4DuplicateDictionarySource(tPath, bundles);
    expect(entries.map(({ planId, forms }) => [planId, forms.map(({ solveRate }) => solveRate)])).toEqual([
      [tRule("003-f000"), [99.7, 99.7]], [tRule("006-f000"), [undefined, undefined]],
    ]);
    const input = parseDictionarySearch(4, "TTOIZ");
    if (input.kind !== "class") throw new Error("Expected class input");
    const matches = searchDictionaryClass(entries, input, bundles);
    expect(matches.map(({ forms }) => forms.map(({ id }) => id))).toEqual([[`${sharedId}--mirror`], [`${sharedId}--mirror`]]);
    expect(matches[1].conditions).toEqual([`${matches[1].title} · Following bag: IZ / ZI`]);
    expect(searchDictionaryClass(entries, input, [drawn, { ...reflected, active: false }])).toEqual([]);
  });

  it("lists the OQB opener, not its continuation shadows", () => {
    const bundles = [route("IOOST", 3)];
    const entries = projectCycle4DuplicateDictionarySource(bundles[0].sourcePath, bundles);
    expect(entries).toMatchObject([
      { kind: "OQB", forms: [{ id: "cycle4-duplicate-o-003-f000" }], branches: [] },
    ]);
    const matches = searchedEntries(entries, querySetups(query("O", "O", "ISTTO"), bundles));
    expect(matches).toMatchObject([{ key: entries[0].key, kind: "OQB", observation: entries[0].observation }]);
  });
});

describe("Cycle 4 duplicate OQB progress", () => {
  const locked = { piecesLockedSinceLastPc: 1, linesSinceLastPc: 0 };
  const openerBoard = ({ setup: { placements: [{ piece, cells }] } }: SetupCandidate) =>
    placeCells(createBoard(), cells, piece);

  it("keeps an empty-HOLD opener pending until a real HOLD draw, then freezes the selected branch", () => {
    const registry = [route("IOOST", 3)];
    const plans = oqbPoliciesForRegistry(registry);
    const initial = createGameState("oqb");
    const game = new GameSession({ ...initial, active: spawnPiece("O"),
      run: { ...initial.run, cycle: 4 }, bag: { ...initial.bag, queue: [..."OISTTOIJLZS"] as Piece[] } });
    const liveQuery = () => {
      const { active, hold, bag, board } = game.state;
      return query(hold, active.piece, bag.queue.slice(0, 5).join(""), board);
    };
    const [selectedCandidate] = querySetups(liveQuery(), registry);
    const resolve = () => resolveOqbProgress({ selectedCandidate, query: liveQuery(), run: game.state.run, plans });
    expect(selectedCandidate.cycle4DuplicateOqb).toEqual({ startPlaceableNextCount: 4 });
    expect(resolve()).toMatchObject({ status: "precondition" });
    for (let move = 0; move < 4; move++) expect(game.dispatch("moveLeft")).toBe(true);
    expect(game.dispatch("hardDrop")).toBe(true);
    const pending = resolve();
    expect(pending).toMatchObject({ status: "pending", stage: "checkpoint", progress: {
      completedPlacements: 1, checkpointPlacements: 1,
    }, instruction: "Waiting for the following three pieces" });
    expect(pending).not.toHaveProperty("branchId");
    expect(oqbContinuationCandidates(pending)).toEqual([]);

    expect(game.dispatch("hold")).toBe(true);
    expect(game.state.run.piecesLockedSinceLastPc).toBe(1);
    const result = resolve();
    const branchId = "cycle4-duplicate-o-003-f000-special";
    expect(result).toMatchObject({ status: "continuation", branchId,
      observation: { kind: "sequence", source: "cycle4-duplicate-following-three", pieces: ["T", "O", "I"] },
      continuations: [{ setup: { id: "cycle4-duplicate-o-004-f000", geometryKind: "solution-shadow" } }] });
    const [continuation] = oqbContinuationCandidates(result);
    expect(continuation.plan.steps).toEqual([]);
    expect(visibleSetupShadowCells(game.state, continuation.setup)).toHaveLength(12);
    expect(resolveOqbProgress({ selectedCandidate: continuation, plans, run: locked,
      query: query("O", "I", "STOSZ", game.state.board) })).toMatchObject({ status: "terminal", branchId });
    expect(game.dispatch("undo")).toBe(true);
    expect(resolve()).toMatchObject({ status: "precondition" });
  });

  it.each([
    ["IIOST", 4, "I", "OSTOJ", "STOJZ", "special", "cycle4-duplicate-i-005-f000"],
    ["LLOST", 4, "L", "OSTOZ", "STOZI", "other", "cycle4-duplicate-lj-006-f000"],
    ["LLOTZ", 8, "L", "OTZOL", "TZOLS", "special", "cycle4-duplicate-lj-009-f000"],
    ["JJOST", 8, "J", "OTSOJ", "TSOJZ", "special", "cycle4-duplicate-lj-009-f000--mirror"],
    ["IOOST", 3, "O", "ISTOS", "STOSZ", "other", "cycle4-duplicate-o-005-f000"],
  ] as const)("resolves %s with occupied HOLD and preserves the observed orientation",
    (classKey, order, piece, startNext, liveNext, branch, targetId) => {
      const registry = [route(classKey, order)];
      const [selectedCandidate] = querySetups(query(piece, piece, startNext), registry);
      expect(selectedCandidate.cycle4DuplicateOqb).toEqual({ startPlaceableNextCount: 3 });
      const result = resolveOqbProgress({ selectedCandidate, plans: oqbPoliciesForRegistry(registry), run: locked,
        query: query(piece, startNext[0] as Piece, liveNext, openerBoard(selectedCandidate)) });
      const source = registry[0].catalog.find(({ id }) => id === targetId.replace(/--mirror$/, ""))!;
      const branchId = `${selectedCandidate.setup.id.replace(/--mirror$/, "")}-${branch}`;
      expect(result).toMatchObject({
        status: "continuation", branchId, planId: selectedCandidate.policy!.ruleId,
        observation: { pieces: [...liveNext.slice(2)] },
        continuations: [{ setup: { id: targetId,
          placements: targetId.endsWith("--mirror") ? mirrorSetup(source).placements : source.placements } }],
      });
      expect(oqbContinuationCandidates(result)).toMatchObject([{ policy: { branchId, preferred: true } }]);
    });

  it("requires the exact active plan, opener board, cursor and one lock without a line clear", () => {
    const bundle = route("IOOST", 3);
    const planId = "IOOST:cycle4-duplicate-o-rule-003-f000";
    const selectedCandidate = querySetups(query(null, "O", "OISTT")).find(({ policy }) => policy?.ruleId === planId)!;
    const plans = oqbPoliciesForRegistry([bundle]);
    const board = openerBoard(selectedCandidate);
    const input = { selectedCandidate, query: query(null, "O", "ISTTO", board), run: locked, plans };
    expect(oqbPoliciesForRegistry([{ ...bundle, active: false }])).toEqual([]);
    expect(resolveOqbProgress({ ...input, plans: plans.map((plan) => ({ ...plan, active: false })) }))
      .toMatchObject({ status: "no-follow-up" });
    expect(resolveOqbProgress({ ...input, plans: undefined })).toMatchObject({
      status: "pending", stage: "checkpoint", planId,
    });
    expect(resolveOqbProgress({ ...input, selectedCandidate: { ...selectedCandidate, policy: undefined },
      planId })).toMatchObject({ status: "no-follow-up" });
    expect(resolveOqbProgress({ ...input, selectedCandidate: { ...selectedCandidate, cycle4DuplicateOqb: undefined } }))
      .toMatchObject({ status: "unresolved", reason: "cycle4-duplicate-oqb-invalid-cursor" });
    expect(resolveOqbProgress({ ...input, query: { ...input.query, board: placeCells(board, [{ x: 9, y: 0 }], "I") } }))
      .toMatchObject({ status: "unresolved", reason: "board-outside-setup" });
    for (const run of [{ ...locked, piecesLockedSinceLastPc: 2 }, { ...locked, linesSinceLastPc: 1 }]) {
      expect(resolveOqbProgress({ ...input, run })).toMatchObject({ status: "unresolved", reason: "cycle4-duplicate-oqb-invalid-lock" });
    }
  });
});

async function stages(state: SetupQuery, registry: BundleRegistry) {
  const output: StagedRecommendationResult[] = [];
  await querySetupsStagedCooperative(state, { onNode() {} }, (stage) => output.push(stage), registry);
  return output;
}

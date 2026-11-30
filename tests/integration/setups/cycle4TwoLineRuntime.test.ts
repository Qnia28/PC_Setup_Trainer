import { describe, expect, it } from "vitest";
import { projectCycle4DuplicateDictionarySource } from "../../../src/dictionary/cycle4Duplicate";
import { searchDictionaryClass } from "../../../src/dictionary/classSearch";
import { parseDictionarySearch } from "../../../src/dictionary/searchInput";
import { createBoard, isBoardEmpty, lockPiece } from "../../../src/engine/board";
import { createGameState, GameSession } from "../../../src/engine/game";
import { spawnPiece } from "../../../src/engine/pieces";
import type { GameState, Piece } from "../../../src/engine/types";
import { buildReplaySetupRecommendationResult } from "../../../src/replay/setupRecommendations";
import { querySetupsStagedCooperative } from "../../../src/setups/cooperativeQuery";
import { cycle1QueueContext, displayCycleForQuery } from "../../../src/setups/cycle1Context";
import { mirrorSetup } from "../../../src/setups/mirror";
import { PlacementSearch } from "../../../src/setups/placementSearch";
import { querySetups, recommendationProgram, type SetupCandidate, type SetupQuery } from "../../../src/setups/query";
import { promotedRegistry } from "../../../src/setups/registry/promoted";
import type { BundleOf } from "../../../src/setups/registry/types";

function route(classKey: string, ...orders: number[]): BundleOf<"cycle4-duplicate"> {
  const bundle = promotedRegistry().find((item): item is BundleOf<"cycle4-duplicate"> =>
    item.kind === "cycle4-duplicate" && item.route.classKey === classKey)!;
  return { ...bundle, active: true, policy: {
    ...bundle.policy, entries: bundle.policy.entries.filter(({ sourceOrder }) => orders.includes(sourceOrder)),
  } };
}

function query(hold: Piece | null, active: Piece, next: string): SetupQuery {
  return { cycle: 4, board: createBoard(), hold, active, next: [...next] as Piece[] };
}

function visibleQuery({ board, run, active, hold, bag }: GameState): SetupQuery {
  return { cycle: run.cycle, board, active: active.piece, hold, next: bag.queue.slice(0, 5) };
}

// Replay the recommended IDs and HOLD actions through the real GameSession.
function replay(start: SetupQuery, candidate: SetupCandidate, parkF1 = false) {
  const initial = createGameState("cycle4-two-line");
  const game = new GameSession(initial.seed);
  game.loadState({ ...initial,
    active: spawnPiece(start.active), hold: start.hold, bag: { ...initial.bag, queue: start.next },
    run: { ...initial.run, cycle: 4 },
  });
  const f1Slot = start.hold === null ? 4 : 3;
  let nextSlot = 0;
  let activeSlot = -1;
  let holdSlot = start.hold === null ? null : -2;
  const lockedSlots: number[] = [];
  let parkedF1 = false;
  let originalRows = [0, 1];
  const clears: number[] = [];
  const hold = () => {
    const token = activeSlot;
    activeSlot = holdSlot ?? nextSlot++;
    holdSlot = token;
    expect(game.dispatch("hold")).toBe(true);
  };
  for (const step of candidate.plan.steps) {
    expect(game.state.active.piece).toBe(step.piece);
    if (step.action === "hold") { hold(); continue; }
    if (parkF1 && activeSlot === f1Slot) {
      hold();
      expect(holdSlot).toBe(f1Slot);
      hold();
      expect(activeSlot).toBe(f1Slot);
      parkedF1 = true;
    }
    const placement = candidate.setup.placements.find(({ id }) => id === step.placementId)!;
    const graph = new PlacementSearch(game.state.board, step.piece);
    const targets = graph.targets({ ...placement, cells: placement.cells.map(({ x, y }) => ({ x, y: originalRows.indexOf(y) })) });
    while (!graph.reached(targets) && !graph.exhausted) graph.step();
    const pose = graph.reachedPlacement(targets);
    expect(pose).toBeDefined();
    const locked = lockPiece(game.state.board, pose!);
    const kept = originalRows.filter((_, row) => locked[row].some(cell => cell === null));
    clears.push(originalRows.length - kept.length);
    originalRows = kept;
    lockedSlots.push(activeSlot);
    activeSlot = nextSlot++;
    game.state = { ...game.state, active: pose! };
    expect(game.dispatch("hardDrop")).toBe(true);
  }
  expect(game.placementHistory.eventLog()).toHaveLength(5);
  expect(game.state.active.piece).toBe(start.next[activeSlot]);
  expect(game.state.run).toMatchObject({ cycle: 1, pcCount: 1, status: "playing" });
  expect(isBoardEmpty(game.state.board)).toBe(true);
  expect(clears.reduce((sum, lines) => sum + lines, 0)).toBe(2);
  return { state: game.state, clears, lockedSlots, holdSlot, parkedF1 };
}

describe("Cycle 4 two-line PC", () => {
  it("offers OOILJ #15 at 100% 2L and plays through an intermediate clear to normal Cycle 1", async () => {
    const bundle = route("IJLOO", 15);
    const start = query("O", "I", "JLOTIJLOSZ");
    const [candidate] = querySetups({ ...start, next: start.next.slice(0, 3) }, [bundle]);
    expect(candidate).toMatchObject({
      setup: { id: "cycle4-duplicate-o-015-f000" }, autoSelect: false,
      cycle4TwoLinePc: { probabilityPercent: 100, lineCount: 2, next: { cycle: 1 } },
      recommendationLabel: expect.stringContaining("2L → Cycle 1"),
    });
    expect(candidate.setup.solveRate).toBeUndefined();
    const preview = { ...start, next: start.next.slice(0, 5) };
    const [visible] = querySetups(preview, [bundle]);
    const { state, clears, lockedSlots, holdSlot } = replay(start, visible);
    expect(clears).toEqual([0, 0, 0, 1, 1]);
    expect([...lockedSlots].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
    expect(holdSlot).toBe(3);
    expect([state.hold, state.active.piece, ...state.bag.queue.slice(0, 5)]).toEqual(start.next.slice(3, 10));
    expect(displayCycleForQuery(visibleQuery(state))).toBe(1);
    expect(cycle1QueueContext(visibleQuery(state))?.classificationMode).toBe("normal-seven-bag");
    await querySetupsStagedCooperative(preview, { onNode() {} }, (stage) =>
      expect(stage).toMatchObject({ candidates: [visible], preferredCandidateId: null, complete: true }), [bundle]);
  });

  it("consumes the exact IIOLJ #16 F1 token through HOLD and retains a current I for Cycle 8 I>O", () => {
    const bundle = route("IIJLO", 16);
    const start = query("I", "I", "JLOOIJLSTZ");
    const [candidate] = querySetups({ ...start, next: start.next.slice(0, 4) }, [bundle]);
    expect(candidate).toMatchObject({ autoSelect: false,
      cycle4TwoLinePc: { next: { cycle: 8, extraPiece: "I", replacedPiece: "O" } },
      recommendationLabel: expect.stringContaining("2L → Cycle 8 I>O"),
    });
    expect(candidate.cycle4TwoLinePc?.probabilityPercent).toBeUndefined();
    const { state, lockedSlots, holdSlot, parkedF1 } = replay(start, candidate, true);
    expect(parkedF1).toBe(true);
    expect([...lockedSlots].sort((a, b) => a - b)).toEqual([-1, 0, 1, 2, 3]);
    expect(holdSlot).toBe(-2);
    expect(state.hold).toBe("I");
    expect([state.active.piece, ...state.bag.queue.slice(0, 5)]).toEqual(start.next.slice(4, 10));
    expect(displayCycleForQuery(visibleQuery(state))).toBe(8);
    expect(cycle1QueueContext(visibleQuery(state))?.replacement?.label).toBe("I>O");
  });

  it("requires F1 itself: an unseen or nonmatching F1 cannot be rescued by a matching F2", () => {
    const bundle = route("IIJLO", 16);
    expect(querySetups(query("I", "I", "JLO"), [bundle])).toEqual([]);
    expect(querySetups(query("I", "I", "JLOIO"), [bundle])).toEqual([]);
    expect(querySetups(query(null, "I", "IJLO"), [bundle])).toEqual([]);
    expect(querySetups(query(null, "I", "IJLOO"), [bundle])).toMatchObject([
      { cycle4TwoLinePc: { next: { cycle: 8, extraPiece: "I", replacedPiece: "O" } } },
    ]);
  });

  it("projects the text-only OOTIL trigger and the reflected OOTIJ trigger once", () => {
    const bundles = [route("ILOOT", 62), route("IJOOT", 62)];
    const [drawn] = querySetups(query("O", "I", "LOTJI"), bundles);
    const [mirrored] = querySetups(query("O", "I", "JOTLI"), bundles);
    expect(drawn.recommendationLabel).toContain("2L → Cycle 8 T>J");
    expect(mirrored.recommendationLabel).toContain("2L → Cycle 8 T>L");
    expect(mirrored.setup.placements).toEqual(mirrorSetup(drawn.setup).placements);
    expect(querySetups(query("O", "I", "JOTJL"), bundles)).toEqual([]);
    const { state, lockedSlots } = replay(query("O", "I", "LOTJILOSTZ"), drawn);
    // F2 is another I of the same type as the current I. Only the current I can lock.
    expect(lockedSlots).toContain(-1);
    expect(lockedSlots).toContain(3);
    expect(lockedSlots).not.toContain(4);
    expect(cycle1QueueContext(visibleQuery(state))?.replacement?.label).toBe("T>J");

    const entries = projectCycle4DuplicateDictionarySource(bundles[0].sourcePath, bundles);
    const input = parseDictionarySearch(4, "OOTIJ");
    if (input.kind !== "class") throw new Error("Expected class search");
    expect(searchDictionaryClass(entries, input, bundles)).toMatchObject([{
      kind: "2L", forms: [{ id: mirrored.setup.id, solveRate: undefined }],
      conditions: [expect.stringContaining("2L → Cycle 8 T>L")],
    }]);
  });

  it("keeps the 4L ranked results, cap and preferred ID, and extends only the 2L search", async () => {
    const start = { ...query("O", "I", "LOTJI"), maxCandidates: 1 };
    const combined = route("ILOOT", 1, 62);
    const ordinary = { ...combined, policy: { ...combined.policy,
      entries: combined.policy.entries.filter(({ kind }) => kind !== "two-line-pc") } };
    const baseline = querySetups(start, [ordinary]);
    expect(baseline).toHaveLength(1);
    const results = querySetups(start, [combined]);
    expect(results).toHaveLength(2);
    expect(results.filter(candidate => !candidate.cycle4TwoLinePc)).toEqual(baseline);
    await querySetupsStagedCooperative(start, { onNode() {} }, (stage) =>
      expect(stage).toEqual({ stage: "primary", complete: true,
        candidates: results, preferredCandidateId: baseline[0].setup.id }), [combined]);
    const program = recommendationProgram(start, [combined]);
    const caps = [];
    for (let step = program.next(); !step.done; step = program.next([])) {
      if (step.value.type === "search") caps.push(step.value.search.placeableNextCount);
    }
    expect(caps).toEqual([3, 4]); // NEXT[4] (F2) is never placeable.
    expect(buildReplaySetupRecommendationResult({ ...start, holdAvailable: true }, results).sections.map(section => section.kind))
      .toEqual(["all", "two-line"]);
  });
});

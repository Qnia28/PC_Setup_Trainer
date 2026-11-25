import { describe, expect, it } from "vitest";
import { createBoard } from "../../engine/board";
import { PIECES, type Piece } from "../../engine/types";
import { mirrorSetup } from "../mirror";
import { evaluateSelectionPolicy } from "../policy";
import { legacyRecommendationProgram, queryCatalog, queryCatalogCooperative, querySetups, type SetupQuery } from "../query";
import type { SetupCycle, SetupVariant } from "../schema";
import { searchCatalog, searchCatalogCooperative } from "./search";

function shuffle(pieces: readonly Piece[], seed: number): Piece[] {
  const result = [...pieces];
  for (let index = result.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const swap = seed % (index + 1);
    [result[index], result[swap]] = [result[swap], result[index]];
  }
  return result;
}

const seeds = [0x375a, 0x6237, 0x9c23];
const cycles = [1, 2, 3, 4, 5, 6, 7, 8] as const;

function sampleQuery(dataCycle: SetupCycle, seed: number, index: number): SetupQuery {
  const board = createBoard();
  const bag = shuffle(PIECES, seed);
  const following = shuffle(PIECES, seed ^ 0x44a7);
  const options = { board, includeAllForms: index === 1, maxCandidates: index === 2 ? 5 : undefined };

  switch (dataCycle) {
    case 1:
      return { ...options, cycle: 1, hold: index === 1 ? null : bag[0], active: bag[1], next: bag.slice(2) };
    case 2:
      return index === 0
        ? { ...options, cycle: 2, hold: "O", active: "I", next: ["S", "Z", ...following.slice(0, 3)] }
        : { ...options, cycle: 2, hold: index === 1 ? "T" : null, active: "I",
          next: index === 1 ? ["S", "Z", "L", "O", "J"] : ["S", "Z", "T", ...following.slice(0, 3)] };
    case 3:
      return { ...options, cycle: 3, hold: index === 1 ? "J" : "T", active: bag[0], next: bag.slice(1, 6) };
    case 4:
      return { ...options, cycle: 4, hold: "I", active: "O", next: [...shuffle(["T", "L", "J"], seed), "S", "Z"] };
    case 5:
      return index === 0
        ? { ...options, cycle: 5, hold: "T", active: "O", next: ["I", "J", "L", "S", "Z"] }
        : { ...options, cycle: 5, hold: "I", active: index === 1 ? "O" : "J", next: bag.slice(0, 5) };
    case 6:
      return { ...options, cycle: 6, hold: "O", active: "T", next: [...shuffle(["J", "L", "S", "Z"], seed), "I"] };
    case 7:
      return { ...options, cycle: 7, hold: index === 1 ? null : "S", active: "I",
        next: index === 1 ? ["S", "Z", ...following.slice(0, 4)] : ["Z", ...following.slice(0, 4)] };
    case 8:
      if (index === 0) return { ...options, cycle: 1, hold: "I", active: "I", next: ["T", "O", "J", "S", "Z", ...following.slice(0, 2)] };
      if (index === 1) return { ...options, cycle: 1, hold: "I", active: "L", next: ["S", "Z", "T", "J", "L", ...following.slice(0, 2)] };
      return { ...options, cycle: 1, hold: "T", active: "T", next: ["J", "Z", "L", "O", "I", "S", "T", "O", ...following.slice(0, 2)] };
  }
}

describe("recommendation catalog search parity", () => {
  it.each(cycles)("matches the legacy runner on seeded Cycle %s queries", async (cycle) => {
    const control = { onNode() {} };
    let searches = 0;
    let candidates = 0;
    let preferred = 0;
    for (const [index, seed] of seeds.entries()) {
      const query = sampleQuery(cycle, seed, index);
      const program = legacyRecommendationProgram(query);
      let cursor = program.next();
      while (!cursor.done) {
        if (cursor.value.type === "stage") {
          cursor = program.next([]);
          continue;
        }
        const {
          catalog, query, policy, policyPrefix, policyCatalog = catalog,
          placeableNextCount, candidateLimit, scoreForSetup, setupCycle, source,
        } = cursor.value.search;
        if (cycle === 8) expect(setupCycle).toBe(8);
        const options = {
          catalog, query, placeableNextCount, candidateLimit, scoreForSetup, setupCycle, source,
          annotate: policy && ((setup: SetupVariant) => evaluateSelectionPolicy(policy, setup, policyCatalog, policyPrefix)),
        };
        // The public legacy cooperative entry takes the same options as its private synchronous runner.
        const raw = await queryCatalogCooperative(
          catalog, query, control, policy, policyPrefix, policyCatalog,
          placeableNextCount, candidateLimit, scoreForSetup, setupCycle,
        );
        const expected = source ? raw.map((candidate) => ({ ...candidate, recommendationSource: source })) : raw;
        const label = `cycle ${cycle}, sample ${index}, search ${searches}`;
        const actual = searchCatalog(options);
        expect(actual, label).toStrictEqual(expected);
        expect(await searchCatalogCooperative(options, control), label).toStrictEqual(expected);
        searches++;
        candidates += expected.length;
        preferred += expected.filter(({ policy }) => policy?.preferred).length;
        cursor = program.next(actual);
      }
      expect(cursor.value).toStrictEqual(querySetups(query));
    }
    expect(searches).toBeGreaterThanOrEqual(seeds.length);
    expect(candidates).toBeGreaterThan(0);
    console.info(`Cycle ${cycle}: ${seeds.length} queries, ${searches} searches, ${candidates} candidates, ${preferred} preferred`);
  });

  it("matches the synchronous legacy entry and keeps equal-rate mirrors when observation is unavailable", () => {
    const query: SetupQuery = { cycle: 1, board: createBoard(), active: "O", hold: null, next: [] };
    const source: SetupVariant = {
      cycle: 1, id: "source", family: "O", displayName: "O",
      pieceSignature: ["O"], difficulty: 1, reviewStatus: "reviewed", solveRate: 80, mirroredVariantId: "source--mirror",
      placements: [{ id: "o", piece: "O", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }],
    };
    const catalog = [source, mirrorSetup(source)];
    const actual = searchCatalog({ catalog, query });
    expect(actual).toStrictEqual(queryCatalog(catalog, query));
    expect(actual).toHaveLength(1);
    const annotated = searchCatalog({
      catalog, query, annotate: () => ({ ruleId: "rule", branchId: "unobserved", preferred: false, reason: "hidden" }),
    });
    expect(annotated.map(({ setup }) => setup.id)).toEqual(catalog.map(({ id }) => id));
    expect(annotated.every(({ reasons }) => reasons.includes("hidden"))).toBe(true);
  });

  it("does not stop at the candidate limit before selecting the highest buildable stage, even with all forms", () => {
    const query: SetupQuery = { cycle: 1, board: createBoard(), active: "O", hold: null, next: ["O"], includeAllForms: true };
    const first: SetupVariant = {
      cycle: 1, id: "short", family: "O", displayName: "O",
      pieceSignature: ["O"], difficulty: 1, reviewStatus: "reviewed", solveRate: 100, recommendationGroup: "stage:O",
      placements: [{ id: "o", piece: "O", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }],
    };
    const second: SetupVariant = {
      ...first, id: "long", solveRate: 80, pieceSignature: ["O", "O"],
      placements: [...first.placements, { ...first.placements[0], id: "o2",
        cells: first.placements[0].cells.map(({ x, y }) => ({ x: x + 3, y })) }],
    };
    const result = searchCatalog({ catalog: [first, second], query, candidateLimit: 1 });
    expect(result.map(({ setup }) => setup.id)).toEqual(["long"]);
  });
});

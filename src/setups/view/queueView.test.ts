import { deepStrictEqual } from "node:assert/strict";
import { expect, test } from "vitest";
import { PIECES, type Cycle, type Piece } from "../../engine/types";
import { cycle1AdvancedQbObservation } from "../cycle1AdvancedQbCatalog";
import { cycle1QueueContext } from "../cycle1Context";
import { cycle2QueueContext } from "../cycle2Context";
import { cycle3QueueContext } from "../cycle3Context";
import { cycle4PiecePairKey } from "../cycle4Catalog";
import { cycle4QueueContext } from "../cycle4Context";
import { cycle5PiecePairKey, cycle5QueueContext } from "../cycle5Context";
import { cycle6QueueContext } from "../cycle6Context";
import { cycle7QueueContext } from "../cycle7Context";
import { cycle7QbNextBag } from "../cycle7QbCatalog";
import type { SetupQuery } from "../query";
import { queueViewFor } from "./queueView";
import type { QueueView } from "./types";

const cycles = [1, 2, 3, 4, 5, 6, 7] as const;
const oldContexts = {
  1: cycle1QueueContext,
  2: cycle2QueueContext,
  3: cycle3QueueContext,
  4: cycle4QueueContext,
  5: cycle5QueueContext,
  6: cycle6QueueContext,
  7: cycle7QueueContext,
};
const nextSamples = sampleNextQueues();

test.each(cycles)("Cycle %i preserves context fields and observations (17,528 queues)", (cycle) => {
  let count = 0;
  for (const hold of [null, ...PIECES]) {
    for (const active of PIECES) {
      for (const next of nextSamples) {
        const query: SetupQuery = { cycle, hold, active, next, board: [] };
        const context = oldContexts[cycle](query);
        const view = queueViewFor(query);
        const label = `Cycle ${cycle}: ${hold ?? "-"}/${active}/${next.join("")}`;
        count++;
        if (cycle === 4) {
          const count = hold === null ? 4 : 3;
          const pool = [hold, active, ...next.slice(0, count)].filter(piece => piece !== null);
          if (pool.length === 5 && new Set(pool).size === 4) continue;
        }
        deepStrictEqual(view === null, context === null, label);
        if (!view || !context) continue;
        deepStrictEqual(view.build, {
          pieces: context.buildPieces,
          searchNext: context.searchNext,
          placeableNextCount: context.placeableNextCount,
        }, label);
        deepStrictEqual({
          dataCycle: view.dataCycle,
          classKey: view.classKey,
          replacement: view.replacement,
          windows: view.windows,
        }, expectedObservations(query, context), label);
      }
    }
  }
  expect(count).toBe(17_528);
});

test("HOLD-empty Cycle 2 with six visible NEXT pieces has a raw tail, but no legacy policy prefix", () => {
  const query = makeQuery(2, null, "O", "ISZTLJ");
  expect(queueViewFor(query)?.windows["following-bag"]).toEqual(["T", "L", "J"]);
  expect(cycle2QueueContext(query)?.policyPrefix).toBeUndefined();
});

test("HOLD-empty Cycle 7 keeps the full observed following bag without enabling QB", () => {
  const query = makeQuery(7, null, "L", "SZTIJO");
  expect(queueViewFor(query)).toMatchObject({
    build: { pieces: ["L", "S", "Z"], placeableNextCount: 2 },
    windows: { hold: [], "following-bag": ["T", "I", "J", "O"] },
  });
});

test("Cycle 1 replacement is Cycle 8 without a normal-bag observation", () => {
  const view = queueViewFor(makeQuery(1, "T", "T", "JZLOIS"));
  expect(view).toMatchObject({
    dataCycle: 8,
    replacement: { extraPiece: "T", replacedPiece: "S" },
    windows: { "following-bag": ["S"] },
  });
  expect(view?.windows["new-bag"]).toBeUndefined();
  expect(view?.windows["last-two"]).toBeUndefined();
});

test("Cycle 2 keys only a single duplicated pair", () => {
  expect(queueViewFor(makeQuery(2, "T", "T", "OSLJZ"))?.classKey).toBe("OSTT");
  expect(queueViewFor(makeQuery(2, null, "L", "LJTSZ"))?.classKey).toBe("JLLT");
  expect(queueViewFor(makeQuery(2, "T", "O", "ISLJZ"))?.classKey).toBeUndefined();
  expect(queueViewFor(makeQuery(2, "T", "T", "TSLJZ"))?.classKey).toBeUndefined();
});

test.each([
  { hold: "T", active: "I", buildNext: "OST", stream: "IOST", count: 3 },
  { hold: null, active: "T", buildNext: "IOST", stream: "TIOST", count: 4 },
] as const)("Cycle 4 duplicate keeps its two queue windows with HOLD $hold", ({ hold, active, buildNext, stream, count }) => {
  for (const following of ["", "JL"]) {
    const query = makeQuery(4, hold, active, `${buildNext}${following}`);
    expect(queueViewFor(query)).toMatchObject({
      classKey: "IOSTT",
      build: { pieces: [...(hold === null ? [] : [hold]), ...stream], searchNext: query.next, placeableNextCount: count },
      windows: { "following-bag": [...following], "current-pool-stream": [...stream] },
    });
  }
});

test("Cycle 5 duplicate pair keeps its windows but has no class key", () => {
  const view = queueViewFor(makeQuery(5, "J", "J", "TSZLOI"));
  expect(view?.classKey).toBeUndefined();
  expect(view?.windows["visible-seven"]).toEqual(["J", "J", "T", "S", "Z", "L", "O"]);
  expect(view?.windows["new-bag"]).toEqual(["T", "S", "Z", "L", "O"]);
});

function expectedObservations(
  query: SetupQuery,
  context: NonNullable<ReturnType<typeof oldContexts[Cycle]>>,
): Omit<QueueView, "build"> {
  const { cycle, hold, active, next } = query;
  const expected: Omit<QueueView, "build"> = {
    dataCycle: cycle,
    classKey: undefined,
    replacement: undefined,
    windows: {
      hold: hold === null ? [] : [hold],
      active: [active],
      next,
      "active-next": [active, ...next],
      build: context.buildPieces,
    },
  };
  const { windows } = expected;
  if (cycle === 1 && "visiblePieces" in context) {
    const observation = cycle1AdvancedQbObservation(query, context);
    if (observation) {
      windows["new-bag"] = context.buildPieces;
      windows["last-two"] = observation.orderedLastTwo;
    }
    if (context.replacement) {
      const { extraPiece, replacedPiece } = context.replacement;
      expected.dataCycle = 8;
      expected.replacement = { extraPiece, replacedPiece };
    }
  } else if (cycle === 3 && "classPiece" in context) {
    expected.classKey = context.classPiece;
    windows["new-bag"] = context.policyPrefix;
  } else if (cycle === 4 && "missingPieces" in context) {
    if (context.classificationMode === "normal-missing-pair") {
      expected.classKey = cycle4PiecePairKey(context.missingPieces);
    }
  } else if (cycle === 5 && "classificationMode" in context
    && (context.classificationMode === "normal-distinct-pair" || context.classificationMode === "duplicate-pair-unsupported")) {
    if (context.classificationMode === "normal-distinct-pair") {
      expected.classKey = cycle5PiecePairKey(context.classPieces);
    }
    windows["visible-seven"] = context.buildPieces;
    windows["new-bag"] = context.buildPieces.slice(2);
  } else if (cycle === 2 && new Set(context.buildPieces).size === 3) {
    expected.classKey = [...context.buildPieces].sort().join("");
  } else if (cycle === 6 && "classPieces" in context && context.classificationMode === "unique-no-piece") {
    expected.classKey = context.classPieces[0];
  }
  if (cycle === 1 || cycle === 2 || cycle === 6 || cycle === 7) {
    windows["following-bag"] = next.slice(context.placeableNextCount);
  }
  return expected;
}

test.each([2, 7] as const)("Cycle %i named slices reproduce the gated legacy prefix", (cycle) => {
  for (const hold of [null, ...PIECES]) {
    for (const next of nextSamples) {
      const query: SetupQuery = { cycle, hold, active: "I", next, board: [] };
      const following = queueViewFor(query)?.windows["following-bag"];
      const prefix = hold === null ? undefined : following?.slice(0, cycle === 2 ? 3 : 4);
      const label = `Cycle ${cycle}: ${hold ?? "-"}/I/${next.join("")}`;
      if (cycle === 2) {
        deepStrictEqual(prefix?.length === 3 ? prefix : undefined, cycle2QueueContext(query)?.policyPrefix, label);
      } else {
        deepStrictEqual(
          prefix?.length === 4 && new Set(prefix).size === 4 ? prefix : null,
          hold === null ? null : cycle7QbNextBag(next),
          label,
        );
      }
    }
  }
});

function sampleNextQueues(): Piece[][] {
  const shortQueues = [[], ...PIECES.map((a) => [a]), ...PIECES.flatMap((a) => PIECES.map((b) => [a, b]))];
  let seed = 0x9c31b9;
  const random = (limit: number) => {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0;
    return (seed >>> 0) % limit;
  };
  const longerQueues = [3, 4, 5, 6].flatMap((length) => {
    const samples = new Map<string, Piece[]>();
    // Sample distinct prefixes as well as arbitrary NEXT values with duplicates.
    for (const distinct of [true, false]) {
      const target = samples.size + 32;
      while (samples.size < target) {
        const pool: Piece[] = [...PIECES];
        const next = Array.from({ length }, () => distinct
          ? pool.splice(random(pool.length), 1)[0]
          : PIECES[random(PIECES.length)]);
        samples.set(next.join(""), next);
      }
    }
    return [...samples.values()];
  });
  return [...shortQueues, ...longerQueues];
}

function makeQuery(cycle: Cycle, hold: Piece | null, active: Piece, next: string): SetupQuery {
  return { cycle, hold, active, next: [...next] as Piece[], board: [] };
}

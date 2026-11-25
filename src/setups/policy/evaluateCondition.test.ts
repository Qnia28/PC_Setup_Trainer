import { describe, expect, it } from "vitest";
import manifest from "../../../setups/catalog-manifest.json";
import { conditionText as legacyConditionText } from "../../dictionary/data";
import { PIECES, type Piece } from "../../engine/types";
import { sortedSignature } from "../core/pieces";
import { matchCycle2AdvancedQbPattern } from "../cycle2AdvancedQb";
import { cycle2AdvancedQbRegistryEntry } from "../cycle2AdvancedQbCatalog";
import { cycle5AdvancedQueuePatternMatches, type Cycle5AdvancedQueuePattern } from "../cycle5AdvancedPolicy";
import { cycle7QbConditionRank, cycle7QbRegistryEntry } from "../cycle7QbCatalog";
import { mirrorSetup } from "../mirror";
import { conditionMatches, type PolicyCondition } from "../policy";
import { normalizeSelectedCycle5AdvancedPolicy } from "../selectedCycle5AdvancedPolicyAdapter";
import type { QueueView, WindowRef } from "../view/types";
import { renderConditionText } from "./conditionText";
import { rankCycle7Qb } from "./cycle7QbRankers";
import { evaluateCondition, resolveWindow } from "./evaluateCondition";
import type { Cycle7QbRank, Cycle7QbRankerInput, QueueCondition } from "./queueCondition";
import {
  cycle2AlternativeFixtures,
  cycle7QbRankerFixtures,
  dictionaryConditionTextFixtures,
  queueConditionFixtures,
} from "./queueCondition.fixtures";

const legacyRankerEntries = new Map(cycle7QbRegistryEntry.policy.entries.map((entry) => [entry.conditionId, entry]));
const legacyMirroredSetup = mirrorSetup(cycle7QbRegistryEntry.catalog[0]!);

function legacyRank({ rankerId, window, direction }: Cycle7QbRankerInput): Cycle7QbRank {
  const entry = legacyRankerEntries.get(rankerId);
  if (!entry) throw new Error(`No legacy entry for ${rankerId}`);
  const rank = cycle7QbConditionRank(entry, [...window], direction === "mirror" ? legacyMirroredSetup : undefined);
  return Number.isFinite(rank) ? rank : "ineligible";
}

function* distinctPrefixes(maxLength: number, prefix: Piece[] = []): Generator<Piece[]> {
  yield prefix;
  if (prefix.length < maxLength) {
    for (const piece of PIECES) {
      if (!prefix.includes(piece)) yield* distinctPrefixes(maxLength, [...prefix, piece]);
    }
  }
}

describe("queue condition fixtures", () => {
  it.each(queueConditionFixtures)("$id", ({ condition, windows, expected }) => {
    expect(evaluateCondition(condition, windows)).toBe(expected);
  });

  it("reflects only the selected slice into the rule basis", () => {
    const next = ["T", "L", "J", "S", "Z", "I", "O"] as const;
    const windows = { next };
    const ref = { base: "next", start: 1, length: 4 } as const;
    const condition = { op: "prefix-in", window: ref, values: ["JLZS"] } as const;
    expect(resolveWindow(windows, ref)).toEqual(["L", "J", "S", "Z"]);
    expect(resolveWindow(windows, ref, true)).toEqual(["J", "L", "Z", "S"]);
    expect(resolveWindow(windows, { base: "next", start: 5 }, true)).toEqual(["I", "O"]);
    expect(evaluateCondition(condition, windows)).toBe("not-matched");
    expect(evaluateCondition({ op: "all", of: [condition] }, windows, { reflect: true })).toBe("matched");
  });

  it("distinguishes an empty requested slice from an incomplete one", () => {
    const windows: QueueView["windows"] = { hold: ["T"] };
    expect(resolveWindow(windows, { base: "hold", start: 1, length: 0 })).toEqual([]);
    expect(resolveWindow(windows, { base: "hold", start: 1, length: 1 })).toBeUndefined();
    expect(resolveWindow(windows, { base: "hold", start: 2 })).toBeUndefined();
    expect(resolveWindow(windows, { base: "next", length: 0 })).toBeUndefined();
  });

  it("requires the whole main pattern and ignores incomplete excludes", () => {
    const window = { base: "next" } as const;
    const miss = { kind: "ordered", symbols: ["O"] } as const;
    const wildcard = { kind: "ordered", symbols: ["X"] } as const;
    const windows = { next: ["I"] } as const;
    expect(evaluateCondition({ op: "pattern", window, parts: [miss, wildcard] }, windows)).toBe("unobservable");
    expect(evaluateCondition({ op: "pattern", window, parts: [wildcard], excludes: [[wildcard, wildcard]] }, windows))
      .toBe("matched");
  });
});

describe("Cycle 2 QB alternative fixtures", () => {
  it.each(cycle2AlternativeFixtures)("$id", ({ id, entry, windows, expected }) => {
    const source = entry.alternatives.every(({ fallback }) => fallback)
      ? { runtimeCondition: { includeNextBagPatterns: ["All Other Cases"] } }
      : cycle2AdvancedQbRegistryEntry.policy.entries.find((candidate) => candidate.id === entry.id);
    if (!source) throw new Error(`No legacy entry for ${entry.id}`);
    const legacy = matchCycle2AdvancedQbPattern(source, [...(windows["following-bag"] ?? [])]);
    expect(legacy.supported, id).toBe(true);
    expect(legacy.matches ? { rank: legacy.rank, fallback: legacy.fallback } : null, id)
      .toEqual(expected && { rank: expected.rank, fallback: expected.fallback });

    const observation = resolveWindow(windows, entry.applicability!.requiredWindows![0].window);
    if (!expected) {
      expect(observation).toBeUndefined();
      return;
    }
    expect(observation).toHaveLength(3);
    const matches = entry.alternatives.filter(({ when }) => evaluateCondition(when, windows) === "matched");
    expect(Math.min(...matches.map(({ rank }) => rank as number))).toBe(expected.rank);
    expect(matches.every(({ fallback }) => fallback === true)).toBe(expected.fallback);
    expect([...new Set(matches.flatMap(({ targets }) => targets.map(({ setupId }) => setupId)))])
      .toEqual(expected.setupIds);
  });
});

describe("Cycle 7 QB rankers", () => {
  it.each(cycle7QbRankerFixtures)("$id", ({ id, expected, ...input }) => {
    expect(legacyRank(input), id).toBe(expected);
    expect(rankCycle7Qb(input)).toBe(expected);
  });

  it("matches the legacy rank for 1,100 distinct prefixes of length 0–4 in both directions", () => {
    const rankerIds = [...new Set(cycle7QbRankerFixtures.map(({ rankerId }) => rankerId))];
    expect(rankerIds).toHaveLength(12);
    let compared = 0;
    for (const window of distinctPrefixes(4)) {
      for (const direction of ["source", "mirror"] as const) {
        for (const rankerId of rankerIds) {
          const input = { rankerId, window, direction };
          const expected = legacyRank(input);
          const actual = rankCycle7Qb(input);
          if (actual !== expected) expect(actual, `${rankerId}: ${direction} ${window.join("")}`).toBe(expected);
          compared++;
        }
      }
    }
    expect(compared).toBe(26_400);
  });
});

describe("dictionary condition text", () => {
  it.each(dictionaryConditionTextFixtures)("$id", ({ text, expected }) => {
    expect(renderConditionText(text)).toBe(expected);
  });

  it("does not append a Tx following slot when it was not authored", () => {
    expect(renderConditionText({ format: "cycle8-tx", condition: { op: "all", of: [
      { op: "prefix-in", window: { base: "hold" }, values: ["T"] },
      { op: "multiset", window: { base: "active-next", length: 3 }, pieces: ["Z", "J", "T"] },
    ] } })).toBe("HOLD T · [ZJT]!");
  });
});

const threePieceWindows = PIECES.flatMap((a) => PIECES.flatMap((b) => PIECES.map((c) => [a, b, c])));
const followingThree = { base: "following-bag", length: 3 } as const satisfies WindowRef;
const prefix = { op: "prefix-in", window: followingThree, values: ["TOJ", "IIL", "IL"] } as const;
const legacyPrefix = { operator: "prefixIn", values: [...prefix.values] } as const satisfies PolicyCondition;
const contains = { op: "contains", window: followingThree, pieces: ["L", "J"] } as const;
const legacyContains = { operator: "containsAll", values: [...contains.pieces] } as const satisfies PolicyCondition;
const before = { op: "before", window: followingThree, a: "I", b: "L" } as const;
const legacyBefore = { operator: "orderBefore", values: ["I", "L"] } as const satisfies PolicyCondition;
const structuredCases: readonly [QueueCondition, PolicyCondition][] = [
  [prefix, legacyPrefix],
  [contains, legacyContains],
  [before, legacyBefore],
  [{ op: "contains", window: followingThree, pieces: ["I", "I"] }, { operator: "contains", values: ["I", "I"] }],
  [{ op: "all", of: [contains, before] }, { operator: "allOf", conditions: [legacyContains, legacyBefore] }],
  [{ op: "any", of: [before, { op: "not", of: prefix }] }, {
    operator: "anyOf", conditions: [legacyBefore, { operator: "not", condition: legacyPrefix }],
  }],
  [{ op: "not", of: before }, { operator: "not", condition: legacyBefore }],
  [{ op: "all", of: [] }, { operator: "allOf" }],
  [{ op: "any", of: [] }, { operator: "anyOf" }],
];

it("matches legacy structured text with authored operator and operand order", () => {
  for (const [condition, legacy] of structuredCases) {
    expect(renderConditionText({ format: "structured", condition })).toBe(legacyConditionText(legacy));
  }
});

it("matches legacy structured operators on all 343 three-piece windows, including duplicates", () => {
  const multisets: Piece[][] = [["L", "I", "I"], ["T", "O", "J"], ["I", "L"]];
  const multisetCases = multisets.map<[QueueCondition, PolicyCondition]>((pieces) => {
    const required = sortedSignature(pieces);
    return [
      { op: "multiset", window: followingThree, pieces },
      { operator: "prefixIn", values: threePieceWindows
        .filter((observed) => sortedSignature(observed) === required)
        .map((observed) => observed.join("")) },
    ];
  });
  const cases = [...structuredCases, ...multisetCases];
  for (const observed of threePieceWindows) {
    for (const [condition, legacy] of cases) {
      const expected = conditionMatches(legacy, observed) ? "matched" : "not-matched";
      expect(evaluateCondition(condition, { "following-bag": observed }), `${condition.op}: ${observed.join("")}`)
        .toBe(expected);
    }
  }
});

function cycle5PatternCondition(pattern: Cycle5AdvancedQueuePattern): Extract<QueueCondition, { op: "pattern" }> {
  return {
    op: "pattern",
    window: pattern.scope === "visible-seven" ? { base: "visible-seven", length: 7 } : { base: "new-bag", length: 5 },
    parts: pattern.parts,
    excludes: pattern.excludes?.map(({ parts }) => parts),
  };
}

const rawCycle5Policies = import.meta.glob<unknown>(
  "../../../setups/QB/cycle-5-advanced-*-policy.json", { eager: true, import: "default" },
);
const cycle5Policies = Object.values(manifest.cycles["5"].advanced.classFiles).map(({ policy }) => {
  const bundle = normalizeSelectedCycle5AdvancedPolicy(rawCycle5Policies[`../../../setups/${policy}`], policy);
  const patterns = bundle.entries.flatMap((entry) =>
    (entry.kind === "oqb" ? entry.initialPatterns : entry.alternatives.map(({ pattern }) => pattern))
      .map((pattern, index) => ({ id: `${entry.id} pattern ${index}`, pattern, condition: cycle5PatternCondition(pattern) })));
  return { policy, patterns, count: patterns.length };
});
const visibleSevenWindows = [...distinctPrefixes(7)].filter((window) => window.length === 7);

describe("Cycle 5 parity across the 5,040 distinct visible-seven windows", () => {
  it.each(cycle5Policies)("$policy: $count patterns", ({ patterns }) => {
    expect(patterns.length).toBeGreaterThan(0);
    const queues = visibleSevenWindows.map((visible) => {
      const [hold, active, ...next] = visible;
      return { state: { hold, active, next }, windows: { "visible-seven": visible, "new-bag": next } };
    });
    expect(queues).toHaveLength(5_040);
    for (const { id, pattern, condition } of patterns) {
      for (const { state, windows } of queues) {
        const expected = cycle5AdvancedQueuePatternMatches(pattern, state) ? "matched" : "not-matched";
        const actual = evaluateCondition(condition, windows);
        if (actual !== expected) expect(actual, `${id}: ${windows["visible-seven"].join("")}`).toBe(expected);
      }
    }
  });
});

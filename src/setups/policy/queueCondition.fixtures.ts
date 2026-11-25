import type { QueueView, WindowRef } from "../view/types";
import type {
  Cycle7QbRank, Cycle7QbRankerInput, QueueCondition, QueueConditionResult, QueueConditionText,
} from "./queueCondition";
import type { SelectionEntry, SelectionTargetPath } from "./selectionIr";

type Windows = QueueView["windows"];

interface ConditionFixture {
  id: string;
  condition: QueueCondition;
  windows: Windows;
  expected: QueueConditionResult;
}

const followingThree = { base: "following-bag", length: 3 } as const satisfies WindowRef;
const firstTwo = { base: "following-bag", length: 2 } as const satisfies WindowRef;
const beforeIL = { op: "before", window: followingThree, a: "I", b: "L" } as const satisfies QueueCondition;
const containsO = { op: "contains", window: { base: "hold" }, pieces: ["O"] } as const satisfies QueueCondition;

export const queueConditionFixtures: readonly ConditionFixture[] = [
  {
    id: "condition-absent-window", condition: beforeIL, windows: {}, expected: "unobservable",
  },
  {
    id: "condition-known-miss", condition: beforeIL, windows: { "following-bag": ["I", "T", "O"] },
    expected: "not-matched",
  },
  {
    id: "condition-not-partial", condition: { op: "not", of: beforeIL },
    windows: { "following-bag": ["L", "I"] }, expected: "unobservable",
  },
  {
    id: "condition-not-known-miss", condition: { op: "not", of: beforeIL },
    windows: { "following-bag": ["L", "I", "T"] }, expected: "matched",
  },
  {
    id: "condition-not-empty-hold", condition: { op: "not", of: containsO },
    windows: { hold: [] }, expected: "matched",
  },
  {
    id: "condition-all-unobservable", condition: { op: "all", of: [beforeIL, containsO] },
    windows: { hold: ["O"] }, expected: "unobservable",
  },
  {
    id: "condition-all-decisive-miss", condition: { op: "all", of: [beforeIL, containsO] },
    windows: { hold: [] }, expected: "not-matched",
  },
  {
    id: "condition-any-unobservable", condition: { op: "any", of: [beforeIL, containsO] },
    windows: { hold: [] }, expected: "unobservable",
  },
  {
    id: "condition-any-decisive-match", condition: { op: "any", of: [beforeIL, containsO] },
    windows: { hold: ["O"] }, expected: "matched",
  },
  {
    id: "condition-always", condition: { op: "always" }, windows: {}, expected: "matched",
  },
  {
    id: "condition-prefix-whole-window", condition: { op: "prefix-in", window: followingThree, values: ["IL"] },
    windows: { "following-bag": ["I", "L", "O"] }, expected: "not-matched",
  },
  {
    id: "condition-prefix-exact-offset-slice",
    condition: { op: "prefix-in", window: { base: "next", start: 1, length: 2 }, values: ["IL"] },
    windows: { next: ["O", "I", "L", "T"] }, expected: "matched",
  },
  {
    id: "condition-before-first-occurrence", condition: beforeIL,
    windows: { "following-bag": ["L", "I", "L"] }, expected: "not-matched",
  },
  {
    id: "condition-multiset-exact-length",
    condition: { op: "multiset", window: followingThree, pieces: ["L", "I"] },
    windows: { "following-bag": ["I", "I", "L"] }, expected: "not-matched",
  },
  {
    id: "condition-multiset-counts-loose-order",
    condition: { op: "multiset", window: followingThree, pieces: ["L", "I", "I"] },
    windows: { "following-bag": ["I", "L", "I"] }, expected: "matched",
  },
  {
    id: "condition-multiset-wrong-counts",
    condition: { op: "multiset", window: followingThree, pieces: ["L", "L", "I"] },
    windows: { "following-bag": ["I", "L", "I"] }, expected: "not-matched",
  },
  {
    id: "condition-contains-ignores-counts", condition: { op: "contains", window: firstTwo, pieces: ["I", "I"] },
    windows: { "following-bag": ["L", "I"] }, expected: "matched",
  },
  {
    id: "condition-pattern-ordered-x-is-visible-slot",
    condition: { op: "pattern", window: { base: "next" }, parts: [{ kind: "ordered", symbols: ["I", "X"] }] },
    windows: { next: ["I"] }, expected: "unobservable",
  },
  {
    id: "condition-pattern-permutation-x-is-visible-slot",
    condition: { op: "pattern", window: { base: "next" }, parts: [{ kind: "permutation", symbols: ["I", "X"] }] },
    windows: { next: ["I"] }, expected: "unobservable",
  },
  {
    id: "condition-pattern-x-counts-in-fixed-parts",
    condition: { op: "pattern", window: { base: "next" }, parts: [
      { kind: "permutation", symbols: ["I", "I", "X"] }, { kind: "ordered", symbols: ["Z"] },
    ] },
    windows: { next: ["I", "T", "I", "Z", "O"] }, expected: "matched",
  },
  {
    id: "condition-pattern-exclude-from-slice-start",
    condition: { op: "pattern", window: { base: "next", start: 1, length: 3 },
      parts: [{ kind: "ordered", symbols: ["I", "X", "X"] }],
      excludes: [[{ kind: "ordered", symbols: ["I", "L"] }]],
    },
    windows: { next: ["O", "I", "L", "Z"] }, expected: "not-matched",
  },
  {
    id: "condition-pattern-exclude-not-a-substring",
    condition: { op: "pattern", window: followingThree, parts: [{ kind: "ordered", symbols: ["I", "X", "X"] }],
      excludes: [[{ kind: "ordered", symbols: ["L", "Z"] }]],
    },
    windows: { "following-bag": ["I", "L", "Z"] }, expected: "matched",
  },
];

interface RankerFixture extends Cycle7QbRankerInput {
  id: string;
  expected: Cycle7QbRank;
}

export const cycle7QbRankerFixtures: readonly RankerFixture[] = [
  { id: "cycle7-oz-iz-earliest", rankerId: "oz-or-iz-early", window: ["I", "Z", "T", "O"], direction: "source", expected: 1 },
  { id: "cycle7-oz-iz-no-z", rankerId: "oz-or-iz-early", window: ["O", "I", "T", "L"], direction: "source", expected: "ineligible" },
  { id: "cycle7-oj-ready", rankerId: "oj-early", window: ["J", "T", "O", "I"], direction: "mirror", expected: 2 },
  { id: "cycle7-ti-ready", rankerId: "ti-early", window: ["T", "L", "Z", "I"], direction: "source", expected: 3 },
  { id: "cycle7-ts-ready", rankerId: "ts-early", window: ["S", "T", "L", "O"], direction: "source", expected: 1 },
  { id: "cycle7-l-with-o", rankerId: "l-early-o-visible", window: ["Z", "L", "I", "O"], direction: "source", expected: 1 },
  { id: "cycle7-l-without-o", rankerId: "l-early-o-not-visible", window: ["S", "I", "L", "Z"], direction: "source", expected: 22 },
  { id: "cycle7-l-without-o-rejects-o", rankerId: "l-early-o-not-visible", window: ["Z", "L", "I", "O"], direction: "source", expected: "ineligible" },
  { id: "cycle7-l-j-tie-source", rankerId: "l-before-j", window: ["T", "I", "S", "Z"], direction: "source", expected: "ineligible" },
  { id: "cycle7-l-j-tie-mirror", rankerId: "l-before-j", window: ["T", "I", "S", "Z"], direction: "mirror", expected: "ineligible" },
  { id: "cycle7-l-j-source", rankerId: "l-before-j", window: ["L", "T", "J", "O"], direction: "source", expected: 0 },
  { id: "cycle7-l-j-mirror", rankerId: "l-before-j", window: ["T", "J", "L", "O"], direction: "mirror", expected: 1 },
  { id: "cycle7-l-j-only-j-wrong-direction", rankerId: "l-before-j", window: ["T", "J", "O", "Z"], direction: "source", expected: "ineligible" },
  { id: "cycle7-l-j-only-j-right-direction", rankerId: "l-before-j", window: ["T", "J", "O", "Z"], direction: "mirror", expected: 1 },
  { id: "cycle7-o-even-fourth", rankerId: "o-before-sz", window: ["S", "Z", "T", "O"], direction: "source", expected: 3 },
  { id: "cycle7-tsz-ready", rankerId: "tsz-early", window: ["T", "S", "O", "Z"], direction: "source", expected: 3 },
  { id: "cycle7-i-visible", rankerId: "i-early", window: ["T", "L", "I", "J"], direction: "source", expected: 2 },
  { id: "cycle7-jls-jlz-earliest", rankerId: "jls-or-jlz-early", window: ["J", "Z", "L", "S"], direction: "source", expected: 2 },
  { id: "cycle7-jls-jlz-rejects-i", rankerId: "jls-or-jlz-early", window: ["J", "S", "L", "I"], direction: "source", expected: "ineligible" },
  { id: "cycle7-other-rejects-i", rankerId: "all-other", window: ["J", "O", "T", "I"], direction: "mirror", expected: "ineligible" },
  { id: "cycle7-other-rejects-early-family", rankerId: "all-other", window: ["J", "L", "S", "O"], direction: "mirror", expected: "ineligible" },
  { id: "cycle7-other-j-first-mirror", rankerId: "all-other", window: ["J", "L", "O", "T"], direction: "mirror", expected: 3 },
  { id: "cycle7-other-j-first-not-source", rankerId: "all-other", window: ["J", "L", "O", "T"], direction: "source", expected: "ineligible" },
  { id: "cycle7-other-j-absent-source-rank-100", rankerId: "all-other", window: ["L", "O", "S", "Z"], direction: "source", expected: 100 },
  { id: "cycle7-other-l-absent-mirror-rank-100", rankerId: "all-other", window: ["J", "O", "S", "Z"], direction: "mirror", expected: 100 },
];

const cycle2MixedRankTarget = {
  setupId: "cycle2-advanced-odd-qb-oilzoijs-006-f000",
  binding: "source",
  queueBasis: { direction: "observed" },
  direction: "source",
} as const satisfies SelectionTargetPath;

const cycle2MixedRankEntry = {
  id: "policy-cycle2-advanced-odd-qb-oilzoijs-006-f000",
  sourceOrder: 110,
  applicability: { requiredWindows: [{ window: followingThree, distinct: true }] },
  alternatives: [
    { when: beforeIL, rank: 20, targets: [cycle2MixedRankTarget] },
    { when: { op: "multiset", window: followingThree, pieces: ["O", "I", "L"] }, rank: 10, targets: [cycle2MixedRankTarget] },
  ],
} as const satisfies SelectionEntry;

const cycle2FallbackEntry = {
  id: "cycle2-fallback-fixture",
  sourceOrder: 0,
  applicability: cycle2MixedRankEntry.applicability,
  alternatives: [{ when: { op: "always" }, rank: 100, fallback: true, targets: [cycle2MixedRankTarget] }],
} as const satisfies SelectionEntry;

export const cycle2AlternativeFixtures: readonly {
  id: string;
  entry: SelectionEntry;
  windows: Windows;
  expected: { rank: number; fallback: boolean; setupIds: readonly string[] } | null;
}[] = [
  { id: "cycle2-rank-only-order", entry: cycle2MixedRankEntry, windows: { "following-bag": ["I", "L", "T"] },
    expected: { rank: 20, fallback: false, setupIds: [cycle2MixedRankTarget.setupId] } },
  { id: "cycle2-rank-only-permutation", entry: cycle2MixedRankEntry, windows: { "following-bag": ["L", "O", "I"] },
    expected: { rank: 10, fallback: false, setupIds: [cycle2MixedRankTarget.setupId] } },
  { id: "cycle2-rank-both-use-minimum", entry: cycle2MixedRankEntry, windows: { "following-bag": ["O", "I", "L"] },
    expected: { rank: 10, fallback: false, setupIds: [cycle2MixedRankTarget.setupId] } },
  { id: "cycle2-fallback-observed", entry: cycle2FallbackEntry, windows: { "following-bag": ["O", "I", "L"] },
    expected: { rank: 100, fallback: true, setupIds: [cycle2MixedRankTarget.setupId] } },
  { id: "cycle2-fallback-needs-observation", entry: cycle2FallbackEntry, windows: { "following-bag": ["O", "I"] },
    expected: null },
];

export const dictionaryConditionTextFixtures: readonly {
  id: string;
  text: QueueConditionText;
  expected: string;
}[] = [
  {
    id: "dictionary-structured-prefix",
    text: { format: "structured", condition: { op: "prefix-in", window: firstTwo, values: ["TS", "ST"] } },
    expected: "Prefix: TS / ST",
  },
  {
    id: "dictionary-cycle5-pattern",
    text: { format: "cycle5-pattern", condition: {
      op: "pattern", window: { base: "visible-seven", length: 7 },
      parts: [{ kind: "ordered", symbols: ["L", "J"] }, { kind: "permutation", symbols: ["I", "S", "X"] }],
      excludes: [[{ kind: "ordered", symbols: ["L", "J"] }, { kind: "permutation", symbols: ["O", "L", "J"] }]],
    } },
    expected: "H+A+N: LJ[ISX]! (except: LJ[OLJ]!)",
  },
  {
    id: "dictionary-tx-window",
    text: { format: "cycle8-tx", condition: { op: "all", of: [
      { op: "prefix-in", window: { base: "hold" }, values: ["T"] },
      { op: "multiset", window: { base: "active-next", length: 3 }, pieces: ["T", "J", "Z"] },
      { op: "prefix-in", window: { base: "next", start: 2, length: 1 }, values: ["O"] },
    ] } },
    expected: "HOLD T · [TJZ]!O",
  },
];

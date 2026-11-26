import { deepStrictEqual } from "node:assert";
import { expect, it } from "vitest";
import type { Piece } from "../../../engine/types";
import { sortedSignature } from "../../core/pieces";
import {
  cycle2AdvancedQbConditionLabel, cycle2AdvancedQbSaveTargets, selectCycle2AdvancedQbSetups,
} from "../../cycle2AdvancedQb";
import { cycle2QueueContext } from "../../cycle2Context";
import { mirrorPiece, mirrorSetup, setupGeometryKey } from "../../mirror";
import { expandEquivalentPlacementVariants } from "../../placementVariants";
import type { SetupQuery } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import type { BundleOf } from "../../registry/types";
import { expandBoxSetups } from "../../rotation";
import { queueViewFor } from "../../view/queueView";
import { evaluateCondition } from "../evaluateCondition";
import type { SelectionTargetPath } from "../selectionIr";
import { convertCycle2Qb } from "./cycle2Qb";
import { hasRequiredWindows, pieceSequences } from "./windowSamples.testUtils";

type Bundle = BundleOf<"cycle2-qb">;
const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle2-qb");

it.each(bundles)("Cycle 2 QB preserves ordered geometry and metadata for every observed window", (bundle) => {
  const byPool = indexTargets(bundle);
  const prefixSamples = pieceSequences(3);
  const legacyByInput = new Map<string, ReturnType<typeof legacyTargets>>();
  let queues = 0;
  let targets = 0;
  for (const build of pieceSequences(4)) {
    const actualPool = sortedSignature(build);
    const legacyKey = buildKey(bundle, build, actualPool);
    const [hold, active, ...buildNext] = build;
    for (const prefix of prefixSamples) {
      const query: SetupQuery = { cycle: 2, hold, active, next: [...buildNext, ...prefix], board: [] };
      const context = cycle2QueueContext(query)!;
      const key = `${legacyKey}/${prefix.join("")}`;
      let expected = legacyByInput.get(key);
      if (!expected) {
        expected = legacyTargets(bundle, context.buildPieces, context.policyPrefix!);
        legacyByInput.set(key, expected);
      }
      const actual = irTargets(byPool, query);
      deepStrictEqual(actual, expected, `${build.join("")}/${prefix.join("")}`);
      queues++;
      targets += actual.length;
    }
  }
  console.info(`Cycle 2 QB ${bundle.bundleId}: ${queues} windows, ${legacyByInput.size} distinct legacy inputs, ${targets} physical targets`);
}, 120_000);

it("keeps authored pool and pattern text separate from normalized QB conditions", () => {
  const from = bundles[0];
  const authored = from.policy.entries.find(({ id }) => id === "policy-cycle2-advanced-even-qb-tilj-011-f000")!;
  const { dictionary, alternatives } = convertCycle2Qb({
    ...from, policy: { ...from.policy, entries: [authored] },
  }).entries[0];

  expect(dictionary).toEqual({ sourcePool: "TILJ", includeNextBagPatterns: ["L,S 1"] });
  expect(alternatives[0].targets[0].applicability?.classKeys).toEqual(["IJLT"]);
  expect(alternatives[0].when).toMatchObject({ op: "before", a: "L", b: "S" });
});

it("requires HOLD and a full distinct prefix; keeps only supported entries and honors the explicit draft flag", () => {
  const from = bundles[0];
  const mixed = from.policy.entries.find((entry) =>
    entry.runtimeCondition.includeNextBagPatterns.includes("I>L") &&
    entry.runtimeCondition.includeNextBagPatterns.includes("OLI")) ??
    from.policy.entries.find((entry) => entry.runtimeCondition.includeNextBagPatterns.length > 1)!;
  const entry = { ...mixed, runtimeEnabled: false };
  const draft = { ...from, policy: { ...from.policy, entries: [entry] } };
  expect(convertCycle2Qb(draft).entries).toEqual([]);
  expect(convertCycle2Qb({ ...draft, includeRuntimeDisabled: true }).entries).toHaveLength(1);
  const invalid = { ...entry, runtimeEnabled: true, runtimeCondition: {
    ...entry.runtimeCondition, includeNextBagPatterns: ["All Other Cases", "unsupported"],
  } };
  expect(convertCycle2Qb({ ...draft, policy: { ...draft.policy, entries: [invalid] } }).entries[0].alternatives).toEqual([]);
  const [hold, active, a, b] = [...entry.sourcePool] as Piece[];
  const index = indexTargets(from);
  for (const query of [
    { hold: null, active, next: [hold, a, b, "I", "J", "L"] as Piece[] },
    { hold, active, next: [a, b, "I", "J"] as Piece[] },
    { hold, active, next: [a, b, "I", "J", "J"] as Piece[] },
    { hold, active, next: [a, a, "I", "J", "L"] as Piece[] },
  ]) {
    const context = cycle2QueueContext({ ...query, cycle: 2, board: [] })!;
    expect(irTargets(index, { ...query, cycle: 2, board: [] })).toEqual(
      context.policyPrefix ? legacyTargets(from, context.buildPieces, context.policyPrefix) : [],
    );
  }
});

function buildKey(bundle: Bundle, build: Piece[], pool: string): string {
  // The legacy selector sees only the pool signature and these build-order comparisons.
  const conditions = bundle.policy.entries.flatMap(({ runtimeCondition }) =>
    runtimeCondition.buildOrderBefore ? [runtimeCondition.buildOrderBefore] : []);
  const bits = conditions.flatMap(([a, b]) => [[a, b], [mirrorPiece(a), mirrorPiece(b)]])
    .map(([a, b]) => build.includes(a) && build.includes(b) && build.indexOf(a) < build.indexOf(b) ? 1 : 0);
  return `${pool}/${bits.join("")}`;
}

function legacyTargets(bundle: Bundle, build: Piece[], prefix: Piece[]) {
  return selectCycle2AdvancedQbSetups(bundle.catalog, bundle.policy, build, prefix, {
    deferRankSelectionUntilBuildable: true, includeRuntimeDisabled: bundle.includeRuntimeDisabled,
  }).map(({ setup, entry, conditionRank, fallbackCondition, mirroredGeometry }) => ({
    id: setup.id, group: setup.recommendationGroup, rank: conditionRank, fallback: fallbackCondition, mirroredGeometry,
    label: cycle2AdvancedQbConditionLabel(entry, mirroredGeometry), saveTargets: cycle2AdvancedQbSaveTargets(entry, mirroredGeometry),
    order: entry.sourceOrder, guidance: entry.runtimeCondition.guidance,
  }));
}

function indexTargets(bundle: Bundle) {
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  const entries = convertCycle2Qb(bundle).entries;
  const byPool = new Map<string, ReturnType<typeof forTarget>[]>();
  for (const entry of entries) {
    for (const target of entry.alternatives[0]?.targets ?? []) {
      const source = byId.get(target.setupId);
      if (!source || source.placements.length !== target.expectedPlacementCount) continue;
      const result = forTarget(entry, target, source);
      for (const pool of target.applicability!.classKeys!) {
        const paths = byPool.get(pool) ?? [];
        paths.push(result);
        byPool.set(pool, paths);
      }
    }
  }
  return byPool;
}

function forTarget(
  entry: ReturnType<typeof convertCycle2Qb>["entries"][number], target: SelectionTargetPath,
  source: Bundle["catalog"][number],
) {
  const mirrored = target.direction === "mirror";
  const setups = expandEquivalentPlacementVariants([source]).flatMap((setup) => expandBoxSetups([{
    ...(mirrored ? mirrorSetup(setup) : setup),
    recommendationGroup: `cycle2-advanced-qb:${target.setupId}`,
  }]));
  return { entry, target, setups };
}

function irTargets(index: ReturnType<typeof indexTargets>, query: SetupQuery) {
  const view = queueViewFor(query);
  if (!view) return [];
  const paths = index.get(sortedSignature(view.build.pieces)) ?? [];
  if (!hasRequiredWindows(paths[0]?.entry.applicability, view.windows)) return [];
  const matched = paths.flatMap(({ entry, target, setups }) => {
    const reflect = target.queueBasis.direction === "reflected";
    if (target.when && evaluateCondition(target.when, view.windows, { reflect }) !== "matched") return [];
    const alternatives = entry.alternatives.filter(({ when }) =>
      evaluateCondition(when, view.windows, { reflect }) === "matched");
    if (!alternatives.length) return [];
    return [{
      entry, target, setups, rank: Math.min(...alternatives.map(({ rank }) => rank as number)),
      fallback: alternatives.every(({ fallback }) => fallback === true),
    }];
  }).sort((a, b) => a.rank - b.rank || a.entry.sourceOrder - b.entry.sourceOrder
    || a.target.setupId.localeCompare(b.target.setupId));

  const seen = new Set<string>();
  return matched.flatMap(({ entry, target, setups, rank, fallback }) => setups.flatMap((setup) => {
    const geometry = setupGeometryKey(setup);
    if (seen.has(geometry)) return [];
    seen.add(geometry);
    return [{
      id: setup.id, group: setup.recommendationGroup, rank, fallback, mirroredGeometry: target.direction === "mirror",
      label: target.annotate?.conditionLabel, saveTargets: target.annotate?.saveTargets,
      order: entry.sourceOrder, guidance: entry.annotate?.guidance,
    }];
  }));
}

import { deepStrictEqual, strictEqual } from "node:assert";
import { it } from "vitest";
import { candidateScore } from "../../core/candidates";
import {
  cycle1AdvancedQbEntryForObservation, cycle1AdvancedQbMetaForSetup, cycle1AdvancedQbObservation,
} from "../../cycle1AdvancedQbCatalog";
import { cycle1QueueContext } from "../../cycle1Context";
import { mirrorSetup } from "../../mirror";
import type { SetupQuery } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import type { BundleOf } from "../../registry/types";
import { expandBoxSetups } from "../../rotation";
import { queueViewFor } from "../../view/queueView";
import { evaluateCondition, resolveWindow } from "../evaluateCondition";
import { convertCycle1AdvancedQb } from "./cycle1AdvancedQb";
import { assertSearch, legacySearches } from "./stageF.testUtils";
import { pieceSequences } from "./windowSamples.testUtils";

const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle1-advanced-qb");

it.each(bundles)("Cycle 1 advanced QB preserves both build windows, reference order and scores", (bundle) => {
  const entries = compileTargets(bundle);
  const counts = { "hold-occupied": 0, "hold-empty-inferred-complement": 0 };
  let targetCount = 0;
  let exceptionCount = 0;
  for (const [first, second, ...tail] of pieceSequences(7)) {
    for (const [hold, active, next] of [[first, second, tail], [null, first, [second, ...tail.slice(0, 4)]]] as const) {
      const query: SetupQuery = { cycle: 1, hold, active, next: [...next], board: [] };
      const view = queueViewFor(query)!;
      const legacy = cycle1AdvancedQbObservation(query, cycle1QueueContext(query)!)!;
      const legacyEntry = cycle1AdvancedQbEntryForObservation(legacy, bundle)!;
      const matched = entries.find(({ alternative }) => evaluateCondition(alternative.when, view.windows, {
        reflect: alternative.queueBasis?.direction === "reflected",
      }) === "matched")!;
      const { entry, alternative, targets } = matched;
      const search = alternative.search!;
      if (search.kind !== "limited-next-window") throw new Error("Missing Cycle 1 QB NEXT path");
      const buildNext = resolveWindow(view.windows, search.window)!;
      strictEqual(search.observationBasis, legacy.basis);
      deepStrictEqual(buildNext, legacy.buildNext);
      strictEqual(buildNext.length, legacy.placeableNextCount);
      strictEqual(entry.id, legacyEntry.id);
      strictEqual(entry.branchId, legacy.orderedLastTwo.join(""));
      strictEqual(entry.annotate?.conditionLabel, `Cycle 1 ${entry.branchId} QB`);
      strictEqual(entry.annotate?.recommendationLabel, entry.annotate?.conditionLabel);

      const searches = legacySearches(query, [bundle]);
      strictEqual(searches.length, 1);
      assertSearch(searches[0], query, buildNext, buildNext.length, targets, bundle.catalog);
      searches[0].catalog.forEach((setup, index) => {
        const ref = cycle1AdvancedQbMetaForSetup(setup)!.ref;
        strictEqual(targets[index].transform,
          ref.transformRule === "fixed-left-srs-exception" ? "fixed-left-srs-exception" : ref.transform);
      });
      counts[legacy.basis]++;
      targetCount += targets.length;
      exceptionCount += targets.filter(({ transform }) => transform === "fixed-left-srs-exception").length;
    }
  }
  strictEqual(counts["hold-occupied"], 5_040);
  strictEqual(counts["hold-empty-inferred-complement"], 5_040);
  console.info(`Cycle 1 QB ${bundle.bundleId}: ${JSON.stringify(counts)}, ${targetCount} targets, ${exceptionCount} fixed-left targets`);
}, 60_000);

it("does not observe a short or replacement window, but keeps a matched empty search", () => {
  const bundle = bundles[0];
  const entries = convertCycle1AdvancedQb(bundle).entries;
  const normal: SetupQuery = { cycle: 1, hold: "I", active: "J", next: ["L", "O", "S", "T", "Z", "T"], board: [] };
  for (const query of [
    { ...normal, next: normal.next.slice(0, 4) },
    { ...normal, hold: "T" as const },
    { ...normal, hold: null, active: "L" as const },
  ]) {
    const view = queueViewFor(query);
    strictEqual(view !== null && entries.some(({ alternatives }) =>
      alternatives.some(({ when }) => evaluateCondition(when, view.windows) === "matched")), false);
    deepStrictEqual(legacySearches(query, [bundle]), []);
  }
  const draft = { ...bundle, catalog: [] };
  const view = queueViewFor(normal)!;
  const matched = compileTargets(draft).find(({ alternative }) => evaluateCondition(alternative.when, view.windows) === "matched");
  deepStrictEqual(matched?.targets, []);
  const [request] = legacySearches(normal, [draft]);
  assertSearch(request, normal, ["L", "O", "S"], 3, [], draft.catalog);
});

function compileTargets(bundle: BundleOf<"cycle1-advanced-qb">) {
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  const { entries } = convertCycle1AdvancedQb(bundle);
  return entries.flatMap((entry) => entry.alternatives.map((alternative) => ({
    entry,
    alternative,
    targets: alternative.targets.flatMap((target) => {
      const source = byId.get(target.setupId);
      if (!source) return [];
      const { rankGroup, pieceCount, itemOrder, frameOrder } = target.cycle1RefRank!;
      const oriented = target.transform === "mirror-x" ? mirrorSetup(source) : source;
      const rated = { ...oriented, solveRate: target.solveRate };
      const variants = target.boxMode === "all-wall-minimals" ? expandBoxSetups([rated]) : [rated];
      return variants.map((setup) => ({
        setup,
        score: [rankGroup, -target.solveRate!, -pieceCount, itemOrder, frameOrder, ...candidateScore(setup)],
        transform: target.transformException ?? target.transform,
      }));
    }),
  })));
}

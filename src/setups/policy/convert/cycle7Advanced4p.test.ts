import { deepStrictEqual, strictEqual } from "node:assert";
import { expect, it } from "vitest";
import { candidateScore } from "../../core/candidates";
import { isMirroredRuntimeVariant } from "../../core/setupIdentity";
import {
  cycle7Advanced4pGoodCycle8Rate, cycle7Advanced4pMatches,
} from "../../cycle7Advanced4pCatalog";
import { cycle7QueueContext } from "../../cycle7Context";
import { legacyRecommendationProgram } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import { catalogForBundle } from "../../registry/projection";
import { queueViewFor } from "../../view/queueView";
import { evaluateCondition, resolveWindow } from "../evaluateCondition";
import { convertCycle7Advanced4p } from "./cycle7Advanced4p";
import { cycle7TwoSlotQueries } from "./windowSamples.testUtils";

const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle7-advanced-4p");

it.each(bundles)("Cycle 7 advanced 4P preserves ordered cap groups and saved pieces for every class and pair", (bundle) => {
  const { entries } = convertCycle7Advanced4p(bundle);
  const catalog = catalogForBundle(bundle);
  const byId = new Map(catalog.map((setup) => [setup.id, setup]));
  const checkedCaps = new Set<number>();
  let windows = 0;
  let searches = 0;
  let targets = 0;
  for (const query of cycle7TwoSlotQueries()) {
    const view = queueViewFor(query)!;
    const context = cycle7QueueContext(query)!;
    const actual = entries.flatMap((entry) => {
      const alternative = entry.alternatives.find(({ when }) => evaluateCondition(when, view.windows) === "matched");
      if (!alternative) return [];
      const [target] = alternative.targets;
      if (target.search?.kind !== "extend-placeable-next") throw new Error("4P needs a NEXT cap");
      const { additional, savedPieceWindow } = target.search;
      const rate = entry.annotate?.goodCycle8EntryRate;
      return [{
        id: target.setupId, direction: target.direction,
        cap: view.build.placeableNextCount + additional,
        saved: savedPieceWindow ? resolveWindow(view.windows, savedPieceWindow)?.[0] ?? null : null,
        rate, score: [-(rate ?? 0), ...candidateScore(byId.get(target.setupId)!)],
      }];
    });
    const expected = cycle7Advanced4pMatches(context.buildPieces, context.searchNext, context.placeableNextCount,
      { setups: catalog, policy: bundle.policy }).map(({ setup, placeableNextCount, savedPieceAfterBuild }) => {
      const rate = cycle7Advanced4pGoodCycle8Rate(setup, bundle.policy);
      return {
        id: setup.id, direction: isMirroredRuntimeVariant(setup) ? "mirror" : "source",
        cap: placeableNextCount, saved: savedPieceAfterBuild, rate,
        score: [-(rate ?? 0), ...candidateScore(setup)],
      };
    });
    const label = `${query.hold}/${query.active}/${query.next.join("")}`;
    deepStrictEqual(actual, expected, label);
    const caps = [...new Set(actual.map(({ cap }) => cap))];
    windows++;
    searches += caps.length;
    targets += actual.length;
    if (caps.every((cap) => checkedCaps.has(cap))) continue;
    caps.forEach((cap) => checkedCaps.add(cap));

    const program = legacyRecommendationProgram(query, [bundle]);
    const batches = [];
    for (let step = program.next(); !step.done; step = program.next([])) {
      if (step.value.type !== "search") continue;
      const { search } = step.value;
      strictEqual(search.policyCatalog, catalog, label);
      deepStrictEqual(search.query.next, context.searchNext, label);
      batches.push([search.placeableNextCount, search.catalog.map((setup) => [setup.id, search.scoreForSetup!(setup)])]);
    }
    deepStrictEqual(batches, caps.map((cap) => [cap, actual.filter((target) => target.cap === cap)
      .map(({ id, score }) => [id, score])]), label);
  }
  expect([...checkedCaps].sort()).toEqual([2, 3, 4]);
  console.info(`Cycle 7 advanced 4P ${bundle.bundleId}: ${windows} windows, ${searches} cap searches, ${targets} targets`);
}, 60_000);

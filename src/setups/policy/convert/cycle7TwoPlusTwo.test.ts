import { deepStrictEqual, strictEqual } from "node:assert";
import { expect, it } from "vitest";
import { candidateScore } from "../../core/candidates";
import { isMirroredRuntimeVariant } from "../../core/setupIdentity";
import { cycle7TwoPlusTwoLabel, cycle7TwoPlusTwoMatches } from "../../cycle7TwoPlusTwoPolicy";
import { legacyRecommendationProgram } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import { queueViewFor } from "../../view/queueView";
import { evaluateCondition } from "../evaluateCondition";
import { convertCycle7TwoPlusTwo } from "./cycle7TwoPlusTwo";
import { cycle7TwoSlotQueries } from "./windowSamples.testUtils";

const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle7-2plus2-qb");

it.each(bundles)("Cycle 7 2+2 preserves the catalog, cap, and manual-selection metadata for every class and pair", (bundle) => {
  const { entries } = convertCycle7TwoPlusTwo(bundle);
  let windows = 0;
  let searches = 0;
  let targets = 0;
  const checkedCaps = new Set<number>();
  for (const query of cycle7TwoSlotQueries()) {
    const view = queueViewFor(query)!;
    const matched = new Map(entries.flatMap((entry) => entry.alternatives.flatMap(({ when, targets }) =>
      evaluateCondition(when, view.windows) === "matched" ? targets.map((target) => [target.setupId, { target, entry }] as const) : [])));
    const actual = bundle.catalog.flatMap((setup) => {
      const match = matched.get(setup.id);
      if (!match) return [];
      const { target, entry } = match;
      if (target.search?.kind !== "extend-placeable-next") throw new Error("2+2 needs a NEXT cap");
      return [{
        id: setup.id, direction: target.direction, cap: view.build.placeableNextCount + target.search.additional,
        label: entry.annotate?.recommendationLabel, name: entry.annotate?.displayName, qbCondition: entry.annotate?.conditionLabel,
        autoSelect: entry.annotate?.autoSelect,
        goodSavePercent: entry.annotate?.goodSavePercent,
        score: [-target.priority!, -entry.annotate!.goodSavePercent!, entry.sourceOrder, ...candidateScore(setup)],
      }];
    });
    const legacy = cycle7TwoPlusTwoMatches(query, bundle);
    const expected = legacy?.catalog.map((setup) => {
      const entry = legacy.entryBySetupId.get(setup.id)!;
      const label = cycle7TwoPlusTwoLabel(entry);
      return {
        id: setup.id, direction: isMirroredRuntimeVariant(setup) ? "mirror" : "source", cap: legacy.placeableNextCount,
        label, name: label, qbCondition: entry.id, autoSelect: false,
        goodSavePercent: entry.goodSavePercent,
        score: [-(setup.priority ?? 0), -entry.goodSavePercent, entry.order, ...candidateScore(setup)],
      };
    }) ?? [];
    deepStrictEqual(actual, expected, `${query.hold}/${query.active}/${query.next.join("")}`);
    windows++;
    if (actual.length) {
      searches++;
      targets += actual.length;
      if (checkedCaps.has(actual[0].cap)) continue;
      checkedCaps.add(actual[0].cap);
      const step = legacyRecommendationProgram(query, [bundle]).next();
      if (step.done || step.value.type !== "search") throw new Error("Missing 2+2 search");
      const { search } = step.value;
      strictEqual(search.query, query);
      strictEqual(search.policyCatalog, bundle.catalog);
      strictEqual(search.placeableNextCount, actual[0].cap);
      deepStrictEqual(search.catalog.map((setup) => [setup.id, search.scoreForSetup!(setup)]),
        actual.map(({ id, score }) => [id, score]));
    }
  }
  expect([...checkedCaps].sort()).toEqual([3, 4]);
  console.info(`Cycle 7 2+2 ${bundle.bundleId}: ${windows} windows, ${searches} searches, ${targets} targets`);
}, 60_000);

it("retains the executable schema check for explicitly selected bundles", () => {
  const bundle = bundles[0];
  const policy = { ...bundle.policy, runtimePolicy: { ...bundle.policy.runtimePolicy, executable: false } };
  expect(convertCycle7TwoPlusTwo({ ...bundle, policy }).entries).toEqual([]);
});

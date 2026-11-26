import { deepStrictEqual, strictEqual } from "node:assert";
import { it } from "vitest";
import { PIECES } from "../../../engine/types";
import { candidateScore } from "../../core/candidates";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../../core/setupIdentity";
import {
  cycle8TxConditionLabel, cycle8TxRuntimeEntryForSetup, matchingCycle8TxDirectQbEntries, matchingCycle8TxOqbPlans,
  type Cycle8TxExactClass,
} from "../../cycle8TxCatalog";
import type { SetupQuery } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import type { BundleOf } from "../../registry/types";
import { convertCycle8Tx } from "./cycle8Tx";
import {
  assertSearch, cycle8Paths, legacySearches, matchesTxPath, pathsForFamily, replacementQueries, replacementView,
} from "./stageF.testUtils";

const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle8-tx");
const families = ["general-4p", "general-3p", "qb", "oqb"] as const;

it.each(bundles)("Cycle 8 Tx preserves general, direct and staged searches across every replacement window", (bundle) => {
  const ir = convertCycle8Tx(bundle);
  const counts = { "general-4p": 0, "general-3p": 0, qb: 0, oqb: 0 };
  let windows = 0;
  let targets = 0;
  for (const replaced of PIECES.filter((piece) => piece !== "T")) {
    const exactClass = `T>${replaced}` as const;
    const paths = cycle8Paths(ir, exactClass);
    const captured = captureRows(bundle, paths, exactClass);
    for (const query of replacementQueries("T", replaced)) {
      const view = replacementView(query, exactClass);
      const directBySource = new Map(matchingCycle8TxDirectQbEntries(exactClass, query, bundle.policy)
        .flatMap((entry) => entry.setupIds.map((id) => [id, entry] as const)));
      const oqbBySource = new Map(matchingCycle8TxOqbPlans(exactClass, query, bundle.policy)
        .map((entry) => [entry.preconditionSetupId, entry]));
      let searchIndex = 0;
      const legacy = legacySearches(query, [bundle]);
      families.forEach((family, familyIndex) => {
        const groups = captured[familyIndex];
        const rows = family === "qb" || family === "oqb" ? groups.flatMap(({ setup, score, paths }) => {
          const matched = paths.filter((path) => matchesTxPath(path, view)).at(-1);
          const canonicalId = canonicalSourceSetupId(setup);
          const entry = family === "qb" ? directBySource.get(canonicalId) : oqbBySource.get(canonicalId);
          strictEqual(Boolean(matched), Boolean(entry));
          if (!matched || !entry) return [];
          const direct = "setupIds" in entry;
          strictEqual(matched.entry.id, entry.id);
          strictEqual(matched.entry.branchId, direct ? "direct" : undefined);
          const label = cycle8TxConditionLabel(entry, exactClass, direct ? "QB" : "OQB");
          strictEqual(matched.target.annotate?.conditionLabel, label);
          strictEqual(matched.target.annotate?.recommendationLabel, label);
          strictEqual(matched.target.annotate?.postBuildHold, direct ? entry.postBuildHold : undefined);
          if (!direct) {
            const plan = matched.entry.then!;
            strictEqual(plan.id, entry.id);
            strictEqual(plan.checkpoint.placedCount, entry.checkpoint.placedCount);
            strictEqual(plan.initial[0].setupId, canonicalId);
          }
          return [{ setup, score }];
        }) : groups;
        if ((family === "qb" || family === "oqb") && rows.length === 0) return;
        assertSearch(legacy[searchIndex++], query, view.build.searchNext, view.build.placeableNextCount,
          rows, bundle.catalog, ir.setupCycle);
        counts[family]++;
        targets += rows.length;
      });
      strictEqual(searchIndex, legacy.length);
      windows++;
    }
  }
  strictEqual(windows, 15_120);
  console.info(`Cycle 8 Tx ${bundle.bundleId}: ${windows} windows, ${JSON.stringify(counts)} searches, ${targets} targets`);
}, 60_000);

it("keeps the replacement search's full NEXT tail and terminates unsupported or missing routes", () => {
  const registry = promotedRegistry();
  const bundle = bundles[0];
  const base = replacementQueries("T", "S").next().value!;
  const extended: SetupQuery = { ...base, next: [...base.next, "T", "O", "I"] };
  for (const search of legacySearches(extended, registry)) {
    deepStrictEqual(search.query.next, extended.next);
    strictEqual(search.placeableNextCount, 5);
    strictEqual(search.setupCycle, 8);
  }
  deepStrictEqual(legacySearches(extended, registry.filter((candidate) => candidate !== bundle)), []);
  for (const extra of ["S", "Z"] as const) {
    for (const replaced of PIECES.filter((piece) => piece !== extra)) {
      const query = replacementQueries(extra, replaced).next().value!;
      replacementView(query, `${extra}>${replaced}`);
      deepStrictEqual(legacySearches(query, registry), []);
    }
  }
});

function captureRows(
  bundle: BundleOf<"cycle8-tx">,
  paths: ReturnType<typeof cycle8Paths>,
  exactClass: Cycle8TxExactClass,
) {
  return families.map((family) => {
    const byId = new Map<string, typeof paths>();
    for (const path of pathsForFamily(paths, family)) {
      const id = path.target.setupId;
      const previous = byId.get(id) ?? [];
      previous.push(path);
      byId.set(id, previous);
    }
    return bundle.catalog.flatMap((setup) => {
      const paths = byId.get(setup.id);
      if (!paths) return [];
      const runtime = cycle8TxRuntimeEntryForSetup(setup, bundle.policy)!;
      strictEqual(runtime.familyKind, family);
      for (const { target, entry } of paths) {
        strictEqual(target.binding, "exact");
        strictEqual(target.queueBasis.direction, exactClass === "T>J" || exactClass === "T>Z" ? "reflected" : "observed");
        strictEqual(target.direction, isMirroredRuntimeVariant(setup) ? "mirror" : "source");
        strictEqual(target.sourceOrder, runtime.sourceOrder);
        if (entry.then) {
          const original = bundle.policy.runtimePolicy.oqbPlans.find(({ id }) => id === entry.then!.id)!;
          const { checkpoint, orientation } = entry.then;
          deepStrictEqual(orientation.kind === "exact-class" ? orientation.mirroredClasses : [], ["T>J", "T>Z"]);
          strictEqual(checkpoint.branchSelection, "candidate-cursor");
          deepStrictEqual(checkpoint.observe, { kind: "cycle8-post-build-seven", branchObservation: original.observation });
          deepStrictEqual([...checkpoint.branches.map(({ id }) => id), checkpoint.fallback?.id],
            original.branches.map(({ id }) => id));
        }
      }
      return [{ setup, paths, score: [paths[0].target.sourceOrder!, ...candidateScore(setup)] }];
    });
  });
}

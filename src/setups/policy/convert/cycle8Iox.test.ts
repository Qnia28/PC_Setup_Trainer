import { deepStrictEqual, strictEqual } from "node:assert";
import { it } from "vitest";
import { PIECES } from "../../../engine/types";
import { candidateScore } from "../../core/candidates";
import { isMirroredRuntimeVariant } from "../../core/setupIdentity";
import { cycle8IoxExactClass, cycle8IoxRuntimeEntryForSetup, cycle8IoxTwoLinePcPlan } from "../../cycle8IoxCatalog";
import { promotedRegistry } from "../../registry/promoted";
import { convertCycle8Iox } from "./cycle8Iox";
import { assertSearch, cycle8Paths, legacySearches, replacementQueries, replacementView } from "./stageF.testUtils";

const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle8-iox");

it.each(bundles)("Cycle 8 Iox preserves ordered targets, source order and exact-class 2L reasons", (bundle) => {
  const ir = convertCycle8Iox(bundle);
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  let windows = 0;
  let targets = 0;
  let twoLineTargets = 0;
  for (const replaced of PIECES.filter((piece) => piece !== bundle.extraPiece)) {
    const exactClass = cycle8IoxExactClass(bundle.extraPiece, replaced)!;
    const rows = cycle8Paths(ir, exactClass).map(({ target }) => {
      const setup = byId.get(target.setupId)!;
      const entry = cycle8IoxRuntimeEntryForSetup(setup, bundle.policy)!;
      const twoLine = cycle8IoxTwoLinePcPlan(setup, exactClass, bundle.policy);
      const plan = target.annotate?.twoLinePc;
      const direction = plan?.directions.find((row) => row.exactClass === exactClass);
      strictEqual(target.queueBasis.direction, "observed");
      strictEqual(target.direction, isMirroredRuntimeVariant(setup) ? "mirror" : "source");
      strictEqual(target.family, entry.familyKind);
      strictEqual(target.annotate?.sourceRecommended, entry.sourceRecommended);
      deepStrictEqual(direction ? [plan?.lineCount, plan?.probabilityPercent, direction] : null,
        twoLine ? [twoLine.plan.lineCount, twoLine.plan.probabilityPercent, twoLine.direction] : null);
      if (direction) twoLineTargets++;
      return { setup, score: [target.sourceOrder!, ...candidateScore(setup)] };
    });
    for (const query of replacementQueries(bundle.extraPiece, replaced)) {
      const { build } = replacementView(query, exactClass);
      const searches = legacySearches(query, [bundle]);
      strictEqual(searches.length, 1);
      assertSearch(searches[0], query, build.searchNext, build.placeableNextCount, rows, bundle.catalog, ir.setupCycle);
      windows++;
      targets += rows.length;
    }
  }
  strictEqual(windows, 15_120);
  console.info(`Cycle 8 Iox ${bundle.bundleId}: ${windows} windows/searches, ${targets} targets, ${twoLineTargets} exact-class 2L forms`);
}, 60_000);

it("makes an I/O replacement terminal without a matching bundle, but runs an empty search with a matching empty bundle", () => {
  const bundle = bundles[0];
  const replaced = bundle.extraPiece === "I" ? "O" : "I";
  const query = replacementQueries(bundle.extraPiece, replaced).next().value!;
  const rest = promotedRegistry().filter((candidate) => candidate !== bundle);
  deepStrictEqual(legacySearches(query, rest), []);
  const empty = { ...bundle, catalog: [] };
  const ir = convertCycle8Iox(empty);
  strictEqual(ir.entries.length, 0);
  const [search] = legacySearches(query, [empty, ...rest]);
  assertSearch(search, query, query.next, 5, [], empty.catalog, ir.setupCycle);
});

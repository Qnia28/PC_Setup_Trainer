import { strictEqual } from "node:assert";
import { it } from "vitest";
import { PIECES } from "../../../engine/types";
import { candidateScore } from "../../core/candidates";
import { isMirroredRuntimeVariant } from "../../core/setupIdentity";
import { cycle8LjxRuntimeEntryForSetup } from "../../cycle8LjxCatalog";
import { promotedRegistry } from "../../registry/promoted";
import { convertCycle8Ljx } from "./cycle8Ljx";
import { assertSearch, cycle8Paths, legacySearches, pathsForFamily, replacementQueries, replacementView } from "./stageF.testUtils";

const bundles = promotedRegistry().filter((bundle) => bundle.kind === "cycle8-ljx");
const families = ["general-4p", "general-3p"] as const;

it.each(bundles)("Cycle 8 Ljx preserves family searches, class-specific ranks and recommendations", (bundle) => {
  const ir = convertCycle8Ljx(bundle);
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  let windows = 0;
  let searches = 0;
  let targets = 0;
  for (const extra of ["L", "J"] as const) {
    for (const replaced of PIECES.filter((piece) => piece !== extra)) {
      const exactClass = `${extra}>${replaced}` as const;
      const paths = cycle8Paths(ir, exactClass);
      const byFamily = families.map((family) => pathsForFamily(paths, family).map(({ target, alternative }) => {
        const setup = byId.get(target.setupId)!;
        const entry = cycle8LjxRuntimeEntryForSetup(setup, bundle.policy)!;
        strictEqual(target.queueBasis.direction, "observed");
        strictEqual(target.direction, isMirroredRuntimeVariant(setup) ? "mirror" : "source");
        strictEqual(target.family, entry.familyKind);
        strictEqual(target.annotate?.sourceRecommended, entry.sourceRecommended);
        strictEqual(target.solveRate, setup.solveRate);
        return { setup, score: [
          alternative.rank as number,
          ...(extra === "L" && target.solveRate !== undefined ? [-target.solveRate] : []),
          target.sourceOrder!, ...candidateScore(setup),
        ] };
      }));
      for (const query of replacementQueries(extra, replaced)) {
        const { build } = replacementView(query, exactClass);
        const expected = legacySearches(query, [bundle]);
        strictEqual(expected.length, families.length);
        expected.forEach((search, index) => {
          const rows = byFamily[index];
          assertSearch(search, query, build.searchNext, build.placeableNextCount, rows, bundle.catalog, ir.setupCycle);
          targets += rows.length;
        });
        windows++;
        searches += expected.length;
      }
    }
  }
  strictEqual(windows, 30_240);
  console.info(`Cycle 8 Ljx ${bundle.bundleId}: ${windows} windows, ${searches} searches, ${targets} targets`);
}, 60_000);

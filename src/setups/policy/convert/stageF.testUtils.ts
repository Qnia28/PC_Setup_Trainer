import { deepStrictEqual, strictEqual } from "node:assert";
import { PIECES, type Piece } from "../../../engine/types";
import { legacyRecommendationProgram, type RecommendationCatalogSearch, type SetupQuery } from "../../query";
import type { BundleRegistry } from "../../registry/types";
import { queueViewFor } from "../../view/queueView";
import { evaluateCondition } from "../evaluateCondition";
import type { SelectionPolicy, SelectionTargetPath } from "../selectionIr";
import { pieceSequences } from "./windowSamples.testUtils";

export function* replacementQueries(extra: Piece, replaced: Piece): Generator<SetupQuery> {
  // Insert the duplicate after its first occurrence, giving each distinct window once.
  const pieces = PIECES.filter((piece) => piece !== replaced);
  for (const base of pieceSequences(6, true, pieces)) {
    for (let index = base.indexOf(extra) + 1; index <= base.length; index++) {
      const [hold, active, ...next] = [...base.slice(0, index), extra, ...base.slice(index)];
      yield { cycle: 1, hold, active, next, board: [] };
    }
  }
}

export function replacementView(query: SetupQuery, exactClass: string) {
  const view = queueViewFor(query)!;
  strictEqual(view.dataCycle, 8);
  strictEqual(`${view.replacement?.extraPiece}>${view.replacement?.replacedPiece}`, exactClass);
  return view;
}

export function legacySearches(query: SetupQuery, registry: BundleRegistry): RecommendationCatalogSearch[] {
  const requests: RecommendationCatalogSearch[] = [];
  const program = legacyRecommendationProgram(query, registry);
  for (let step = program.next(); !step.done; step = program.next([])) {
    if (step.value.type === "search") {
      requests.push(step.value.search);
    } else {
      strictEqual(step.value.result.stage, "primary");
      strictEqual(step.value.result.complete, true);
    }
  }
  return requests;
}

export function assertSearch(
  legacy: RecommendationCatalogSearch,
  query: SetupQuery,
  next: readonly Piece[],
  cap: number,
  expected: readonly { setup: RecommendationCatalogSearch["catalog"][number]; score: readonly number[] }[],
  policyCatalog: RecommendationCatalogSearch["policyCatalog"],
  setupCycle?: 8,
) {
  const label = `${query.hold}/${query.active}/${query.next.join("")}`;
  deepStrictEqual(legacy.query, { ...query, next }, label);
  strictEqual(legacy.placeableNextCount, cap, label);
  strictEqual(legacy.policyCatalog, policyCatalog, label);
  strictEqual(legacy.setupCycle, setupCycle, label);
  strictEqual(legacy.catalog.length, expected.length, label);
  legacy.catalog.forEach((setup, index) => {
    deepStrictEqual(setup, expected[index].setup, label);
    deepStrictEqual(legacy.scoreForSetup!(setup), expected[index].score, label);
  });
}

export function cycle8Paths(policy: SelectionPolicy, exactClass: `${Piece}>${Piece}`) {
  return policy.entries.flatMap((entry) => {
    if (entry.applicability?.exactClasses && !entry.applicability.exactClasses.includes(exactClass)) return [];
    return entry.alternatives.flatMap((alternative) => alternative.targets
      .filter((target) => target.applicability?.exactClasses?.includes(exactClass))
      .map((target) => ({ entry, alternative, target })));
  });
}

export function matchesTxPath(
  path: ReturnType<typeof cycle8Paths>[number],
  { windows }: ReturnType<typeof replacementView>,
): boolean {
  return evaluateCondition(path.alternative.when, windows, { reflect: path.target.queueBasis.direction === "reflected" }) === "matched";
}

export function pathsForFamily(paths: ReturnType<typeof cycle8Paths>, family: NonNullable<SelectionTargetPath["family"]>) {
  return paths.filter(({ target }) => target.family === family);
}

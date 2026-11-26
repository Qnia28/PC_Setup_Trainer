import { cycle7TwoPlusTwoBundleValid, cycle7TwoPlusTwoLabel } from "../../cycle7TwoPlusTwoPolicy";
import { isMirroredRuntimeVariant } from "../../core/setupIdentity";
import type { BundleOf } from "../../registry/types";
import type { SelectionPolicy } from "../selectionIr";

export function convertCycle7TwoPlusTwo(bundle: BundleOf<"cycle7-2plus2-qb">): SelectionPolicy {
  if (!cycle7TwoPlusTwoBundleValid(bundle)) return { entries: [] };
  const catalog = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  return {
    entries: bundle.policy.entries.map((entry) => {
      const { id, order, goodSavePercent, previousBagPieces, nextBagPrefixPieces, candidateSetupIds } = entry;
      const label = cycle7TwoPlusTwoLabel(entry);
      return {
        id,
        sourceOrder: order,
        annotate: { conditionLabel: id, displayName: label, recommendationLabel: label, goodSavePercent, autoSelect: false },
        alternatives: [{
          when: { op: "all", of: [
            { op: "multiset", window: { base: "build" }, pieces: previousBagPieces },
            { op: "multiset", window: { base: "following-bag", length: 2 }, pieces: nextBagPrefixPieces },
          ] },
          rank: 0,
          targets: candidateSetupIds.map((setupId) => {
            const setup = catalog.get(setupId)!;
            return {
              setupId,
              binding: "exact",
              queueBasis: { direction: "observed" },
              direction: isMirroredRuntimeVariant(setup) ? "mirror" : "source",
              priority: setup.priority ?? 0,
              search: { kind: "extend-placeable-next", additional: 2 },
            };
          }),
        }],
      };
    }),
  };
}

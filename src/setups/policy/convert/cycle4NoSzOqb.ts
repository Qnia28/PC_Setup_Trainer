import { piecePairKey } from "../../core/pieces";
import type { BundleOf } from "../../registry/types";
import { compileCycle4NoSzOqb } from "../cycle4NoSzOqb";
import type { SelectionPolicy } from "../selectionIr";

export function convertCycle4NoSzOqb(bundle: BundleOf<"cycle4-no-sz-oqb">): SelectionPolicy {
  const { boxFamily, precondition } = bundle.policy;
  const { plans } = compileCycle4NoSzOqb(bundle);
  return {
    entries: plans.map((then) => ({
      id: then.id,
      sourceOrder: then.sourceOrder,
      applicability: { classKeys: [piecePairKey(["S", "Z"])] },
      gate: { kind: "box-family-unbuildable", family: boxFamily },
      alternatives: [{
        when: { op: "always" },
        rank: 0,
        targets: [{
          setupId: precondition.id,
          binding: "exact",
          queueBasis: { direction: "observed" },
          direction: "source",
        }],
      }],
      annotate: { conditionLabel: "No SZ OQB" },
      then,
    })),
  };
}

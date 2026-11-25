import type { BundleOf } from "../registry/types";
import { withOqbPlans, type OqbPolicyIR } from "./oqbIr";

export function compileCycle4NoSzOqb(bundle: BundleOf<"cycle4-no-sz-oqb">): OqbPolicyIR {
  const { id, precondition, branches, fallback } = bundle.policy;
  return withOqbPlans(bundle, [{
    id,
    policyKind: "cycle4-no-sz-oqb",
    sourceOrder: 0,
    initial: [{ setupId: precondition.id }],
    orientation: { kind: "identity" },
    checkpoint: {
      placedCount: precondition.placements.length,
      observe: { kind: "cycle4-visible-following-bag", nextWidth: 5, skipWithHold: 1, skipWithoutHold: 2 },
      branchSelection: "all-first-visible",
      continuationSelection: "first-preferred",
      branches: branches.map(({ id, piece, setup }) => ({
        id,
        when: { kind: "piece-visible", piece },
        outcome: { kind: "setups", refs: [{ setupId: setup.id }] },
      })),
      fallback: {
        id: fallback.id,
        outcome: { kind: "setups", refs: [{ setupId: fallback.setup.id }] },
      },
    },
  }]);
}

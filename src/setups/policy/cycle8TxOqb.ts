import type { Cycle8TxOqbBranch } from "../cycle8TxCatalog";
import type { BundleOf } from "../registry/types";
import { withOqbPlans, type OqbBranch, type OqbBranchOutcome, type OqbPolicyIR } from "./oqbIr";

export function compileCycle8TxOqb(bundle: BundleOf<"cycle8-tx">): OqbPolicyIR {
  const { entries, oqbPlans } = bundle.policy.runtimePolicy;
  return withOqbPlans(bundle, oqbPlans.map((plan, sourceOrder) => {
    const branches: OqbBranch[] = [];
    let fallback: OqbBranchOutcome | undefined;
    for (const [index, branch] of plan.branches.entries()) {
      const outcome = exactClassOutcome(branch);
      if (branch.fallback) {
        if (index !== plan.branches.length - 1) throw new Error(`${plan.id}: OQB fallback must be unique and last.`);
        fallback = outcome;
      } else if (plan.observation.kind === "post-build-next-slot" && branch.observedPiece) {
        branches.push({ ...outcome, when: { kind: "piece-in", pieces: [branch.observedPiece] } });
      } else if (plan.observation.kind === "post-build-seven" && branch.predicateKind) {
        branches.push({ ...outcome, when: { kind: "cycle8-post-build", predicate: branch.predicateKind } });
      } else {
        throw new Error(`${plan.id}/${branch.id}: OQB branch does not match its observation.`);
      }
    }
    return {
      id: plan.id,
      policyKind: "cycle8-tx",
      sourceOrder,
      initial: [{ setupId: plan.preconditionSetupId }],
      orientation: { kind: "exact-class", classes: plan.exactClasses, mirroredClasses: ["T>J", "T>Z"], entries },
      checkpoint: {
        placedCount: plan.checkpoint.placedCount,
        observe: { kind: "cycle8-post-build-seven", branchObservation: plan.observation },
        branchSelection: "candidate-cursor",
        continuationSelection: "all-preferred",
        branches,
        fallback,
      },
    };
  }));
}

function exactClassOutcome({ id, action, continuationSetupIds }: Cycle8TxOqbBranch): OqbBranchOutcome {
  if (action === "solve-from-precondition") return { id, outcome: { kind: action } };
  return {
    id,
    outcome: { kind: "setups", refs: (continuationSetupIds ?? []).map((setupId) => ({ setupId })) },
  };
}

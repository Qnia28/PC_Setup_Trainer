import type { SetupSelectionRule } from "../policy";
import type { BundleOf } from "../registry/types";
import { withOqbPlans, type OqbBranchOutcome, type OqbPlan, type OqbPolicyIR } from "./oqbIr";

export function compileCycle3Oqb(bundle: BundleOf<"structured">): OqbPolicyIR {
  if (bundle.cycle !== 3) return withOqbPlans(bundle, []);
  const plans = (bundle.policy?.selectionRules ?? []).flatMap<OqbPlan>((rule, sourceOrder) => {
    if (rule.observation.runtimeSource !== "visible-next-tail-after-precondition"
      || !rule.preconditionSetupIds?.length) return [];

    return [{
      id: rule.id,
      policyKind: "cycle3-staged",
      sourceOrder,
      initial: rule.preconditionSetupIds.map((setupId) => ({ setupId })),
      orientation: { kind: "selected-geometry" },
      checkpoint: {
        placedCount: "selected-geometry",
        observe: { kind: "cycle3-visible-next-tail", length: rule.observation.length },
        branchSelection: "first-match",
        continuationSelection: "best-compatible",
        branches: rule.branches.map((branch) => ({
          ...structuredOutcome(branch.id, branch),
          when: { kind: "sequence-condition", condition: branch.when },
        })),
        fallback: rule.default && structuredOutcome("default", rule.default),
      },
    }];
  });
  return withOqbPlans(bundle, plans);
}

function structuredOutcome(id: string, choice: NonNullable<SetupSelectionRule["default"]>): OqbBranchOutcome {
  const { stagedAction, continuationSetupIds, instruction } = choice;
  if (stagedAction === "solve-from-precondition") return { id, outcome: { kind: stagedAction }, instruction };
  if (stagedAction === "extend-setup") {
    return {
      id,
      outcome: { kind: "setups", refs: (continuationSetupIds ?? []).map((setupId) => ({ setupId })) },
      instruction,
    };
  }
  return { id, outcome: { kind: "unresolved" }, instruction };
}

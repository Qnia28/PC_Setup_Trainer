import type { Piece } from "../../engine/types";
import type { Cycle5AdvancedPostCheckpoint, Cycle5AdvancedPostCheckpointBranch } from "../cycle5AdvancedPolicy";
import type { BundleOf } from "../registry/types";
import {
  withOqbPlans, type OqbBranchOutcome, type OqbCheckpoint, type OqbPlan, type OqbPolicyIR, type OqbPredicate,
} from "./oqbIr";

export function compileCycle5AdvancedOqb(bundle: BundleOf<"cycle5-advanced">): OqbPolicyIR {
  const plans = bundle.policy.entries.flatMap<OqbPlan>((entry) => {
    if (entry.kind !== "oqb") return [];
    const { id, sourceOrder, preconditionSetupId, preconditionTransform, checkpoint, observation } = entry;
    return [{
      id,
      policyKind: "cycle5-advanced",
      sourceOrder,
      initial: preconditionSetupId === null ? [] : [{ setupId: preconditionSetupId, transform: preconditionTransform }],
      initialBestsave: entry.bestsave,
      orientation: { kind: "selected-ref" },
      checkpoint: {
        placedCount: checkpoint.placedCount,
        observe: { kind: "cycle5-advanced", observation },
        branchSelection: "first-match",
        continuationSelection: "all-preferred",
        branches: entry.branches.map((branch) => {
          const bestsave = branch.bestsave ?? entry.bestsave ?? undefined;
          const when: OqbPredicate = observation.kind === "relative-order"
            ? branch.relativeOrder ? { kind: "relative-order", ...branch.relativeOrder } : { kind: "never" }
            : piecePredicate(branch.observedPieces);
          return {
            id: branch.id,
            when,
            outcome: branch.terminal ? { kind: "solve-from-precondition" } : {
              kind: "setups",
              refs: branch.continuationSetupRefs,
              bestsave,
              postCheckpoint: branch.postCheckpoint && compilePostCheckpoint(branch.postCheckpoint),
            },
          };
        }),
      },
    }];
  });
  return withOqbPlans(bundle, plans);
}

function piecePredicate(pieces?: readonly Piece[]): OqbPredicate {
  return pieces?.length ? { kind: "piece-in", pieces } : { kind: "never" };
}

function compilePostCheckpoint({ observation, branches }: Cycle5AdvancedPostCheckpoint): OqbCheckpoint {
  // The legacy nested probe supplies piece predicates only, even for relative-order observations.
  const fallback = branches.find((branch) => branch.fallback === true);
  return {
    placedCount: "selected-geometry",
    observe: { kind: "cycle5-advanced", observation },
    branchSelection: "first-match",
    continuationSelection: "all-preferred",
    branches: branches.filter((branch) => branch.fallback !== true).map((branch) => ({
      ...nestedOutcome(branch),
      when: observation.kind === "relative-order" ? { kind: "never" } : piecePredicate(branch.observedPieces),
    })),
    fallback: fallback && nestedOutcome(fallback),
  };
}

function nestedOutcome({ id, continuationSetupRefs, action }: Cycle5AdvancedPostCheckpointBranch): OqbBranchOutcome {
  return {
    id,
    outcome: action
      ? { kind: "place-piece", ...action }
      : { kind: "setups", refs: continuationSetupRefs ?? [] },
  };
}

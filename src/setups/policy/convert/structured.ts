import type { Piece } from "../../../engine/types";
import type { PolicyChoice, PolicyCondition } from "../../policy";
import type { BundleOf } from "../../registry/types";
import type { WindowRef } from "../../view/types";
import { compileCycle3Oqb } from "../cycle3Oqb";
import type { QueueCondition } from "../queueCondition";
import type { SelectionPolicy, StructuredAnnotationRule } from "../selectionIr";

export function convertStructured(bundle: BundleOf<"structured">): SelectionPolicy {
  const { cycle, policy } = bundle;
  if (!policy) return { entries: [] };

  const rules = policy.selectionRules;
  const { plans } = compileCycle3Oqb(bundle);
  const plansById = new Map(plans.map((plan) => [plan.id, plan]));

  return {
    entries: [],
    structured: {
      annotations: rules.map((rule): StructuredAnnotationRule => {
        const staged = rule.observation.runtimeSource === "visible-next-tail-after-precondition";
        const window: WindowRef = {
          base: staged ? "next" : cycle === 3 ? "new-bag" : "following-bag",
          length: rule.observation.length,
        };
        const observation = staged ? "after-checkpoint" : cycle === 2 || cycle === 3 ? window : "not-observed";
        const then = plansById.get(rule.id);
        return {
          id: rule.id,
          candidateSetupIds: rule.candidateSetupIds,
          observation,
          ...(cycle === 2 && !staged ? { requiresHold: true } : {}),
          ...(then ? { then } : {}),
          branches: rule.branches.map((branch) => ({
            id: branch.id, when: convertCondition(branch.when, window), ...preference(branch),
          })),
          ...(rule.default ? { fallback: preference(rule.default) } : {}),
        };
      }),
      initialEligibility: rules.flatMap((rule) => {
        const eligibility = rule.initialEligibility;
        if (!eligibility) return [];
        return [{
          setupIds: rule.preconditionSetupIds ?? rule.candidateSetupIds,
          when: convertCondition(eligibility.when, { base: "new-bag", length: eligibility.observation.length }),
          requiresUnbuildableSetupIds: eligibility.requiresUnbuildableSetupIds,
        }];
      }),
      continuationOnlySetupIds: rules.flatMap((rule) => plansById.has(rule.id) ? [
        ...rule.branches.flatMap((branch) => branch.continuationSetupIds ?? []),
        ...(rule.default?.continuationSetupIds ?? []),
      ] : []),
      buildConstraints: policy.buildConstraints,
    },
  };
}

function preference({ preferSetupIds, resultMetrics }: PolicyChoice) {
  return { preferSetupIds, solveRate: resultMetrics?.solveRate };
}

function convertCondition(condition: PolicyCondition, window: WindowRef): QueueCondition {
  const values = condition.values ?? [];
  switch (condition.operator) {
    case "prefixIn": return { op: "prefix-in", window, values };
    case "contains":
    case "containsAll": return { op: "contains", window, pieces: values as Piece[] };
    case "orderBefore": {
      const [a, b] = values as Piece[];
      return a && b ? { op: "before", window, a, b } : { op: "any", of: [] };
    }
    case "allOf": return { op: "all", of: (condition.conditions ?? []).map((part) => convertCondition(part, window)) };
    case "anyOf": return { op: "any", of: (condition.conditions ?? []).map((part) => convertCondition(part, window)) };
    case "not": return condition.condition
      ? { op: "not", of: convertCondition(condition.condition, window) }
      : { op: "any", of: [] };
  }
}

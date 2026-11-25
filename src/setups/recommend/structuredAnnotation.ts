import type { PolicyEvaluation } from "../policy";
import { evaluateCondition, resolveWindow } from "../policy/evaluateCondition";
import type { SelectionPolicy } from "../policy/selectionIr";
import type { SetupVariant } from "../schema";
import type { QueueView } from "../view/types";

export function evaluateStructuredAnnotation(
  policy: SelectionPolicy | undefined,
  setup: SetupVariant,
  catalog: readonly SetupVariant[],
  windows: QueueView["windows"],
): PolicyEvaluation | null {
  const rule = policy?.structured?.annotations.find(({ candidateSetupIds: ids }) =>
    ids.includes(setup.id)
    || (setup.policySourceId !== undefined && ids.includes(setup.policySourceId))
    || (setup.mirrorOf !== undefined && ids.includes(setup.mirrorOf)));
  if (!rule) return null;

  const unobserved = { ruleId: rule.id, branchId: "unobserved", preferred: false };
  if (rule.observation === "after-checkpoint") {
    return { ...unobserved, reason: "This staged policy is evaluated only after its precondition is completed." };
  }

  const observation = rule.observation === "not-observed" || (rule.requiresHold && !windows.hold?.length)
    ? undefined
    : resolveWindow(windows, rule.observation);
  if (!observation) {
    return {
      ...unobserved,
      reason: "The first three pieces of the next bag are not fully visible, so the fixed-orientation base rate is used.",
    };
  }

  const branch = rule.branches.find(({ when }) => evaluateCondition(when, windows) === "matched");
  const choice = branch ?? rule.fallback;
  const prefix = observation.join("");
  const observedPrefix = [...observation];
  if (!choice) {
    return {
      ...unobserved,
      observedPrefix,
      reason: `No policy branch matches next-bag prefix ${prefix}; the fixed-orientation base rate is used.`,
    };
  }

  const preferred = isPreferredVariant(setup, choice.preferSetupIds, catalog);
  return {
    ruleId: rule.id,
    branchId: branch?.id ?? "default",
    observedPrefix,
    preferred,
    solveRate: preferred ? choice.solveRate : undefined,
    reason: preferred
      ? `Recommended for next-bag prefix ${prefix}.`
      : `This is the opposite orientation for next-bag prefix ${prefix}; the fixed-orientation base rate is used.`,
  };
}

function isPreferredVariant(
  setup: SetupVariant,
  ids: readonly string[],
  catalog: readonly SetupVariant[],
): boolean {
  return ids.includes(setup.id)
    || (setup.policySourceId !== undefined && ids.includes(setup.policySourceId))
    || ((setup.side === "left" || setup.side === "right")
      && ids.some((id) => catalog.find((candidate) => candidate.id === id)?.side === setup.side));
}

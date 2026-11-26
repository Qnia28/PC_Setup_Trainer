import type { Piece } from "../../../engine/types";
import type {
  Cycle5AdvancedPolicyEntry, Cycle5AdvancedQueuePattern, Cycle5AdvancedSetupRef,
} from "../../cycle5AdvancedPolicy";
import type { BundleOf } from "../../registry/types";
import { normalizeSelectedCycle5AdvancedPolicy } from "../../selectedCycle5AdvancedPolicyAdapter";
import { compileCycle5AdvancedOqb } from "../cycle5AdvancedOqb";
import type { QueueCondition } from "../queueCondition";
import type {
  SelectionAlternative, SelectionPolicy, SelectionQueueBasis, SelectionTargetPath,
} from "../selectionIr";

export function convertCycle5Advanced(bundle: BundleOf<"cycle5-advanced">): SelectionPolicy {
  const policy = normalizeSelectedCycle5AdvancedPolicy(bundle.policy, bundle.bundleId);
  const { plans } = compileCycle5AdvancedOqb({ ...bundle, policy });
  const plansById = new Map(plans.map((plan) => [plan.id, plan]));
  const routeMirror = bundle.route?.sourceDirection === "horizontal-runtime-mirror";
  const queueBasis: SelectionQueueBasis = {
    direction: routeMirror ? "reflected" : "observed",
    visibleSevenClassPrefixes: classPrefixes(policy.entries),
  };
  const orderedEntries = policy.entries.map((entry, dictionaryOrder) => ({ entry, dictionaryOrder }))
    .sort((a, b) => a.entry.sourceOrder - b.entry.sourceOrder);

  return {
    entries: orderedEntries.map(({ entry, dictionaryOrder }) => {
      const { id, sourceOrder, bestsave } = entry;
      const common = { id, sourceOrder, dictionaryOrder };
      if (entry.kind === "oqb") {
        const { preconditionSetupId, preconditionTransform, checkpoint } = entry;
        const targets: SelectionTargetPath[] = preconditionSetupId ? [{
          ...targetFor({ setupId: preconditionSetupId, transform: preconditionTransform }, queueBasis),
          expectedPlacementCount: checkpoint.placedCount,
          buildPool: "piece-multiset-only",
        }] : [];
        return {
          ...common,
          alternatives: entry.initialPatterns.flatMap((pattern) => bindPattern(pattern, targets, queueBasis)),
          annotate: { bestsave },
          then: plansById.get(id)!,
        };
      }
      return {
        ...common,
        alternatives: entry.alternatives.flatMap(({ pattern, setupRefs }) =>
          bindPattern(pattern, setupRefs.map((ref) => targetFor(ref, queueBasis)), queueBasis)),
        annotate: { bestsave, postBuildAvailability: entry.postBuildAvailability },
        ...(entry.directTwoLinePc ? { directTwoLinePc: true as const } : {}),
      };
    }),
  };
}

function classPrefixes(entries: readonly Cycle5AdvancedPolicyEntry[]): readonly (readonly [Piece, Piece])[] {
  // Prefix precedence follows file order, not the rule-priority sort.
  return entries.flatMap((entry) => entry.kind === "direct"
    ? entry.alternatives.map(({ pattern }) => pattern) : entry.initialPatterns)
    .flatMap(({ scope, parts: [first] }) => {
      if (scope !== "visible-seven" || first?.kind !== "ordered" || first.symbols.length !== 2) return [];
      const [a, b] = first.symbols;
      return a === "X" || b === "X" ? [] : [[a, b] as const];
    });
}

function bindPattern(
  pattern: Cycle5AdvancedQueuePattern,
  targets: readonly SelectionTargetPath[],
  queueBasis: SelectionQueueBasis,
): SelectionAlternative[] {
  const when: QueueCondition = {
    op: "pattern",
    window: pattern.scope === "visible-seven" ? { base: "visible-seven", length: 7 } : { base: "new-bag", length: 5 },
    parts: pattern.parts,
    excludes: pattern.excludes?.map(({ parts }) => parts),
  };
  const base = { when, rank: 0, dictionaryFormat: "cycle5-pattern" as const };
  return targets.length ? targets.map((target) => ({ ...base, targets: [target] }))
    : [{ ...base, queueBasis, targets: [] }];
}

function targetFor(
  { setupId, transform = "identity", displayHoldPiece }: Cycle5AdvancedSetupRef,
  queueBasis: SelectionQueueBasis,
): SelectionTargetPath {
  const mirror = (queueBasis.direction === "reflected") !== (transform === "mirror-x");
  return {
    setupId, binding: "source", transform, queueBasis,
    direction: mirror ? "mirror" : "source",
    ...(displayHoldPiece ? { annotate: { displayHoldPiece } } : {}),
  };
}

import { cycle1AdvancedQbConditionLabel } from "../../cycle1AdvancedQbCatalog";
import type { BundleOf } from "../../registry/types";
import type { QueueCondition } from "../queueCondition";
import type { SelectionAlternative, SelectionPolicy, SelectionQueueBasis, SelectionTargetPath } from "../selectionIr";

const queueBasis: SelectionQueueBasis = { direction: "observed" };

export function convertCycle1AdvancedQb({ policy }: BundleOf<"cycle1-advanced-qb">): SelectionPolicy {
  return {
    entries: policy.entries.map((entry, sourceOrder) => {
      const branchId = entry.orderedLastTwo.join("");
      const label = cycle1AdvancedQbConditionLabel(entry);
      const ordered: QueueCondition = { op: "prefix-in", window: { base: "last-two", length: 2 }, values: [branchId] };
      const holdEmpty: QueueCondition = { op: "multiset", window: { base: "hold" }, pieces: [] };
      const targets: SelectionTargetPath[] = entry.candidateGroups.flat().map((ref) => ({
        setupId: ref.setupId,
        binding: "exact",
        queueBasis,
        direction: ref.transform === "mirror-x" ? "mirror" : "source",
        transform: ref.transform,
        transformException: ref.transformRule === "fixed-left-srs-exception" ? ref.transformRule : undefined,
        boxMode: ref.boxMode,
        solveRate: ref.solveRate,
        cycle1RefRank: {
          rankGroup: ref.rankGroup,
          pieceCount: ref.pieceCount,
          itemOrder: ref.itemOrder,
          frameOrder: ref.frameOrder,
        },
      }));
      const alternatives: SelectionAlternative[] = ([
        ["hold-occupied", { op: "not", of: holdEmpty }, 3],
        ["hold-empty-inferred-complement", holdEmpty, 4],
      ] as const).map(([observationBasis, holdCondition, length]) => ({
        queueBasis,
        when: { op: "all", of: [holdCondition, ordered] },
        rank: 0,
        targets,
        search: { kind: "limited-next-window", window: { base: "next", length }, observationBasis },
      }));
      return { id: entry.id, branchId, sourceOrder, alternatives,
        annotate: { conditionLabel: label, recommendationLabel: label } };
    }),
  };
}

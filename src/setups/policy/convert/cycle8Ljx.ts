import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../../core/setupIdentity";
import type { BundleOf } from "../../registry/types";
import type { SelectionPolicy } from "../selectionIr";
import { cycle8ProjectedTarget } from "./cycle8Replacement";

export function convertCycle8Ljx({ catalog, policy }: BundleOf<"cycle8-ljx">): SelectionPolicy {
  return {
    setupCycle: 8,
    entries: catalog.flatMap((setup) => {
      const id = canonicalSourceSetupId(setup);
      const entry = policy.runtimePolicy.entries.find(({ setupId }) => setupId === id);
      if (!entry) return [];
      const exactClass = isMirroredRuntimeVariant(setup) ? entry.mirrorClass : entry.sourceClass;
      return [{
        id: setup.id,
        sourceOrder: entry.sourceOrder,
        alternatives: [{ when: { op: "always" }, rank: entry.familyKind === "general-4p" ? 0 : 1, targets: [{
          ...cycle8ProjectedTarget(setup, entry, exactClass),
          solveRate: setup.solveRate,
          annotate: { sourceRecommended: entry.sourceRecommended },
        }] }],
      }];
    }),
  };
}

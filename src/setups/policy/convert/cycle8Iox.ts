import { canonicalSourceSetupId } from "../../core/setupIdentity";
import type { BundleOf } from "../../registry/types";
import type { SelectionPolicy } from "../selectionIr";
import { cycle8ProjectedTarget, cycle8VariantClass } from "./cycle8Replacement";

export function convertCycle8Iox({ catalog, policy }: BundleOf<"cycle8-iox">): SelectionPolicy {
  return {
    setupCycle: 8,
    entries: catalog.flatMap((setup) => {
      const id = canonicalSourceSetupId(setup);
      const entry = policy.runtimePolicy.entries.find(({ setupId }) => setupId === id);
      if (!entry) return [];
      const exactClass = cycle8VariantClass(setup, entry);
      const twoLinePc = policy.runtimePolicy.twoLinePcPlans?.find(({ setupId }) => setupId === id);
      return [{
        id: setup.id,
        sourceOrder: entry.sourceOrder,
        alternatives: [{ when: { op: "always" }, rank: 0, targets: [{
          ...cycle8ProjectedTarget(setup, entry, exactClass),
          annotate: { sourceRecommended: entry.sourceRecommended, twoLinePc },
        }] }],
      }];
    }),
  };
}

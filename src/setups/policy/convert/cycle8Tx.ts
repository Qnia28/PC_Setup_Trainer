import { canonicalSourceSetupId } from "../../core/setupIdentity";
import {
  cycle8TxConditionLabel, type Cycle8TxDirectQbEntry, type Cycle8TxExactClass, type Cycle8TxOqbPlan,
} from "../../cycle8TxCatalog";
import type { BundleOf } from "../../registry/types";
import { compileCycle8TxOqb } from "../cycle8TxOqb";
import type { OqbPlan } from "../oqbIr";
import type { QueueCondition } from "../queueCondition";
import type { SelectionEntry, SelectionPolicy, SelectionTargetPath } from "../selectionIr";
import { cycle8ProjectedTarget, cycle8VariantClass } from "./cycle8Replacement";

export function convertCycle8Tx(bundle: BundleOf<"cycle8-tx">): SelectionPolicy {
  const { catalog, policy: { runtimePolicy } } = bundle;
  const general: SelectionEntry[] = [];
  const projected = catalog.flatMap((setup) => {
    const canonicalId = canonicalSourceSetupId(setup);
    const entry = runtimePolicy.entries.find(({ setupId }) => setupId === canonicalId);
    if (!entry) return [];
    const exactClass = cycle8VariantClass(setup, entry);
    const target = cycle8ProjectedTarget(setup, entry, exactClass, reflectsTxClass(exactClass));
    if (entry.familyKind === "general-4p" || entry.familyKind === "general-3p") {
      general.push({ id: setup.id, sourceOrder: entry.sourceOrder,
        alternatives: [{ when: { op: "always" }, rank: 0, targets: [target] }] });
    }
    return [{ canonicalId, exactClass, target }];
  });
  const { plans } = compileCycle8TxOqb(bundle);
  return {
    setupCycle: 8,
    entries: [
      ...general,
      ...runtimePolicy.directQb.map((entry, order) => compileTxRule(entry, order, projected)),
      ...runtimePolicy.oqbPlans.map((entry, order) => compileTxRule(entry, order, projected, plans[order])),
    ],
  };
}

function reflectsTxClass(exactClass: Cycle8TxExactClass): boolean {
  return exactClass === "T>J" || exactClass === "T>Z";
}

function compileTxRule(
  entry: Cycle8TxDirectQbEntry | Cycle8TxOqbPlan,
  sourceOrder: number,
  projected: readonly { canonicalId: string; exactClass: Cycle8TxExactClass; target: SelectionTargetPath }[],
  then?: OqbPlan,
): SelectionEntry {
  const { id, exactClasses, initialWindow } = entry;
  const { hold, activeNextPermutation, nextCount, followingPiece } = initialWindow;
  const when: QueueCondition = { op: "all", of: [
    { op: "prefix-in", window: { base: "hold", length: 1 }, values: [hold] },
    { op: "multiset", window: { base: "active-next", length: nextCount + 1 }, pieces: activeNextPermutation },
    ...(followingPiece === undefined ? [] : [{
      op: "prefix-in", window: { base: "next", start: nextCount, length: 1 }, values: [followingPiece],
    }] as const),
  ] };
  const direct = "setupIds" in entry;
  const setupIds = direct ? entry.setupIds : [entry.preconditionSetupId];
  return {
    id,
    branchId: direct ? "direct" : undefined,
    sourceOrder,
    applicability: { exactClasses },
    then,
    alternatives: [{
      when,
      rank: 0,
      dictionaryFormat: "cycle8-tx",
      targets: projected.flatMap(({ canonicalId, exactClass, target }) => {
        if (target.family !== (direct ? "qb" : "oqb") || !exactClasses.includes(exactClass)
          || !setupIds.includes(canonicalId)) return [];
        const label = cycle8TxConditionLabel(entry, exactClass, direct ? "QB" : "OQB");
        return [{ ...target, annotate: {
          conditionLabel: label,
          recommendationLabel: label,
          postBuildHold: direct ? entry.postBuildHold : undefined,
        } }];
      }),
    }],
  };
}

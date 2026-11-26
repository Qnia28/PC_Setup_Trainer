import { cycle7QbDisplayName, type Cycle7QbPolicyEntry } from "../../cycle7QbCatalog";
import { mirrorSetup } from "../../mirror";
import type { BundleOf } from "../../registry/types";
import type { WindowRef } from "../../view/types";
import type { Cycle7QbRankerId, GeometryDirection, QueueCondition } from "../queueCondition";
import type { SelectionAlternative, SelectionPolicy, SelectionRank, SelectionTargetPath } from "../selectionIr";

type QbClass = Cycle7QbPolicyEntry["priorPoolClass"] | "JSZ";
const followingFour = { base: "following-bag", length: 4 } as const satisfies WindowRef;
const requiredWindows = [{ window: { base: "hold", length: 1 } }, { window: followingFour, distinct: true }] as const;

export function convertCycle7Qb(bundle: BundleOf<"cycle7-qb">): SelectionPolicy {
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  const formRules = bundle.policy.runtimePolicy?.formSelectionRules ?? [];
  return {
    entries: bundle.policy.entries.flatMap((entry) => {
      const source = byId.get(entry.setupId);
      if (!source) return [];
      const { id, sourceOrder, conditionId, conditionLabel, runtimeDescription, priorPoolClass, mirror } = entry;
      const rank: SelectionRank = { kind: "cycle7-qb", id: conditionId as Cycle7QbRankerId, window: followingFour };
      const routes: Array<{ classKey: QbClass; direction: GeometryDirection }> = [
        { classKey: priorPoolClass, direction: "source" },
      ];
      if (mirror.kind === "class-mirror") routes.push({ classKey: "JSZ", direction: "mirror" });
      if (mirror.kind === "conditional-horizontal") routes.push({ classKey: priorPoolClass, direction: "mirror" });

      const alternatives = routes.flatMap<SelectionAlternative>(({ classKey, direction }) => {
        const reflected = direction === "mirror";
        const target: SelectionTargetPath = {
          setupId: entry.setupId,
          binding: "exact",
          applicability: { classKeys: [classKey] },
          queueBasis: { direction: classKey === "JSZ" ? "reflected" : "observed" },
          direction,
          transform: reflected ? "mirror-x" : "identity",
          annotate: { displayName: cycle7QbDisplayName(classKey, entry, reflected ? mirrorSetup(source) : source) },
        };
        const form = formRules.find((rule) => rule.conditionId === conditionId
          && (rule.priorPoolClass === classKey || rule.mirrorClass === classKey));
        if (!form) return [{ when: { op: "always" }, rank, targets: [target] }];

        const { pieces, pivot } = form.allBefore;
        const when: QueueCondition = {
          op: "all",
          of: [
            { op: "contains", window: followingFour, pieces: [pivot] },
            ...pieces.map((a) => ({ op: "before", window: followingFour, a, b: pivot } as const)),
          ],
        };
        const applicableTarget: SelectionTargetPath = {
          ...target,
          applicability: { ...target.applicability, requiredWindows: [
            { window: { base: "following-bag", length: form.visiblePrefixLength } },
          ] },
        };
        return [
          { when, rank, targets: [{ ...applicableTarget, geometryId: form.selectSetupId }] },
          { when: { op: "not", of: when }, rank, targets: [{ ...applicableTarget, geometryId: form.otherwiseSetupId }] },
        ];
      });
      return [{ id, sourceOrder, applicability: { requiredWindows }, alternatives,
        annotate: { conditionLabel, guidance: runtimeDescription ?? conditionLabel } }];
    }),
  };
}

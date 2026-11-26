import type { Piece } from "../../../engine/types";
import { sortedSignature } from "../../core/pieces";
import {
  cycle2AdvancedQbClass, cycle2AdvancedQbConditionLabel, cycle2AdvancedQbSaveTargets,
  type Cycle2AdvancedQbClass, type Cycle2AdvancedQbPolicy,
} from "../../cycle2AdvancedQb";
import { mirrorPiece } from "../../mirror";
import type { BundleOf } from "../../registry/types";
import type { WindowRef } from "../../view/types";
import type { GeometryDirection, QueueCondition } from "../queueCondition";
import type { SelectionAlternative, SelectionPolicy, SelectionTargetPath } from "../selectionIr";

const followingThree = { base: "following-bag", length: 3 } as const satisfies WindowRef;
const requiredWindows = [{ window: { base: "hold", length: 1 } }, { window: followingThree, distinct: true }] as const;
const pieceToken = /^[IJLOSTZ]+$/;

export function convertCycle2Qb({ policy, includeRuntimeDisabled }: BundleOf<"cycle2-qb">): SelectionPolicy {
  const classes = classesBySourcePool(policy);
  return {
    entries: policy.entries.flatMap((entry) => {
      if (entry.runtimeEnabled === false && !includeRuntimeDisabled) return [];
      const { id, setupId, sourceOrder, sourcePool, runtimeCondition } = entry;
      const targets: SelectionTargetPath[] = (classes.get(sourcePool) ?? []).flatMap((classInfo) => {
        const directions: GeometryDirection[] = classInfo.mirroredClass ? ["mirror"]
          : classInfo.selfMirroredClass && runtimeCondition.automaticMirror !== false ? ["source", "mirror"] : ["source"];
        return directions.map((direction) => {
          const mirrored = direction === "mirror";
          const [a, b] = runtimeCondition.buildOrderBefore ?? [];
          return {
            setupId,
            binding: "exact",
            applicability: { classKeys: [classInfo.actualPool] },
            queueBasis: { direction: mirrored ? "reflected" : "observed" },
            direction,
            transform: mirrored ? "mirror-x" : "identity",
            expectedPlacementCount: entry.setupBuildPieceCount,
            boxMode: "all-wall-minimals",
            ...(a && b ? { when: { op: "before", window: { base: "build" }, a, b } as const } : {}),
            annotate: {
              conditionLabel: cycle2AdvancedQbConditionLabel(entry, mirrored),
              saveTargets: cycle2AdvancedQbSaveTargets(entry, mirrored),
              saveTargetMode: entry.saveTargetMode,
            },
          };
        });
      });
      const parsed = runtimeCondition.includeNextBagPatterns.map(compileAtomicPattern);
      const [a, b] = runtimeCondition.nextBagOrderBefore ?? [];
      const nextOrder = a && b ? { op: "before", window: followingThree, a, b } as const : undefined;
      const alternatives: SelectionAlternative[] = parsed.every((atom) => atom !== null)
        ? parsed.map(({ when, rank, fallback }) => ({
          when: nextOrder ? { op: "all", of: [when, nextOrder] } : when,
          rank: nextOrder ? Math.min(rank, 5) : rank,
          fallback,
          targets,
        }))
        : [];
      return [{
        id, sourceOrder, applicability: { requiredWindows }, alternatives,
        annotate: { guidance: runtimeCondition.guidance },
        dictionary: { sourcePool, includeNextBagPatterns: runtimeCondition.includeNextBagPatterns },
      }];
    }),
  };
}

function classesBySourcePool(policy: Cycle2AdvancedQbPolicy): Map<string, Cycle2AdvancedQbClass[]> {
  const actualPools = new Set<string>();
  for (const { sourcePool } of policy.entries) {
    if (sourcePool.length !== 4 || !pieceToken.test(sourcePool)) continue;
    const source = [...sourcePool] as Piece[];
    actualPools.add(sortedSignature(source));
    actualPools.add(sortedSignature(source.map(mirrorPiece)));
  }
  const bySource = new Map<string, Cycle2AdvancedQbClass[]>();
  for (const actual of actualPools) {
    // Resolve with the full policy: even the first disabled entry still supplies the class mapping.
    const info = cycle2AdvancedQbClass(policy, [...actual] as Piece[]);
    if (!info) continue;
    const routes = bySource.get(info.sourcePool) ?? [];
    routes.push(info);
    bySource.set(info.sourcePool, routes);
  }
  return bySource;
}

type AtomicPattern = { when: QueueCondition; rank: number; fallback?: true };

function compileAtomicPattern(raw: string): AtomicPattern | null {
  const label = raw.replace(/\s+(?:3p|4p)(?:\s+\d+)?$/i, "")
    .replace(/\s+\d+$/, "").replace(/\s+alternate order$/i, "").trim();
  if (label === "All Other Cases") return { when: { op: "always" }, rank: 100, fallback: true };

  const exact = /^=([IJLOSTZ]{3})$/.exec(label);
  if (exact) return { when: { op: "prefix-in", window: followingThree, values: [exact[1]] }, rank: 0 };

  const bracketFirst = /^\[([IJLOSTZ]{2})\]!([IJLOSTZX])$/.exec(label);
  if (bracketFirst) return { when: { op: "pattern", window: followingThree, parts: [
    { kind: "permutation", symbols: [...bracketFirst[1]] as Piece[] },
    { kind: "ordered", symbols: [bracketFirst[2] as Piece | "X"] },
  ] }, rank: 0 };
  const leadingPiece = /^([IJLOSTZ])\[([IJLOSTZ]{2})\]!$/.exec(label);
  if (leadingPiece) return { when: { op: "pattern", window: followingThree, parts: [
    { kind: "ordered", symbols: [leadingPiece[1] as Piece] },
    { kind: "permutation", symbols: [...leadingPiece[2]] as Piece[] },
  ] }, rank: 0 };

  // Both signs use left-to-right arrival order, as does the comma notation.
  const order = /^([IJLOSTZ])[<>,]([IJLOSTZ])$/.exec(label);
  if (order) return { when: { op: "before", window: followingThree, a: order[1] as Piece, b: order[2] as Piece }, rank: 20 };

  if (!pieceToken.test(label) || new Set(label).size !== label.length) return null;
  const pieces = [...label] as Piece[];
  if (pieces.length === 3) return { when: { op: "multiset", window: followingThree, pieces }, rank: 10 };
  if (pieces.length <= 2) return { when: { op: "contains", window: followingThree, pieces }, rank: pieces.length === 2 ? 30 : 40 };
  return null;
}

import { sortedSignature } from "../../core/pieces";
import { formatDuplicatePairForDisplay } from "../../../engine/pieceDisplay";
import type { Piece } from "../../../engine/types";
import { mirrorPiece, mirrorSetup } from "../../mirror";
import type { BundleOf } from "../../registry/types";
import type { SetupVariant } from "../../schema";
import { renderConditionText } from "../conditionText";
import { CYCLE2_DUPLICATE_FOLLOWING_THREE, type Cycle2DuplicateCondition } from "../cycle2Duplicate";
import type { SelectionEntry, SelectionPolicy, SelectionTargetPath, StructuredInitialEligibility, StructuredSelection } from "../selectionIr";

type DuplicateBundle = BundleOf<"cycle2-duplicate">;

export function convertCycle2Duplicate({ policy, route, catalog }: DuplicateBundle): SelectionPolicy {
  const { classKey, sourceDirection } = route;
  const reflectedRoute = sourceDirection === "horizontal-runtime-mirror";
  const drawnKey = reflectedRoute ? sortedSignature(([...classKey] as Piece[]).map(mirrorPiece)) : classKey;
  const pieceCounts = new Map(catalog.map(({ id, placements }) => [id, placements.length]));
  const metrics = indexMetrics(policy);
  const entries: SelectionEntry[] = [];
  const constraints = new Map<string, NonNullable<StructuredSelection["buildConstraints"]>[number]>();
  const initialEligibility: StructuredInitialEligibility[] = [];
  for (const entry of policy.entries) {
    if (entry.classKey !== drawnKey && entry.classKey !== classKey) continue;
    const { id, sourceOrder, setupId, requiredSavedPiece, saveTargets, saveTargetMode, sourceRecommended } = entry;
    const mirror = (entry.transform === "mirror-x") !== (reflectedRoute && entry.classKey === drawnKey);
    const transform = mirror ? "mirror-x" : "identity";
    const applicability = { classKeys: [classKey] };
    const expectedPlacementCount = pieceCounts.get(setupId)!;
    const qb = entry.kind === "qb";
    const when = qb ? entry.when : { op: "always" } as const;
    const target: SelectionTargetPath = {
      setupId, binding: "source", applicability, transform,
      direction: mirror ? "mirror" : "source",
      queueBasis: { direction: mirror ? "reflected" : "observed" },
      expectedPlacementCount,
      family: qb ? "qb" : expectedPlacementCount === 3 ? "general-3p" : "general-4p",
      solveRate: metrics.get(metricKey(setupId, classKey, mirror))?.solveRate,
      annotate: {
        conditionLabel: qb ? `Following bag (3): ${renderConditionText({
          format: "structured", condition: mirror ? reflectedCondition(entry.when) : entry.when,
        })}` : undefined,
        saveTargets: mirror ? saveTargets?.map(mirrorPiece) : saveTargets,
        saveTargetMode, sourceRecommended,
      },
    };
    const fallback = !qb ? entry.fallback : undefined;
    entries.push({
      id, sourceOrder,
      applicability: qb ? {
        ...applicability,
        requiredWindows: [{ window: CYCLE2_DUPLICATE_FOLLOWING_THREE, distinct: true }],
      } : applicability,
      alternatives: [{ when, rank: 0, fallback, targets: [target] }],
    });
    const physicalId = cycle2DuplicateTargetId(target);
    if (requiredSavedPiece && !constraints.has(physicalId)) {
      constraints.set(physicalId, {
        id, candidateSetupIds: [physicalId], exactPoolSignature: classKey,
        requiredSavedPiece: mirror ? mirrorPiece(requiredSavedPiece) : requiredSavedPiece,
      });
    }
    if (!qb && entry.requiresUnbuildableSetupIds) {
      initialEligibility.push({ setupIds: [setupId], when, requiresUnbuildableSetupIds: entry.requiresUnbuildableSetupIds });
    }
  }
  return {
    entries: entries.sort((a, b) => a.sourceOrder - b.sourceOrder),
    structured: { annotations: [], buildConstraints: [...constraints.values()], initialEligibility },
  };
}

export function cycle2DuplicateTargetId({ setupId, transform }: SelectionTargetPath): string {
  return transform === "mirror-x" ? `${setupId}--mirror` : setupId;
}

export function projectCycle2DuplicateCatalog(
  { route, catalog, policy: sourcePolicy }: DuplicateBundle, policy: SelectionPolicy,
): SetupVariant[] {
  const sources = new Map(catalog.map((setup) => [setup.id, setup]));
  const metrics = indexMetrics(sourcePolicy);
  const projected = new Map<string, SetupVariant>();
  for (const { alternatives } of policy.entries) {
    for (const { targets } of alternatives) {
      for (const target of targets) {
        const id = cycle2DuplicateTargetId(target);
        if (projected.has(id)) continue;
        const source = sources.get(target.setupId)!;
        const mirror = target.transform === "mirror-x";
        const values = metrics.get(metricKey(source.id, route.classKey, mirror));
        projected.set(id, {
          ...(mirror ? mirrorSetup(source) : source),
          displayName: formatDuplicatePairForDisplay([...route.classKey] as Piece[]),
          solveRate: values?.solveRate, saves: values?.saves, saveMetricKind: values?.saveMetricKind,
        });
      }
    }
  }
  return [...projected.values()];
}

function indexMetrics({ metrics }: DuplicateBundle["policy"]) {
  return new Map(metrics.map(({ setupId, direction, values }) => [`${setupId}:${direction}`, values]));
}

function metricKey(setupId: string, classKey: string, mirror: boolean): string {
  return `${setupId}:${mirror ? "mirror-class" : "source-basis"}-${classKey.toLowerCase()}`;
}

function reflectedCondition(condition: Cycle2DuplicateCondition): Cycle2DuplicateCondition {
  switch (condition.op) {
    case "contains":
    case "multiset": return { ...condition, pieces: condition.pieces.map(mirrorPiece) };
    case "before": return { ...condition, a: mirrorPiece(condition.a), b: mirrorPiece(condition.b) };
    case "pattern": return { ...condition, parts: condition.parts.map((part) => ({
      ...part, symbols: part.symbols.map((symbol) => symbol === "X" ? symbol : mirrorPiece(symbol)),
    })) };
    case "all":
    case "any": return { ...condition, of: condition.of.map(reflectedCondition) };
  }
}

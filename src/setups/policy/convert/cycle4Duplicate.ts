import { mirrorPiece, mirrorSetup } from "../../mirror";
import type { BundleOf } from "../../registry/types";
import type { SetupVariant } from "../../schema";
import type { OqbCheckpoint, OqbPlan, OqbPolicyIR } from "../oqbIr";
import type {
  Cycle4DuplicateCondition, Cycle4DuplicateEntry, Cycle4DuplicateTwoLinePc,
} from "../schema/cycle4Duplicate";
import type {
  SelectionAlternative, SelectionAnnotations, SelectionEntry, SelectionPolicy, SelectionTargetPath,
  StructuredInitialEligibility,
} from "../selectionIr";

type Bundle = BundleOf<"cycle4-duplicate">;
type Condition = Cycle4DuplicateCondition | { readonly op: "always" };
type AuthoredEntry = Exclude<Cycle4DuplicateEntry, { routeScope: "exact" }>;
type StagedEntry = Extract<AuthoredEntry, { kind: "oqb" }>;

export type Cycle4DuplicateOqbObservation = { kind: "cycle4-duplicate-following-three" };
export type Cycle4DuplicateOqbPlan = Omit<OqbPlan, "policyKind" | "checkpoint"> & {
  policyKind: "cycle4-duplicate-oqb";
  checkpoint: Omit<OqbCheckpoint, "observe"> & { observe: Cycle4DuplicateOqbObservation };
};

type Annotations = SelectionAnnotations & {
  cycle4TwoLinePc?: Cycle4DuplicateTwoLinePc;
  computedSolveRate?: true;
};

type InitialEligibility = Omit<StructuredInitialEligibility, "when"> & { readonly when: Condition };
type Target = Omit<SelectionTargetPath, "annotate"> & { annotate: Annotations };
type Alternative = Omit<SelectionAlternative, "when" | "targets"> & { when: Condition; targets: readonly Target[] };
export type Cycle4DuplicateSelectionEntry = Omit<SelectionEntry, "alternatives" | "then"> & {
  alternatives: readonly Alternative[];
  initialEligibility?: InitialEligibility;
  then?: Cycle4DuplicateOqbPlan;
};
export type Cycle4DuplicateSelectionPolicy = Omit<SelectionPolicy, "entries"> & {
  entries: readonly Cycle4DuplicateSelectionEntry[];
};

export function convertCycle4Duplicate({ policy, route, catalog }: Bundle): Cycle4DuplicateSelectionPolicy {
  const { classKey } = route;
  const projected = entriesForRoute(policy.entries, route);
  const shapes = new Map(catalog.map((setup) => [setup.id, setup]));
  const metrics = new Map(policy.metrics.map((metric) => [`${metric.setupId}:${metric.direction}`, metric]));
  const buildConstraints: NonNullable<NonNullable<SelectionPolicy["structured"]>["buildConstraints"]>[number][] = [];
  const continuationIds = new Set<string>();
  const applicability = { classKeys: [classKey] };
  const entries = projected.map(({ entry, mirror, reflectedClass }): Cycle4DuplicateSelectionEntry => {
    const { id, setupId, sourceOrder, kind } = entry;
    const transform = mirror ? "mirror-x" : "identity";
    const physicalId = cycle4DuplicateTargetId({ setupId, transform });
    const requiredSavedPiece = "requiredSavedPiece" in entry ? entry.requiredSavedPiece : undefined;
    const when = ("when" in entry ? entry.when : undefined) ?? { op: "always" };
    const required = "requiresUnbuildableSetupIds" in entry ? entry.requiresUnbuildableSetupIds : undefined;
    const expectedPlacementCount = shapes.get(setupId)!.placements.length;
    if (requiredSavedPiece) buildConstraints.push({
      id, candidateSetupIds: [physicalId], exactPoolSignature: classKey,
      requiredSavedPiece: mirror ? mirrorPiece(requiredSavedPiece) : requiredSavedPiece,
    });
    const then = kind === "oqb" ? compilePlan(entry, classKey, transform) : undefined;
    if (kind === "oqb") {
      for (const shadowId of [...entry.checkpoint.special.setupIds, ...entry.checkpoint.other.setupIds]) continuationIds.add(shadowId);
    }
    const twoLine = kind === "two-line-pc" ? projectTwoLine(entry.twoLinePc, reflectedClass) : undefined;
    const metric = metrics.get(`${setupId}:${mirror ? "mirror-class" : "source-basis"}-${classKey.toLowerCase()}`);
    const target: Target = {
      setupId, binding: "source", applicability, transform, expectedPlacementCount,
      direction: mirror ? "mirror" : "source",
      queueBasis: { direction: reflectedClass ? "reflected" : "observed" },
      family: kind === "direct" ? expectedPlacementCount === 3 ? "general-3p" : "general-4p" : kind,
      solveRate: metric?.entryIds.includes(id) ? metric.values.solveRate : undefined,
      ...(twoLine?.next.cycle === 8 && { search: { kind: "extend-placeable-next", additional: 1 } }),
      annotate: {
        ...(when.op !== "always" && { conditionLabel: conditionLabel(when, reflectedClass) }),
        ...("sourceRecommended" in entry && entry.sourceRecommended && { sourceRecommended: true }),
        ...("routeScope" in entry && entry.routeScope === "exact" && { computedSolveRate: true }),
        ...(twoLine && { cycle4TwoLinePc: twoLine, autoSelect: false }),
      },
    };
    return {
      id, sourceOrder, applicability,
      alternatives: [{ when, rank: 0, targets: [target] }],
      ...(then && { then }),
      ...(required && {
        initialEligibility: {
          setupIds: [physicalId], when,
          // A named card can have both stored forms and authored transform refs.
          requiresUnbuildableSetupIds: [...new Set(projected.flatMap(({ entry: primary, mirror: primaryMirror }) =>
            primary.kind === "direct" && required.includes(primary.setupId)
              ? [cycle4DuplicateTargetId({ setupId: primary.setupId, transform: primaryMirror ? "mirror-x" : "identity" })] : []))],
        },
      }),
    };
  });
  return {
    entries: entries.sort((left, right) => left.sourceOrder - right.sourceOrder || left.id.localeCompare(right.id)),
    structured: {
      annotations: [], buildConstraints, continuationOnlySetupIds: [...continuationIds],
    },
  };
}

function entriesForRoute(entries: Bundle["policy"]["entries"], { classKey, classId, sourceDirection }: Bundle["route"]) {
  return entries.flatMap((entry) => {
    const exact = "routeScope" in entry && entry.routeScope === "exact";
    if (entry.classKey !== (exact ? classKey : classId)) return [];
    const reflectedClass = !exact && sourceDirection === "horizontal-runtime-mirror";
    return [{ entry, reflectedClass, mirror: (entry.transform === "mirror-x") !== reflectedClass }];
  });
}

export function cycle4DuplicateTargetId({ setupId, transform }: Pick<SelectionTargetPath, "setupId" | "transform">): string {
  return transform === "mirror-x" ? `${setupId}--mirror` : setupId;
}

export function projectCycle4DuplicateCatalog(
  { catalog }: Bundle, policy: Cycle4DuplicateSelectionPolicy,
): SetupVariant[] {
  const sources = new Map(catalog.map((setup) => [setup.id, setup]));
  const results = new Map<string, SetupVariant>();
  for (const { alternatives } of policy.entries) {
    for (const { targets } of alternatives) {
      for (const target of targets) {
        const id = cycle4DuplicateTargetId(target);
        const existing = results.get(id);
        if (existing) {
          if (existing.solveRate === undefined && target.solveRate !== undefined) {
            results.set(id, { ...existing, solveRate: target.solveRate });
          }
          continue;
        }
        const setup = sources.get(target.setupId)!;
        results.set(id, {
          ...(target.transform === "mirror-x" ? mirrorSetup(setup) : setup),
          solveRate: target.solveRate,
        });
      }
    }
  }
  return [...results.values()];
}

export function cycle4DuplicateOqbPolicy(
  { bundleId, cycle, active, route, catalog, sourcePath }: Bundle,
  policy: Cycle4DuplicateSelectionPolicy,
): Omit<OqbPolicyIR, "plans"> & { plans: readonly Cycle4DuplicateOqbPlan[] } {
  return { bundleId, cycle, active, route, catalog, sourcePath, plans: policy.entries.flatMap(({ then }) => then ? [then] : []) };
}

function compilePlan(entry: StagedEntry, classKey: string, transform: "identity" | "mirror-x"): Cycle4DuplicateOqbPlan {
  const { special, other } = entry.checkpoint;
  const outcome = ({ setupIds }: typeof other) => ({
    kind: "setups" as const, refs: setupIds.map((setupId) => ({ setupId })),
  });
  return {
    id: `${classKey}:${entry.id}`, policyKind: "cycle4-duplicate-oqb", sourceOrder: entry.sourceOrder,
    initial: [{ setupId: entry.setupId, transform }], orientation: { kind: "selected-ref" },
    checkpoint: {
      placedCount: 1, observe: { kind: "cycle4-duplicate-following-three" },
      branchSelection: "first-match", continuationSelection: "all-preferred",
      branches: [{
        id: special.id, when: { kind: "sequence-condition", condition: { operator: "prefixIn", values: [...special.when.values] } },
        outcome: outcome(special),
      }],
      fallback: { id: other.id, outcome: outcome(other) },
    },
  };
}

function projectTwoLine(plan: Cycle4DuplicateTwoLinePc, reflectedClass: boolean): Cycle4DuplicateTwoLinePc {
  if (!reflectedClass || plan.next.cycle === 1) return plan;
  return { ...plan, next: { cycle: 8, extraPiece: mirrorPiece(plan.next.extraPiece), replacedPiece: mirrorPiece(plan.next.replacedPiece) } };
}

function conditionLabel(
  condition: Cycle4DuplicateCondition | Extract<Cycle4DuplicateCondition, { op: "all" }>["of"][0],
  reflectedClass: boolean,
): string {
  const piece = reflectedClass ? mirrorPiece : (value: Parameters<typeof mirrorPiece>[0]) => value;
  switch (condition.op) {
    case "before": return `Order: ${piece(condition.a)} → ${piece(condition.b)}`;
    case "prefix-in": return `Following bag: ${condition.values.map((value) =>
      [...value].map((letter) => piece(letter as Parameters<typeof mirrorPiece>[0])).join("")).join(" / ")}`;
    case "all": return condition.of.map((item) => conditionLabel(item, reflectedClass)).join(" · ");
    case "any": return condition.of.map((item) => conditionLabel(item, reflectedClass)).join(" or ");
  }
}

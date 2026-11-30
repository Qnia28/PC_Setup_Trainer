import type { Piece } from "../../engine/types";
import { setupPolicyForCycle, setupsForCycle3Class } from "../catalog";
import { canonicalSourceSetupId } from "../core/setupIdentity";
import { cycle4NoSzOqbRegistryEntry } from "../cycle4NoSzOqbCatalog";
import { cycle8TxRegistryEntry } from "../cycle8TxCatalog";
import { convertCycle4Duplicate, cycle4DuplicateOqbPolicy } from "../policy/convert/cycle4Duplicate";
import { compileCycle3Oqb } from "../policy/cycle3Oqb";
import { compileCycle4NoSzOqb } from "../policy/cycle4NoSzOqb";
import { compileCycle5AdvancedOqb } from "../policy/cycle5AdvancedOqb";
import { compileCycle8TxOqb } from "../policy/cycle8TxOqb";
import type { OqbPlan, OqbPolicyIR } from "../policy/oqbIr";
import { promotedRegistry } from "../registry/promoted";
import { catalogForBundle } from "../registry/projection";
import type { BundleRegistry } from "../registry/types";
import type { SetupQuery } from "../query";
import type { SetupVariant } from "../schema";
import { normalizeSelectedCycle5AdvancedPolicy } from "../selectedCycle5AdvancedPolicyAdapter";

export function oqbPoliciesForRegistry(registry: BundleRegistry): OqbPolicyIR[] {
  return registry.flatMap((bundle) => {
    if (!bundle.active) return [];
    switch (bundle.kind) {
      case "structured":
        return bundle.cycle === 3 ? [compileCycle3Oqb({ ...bundle, catalog: catalogForBundle(bundle) })] : [];
      case "cycle4-no-sz-oqb":
        return [compileCycle4NoSzOqb(bundle)];
      case "cycle4-duplicate": {
        const source = cycle4DuplicateOqbPolicy(bundle, convertCycle4Duplicate(bundle));
        return source.plans.length ? [source] : [];
      }
      case "cycle5-advanced":
        return [compileCycle5AdvancedOqb({
          ...bundle,
          policy: normalizeSelectedCycle5AdvancedPolicy(bundle.policy, bundle.bundleId),
        })];
      case "cycle8-tx":
        return [compileCycle8TxOqb(bundle)];
      default:
        return [];
    }
  });
}

const promotedCycle3 = new Map<Piece, OqbPolicyIR>();
let promotedCycle4: readonly OqbPolicyIR[] | undefined;
let promotedCycle8: OqbPolicyIR | undefined;

export function cycle3OqbClass(hold: Piece | null, sourceSetupId: string): Piece | null {
  return sourceSetupId.startsWith("cycle3-extra-t-") ? "T" : hold;
}

export function promotedOqbPolicies(cycle: number, classPiece: Piece | null): readonly OqbPolicyIR[] {
  if (cycle === 3 && classPiece) {
    let policy = promotedCycle3.get(classPiece);
    if (!policy) {
      policy = compileCycle3Oqb({
        kind: "structured", cycle: 3, active: true,
        bundleId: `promoted:cycle3:${classPiece}`,
        route: {
          classKey: classPiece,
          sourceDirection: classPiece === "J" || classPiece === "Z"
            ? "horizontal-runtime-mirror" : "source-basis",
        },
        catalog: setupsForCycle3Class(classPiece),
        policy: setupPolicyForCycle(3, classPiece),
      });
      promotedCycle3.set(classPiece, policy);
    }
    return [policy];
  }
  if (cycle === 4) {
    return promotedCycle4 ??= [
      ...(cycle4NoSzOqbRegistryEntry.active ? [compileCycle4NoSzOqb(cycle4NoSzOqbRegistryEntry)] : []),
      ...oqbPoliciesForRegistry(promotedRegistry().filter((bundle) => bundle.kind === "cycle4-duplicate")),
    ];
  }
  if (cycle === 8) return [promotedCycle8 ??= compileCycle8TxOqb(cycle8TxRegistryEntry)];
  return [];
}

export interface SelectedOqbPlan {
  plan: OqbPlan;
  source: OqbPolicyIR;
}

export function findCycle3OqbPlan(
  query: SetupQuery,
  setup: SetupVariant,
  policies?: readonly OqbPolicyIR[],
  sourceBundleId?: string,
): SelectedOqbPlan | undefined {
  if (query.cycle !== 3) return;
  const setupId = canonicalSourceSetupId(setup);
  const classPiece = cycle3OqbClass(query.hold, setupId);
  if (!classPiece) return;
  for (const source of policies ?? promotedOqbPolicies(3, classPiece)) {
    if (source.cycle !== 3 || source.route?.classKey !== classPiece
      || (sourceBundleId !== undefined && source.bundleId !== sourceBundleId)) continue;
    const plan = source.plans.find(({ initial }) => initial.some(({ setupId: id }) => id === setupId));
    if (plan) return { plan, source };
  }
}

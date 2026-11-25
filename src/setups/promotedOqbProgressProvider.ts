import { canonicalSourceSetupId } from "./core/setupIdentity";
import { promotedCycle5AdvancedSources } from "./cycle5AdvancedCatalog";
import { compileCycle5AdvancedOqb } from "./policy/cycle5AdvancedOqb";
import type { OqbProgressPolicyProvider } from "./oqbProgress";

const sources = promotedCycle5AdvancedSources().map(({ bundle, catalog, classId, sourceId }) =>
  compileCycle5AdvancedOqb({
    kind: "cycle5-advanced", cycle: 5, active: true,
    bundleId: sourceId!, sourcePath: `QB/cycle-5-advanced-${classId}-setups.json`,
    policy: bundle, catalog,
  }));

/** Manifest-aware provider for operational/main-plan recommendations. */
export const promotedOqbProgressProvider: OqbProgressPolicyProvider = {
  cycle5AdvancedForSetup(setup, planId) {
    const setupId = canonicalSourceSetupId(setup);
    const matches = sources.filter(({ plans }) => plans.some((plan) => planId === undefined
      ? plan.initial.some((ref) => ref.setupId === setupId) : plan.id === planId));
    if (matches.length === 0) return null;
    if (matches.length > 1) {
      return { status: "unsupported", reason: "promoted-policy-source-ambiguous" };
    }
    const source = matches[0]!;
    return { status: "ready", source };
  },
};

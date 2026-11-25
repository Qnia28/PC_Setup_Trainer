import { CYCLE4_NO_SZ_OQB_SETUP_PATH, compileCycle4NoSzOqb } from "../setups/cycle4NoSzOqbPolicy";
import {
  matchingCycle5AdvancedEntries,
  type Cycle5AdvancedOqbPlan,
} from "../setups/cycle5AdvancedPolicy";
import {
  oqbContinuationCandidates,
  type OqbPolicyOverride,
  type OqbProgressResult,
} from "../setups/oqbProgress";
import type { SetupCandidate, SetupQuery } from "../setups/query";
import type { RecommendationBundle } from "../setups/registry/types";
import type { SetupVariant } from "../setups/schema";
import { canonicalSourceSetupId } from "../setups/core/setupIdentity";
import { normalizeSelectedCycle5AdvancedPolicy } from "../setups/selectedCycle5AdvancedPolicyAdapter";

function isCycle5AdvancedPolicySource(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return (value as { cycle?: unknown }).cycle === 5;
}

export function selectedCatalogOqbSource(
  policy: unknown,
  catalog: readonly SetupVariant[],
  sourceId: string,
): OqbPolicyOverride | undefined {
  if (sourceId === `promoted:${CYCLE4_NO_SZ_OQB_SETUP_PATH}`) {
    return compileCycle4NoSzOqb(policy, catalog);
  }
  if (!isCycle5AdvancedPolicySource(policy)) return undefined;
  return {
    bundle: normalizeSelectedCycle5AdvancedPolicy(policy, sourceId),
    catalog,
    sourceId,
  };
}

export function registryOqbSource(bundle: RecommendationBundle): OqbPolicyOverride | undefined {
  if (bundle.kind === "cycle4-no-sz-oqb") return bundle.policy;
  if (bundle.kind === "cycle5-advanced") {
    return selectedCatalogOqbSource(bundle.policy, bundle.catalog, bundle.bundleId);
  }
  return undefined;
}

/** Resolves a shared precondition to the one plan selected by the original 0P queue. */
export function selectedCatalogOqbPlanId(
  source: OqbPolicyOverride,
  candidate: SetupCandidate,
  initialQuery: SetupQuery,
): string | undefined {
  const policyRuleId = candidate.policy?.ruleId;
  if ("kind" in source) return policyRuleId === source.id ? policyRuleId : undefined;
  if (policyRuleId && source.bundle.entries.some((entry) =>
    entry.kind === "oqb" && entry.id === policyRuleId)) return policyRuleId;

  const sourceSetupId = canonicalSourceSetupId(candidate.setup);
  const state = {
    hold: initialQuery.hold ?? initialQuery.active,
    active: initialQuery.active,
    next: initialQuery.next,
  };
  const matchingPlans = matchingCycle5AdvancedEntries(source.bundle, state)
    .map(({ entry }) => entry)
    .filter((entry): entry is Cycle5AdvancedOqbPlan =>
      entry.kind === "oqb" && entry.preconditionSetupId === sourceSetupId);
  return matchingPlans.length === 1 ? matchingPlans[0]!.id : undefined;
}

export interface OqbPracticeFollowup {
  progress: Extract<OqbProgressResult, { status: "continuation" }>;
  candidates: SetupCandidate[];
}

/**
 * Once a branch is observed, its selected geometry remains authoritative for
 * later placements. Re-evaluating the smaller precondition against that board
 * would incorrectly treat valid continuation cells as outside geometry.
 */
export function updateOqbPracticeFollowup(
  current: OqbPracticeFollowup | null,
  latest: OqbProgressResult | undefined,
  lockedPieces: number,
): OqbPracticeFollowup | null {
  if (latest?.status === "continuation") {
    return { progress: latest, candidates: oqbContinuationCandidates(latest) };
  }
  return current && lockedPieces >= current.progress.progress.checkpointPlacements
    ? current
    : null;
}

export function oqbProgressObservationText(progress: OqbProgressResult): string | undefined {
  if (!("observation" in progress) || !progress.observation) return undefined;
  const observation = progress.observation;
  if (observation.kind === "piece") {
    return observation.source === "reveal" && observation.uiSlot
      ? `${observation.uiSlot} = ${observation.piece}`
      : `Hidden piece = ${observation.piece}`;
  }
  if (observation.kind === "relative-order") return `${observation.before} before ${observation.after}`;
  return `Visible tail = ${observation.pieces.join("")}`;
}

export function setupGuideForOqbProgress(
  initialCandidate: SetupCandidate,
  progress: OqbProgressResult,
  continuationSetup?: SetupVariant,
): SetupVariant | null {
  if (progress.status === "continuation") return continuationSetup ?? progress.continuations[0]?.setup ?? null;
  if (progress.status === "terminal") return null;
  if (progress.status === "precondition") return progress.remainingPrecondition ?? initialCandidate.setup;
  return initialCandidate.setup;
}

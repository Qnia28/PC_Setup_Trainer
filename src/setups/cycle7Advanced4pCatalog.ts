import rawManifest from "../../setups/catalog-manifest.json";
import rawCatalog from "../../setups/cycle-7-4p-setups.json";
import rawPolicy from "../../setups/cycle-7-4p-policy.json";
import type { Piece } from "../engine/types";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "./core/setupIdentity";
import { expandMirroredSetups, mirrorPiece } from "./mirror";
import { expandEquivalentPlacementVariants } from "./placementVariants";
import { applyStructuredPolicyMetrics, type StructuredSetupPolicy } from "./policy";
import { expandBoxSetups } from "./rotation";
import type { BundleOf } from "./registry/types";
import type { SetupVariant } from "./schema";

export interface Cycle7Advanced4pEntry {
  setupId: string;
  previousBagPieces: Piece[];
  fourthPieceFromNextBag: Piece;
  nextBagSourcePosition: number;
  requiredHeldPieceAfterBuild: Piece | null;
  branch: string | null;
}

interface Cycle7Advanced4pConditionalVariant {
  family: string;
  requiresOqb: boolean;
  branches: Array<{ setupId: string }>;
}

interface Cycle7Advanced4pPolicy extends StructuredSetupPolicy {
  reviewStatus?: string;
  runtimePolicy: {
    catalogKind: "advanced-4p";
    integrationState: "active" | "inactive";
    classSelector: { kind: "previous-bag-three"; pieceCount: 3 };
    buildWindow: {
      setupBuildSegments: [3, 1];
      fourthPieceRole: "next-bag-first-placeable-piece";
    };
    mirrorExpansion: "runtime-horizontal-reflection";
    entries: Cycle7Advanced4pEntry[];
    goodCycle8: {
      observation: "eleventh-piece";
      entryRates: Array<{ setupId: string; percent: number }>;
    };
    conditionalVariants: Cycle7Advanced4pConditionalVariant[];
    fallbackClasses: Array<{ classes: string[]; fallback: "normal-3p-or-qb" }>;
  };
}

interface Cycle7Advanced4pManifest {
  cycles?: Record<string, {
    advanced4p?: {
      runtimeEnabled?: boolean;
      setupCount?: number;
    };
  }>;
}

export interface Cycle7Advanced4pRuntimeBundle {
  setups: SetupVariant[];
  policy: Cycle7Advanced4pPolicy;
}

export interface Cycle7Advanced4pMatch {
  setup: SetupVariant;
  entry: Cycle7Advanced4pEntry;
  placeableNextCount: number;
  savedPieceAfterBuild: Piece | null;
}

const manifest = rawManifest as Cycle7Advanced4pManifest;
const sourceCatalog = rawCatalog as unknown as SetupVariant[];
const policy = rawPolicy as unknown as Cycle7Advanced4pPolicy;
const policyAppliedCatalog = applyStructuredPolicyMetrics(sourceCatalog, policy);
const runtimeCatalog = expandBoxSetups(expandMirroredSetups(
  expandEquivalentPlacementVariants(policyAppliedCatalog),
));
const sourceEntriesById = new Map(policy.runtimePolicy.entries.map((entry) => [entry.setupId, entry]));
const goodCycle8Rates = new Map(
  policy.runtimePolicy.goodCycle8.entryRates.map(({ setupId, percent }) => [setupId, percent]),
);

export function cycle7Advanced4pRuntimeReady(
  advanced4p: { runtimeEnabled?: boolean } | undefined,
  setups: readonly { runtimeEligible?: boolean }[],
  candidatePolicy: {
    runtimePolicy?: {
      catalogKind?: string;
      integrationState?: string;
    };
  },
): boolean {
  return advanced4p?.runtimeEnabled === true
    && setups.length > 0
    && setups.every(({ runtimeEligible }) => runtimeEligible === true)
    && candidatePolicy.runtimePolicy?.catalogKind === "advanced-4p"
    && candidatePolicy.runtimePolicy.integrationState === "active";
}

export const cycle7Advanced4pRegistryEntry: BundleOf<"cycle7-advanced-4p"> = {
  kind: "cycle7-advanced-4p", cycle: 7,
  bundleId: "promoted:cycle-7-4p-setups.json", sourcePath: "cycle-7-4p-setups.json",
  active: cycle7Advanced4pRuntimeReady(manifest.cycles?.["7"]?.advanced4p, sourceCatalog, policy),
  catalog: runtimeCatalog, policy,
};

export function cycle7Advanced4pEntryForSetup(
  setup: SetupVariant, candidatePolicy = policy,
): Cycle7Advanced4pEntry | undefined {
  const id = canonicalSourceSetupId(setup);
  const sourceEntry = candidatePolicy === policy ? sourceEntriesById.get(id)
    : candidatePolicy.runtimePolicy.entries.find(({ setupId }) => setupId === id);
  if (!sourceEntry) return undefined;
  if (!isMirroredRuntimeVariant(setup)) return sourceEntry;
  return {
    ...sourceEntry,
    previousBagPieces: sourceEntry.previousBagPieces.map(mirrorPiece),
    fourthPieceFromNextBag: mirrorPiece(sourceEntry.fourthPieceFromNextBag),
    requiredHeldPieceAfterBuild: sourceEntry.requiredHeldPieceAfterBuild === null
      ? null
      : mirrorPiece(sourceEntry.requiredHeldPieceAfterBuild),
  };
}

export function cycle7Advanced4pGoodCycle8Rate(setup: SetupVariant, candidatePolicy = policy): number | undefined {
  const id = canonicalSourceSetupId(setup);
  return candidatePolicy === policy ? goodCycle8Rates.get(id)
    : candidatePolicy.runtimePolicy.goodCycle8.entryRates.find(({ setupId }) => setupId === id)?.percent;
}

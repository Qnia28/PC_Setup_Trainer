import rawManifest from "../../setups/catalog-manifest.json";
import rawCatalog from "../../setups/QB/cycle-1-advanced-qb-setups.json";
import rawPolicy from "../../setups/QB/cycle-1-advanced-qb-policy.json";
import type { Piece } from "../engine/types";
import type { Cycle1QueueContext } from "./cycle1Context";
import type { SetupQuery } from "./query";
import type { BundleOf } from "./registry/types";
import type { SetupVariant } from "./schema";

export interface Cycle1AdvancedQbSetupRef {
  setupId: string;
  transform: "identity" | "mirror-x";
  transformRule: "identity" | "mirror-x" | "fixed-left-srs-exception";
  solveRate: number;
  recommended: boolean;
  pieceCount: 3 | 4;
  rankGroup: number;
  itemOrder: number;
  frameOrder: number;
  boxMode?: "all-wall-minimals";
}

export interface Cycle1AdvancedQbEntry {
  id: string;
  orderedLastTwo: [Piece, Piece];
  unorderedPair: [Piece, Piece];
  sectionOrder: number;
  branchOrder: number;
  candidateGroups: Cycle1AdvancedQbSetupRef[][];
  excludedSetupIds: string[];
}

interface Cycle1AdvancedQbPolicy {
  schemaVersion: number;
  cycle: number;
  classId: string;
  reviewStatus?: string;
  qbSemantics: {
    family: string;
    oqbIncluded: boolean;
    holdOccupied: {
      buildWindowSlots: string[];
      orderedLastTwoSlots: string[];
    };
    holdEmpty: {
      buildWindowSlots: string[];
      orderedLastTwoSlots: string[];
      uniqueComplementRequired: boolean;
    };
    fallback: string;
  };
  entries: Cycle1AdvancedQbEntry[];
  runtimePolicy: {
    schemaVersion: number;
    catalogKind: string;
    integrationState: string;
    executable: boolean;
    orderedBranchCount: number;
    unorderedPairCount: number;
    physicalSetupCount: number;
    logicalSetupCount: number;
    fallback: string;
  };
}

interface Cycle1AdvancedQbManifestEntry {
  runtimeEnabled?: boolean;
  conditionCompilerReady?: boolean;
  logicalSetupCount?: number;
}

interface Cycle1AdvancedQbManifest {
  cycles?: Record<string, {
    qb?: Cycle1AdvancedQbManifestEntry;
  }>;
}

export interface Cycle1AdvancedQbRuntimeBundle {
  setups: SetupVariant[];
  policy: Cycle1AdvancedQbPolicy;
}

export interface Cycle1AdvancedQbObservation {
  orderedLastTwo: [Piece, Piece];
  basis: "hold-occupied" | "hold-empty-inferred-complement";
  buildNext: Piece[];
  placeableNextCount: number;
}

const manifest = rawManifest as Cycle1AdvancedQbManifest;
const sourceCatalog = rawCatalog as unknown as SetupVariant[];
const policy = rawPolicy as unknown as Cycle1AdvancedQbPolicy;

function exactCoverage(actual: readonly string[], expected: readonly string[]): boolean {
  return actual.length === expected.length
    && new Set(actual).size === actual.length
    && actual.every((value) => expected.includes(value));
}

export function cycle1AdvancedQbRuntimeReady(
  manifestEntry: Cycle1AdvancedQbManifestEntry | undefined,
  setups: readonly { id: string; runtimeEligible?: boolean }[],
  candidatePolicy: Cycle1AdvancedQbPolicy,
): boolean {
  const runtime = candidatePolicy.runtimePolicy;
  const setupIds = setups.map(({ id }) => id);
  const referencedIds = candidatePolicy.entries.flatMap((entry) =>
    entry.candidateGroups.flat().map(({ setupId }) => setupId));
  return manifestEntry?.runtimeEnabled === true
    && manifestEntry.conditionCompilerReady === true
    && manifestEntry.logicalSetupCount === 74
    && setups.length === 75
    && setups.every(({ runtimeEligible }) => runtimeEligible === true)
    && candidatePolicy.cycle === 1
    && candidatePolicy.classId === "advanced-qb"
    && runtime.catalogKind === "cycle1-advanced-qb"
    && exactCoverage([...new Set(referencedIds)], setupIds);
}

export const cycle1AdvancedQbRegistryEntry: BundleOf<"cycle1-advanced-qb"> = {
  kind: "cycle1-advanced-qb", cycle: 1,
  bundleId: "promoted:QB/cycle-1-advanced-qb-setups.json", sourcePath: "QB/cycle-1-advanced-qb-setups.json",
  active: cycle1AdvancedQbRuntimeReady(manifest.cycles?.["1"]?.qb, sourceCatalog, policy),
  catalog: sourceCatalog, policy,
};

export function cycle1AdvancedQbObservation(
  query: SetupQuery,
  context: Cycle1QueueContext,
): Cycle1AdvancedQbObservation | null {
  if (query.cycle !== 1 || query.next.length < 5) return null;
  if (context.classificationMode === "normal-seven-bag" && query.hold !== null) {
    return {
      orderedLastTwo: [query.next[3]!, query.next[4]!],
      basis: "hold-occupied",
      buildNext: query.next.slice(0, 3),
      placeableNextCount: 3,
    };
  }
  if (context.classificationMode === "normal-seven-bag-prefix"
    && query.hold === null
    && context.inferredLastPiece) {
    return {
      orderedLastTwo: [query.next[4]!, context.inferredLastPiece],
      basis: "hold-empty-inferred-complement",
      buildNext: query.next.slice(0, 4),
      placeableNextCount: 4,
    };
  }
  return null;
}

export function cycle1AdvancedQbConditionLabel(entry: Cycle1AdvancedQbEntry): string {
  return `Cycle 1 ${entry.orderedLastTwo.join("")} QB`;
}

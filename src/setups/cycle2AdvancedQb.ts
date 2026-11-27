import type { Piece } from "../engine/types";
import { mirrorPiece, mirrorPieceNotationForDisplay } from "./mirror";
import type { SetupVariant } from "./schema";

export interface Cycle2AdvancedQbPolicyEntry {
  id: string;
  setupId: string;
  sourcePool: string;
  mirrorPool?: string | null;
  conditionLabel: string;
  /** Canonical final-PC save targets. This is not the initial 3P build leftover. */
  saveTargets: Piece[];
  saveTargetMode: "fixed" | "solution-dependent";
  sourceOrder: number;
  setupBuildPieceCount: 3 | 4;
  runtimeEnabled?: boolean;
  runtimeCondition: {
    /** Authoritative normalized OR-list for the visible next-bag prefix. */
    includeNextBagPatterns: string[];
    /** Additional ordering predicate inside the visible next-bag prefix. */
    nextBagOrderBefore?: [Piece, Piece];
    /** Source-pool order condition used when two source geometries share one QB prefix. */
    buildOrderBefore?: [Piece, Piece];
    /** Do not synthesize another mirror when the page already supplies both directions. */
    automaticMirror?: boolean;
    /** Source-prose instruction shown with the recommendation. */
    guidance?: string;
  };
}

export interface Cycle2AdvancedQbPolicy {
  cycle: 2;
  reviewStatus: "draft" | "reviewed";
  qbSemantics?: { oqbExcluded?: boolean };
  entries: Cycle2AdvancedQbPolicyEntry[];
}

export interface Cycle2AdvancedQbClass {
  /** The source page's coordinate system. */
  sourcePool: string;
  /** The actual unordered HOLD + ACTIVE + NEXT 2 pool. */
  actualPool: string;
  /** Actual pool is the chiral mirror class of sourcePool. */
  mirroredClass: boolean;
  /** Mirroring does not change this four-piece pool. */
  selfMirroredClass: boolean;
}

export interface Cycle2AdvancedQbSelection {
  setup: SetupVariant;
  entry: Cycle2AdvancedQbPolicyEntry;
  classInfo: Cycle2AdvancedQbClass;
  /** Lower means that the visible next-bag condition is more specific. */
  conditionRank: number;
  /** Used only when no matching non-fallback condition is physically buildable. */
  fallbackCondition: boolean;
  mirroredGeometry: boolean;
}

export interface Cycle2AdvancedQbSelectionOptions {
  /** Review tests may inspect records before their per-entry runtime flag is promoted. */
  includeRuntimeDisabled?: boolean;
  /** Let the caller test buildability before discarding lower-ranked matching conditions. */
  deferRankSelectionUntilBuildable?: boolean;
}

/** Convert source-page save targets into the selected geometry's actual mirror direction. */
export function cycle2AdvancedQbSaveTargets(
  entry: Pick<Cycle2AdvancedQbPolicyEntry, "saveTargets">,
  mirroredGeometry: boolean,
): Piece[] {
  return [...new Set(entry.saveTargets.map((piece) =>
    mirroredGeometry ? mirrorPiece(piece) : piece))].sort();
}

/** Convert a source-page condition label into the selected geometry's direction. */
export function cycle2AdvancedQbConditionLabel(
  entry: Pick<Cycle2AdvancedQbPolicyEntry, "conditionLabel">,
  mirroredGeometry: boolean,
): string {
  return mirroredGeometry
    ? mirrorPieceNotationForDisplay(entry.conditionLabel)
    : entry.conditionLabel;
}

const PIECE_TOKEN = /^[IJLOSTZ]+$/;

function sortedPool(value: string | Piece[]): string {
  return [...value].sort().join("");
}

function poolPieces(value: string): Piece[] | null {
  if (value.length !== 4 || !PIECE_TOKEN.test(value) || new Set(value).size !== 4) return null;
  return [...value] as Piece[];
}

function mirrorPool(value: string): string {
  return sortedPool([...value].map((piece) => mirrorPiece(piece as Piece)));
}

function sourcePools(policy: Cycle2AdvancedQbPolicy): string[] {
  return [...new Set(policy.entries.map(({ sourcePool }) => sourcePool))];
}

/** Resolve one of the 35 distinct four-piece cycle-2 pools to its source page. */
export function cycle2AdvancedQbClass(
  policy: Cycle2AdvancedQbPolicy,
  buildPieces: Piece[],
): Cycle2AdvancedQbClass | null {
  if (buildPieces.length !== 4 || new Set(buildPieces).size !== 4) return null;
  const actualPool = sortedPool(buildPieces);
  for (const sourcePool of sourcePools(policy)) {
    if (!poolPieces(sourcePool)) continue;
    const sourceKey = sortedPool(sourcePool);
    const mirroredKey = mirrorPool(sourcePool);
    if (actualPool === sourceKey) {
      return {
        sourcePool,
        actualPool,
        mirroredClass: false,
        selfMirroredClass: mirroredKey === sourceKey,
      };
    }
    const declaredMirror = policy.entries.find((entry) => entry.sourcePool === sourcePool)?.mirrorPool;
    if (declaredMirror && actualPool === sortedPool(declaredMirror) && actualPool === mirroredKey) {
      return {
        sourcePool,
        actualPool,
        mirroredClass: true,
        selfMirroredClass: false,
      };
    }
  }
  return null;
}

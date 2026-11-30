import { candidateScore, compareScoreValues } from "../core/candidates";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../core/setupIdentity";
import { cycle5AdvancedSetupDisplayName } from "../cycle5AdvancedPolicy";
import type { Cycle8TxExactClass } from "../cycle8TxCatalog";
import { mirrorCell, mirrorPiece, mirrorSetup } from "../mirror";
import { expandEquivalentPlacementVariants } from "../placementVariants";
import type { OqbCheckpoint, OqbOrientation, OqbOutcome } from "../policy/oqbIr";
import type { SetupQuery } from "../query";
import { isSolutionShadowSetup, type SetupVariant } from "../schema";
import { setupGeometryProgress } from "../setupGeometryProgress";
import type { OqbContinuationCandidate } from "./types";

export function exactClassForSetup(
  setup: SetupVariant,
  orientation: Extract<OqbOrientation, { kind: "exact-class" }>,
): Cycle8TxExactClass | undefined {
  const id = canonicalSourceSetupId(setup);
  const entry = orientation.entries.find(({ setupId }) => setupId === id);
  if (entry?.mirrorMode === "exact-class" && isMirroredRuntimeVariant(setup)) {
    return entry.exactClasses.find((classId) => classId !== entry.sourceClass) ?? entry.sourceClass;
  }
  return entry?.sourceClass;
}

function continuation(setup: SetupVariant, sourceSetupId: string, mirrored: boolean): OqbContinuationCandidate {
  return { sourceSetupId, transform: mirrored ? "mirror-x" : "identity", displayName: setup.displayName, setup };
}

export function bestCompatibleContinuation(
  refs: Extract<OqbOutcome, { kind: "setups" }>["refs"],
  catalog: readonly SetupVariant[],
  board: SetupQuery["board"],
): OqbContinuationCandidate | undefined {
  const ids = new Set(refs.map(({ setupId }) => setupId));
  const setup = catalog.filter((variant) => ids.has(canonicalSourceSetupId(variant))
    && (isSolutionShadowSetup(variant) || setupGeometryProgress(variant, board).status === "in-progress"))
    .sort((left, right) => compareScoreValues(candidateScore(left), candidateScore(right))
      || left.id.localeCompare(right.id))[0];
  return setup && continuation(setup, canonicalSourceSetupId(setup), isMirroredRuntimeVariant(setup));
}

type Projected = OqbContinuationCandidate | "complete" | null;

export function projectSetups(
  outcome: Extract<OqbOutcome, { kind: "setups" }>,
  selection: OqbCheckpoint["continuationSelection"],
  catalog: readonly SetupVariant[],
  board: SetupQuery["board"],
  orientation: OqbOrientation,
  mirrored: boolean,
  branchId: string,
  exactClass?: Cycle8TxExactClass,
  requireMatchingShadowBoard = false,
): Projected[] {
  if (selection === "best-compatible") {
    return [bestCompatibleContinuation(outcome.refs, catalog, board) ?? null];
  }
  return outcome.refs.flatMap<Projected>((ref) => {
    if (orientation.kind === "exact-class") {
      const setup = catalog.find((variant) => canonicalSourceSetupId(variant) === ref.setupId
        && exactClassForSetup(variant, orientation) === exactClass);
      return setup ? [{ ...continuation(setup, ref.setupId, mirrored), displayName: `${setup.displayName} · ${branchId}` }] : [];
    }

    const source = catalog.find(({ id }) => id === ref.setupId);
    if (!source) return [null];
    if (orientation.kind === "identity") return [continuation(source, ref.setupId, false)];

    const mirror = mirrored !== (ref.transform === "mirror-x");
    const displayRef = ref.displayHoldPiece !== undefined && mirror
      ? { ...ref, displayHoldPiece: mirrorPiece(ref.displayHoldPiece) }
      : ref;
    const variants = expandEquivalentPlacementVariants([source]).flatMap<Projected>((variant) => {
      const transformed = mirror ? mirrorSetup(variant) : variant;
      const setup = typeof outcome.bestsave === "boolean" ? { ...transformed, bestsave: outcome.bestsave } : transformed;
      if (!isSolutionShadowSetup(setup)) {
        const geometry = setupGeometryProgress(setup, board);
        if (geometry.status === "invalid" || geometry.status === "not-started") return [];
        if (geometry.status === "complete") return ["complete"];
      } else if (requireMatchingShadowBoard) {
        // The live board is already verified to contain exactly the four opener cells.
        const matches = setup.placements.flatMap(({ piece, cells }) =>
          cells.filter(({ x, y }) => board[y]?.[x] === piece));
        if (matches.length !== 4) return [];
      }
      return [{
        ...continuation(setup, ref.setupId, mirror),
        displayName: cycle5AdvancedSetupDisplayName(setup.displayName, displayRef),
      }];
    });
    return variants.length ? variants : [null];
  });
}

export function projectPieceAction(
  setup: SetupVariant,
  action: Extract<OqbOutcome, { kind: "place-piece" }>,
  mirrored: boolean,
): OqbContinuationCandidate | null {
  if (setup.placements.length + 1 !== action.resultingPieceCount) return null;
  const piece = mirrored ? mirrorPiece(action.piece) : action.piece;
  const cells = (mirrored ? action.cells.map(mirrorCell) : action.cells.map((cell) => ({ ...cell })))
    .sort((left, right) => left.y - right.y || left.x - right.x);
  const occupied = new Set(setup.placements.flatMap((placement) =>
    placement.cells.map(({ x, y }) => `${x},${y}`)));
  if (cells.some(({ x, y }) => occupied.has(`${x},${y}`))) return null;
  const id = `${setup.id}--post-action-${piece.toLowerCase()}`;
  const sourceId = canonicalSourceSetupId(setup);
  return continuation({
    ...setup,
    id,
    displayName: `${setup.displayName} + ${piece}`,
    pieceSignature: [...setup.pieceSignature, piece],
    placements: [...setup.placements, { id, piece, cells }],
    fumen: undefined,
    mirrorOf: undefined,
    mirroredVariantId: undefined,
    policySourceId: setup.policySourceId ?? sourceId,
  }, sourceId, mirrored);
}

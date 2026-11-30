import type { Cell, Piece } from "../../engine/types";
import type { Cycle5AdvancedOqbObservation } from "../cycle5AdvancedPolicy";
import type {
  Cycle8TxExactClass, Cycle8TxOqbBranch, Cycle8TxOqbPlan, Cycle8TxRuntimeEntry,
} from "../cycle8TxCatalog";
import type { PolicyCondition } from "../policy";
import type { RecommendationBundle } from "../registry/types";

export interface OqbSetupRef {
  setupId: string;
  transform?: "identity" | "mirror-x";
  displayHoldPiece?: Piece;
}

export type OqbObservationSpec =
  | { kind: "cycle3-visible-next-tail"; length: number }
  | { kind: "cycle4-visible-following-bag"; nextWidth: number; skipWithHold: number; skipWithoutHold: number }
  | { kind: "cycle4-duplicate-following-three" }
  | { kind: "cycle5-advanced"; observation: Cycle5AdvancedOqbObservation }
  | { kind: "cycle8-post-build-seven"; branchObservation: Cycle8TxOqbPlan["observation"] };

export type OqbPredicate =
  | { kind: "sequence-condition"; condition: PolicyCondition }
  | { kind: "piece-visible"; piece: Piece }
  | { kind: "piece-in"; pieces: readonly Piece[] }
  | { kind: "relative-order"; before: Piece; after: Piece }
  | { kind: "cycle8-post-build"; predicate: NonNullable<Cycle8TxOqbBranch["predicateKind"]> }
  | { kind: "never" };

export type OqbOutcome =
  | { kind: "setups"; refs: readonly OqbSetupRef[]; bestsave?: boolean; postCheckpoint?: OqbCheckpoint }
  | { kind: "place-piece"; piece: Piece; cells: readonly Cell[]; resultingPieceCount: number }
  | { kind: "solve-from-precondition" }
  | { kind: "unresolved" };

export interface OqbBranchOutcome {
  id: string;
  outcome: OqbOutcome;
  instruction?: string;
}

export interface OqbBranch extends OqbBranchOutcome {
  when: OqbPredicate;
}

export interface OqbCheckpoint {
  placedCount: number | "selected-geometry";
  observe: OqbObservationSpec;
  branchSelection: "first-match" | "all-first-visible" | "candidate-cursor";
  continuationSelection: "best-compatible" | "all-preferred" | "first-preferred";
  branches: readonly OqbBranch[];
  fallback?: OqbBranchOutcome;
}

export type OqbOrientation =
  | { kind: "identity" }
  | { kind: "selected-geometry" }
  | { kind: "selected-ref" }
  | {
      kind: "exact-class";
      classes: readonly Cycle8TxExactClass[];
      mirroredClasses: readonly Cycle8TxExactClass[];
      entries: readonly Pick<Cycle8TxRuntimeEntry, "setupId" | "sourceClass" | "exactClasses" | "mirrorMode">[];
    };

export interface OqbPlan {
  id: string;
  policyKind: "cycle3-staged" | "cycle4-no-sz-oqb" | "cycle4-duplicate-oqb" | "cycle5-advanced" | "cycle8-tx";
  sourceOrder: number;
  initial: readonly OqbSetupRef[];
  initialBestsave?: boolean | null;
  orientation: OqbOrientation;
  checkpoint: OqbCheckpoint;
}

type OqbPolicyIRBundle = Pick<RecommendationBundle, "bundleId" | "cycle" | "active" | "route" | "catalog" | "sourcePath">;
export type OqbPolicyIR = OqbPolicyIRBundle & { plans: readonly OqbPlan[] };

export function withOqbPlans(
  { bundleId, cycle, active, route, catalog, sourcePath }: OqbPolicyIRBundle,
  plans: readonly OqbPlan[],
): OqbPolicyIR {
  return { bundleId, cycle, active, route, catalog, sourcePath, plans };
}

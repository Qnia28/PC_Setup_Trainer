import type { Piece, RunState } from "../../engine/types";
import type { Cycle5AdvancedObservedQueue, Cycle5AdvancedPolicyBundle } from "../cycle5AdvancedPolicy";
import type { OqbPlan, OqbPolicyIR } from "../policy/oqbIr";
import type { SetupCandidate, SetupQuery } from "../query";
import type { SetupVariant } from "../schema";

// The Cycle 5 catalog still uses this type for its uncompiled definitions.
export interface Cycle5AdvancedOqbPolicySource {
  bundle: Cycle5AdvancedPolicyBundle;
  catalog: readonly SetupVariant[];
  sourceId?: string;
}

export type OqbProgressProviderMatch =
  | { status: "ready"; source: OqbPolicyIR }
  | { status: "inactive" | "unsupported"; reason: string };

export interface OqbProgressPolicyProvider {
  cycle5AdvancedForSetup(setup: SetupVariant, planId?: string): OqbProgressProviderMatch | null;
}

export interface OqbProgressInput {
  selectedCandidate: SetupCandidate;
  query: SetupQuery;
  /** Live lock/clear counts when resolving an opener in a running game. */
  run?: Pick<RunState, "piecesLockedSinceLastPc" | "linesSinceLastPc">;
  /** Required when one precondition geometry is shared by multiple plans. */
  planId?: string;
  /** Selected-catalog mode. When supplied, no promoted sources are consulted. */
  plans?: readonly OqbPolicyIR[];
  policyProvider?: OqbProgressPolicyProvider;
}

export type OqbProgressObservation = Cycle5AdvancedObservedQueue | {
  kind: "sequence";
  pieces: Piece[];
  source: "cycle3-visible-next-tail" | "cycle4-visible-following-bag" | "cycle4-duplicate-following-three" | "cycle8-post-build-seven";
};

export interface OqbContinuationCandidate {
  sourceSetupId: string;
  transform: "identity" | "mirror-x";
  displayName: string;
  branchId?: string;
  preferred?: boolean;
  /** Authoritative full solution geometry; occupied cells are suppressed only by rendering. */
  setup: SetupVariant;
}

export interface OqbProgressValue {
  completedPlacements: number;
  checkpointPlacements: number;
}

interface OqbProgressBase {
  cycle: number;
  policyKind: OqbPlan["policyKind"];
  planId: string;
  stage: "precondition" | "checkpoint" | "continuation" | "terminal";
  progress: OqbProgressValue;
  instruction: string;
  remainingPrecondition?: SetupVariant;
  observation?: OqbProgressObservation;
  branchId?: string;
}

export type OqbProgressResult =
  | (OqbProgressBase & { status: "precondition"; stage: "precondition" })
  | (OqbProgressBase & { status: "pending"; stage: "checkpoint" })
  | (OqbProgressBase & {
      status: "continuation";
      stage: "continuation";
      continuations: OqbContinuationCandidate[];
    })
  | (OqbProgressBase & { status: "terminal"; stage: "terminal" })
  | { status: "no-follow-up"; cycle: number; instruction: string }
  | { status: "unsupported"; cycle: number; instruction: string; reason: string }
  | {
      status: "unresolved";
      cycle: number;
      instruction: string;
      reason: string;
      planId?: string;
      stage?: "precondition" | "checkpoint" | "continuation";
      progress?: OqbProgressValue;
      observation?: OqbProgressObservation;
    };

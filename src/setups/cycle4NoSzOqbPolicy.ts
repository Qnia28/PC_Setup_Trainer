import type { Piece } from "../engine/types";
import type { SetupQuery } from "./query";
import type { SetupVariant } from "./schema";

export const CYCLE4_NO_SZ_OQB_SETUP_PATH = "QB/cycle-4-no-sz-oqb-setups.json";

interface OutcomeRef {
  id: string;
  continuationSetupId: string;
}

interface PolicyRecord {
  schemaVersion: number;
  cycle: number;
  classId: string;
  reviewStatus: string;
  runtimePolicy: { schemaVersion: number; catalogKind: string; executable: boolean };
  entries: Array<{
    id: string;
    boxFamily: string;
    preconditionSetupId: string;
    checkpoint: { placedCount: number; observation: string; preference: string };
    branches: Array<OutcomeRef & { piece: "S" | "Z" }>;
    fallback: OutcomeRef;
  }>;
}

interface Outcome {
  id: string;
  setup: SetupVariant;
}

export interface Cycle4NoSzOqbPlan {
  kind: "cycle4-no-sz-oqb";
  id: string;
  boxFamily: string;
  precondition: SetupVariant;
  branches: Array<Outcome & { piece: "S" | "Z" }>;
  fallback: Outcome;
}

export function compileCycle4NoSzOqb(raw: unknown, catalog: readonly SetupVariant[]): Cycle4NoSzOqbPlan {
  const policy = raw as Partial<PolicyRecord> | null;
  const entry = policy?.entries?.[0];
  if (policy?.schemaVersion !== 2 || policy.cycle !== 4 || policy.classId !== "no-sz"
    || policy.reviewStatus !== "reviewed" || policy.runtimePolicy?.schemaVersion !== 1
    || policy.runtimePolicy.catalogKind !== "cycle4-no-sz-oqb" || policy.runtimePolicy.executable !== true
    || policy.entries?.length !== 1 || !entry?.id || !entry.boxFamily
    || entry.checkpoint?.placedCount !== 2 || entry.checkpoint.observation !== "visible-following-bag-prefix"
    || entry.checkpoint.preference !== "first-visible" || entry.branches?.length !== 2
    || !entry.branches.some((branch) => branch?.piece === "S")
    || !entry.branches.some((branch) => branch?.piece === "Z") || !entry.fallback) {
    throw new Error("Invalid Cycle 4 No SZ OQB policy.");
  }

  const precondition = catalog.find(({ id }) => id === entry.preconditionSetupId);
  if (precondition?.cycle !== 4 || precondition.reviewStatus !== "reviewed"
    || precondition.runtimeEligible !== true || precondition.pieceSignature.join("") !== "IO") {
    throw new Error("Invalid Cycle 4 No SZ OQB precondition.");
  }
  const refs = [...entry.branches, entry.fallback];
  if (new Set(refs.map(({ id }) => id)).size !== refs.length
    || new Set(refs.map(({ continuationSetupId }) => continuationSetupId)).size !== refs.length) {
    throw new Error("Duplicate Cycle 4 No SZ OQB outcome.");
  }
  const outcomes = refs.map(({ id, continuationSetupId }) => {
    const setup = catalog.find((candidate) => candidate.id === continuationSetupId);
    if (!id || setup?.cycle !== 4 || setup.reviewStatus !== "reviewed" || setup.runtimeEligible !== false
      || setup.pieceSignature.join("") !== "IJLO") {
      throw new Error(`Invalid Cycle 4 No SZ OQB continuation: ${continuationSetupId}`);
    }
    return { id, setup };
  });
  return {
    kind: "cycle4-no-sz-oqb",
    id: entry.id,
    boxFamily: entry.boxFamily,
    precondition,
    branches: entry.branches.map(({ piece }, index) => ({ ...outcomes[index]!, piece })),
    fallback: outcomes[2]!,
  };
}

export function cycle4NoSzOqbObservation(
  query: Pick<SetupQuery, "hold" | "next">,
  plan: Cycle4NoSzOqbPlan,
): { pieces: Piece[]; outcomes: Outcome[] } | null {
  if (query.next.length < 5) return null;
  // Three first-bag pieces remain after OI; HOLD and ACTIVE cover one or two of them.
  const pieces = query.next.slice(query.hold === null ? 2 : 1, 5);
  const outcomes = pieces.flatMap((piece) => plan.branches.filter((branch) => branch.piece === piece));
  return { pieces, outcomes: outcomes.length ? outcomes : [plan.fallback] };
}

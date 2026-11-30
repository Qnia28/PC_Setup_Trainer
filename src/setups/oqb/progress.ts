import { candidateScore } from "../core/candidates";
import { canonicalSourceSetupId, isMirroredRuntimeVariant } from "../core/setupIdentity";
import type { Cycle8TxExactClass } from "../cycle8TxCatalog";
import type { OqbBranchOutcome, OqbCheckpoint, OqbOrientation, OqbOutcome, OqbPlan, OqbPolicyIR, OqbSetupRef } from "../policy/oqbIr";
import type { SetupCandidate, SetupQuery } from "../query";
import { isSolutionShadowSetup, type SetupVariant } from "../schema";
import { setupGeometryProgress } from "../setupGeometryProgress";
import { bestCompatibleContinuation, exactClassForSetup, projectPieceAction, projectSetups } from "./continuations";
import { checkpointBranches, readOqbObservation, selectOqbBranches } from "./observations";
import { findCycle3OqbPlan, promotedOqbPolicies, type SelectedOqbPlan } from "./sources";
import type {
  OqbContinuationCandidate, OqbProgressInput, OqbProgressObservation, OqbProgressResult, OqbProgressValue,
} from "./types";

const noContinuation = "The selected setup has no structured OQB continuation.";
const invalidBoard = "The current board does not match the selected OQB geometry.";
const invalidCount = "The selected precondition geometry does not match the policy checkpoint.";
const cursorError = "The selected continuation no longer matches its parent OQB branch.";
const unresolvedBranch = {
  "cycle3-staged": ["cycle3-branch-not-resolved", "The visible NEXT tail does not resolve the staged Cycle 3 policy."],
  "cycle4-no-sz-oqb": ["cycle4-oqb-preview-incomplete", "The live NEXT preview does not resolve the OQB checkpoint."],
  "cycle4-duplicate-oqb": ["cycle4-duplicate-oqb-checkpoint-unresolved", "The live queue does not match the OQB checkpoint."],
  "cycle5-advanced": ["branch-not-matched", "The live queue does not resolve an executable OQB branch."],
  "cycle8-tx": ["cycle8-branch-cursor-not-found", "The exact staged queue branch is no longer attached to this OQB candidate."],
} as const;
const preconditionLabel = {
  "cycle3-staged": "staged precondition",
  "cycle4-no-sz-oqb": "OQB target",
  "cycle4-duplicate-oqb": "OQB opener",
  "cycle5-advanced": "OQB checkpoint",
  "cycle8-tx": "Cycle 8 OQB precondition",
} as const;

type ProgressBase = {
  cycle: number;
  planId: string;
  policyKind: OqbPlan["policyKind"];
  progress: OqbProgressValue;
};

type Cursor = {
  checkpoint?: OqbCheckpoint;
  branch?: OqbBranchOutcome;
  exactClass?: Cycle8TxExactClass;
  mirrored: boolean;
  nested?: boolean;
  resumed?: boolean;
};
type Unresolved = Extract<OqbProgressResult, { status: "unresolved" }>;
type Lookup = SelectedOqbPlan | Unresolved | Extract<OqbProgressResult, { status: "unsupported" | "no-follow-up" }>;

export function resolveOqbProgress(input: OqbProgressInput): OqbProgressResult {
  const { selectedCandidate, query } = input;
  const { setup } = selectedCandidate;
  const cycle = setup.cycle;
  if (query.cycle !== cycle && !(query.cycle === 1 && cycle === 8)) {
    return {
      status: "unresolved", cycle: query.cycle, reason: "cycle-mismatch",
      instruction: "The selected setup and live game state belong to different cycles.",
    };
  }

  const selected = selectPlan(input, cycle);
  if ("status" in selected) return selected;
  const { plan, source } = selected;
  const cursor = selectCursor(plan, selectedCandidate, cycle);
  if ("status" in cursor) return cursor;

  const identity = { cycle, planId: plan.id, policyKind: plan.policyKind };
  const reachedByCursor = plan.checkpoint.branchSelection === "candidate-cursor";
  const branchId = cursor.branch?.id;
  if ((reachedByCursor || (cursor.resumed && plan.orientation.kind === "selected-ref")) && isSolutionShadowSetup(setup)) {
    const count = setup.placements.length;
    const label = reachedByCursor ? "Cycle 8 OQB" : "OQB";
    return terminal({ ...identity, progress: { completedPlacements: count, checkpointPlacements: count } },
      `The authoritative ${label} solution shadow has no further checkpoint.`, branchId);
  }

  const geometry = setupGeometryProgress(setup, query.board);
  const count = cursor.checkpoint?.placedCount;
  const checkpointPlacements = typeof count === "number" ? count : geometry.totalCount;
  const base = { ...identity, progress: { completedPlacements: geometry.completedCount, checkpointPlacements } };
  const problem = validateGeometry(base, geometry, count);
  if (problem) return problem;
  if (plan.policyKind === "cycle4-duplicate-oqb") {
    const checkpointProblem = validateCycle4DuplicateLock(base, geometry, input.run);
    if (checkpointProblem) return checkpointProblem;
  }
  if (geometry.status !== "complete") {
    return {
      ...base, status: "precondition", stage: "precondition",
      ...(reachedByCursor ? { branchId } : {}),
      instruction: `Complete the ${preconditionLabel[plan.policyKind]} (${geometry.completedCount}/${checkpointPlacements}).`,
      remainingPrecondition: geometry.remainingSetup,
    };
  }
  if (!cursor.checkpoint) {
    const instruction = cursor.nested ? "The selected nested OQB continuation has no further checkpoint."
      : plan.policyKind === "cycle4-no-sz-oqb" ? "The OQB continuation is complete."
      : "The selected continuation has no further checkpoint.";
    return terminal(base, instruction, branchId);
  }

  return advanceCheckpoint(base, cursor.checkpoint, cursor, input, source, plan.orientation);
}

function selectPlan(input: OqbProgressInput, cycle: number): Lookup {
  const { selectedCandidate: { setup, policy, qbCondition, recommendationSource, cycle4DuplicateOqb }, query, plans } = input;
  const ruleId = input.planId ?? policy?.ruleId;
  const noFollowUp = (instruction = ""): Lookup => ({ status: "no-follow-up", cycle, instruction });
  if (cycle === 3) {
    return findCycle3OqbPlan(query, setup, plans, plans && recommendationSource?.bundleId)
      ?? noFollowUp("The selected setup has no structured staged continuation.");
  }

  let sources = plans ?? promotedOqbPolicies(cycle, null);
  if (cycle === 5 && plans === undefined) {
    const match = input.policyProvider?.cycle5AdvancedForSetup(setup, ruleId);
    if (!match) return noFollowUp();
    if (match.status !== "ready") {
      return {
        status: "unsupported", cycle, reason: match.reason,
        instruction: "The matching promoted OQB policy is not executable in this runtime.",
      };
    }
    sources = [match.source];
  }
  const sourceId = plans && recommendationSource?.bundleId;
  const eligible = sources.filter((source) => source.cycle === cycle
    && (sourceId === undefined || sourceId === source.bundleId));
  const candidates = eligible.flatMap((source) => source.plans.map((plan) => ({ source, plan })));
  const named = candidates.find(({ plan, source }) => plan.id === ruleId
    && (plan.policyKind === "cycle4-duplicate-oqb"
      ? source.active && plan.id === policy?.ruleId : !cycle4DuplicateOqb));
  if (named) return named;
  if (cycle === 4 || cycle === 8) return noFollowUp();
  if (cycle === 5) {
    if (eligible.length === 0) return noFollowUp();
    const setupId = canonicalSourceSetupId(setup);
    const matching = candidates.filter(({ plan }) => plan.initial.some((ref) => ref.setupId === setupId));
    const distinct = new Set(matching.map(({ plan, source }) => `${source.bundleId}\0${plan.id}`));
    if (input.planId || distinct.size > 1) {
      return {
        status: "unresolved", cycle, planId: input.planId,
        reason: input.planId ? "selected-plan-cursor-not-found" : "ambiguous-plan-id-required",
        instruction: "Select the exact structured OQB plan for this precondition.",
      };
    }
    return matching[0] ?? noFollowUp(noContinuation);
  }
  return noFollowUp((cycle === 2 || cycle === 7) && qbCondition ? "" : noContinuation);
}

function selectCursor(plan: OqbPlan, candidate: SetupCandidate, cycle: number): Cursor | Unresolved {
  const { checkpoint, orientation } = plan;
  const { setup } = candidate;
  const branchId = candidate.policy?.branchId;
  const base = { status: "unresolved", cycle, planId: plan.id } as const;
  if (orientation.kind === "exact-class") {
    const exactClass = exactClassForSetup(setup, orientation);
    if (!exactClass || !orientation.classes.includes(exactClass)) {
      return {
        ...base, reason: "cycle8-exact-class-mismatch",
        instruction: "The selected Cycle 8 OQB setup no longer matches its exact replacement class.",
      };
    }
    const branch = checkpointBranches(checkpoint).find(({ id }) => id === branchId);
    if (!branch) {
      const [reason, instruction] = unresolvedBranch["cycle8-tx"];
      return { ...base, reason, instruction };
    }
    return { checkpoint, branch, exactClass, mirrored: orientation.mirroredClasses.includes(exactClass) };
  }

  const mirrored = orientation.kind !== "identity" && isMirroredRuntimeVariant(setup);
  const setupId = orientation.kind === "identity" ? setup.id : canonicalSourceSetupId(setup);
  const initial = plan.initial.some((ref) => ref.setupId === setupId
    && (plan.policyKind !== "cycle4-duplicate-oqb"
      || (branchId === "precondition" && mirrored === (ref.transform === "mirror-x"))));
  if (orientation.kind === "selected-geometry" || initial) {
    return { checkpoint, mirrored };
  }

  const branches = checkpointBranches(checkpoint);
  for (const branch of branches) {
    const ref = branch.id === branchId ? outcomeRef(branch.outcome, setupId) : undefined;
    if (ref) {
      const next = branch.outcome.kind === "setups" ? branch.outcome.postCheckpoint : undefined;
      // Recover the observation basis from the chosen ref, not just the visible geometry.
      return { checkpoint: next, branch, mirrored: mirrored !== (ref.transform === "mirror-x"),
        nested: next !== undefined, resumed: true };
    }
  }
  for (const parent of branches) {
    if (parent.outcome.kind !== "setups" || !parent.outcome.postCheckpoint) continue;
    const branch = checkpointBranches(parent.outcome.postCheckpoint).find(({ id, outcome }) =>
      id === branchId && (outcomeRef(outcome, setupId)
        || (outcome.kind === "place-piece" && setup.placements.length === outcome.resultingPieceCount)));
    if (branch) return { branch, mirrored, nested: true, resumed: true };
  }
  return {
    ...base, ...(orientation.kind === "selected-ref" ? { stage: "continuation" as const } : {}),
    reason: "continuation-cursor-does-not-match-plan", instruction: cursorError,
  };
}

function outcomeRef(outcome: OqbOutcome, setupId: string): OqbSetupRef | undefined {
  return outcome.kind === "setups" ? outcome.refs.find((ref) => ref.setupId === setupId) : undefined;
}

function validateGeometry(
  { cycle, planId, policyKind, progress }: ProgressBase,
  geometry: ReturnType<typeof setupGeometryProgress>,
  count: OqbCheckpoint["placedCount"] | undefined,
): Unresolved | undefined {
  const isCycle8 = policyKind === "cycle8-tx";
  const base = { status: "unresolved", stage: "precondition", cycle, planId } as const;
  if (geometry.status === "invalid") {
    return {
      ...base,
      progress: isCycle8 ? progress : { ...progress, checkpointPlacements: geometry.totalCount },
      reason: geometry.reason ?? (isCycle8 ? "invalid-cycle8-precondition-board" : "invalid-precondition-board"),
      instruction: isCycle8 ? "The current board does not match the selected Cycle 8 OQB precondition." : invalidBoard,
    };
  }
  if (typeof count === "number" && geometry.totalCount !== count && policyKind !== "cycle4-no-sz-oqb") {
    return {
      ...base, progress,
      reason: isCycle8 ? "cycle8-checkpoint-geometry-count-mismatch" : "checkpoint-geometry-count-mismatch",
      instruction: isCycle8 ? "The selected Cycle 8 precondition does not match its policy checkpoint." : invalidCount,
    };
  }
}

function validateCycle4DuplicateLock(
  { cycle, planId, progress }: ProgressBase,
  geometry: ReturnType<typeof setupGeometryProgress>,
  run: OqbProgressInput["run"],
): Unresolved | undefined {
  const completed = geometry.status === "complete";
  if (run ? run.linesSinceLastPc === 0 && run.piecesLockedSinceLastPc === (completed ? 1 : 0)
    : !completed) return;
  return {
    status: "unresolved", stage: "precondition", cycle, planId, progress,
    reason: "cycle4-duplicate-oqb-invalid-lock",
    instruction: "The OQB checkpoint requires the opener as the only lock, with no line clear.",
  };
}

function advanceCheckpoint(
  base: ProgressBase,
  checkpoint: OqbCheckpoint,
  cursor: Cursor,
  { selectedCandidate: { setup, cycle4DuplicateOqb }, query }: OqbProgressInput,
  { catalog, route }: OqbPolicyIR,
  orientation: OqbOrientation,
): OqbProgressResult {
  const { cycle, planId, policyKind, progress } = base;
  const { nested, mirrored, exactClass } = cursor;
  const duplicate = policyKind === "cycle4-duplicate-oqb";
  const reading = readOqbObservation(checkpoint.observe, query,
    duplicate ? route?.sourceDirection === "horizontal-runtime-mirror" : mirrored,
    cycle4DuplicateOqb?.startPlaceableNextCount);
  if ("status" in reading) {
    return { ...base, status: "pending", stage: "checkpoint", instruction: "Waiting for the following three pieces" };
  }
  const branches = "source" in reading ? selectOqbBranches(checkpoint, reading.source, cursor.branch) : [];
  const selected = branches[0];
  const observation = "visible" in reading ? reading.visible : undefined;
  if (!selected || selected.outcome.kind === "unresolved") {
    const [reason, instruction] = unresolvedBranch[policyKind];
    return {
      status: "unresolved", stage: "checkpoint", cycle, planId, progress,
      ...(policyKind === "cycle4-no-sz-oqb" ? { policyKind } : {}),
      reason: ("reason" in reading ? reading.reason : undefined) ?? reason,
      instruction: nested ? "The live queue does not resolve the nested OQB checkpoint." : instruction,
      ...(policyKind === "cycle5-advanced" ? { observation } : {}),
    };
  }

  const instruction = branchInstruction(policyKind, selected, nested);
  if (selected.outcome.kind === "solve-from-precondition") {
    return terminal(base, instruction, selected.id, observation);
  }

  const projected = branches.flatMap(({ id, outcome }) => {
    const forms = outcome.kind === "setups"
      ? projectSetups(outcome, checkpoint.continuationSelection, catalog, query.board, orientation,
        mirrored, id, exactClass, duplicate)
      : outcome.kind === "place-piece" ? [projectPieceAction(setup, outcome, mirrored)] : [];
    return checkpoint.continuationSelection !== "first-preferred" ? forms : forms.map((form) =>
      form && form !== "complete" ? { ...form, branchId: id } : form);
  });
  const continuations = projected.filter((form): form is OqbContinuationCandidate => form !== null && form !== "complete");
  const problem = projectionProblem(base, checkpoint, query, selected, nested, instruction, observation, projected, continuations);
  if (problem) return problem;
  if (continuations.length === 0) {
    return terminal(base, nested ? "The nested OQB continuation is already complete."
      : "The policy continuation is already complete.", selected.id, observation);
  }
  return {
    ...base, status: "continuation", stage: "continuation", branchId: selected.id, observation, instruction,
    continuations: checkpoint.continuationSelection === "first-preferred"
      ? continuations.map((form, index) => ({ ...form, preferred: index === 0 }))
      : continuations,
  };
}

function branchInstruction(kind: OqbPlan["policyKind"], branch: OqbBranchOutcome, nested?: boolean): string {
  if (branch.instruction !== undefined) return branch.instruction;
  const terminal = branch.outcome.kind === "solve-from-precondition";
  switch (kind) {
    case "cycle3-staged":
      return terminal ? "Use the solve from the completed base setup." : "Continue to the conditional setup.";
    case "cycle4-no-sz-oqb":
      return "Continue with a shown OQB setup.";
    case "cycle4-duplicate-oqb":
      return "Continue with the shown OQB solution.";
    case "cycle5-advanced":
      return terminal ? "The selected policy branch has no follow-up geometry."
        : nested ? "Continue with the policy-selected nested OQB solution." : "Continue with every policy-selected setup shown.";
    case "cycle8-tx":
      return terminal ? "No listed OQB extension matches; solve from the reviewed 3P precondition."
        : `Apply the reviewed Cycle 8 OQB ${branch.id} continuation.`;
  }
}

function projectionProblem(
  { cycle, planId, policyKind, progress }: ProgressBase,
  checkpoint: OqbCheckpoint,
  query: SetupQuery,
  selected: OqbBranchOutcome,
  nested: boolean | undefined,
  instruction: string,
  observation: OqbProgressObservation | undefined,
  projected: Array<OqbContinuationCandidate | "complete" | null>,
  continuations: OqbContinuationCandidate[],
): Unresolved | undefined {
  const base = { status: "unresolved", stage: "continuation", cycle, planId, progress, observation } as const;
  if (checkpoint.continuationSelection === "best-compatible") {
    if (!continuations[0]) return { ...base, reason: "cycle3-continuation-not-buildable", instruction };
    if (setupGeometryProgress(continuations[0].setup, query.board).status !== "in-progress") {
      return { ...base, reason: "cycle3-continuation-geometry-incompatible", instruction };
    }
  }
  if (policyKind === "cycle8-tx" && !continuations.length) {
    return { ...base, reason: "cycle8-continuation-not-found", instruction: "The selected Cycle 8 OQB continuation is unavailable." };
  }
  if (nested && (!projected.length || projected.includes(null))) {
    return { ...base, reason: "nested-continuation-missing-or-incompatible", instruction: "The nested OQB outcome cannot be projected." };
  }
  if (selected.outcome.kind === "setups" && selected.outcome.refs.length === 0) {
    return { ...base, reason: "continuation-missing-or-incompatible", instruction: "The selected OQB branch has no declared continuation outcome." };
  }
  if (projected.includes(null)) {
    return {
      ...base, reason: "continuation-geometry-missing-or-incompatible",
      instruction: "A policy continuation cannot be projected from the selected catalog and board.",
    };
  }
}

function terminal(
  base: ProgressBase,
  instruction: string,
  branchId?: string,
  observation?: OqbProgressObservation,
): OqbProgressResult {
  return { ...base, status: "terminal", stage: "terminal", instruction, branchId,
    ...(observation ? { observation } : {}) };
}

/** Projects policy-selected solution geometry without inventing a placement order. */
export function oqbContinuationCandidates(progress: OqbProgressResult): SetupCandidate[] {
  if (progress.status !== "continuation") return [];
  const observation = progress.observation;
  const label = !observation ? "OQB continuation"
    : observation.kind === "piece" ? `OQB ${observation.piece} branch`
    : observation.kind === "relative-order" ? `OQB ${observation.before}→${observation.after} branch`
    : `OQB ${observation.pieces.join("")} branch`;
  return progress.continuations.map((continuation) => {
    const setup = { ...continuation.setup, displayName: continuation.displayName };
    return {
      setup,
      plan: { steps: [], holds: 0 },
      score: candidateScore(setup),
      reasons: [progress.instruction],
      policy: {
        ruleId: progress.planId,
        branchId: continuation.branchId ?? progress.branchId ?? "continuation",
        preferred: continuation.preferred ?? true,
      },
      qbCondition: label,
    };
  });
}

export interface StagedSetupResolution {
  ruleId: string;
  branchId: string;
  observation: SetupQuery["next"];
  action: "extend-setup" | "solve-from-precondition";
  instruction: string;
  continuation?: SetupVariant;
}

export function resolveCycle3StagedSetup(query: SetupQuery, precondition: SetupVariant): StagedSetupResolution | null {
  const selected = findCycle3OqbPlan(query, precondition);
  if (!selected) return null;
  const { plan: { id, checkpoint }, source } = selected;
  const reading = readOqbObservation(checkpoint.observe, query, isMirroredRuntimeVariant(precondition));
  if (!("source" in reading) || reading.visible.kind !== "sequence") return null;
  const branch = selectOqbBranches(checkpoint, reading.source)[0];
  if (!branch || (branch.outcome.kind !== "setups" && branch.outcome.kind !== "solve-from-precondition")) return null;
  const base = {
    ruleId: id, branchId: branch.id, observation: reading.visible.pieces,
    instruction: branchInstruction("cycle3-staged", branch),
  };
  return branch.outcome.kind === "solve-from-precondition" ? { ...base, action: branch.outcome.kind }
    : {
        ...base, action: "extend-setup",
        continuation: bestCompatibleContinuation(branch.outcome.refs, source.catalog, query.board)?.setup,
      };
}

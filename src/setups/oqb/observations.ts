import type { Piece } from "../../engine/types";
import { observeCycle5AdvancedOqb } from "../cycle5AdvancedPolicy";
import { mirrorPiece } from "../mirror";
import { conditionMatches } from "../policy";
import type { OqbBranchOutcome, OqbCheckpoint, OqbObservationSpec, OqbPredicate } from "../policy/oqbIr";
import type { SetupQuery } from "../query";
import type { OqbProgressObservation } from "./types";

type Observation = { source: OqbProgressObservation; visible: OqbProgressObservation };
type Reading = Observation | { status: "pending" } | { reason?: string };

export function readOqbObservation(
  spec: OqbObservationSpec, query: SetupQuery, mirrored: boolean, startPlaceableNextCount?: number,
): Reading {
  const inSourceBasis = (piece: Piece) => mirrored ? mirrorPiece(piece) : piece;
  switch (spec.kind) {
    case "cycle3-visible-next-tail": {
      if (query.next.length < spec.length) return {};
      const pieces = query.next.slice(-spec.length);
      const visible = { kind: "sequence", source: spec.kind, pieces } as const;
      return { source: { ...visible, pieces: pieces.map(inSourceBasis) }, visible };
    }
    case "cycle4-visible-following-bag": {
      if (query.next.length < spec.nextWidth) return {};
      const skip = query.hold === null ? spec.skipWithoutHold : spec.skipWithHold;
      const observed = { kind: "sequence", source: spec.kind, pieces: query.next.slice(skip, spec.nextWidth) } as const;
      return { source: observed, visible: observed };
    }
    case "cycle4-duplicate-following-three": {
      if ((startPlaceableNextCount !== 3 && startPlaceableNextCount !== 4)
        || (startPlaceableNextCount === 3 && query.hold === null)) return { reason: "cycle4-duplicate-oqb-invalid-cursor" };
      const draws = startPlaceableNextCount === 4 && query.hold !== null ? 2 : 1;
      const first = startPlaceableNextCount - draws;
      const pieces = query.next.slice(first, first + 3);
      if (pieces.length < 3) return { status: "pending" };
      if (new Set(pieces).size !== 3) return { reason: "cycle4-duplicate-oqb-invalid-following-bag" };
      const visible = { kind: "sequence", source: spec.kind, pieces } as const;
      return { source: { ...visible, pieces: pieces.map(inSourceBasis) }, visible };
    }
    case "cycle5-advanced": {
      // Only read the queue here; an empty probe delegates all branch selection to the IR.
      const probe = observeCycle5AdvancedOqb({
        kind: "oqb", id: "", sourceOrder: 0, initialPatterns: [], preconditionSetupId: null,
        checkpoint: { placedCount: 1 }, observation: spec.observation, branches: [],
      }, {
        hold: inSourceBasis(query.hold ?? query.active),
        active: inSourceBasis(query.active),
        next: query.next.map(inSourceBasis),
      });
      const source = probe.observation;
      if (!source) return { reason: probe.status === "unresolved" ? probe.reason : undefined };
      const visible = !mirrored ? source : source.kind === "piece"
        ? { ...source, piece: mirrorPiece(source.piece) }
        : { ...source, before: mirrorPiece(source.before), after: mirrorPiece(source.after) };
      return { source, visible };
    }
    case "cycle8-post-build-seven": {
      const pieces = [query.hold ?? query.active, query.active, ...query.next.slice(0, 5)].map(inSourceBasis);
      const observed = { kind: "sequence", source: spec.kind, pieces } as const;
      return { source: observed, visible: observed };
    }
  }
}

export function checkpointBranches(checkpoint: OqbCheckpoint): readonly OqbBranchOutcome[] {
  return checkpoint.fallback ? [...checkpoint.branches, checkpoint.fallback] : checkpoint.branches;
}

export function selectOqbBranches(
  checkpoint: OqbCheckpoint,
  observation: OqbProgressObservation,
  cursor?: OqbBranchOutcome,
): readonly OqbBranchOutcome[] {
  const { branchSelection, branches, fallback } = checkpoint;
  if (branchSelection === "candidate-cursor") return cursor ? [cursor] : [];
  if (branchSelection === "all-first-visible" && observation.kind === "sequence") {
    const matches = observation.pieces.flatMap((piece) =>
      branches.filter(({ when }) => predicateMatches(when, observation, piece)));
    return matches.length ? matches : fallback ? [fallback] : [];
  }
  const branch = branches.find(({ when }) => predicateMatches(when, observation)) ?? fallback;
  return branch ? [branch] : [];
}

function predicateMatches(when: OqbPredicate, observed: OqbProgressObservation, visiblePiece?: Piece): boolean {
  switch (when.kind) {
    case "sequence-condition":
      return observed.kind === "sequence" && conditionMatches(when.condition, observed.pieces);
    case "piece-visible":
      return when.piece === visiblePiece;
    case "piece-in":
      return observed.kind === "piece" && when.pieces.includes(observed.piece);
    case "relative-order":
      return observed.kind === "relative-order" && when.before === observed.before && when.after === observed.after;
    case "cycle8-post-build": // Evaluated once by recommendation, not against the live queue.
    case "never":
      return false;
  }
}

import {
  querySetups,
  splitsSetupCandidatesByPieceCount,
  type SetupCandidate,
} from "../setups/query";
import { formatPieceSetForDisplay } from "../engine/pieceDisplay";
import type { Piece } from "../engine/types";
import { cycle4ClassLabel } from "../setups/cycle4Catalog";
import { recommendationSetupLabel } from "../setups/recommendationLabel";
import { queueViewFor } from "../setups/view/queueView";
import type { ReplayRecommendationInput } from "./recommendationController";

export type ReplayRecommendationSectionKind = "all" | "four-plus" | "three" | "other" | "qb" | "two-line";

export interface ReplayRecommendationSection {
  kind: ReplayRecommendationSectionKind;
  label: string;
  candidates: SetupCandidate[];
}

export interface ReplaySetupRecommendationResult {
  candidates: SetupCandidate[];
  sections: ReplayRecommendationSection[];
  labels: Record<string, string>;
  pcRateLabels: Record<string, string>;
  contextLabel: string;
}

const CYCLE_ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th"] as const;

export function replayRecommendationContextLabel(input: ReplayRecommendationInput): string {
  const ordinal = CYCLE_ORDINALS[input.cycle];
  if (input.cycle === 1) return ordinal;
  const view = queueViewFor(input);
  if (!view) return ordinal;

  const { build, classKey } = view;
  switch (input.cycle) {
    case 2:
    case 7: return `${formatPieceSetForDisplay(build.pieces)} ${ordinal}`;
    case 3: return classKey ? `${classKey} ${ordinal}` : ordinal;
    case 4: {
      const label = classKey && cycle4ClassLabel([...classKey] as Piece[]);
      return label ? `no ${label} ${ordinal}` : ordinal;
    }
    case 5: return classKey ? `${formatPieceSetForDisplay(build.pieces.slice(0, 2))} ${ordinal}` : ordinal;
    case 6: return classKey ? `no ${classKey} ${ordinal}` : ordinal;
  }
}

export function buildReplayRecommendationSections(
  candidates: SetupCandidate[],
  cycle: ReplayRecommendationInput["cycle"],
): ReplayRecommendationSection[] {
  const twoLine = candidates.filter(candidate => candidate.cycle4TwoLinePc);
  const qbCandidates = candidates.filter(({ qbCondition, cycle4TwoLinePc }) => !cycle4TwoLinePc && qbCondition !== undefined);
  const standardCandidates = candidates.filter(({ qbCondition, cycle4TwoLinePc }) => !cycle4TwoLinePc && qbCondition === undefined);
  const twoLineSections: ReplayRecommendationSection[] = twoLine.length
    ? [{ kind: "two-line", label: "2L Setups", candidates: twoLine }] : [];
  if (!splitsSetupCandidatesByPieceCount(cycle)) {
    return [
      ...(standardCandidates.length || !twoLine.length
        ? [{ kind: "all" as const, label: "Setups", candidates: standardCandidates }] : []),
      ...(qbCandidates.length > 0 ? [{ kind: "qb" as const, label: "QB Setups", candidates: qbCandidates }] : []),
      ...twoLineSections,
    ];
  }
  const sections: ReplayRecommendationSection[] = [
    { kind: "four-plus", label: "4P+ Setups", candidates: standardCandidates.filter(({ setup }) => setup.placements.length >= 4) },
    { kind: "three", label: "3P Setups", candidates: standardCandidates.filter(({ setup }) => setup.placements.length === 3) },
  ];
  const other = standardCandidates.filter(({ setup }) => setup.placements.length < 3);
  if (other.length > 0) sections.push({ kind: "other", label: "Other Setups", candidates: other });
  if (qbCandidates.length > 0 || cycle === 7) sections.push({ kind: "qb", label: "QB Setups", candidates: qbCandidates });
  return [...sections, ...twoLineSections];
}

export function replayRecommendationLabel(candidate: SetupCandidate): string {
  return candidate.recommendationLabel
    ?? recommendationSetupLabel(candidate.setup.displayName, candidate.qbSaveTargets);
}

export function replaySetupPcRateLabel(candidate: SetupCandidate): string {
  if (candidate.cycle4TwoLinePc) {
    const { probabilityPercent } = candidate.cycle4TwoLinePc;
    return probabilityPercent === undefined ? "2L" : `2L ${probabilityPercent}%`;
  }
  const prefix = `${candidate.setup.placements.length}P`;
  return candidate.setup.solveRate === undefined
    ? `${prefix} —`
    : `${prefix} ${Number(candidate.setup.solveRate.toFixed(2))}%`;
}

export function queryReplaySetupRecommendations(
  input: ReplayRecommendationInput,
): ReplaySetupRecommendationResult {
  const candidates = querySetups(input);
  return buildReplaySetupRecommendationResult(input, candidates);
}

export function buildReplaySetupRecommendationResult(
  input: ReplayRecommendationInput,
  candidates: SetupCandidate[],
): ReplaySetupRecommendationResult {
  return {
    candidates,
    sections: buildReplayRecommendationSections(candidates, input.cycle),
    labels: Object.fromEntries(candidates.map((candidate) => [candidate.setup.id, replayRecommendationLabel(candidate)])),
    pcRateLabels: Object.fromEntries(candidates.map((candidate) => [candidate.setup.id, replaySetupPcRateLabel(candidate)])),
    contextLabel: replayRecommendationContextLabel(input),
  };
}

import type { Cycle } from "../../engine/types";
import type { RecommendationStage, SetupCandidate, StagedRecommendationResult } from "../query";
import type { SetupVariant } from "../schema";
import { canonicalSourceSetupId } from "./setupIdentity";

export function candidateScore(setup: SetupVariant): readonly number[] {
  return [
    setup.solveRate === undefined ? Number.MAX_SAFE_INTEGER : -setup.solveRate,
    -(setup.priority ?? 0),
    setup.nextPcGPercent === undefined ? Number.MAX_SAFE_INTEGER : -setup.nextPcGPercent,
    setup.nextPcTPercent === undefined ? Number.MAX_SAFE_INTEGER : -setup.nextPcTPercent,
    setup.difficulty,
  ];
}

export function compareScoreValues(a: readonly number[], b: readonly number[]): number {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function compareScores(a: SetupCandidate, b: SetupCandidate): number {
  // Source/family/condition score prefixes remain diagnostic; after eligibility
  // and buildability, the canonical metric order determines recommendations.
  const difference = compareScoreValues(candidateScore(a.setup), candidateScore(b.setup));
  return difference || a.setup.id.localeCompare(b.setup.id);
}

/**
 * Groups with this prefix describe one source hierarchy whose members are
 * alternative completion stages. Unlike ordinary recommendation groups, all
 * members must reach BFS before the highest buildable stage can be selected.
 */
export const HIGHEST_BUILDABLE_STAGE_GROUP_PREFIX = "stage:";

export function isHighestBuildableStageRecommendationGroup(group: string | undefined): boolean {
  return group?.startsWith(HIGHEST_BUILDABLE_STAGE_GROUP_PREFIX) ?? false;
}

export function retainHighestBuildableRecommendationStages(
  candidates: SetupCandidate[],
): SetupCandidate[] {
  const maximumStageByGroup = new Map<string, number>();
  for (const { setup } of candidates) {
    const group = setup.recommendationGroup;
    if (!isHighestBuildableStageRecommendationGroup(group)) continue;
    maximumStageByGroup.set(group!, Math.max(
      maximumStageByGroup.get(group!) ?? 0,
      setup.placements.length,
    ));
  }
  const seenPhysicalFormsByChild = new Set<string>();
  return candidates.filter(({ setup }) => {
    const group = setup.recommendationGroup;
    if (!isHighestBuildableStageRecommendationGroup(group)) return true;
    if (setup.placements.length !== maximumStageByGroup.get(group!)) return false;
    const childKey = `${group}|${canonicalSourceSetupId(setup)}`;
    if (seenPhysicalFormsByChild.has(childKey)) return false;
    seenPhysicalFormsByChild.add(childKey);
    return true;
  });
}

export function deduplicateCandidates(
  candidates: readonly SetupCandidate[],
  { includeAllForms, preserveHighestBuildableStages }: {
    includeAllForms?: boolean;
    preserveHighestBuildableStages?: boolean;
  },
): SetupCandidate[] {
  const seenIds = new Set<string>();
  const seenGroups = new Set<string>();
  return candidates.filter(({ setup }) => {
    if (seenIds.has(setup.id)) return false;
    const group = setup.recommendationGroup;
    if (!includeAllForms && group
      && !(preserveHighestBuildableStages && isHighestBuildableStageRecommendationGroup(group))) {
      if (seenGroups.has(group)) return false;
      seenGroups.add(group);
    }
    seenIds.add(setup.id);
    return true;
  });
}

export function rankAndLimitCandidates(
  candidates: readonly SetupCandidate[],
  maxCandidates?: number,
): SetupCandidate[] {
  const ranked = [...candidates].sort(compareScores);
  return maxCandidates === undefined ? ranked : ranked.slice(0, maxCandidates);
}

const PIECE_COUNT_SECTION_CYCLES = new Set<Cycle>([1, 2, 3, 5, 6, 7]);
const FOUR_PLUS_CANDIDATE_LIMIT = 8;
export const THREE_P_CANDIDATE_LIMIT = 4;
const OTHER_P_CANDIDATE_LIMIT = 8;
const QB_CANDIDATE_LIMIT = 8;

export function splitsSetupCandidatesByPieceCount(cycle: Cycle): boolean {
  return PIECE_COUNT_SECTION_CYCLES.has(cycle);
}

/**
 * UI 대상 회차는 전역 정렬 순서를 유지하면서 P 수별 한도를 독립 적용한다.
 * 따라서 높은 순위의 4P+ 후보가 많아도 3P 후보 최대 4개가 잘리지 않는다.
 */
export function limitSetupCandidatesForCycle(
  candidates: SetupCandidate[],
  cycle: Cycle,
  maxCandidates?: number,
): SetupCandidate[] {
  const ranked = rankAndLimitCandidates(candidates, maxCandidates);
  if (maxCandidates !== undefined || !splitsSetupCandidatesByPieceCount(cycle)) return ranked;

  let fourPlusCount = 0;
  let threePCount = 0;
  let otherCount = 0;
  let qbCount = 0;
  return ranked.filter(({ setup, qbCondition }) => {
    // QB is rendered in its own section and must not consume the ordinary 3P
    // quota before the UI projection separates the sections.
    if (qbCondition !== undefined) {
      qbCount += 1;
      return qbCount <= QB_CANDIDATE_LIMIT;
    }
    const pieceCount = setup.placements.length;
    if (pieceCount >= 4) {
      fourPlusCount += 1;
      return fourPlusCount <= FOUR_PLUS_CANDIDATE_LIMIT;
    }
    if (pieceCount === 3) {
      threePCount += 1;
      return threePCount <= THREE_P_CANDIDATE_LIMIT;
    }
    otherCount += 1;
    return otherCount <= OTHER_P_CANDIDATE_LIMIT;
  });
}

export function createStageOperation(
  stage: RecommendationStage,
  candidates: SetupCandidate[],
  complete: boolean,
  { autoSelectOnly = false } = {},
): { type: "stage"; result: StagedRecommendationResult } {
  const preferred = autoSelectOnly
    ? candidates.find((candidate) => candidate.autoSelect !== false)
    : candidates[0];
  return {
    type: "stage",
    result: { stage, candidates, preferredCandidateId: preferred?.setup.id ?? null, complete },
  };
}

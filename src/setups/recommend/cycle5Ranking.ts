import { compareScores, limitSetupCandidatesForCycle } from "../core/candidates";
import type { SetupCandidate } from "../query";

export function finalizeCycle5Candidates(
  candidates: SetupCandidate[],
  maxCandidates?: number,
): SetupCandidate[] {
  const slots = limitSetupCandidatesForCycle(candidates, 5, maxCandidates);
  const sections: Record<Cycle5Section, SetupCandidate[]> = { advanced: [], fourPlus: [], three: [], other: [] };
  for (const candidate of candidates) sections[sectionOf(candidate)].push(candidate);

  for (const section of Object.values(sections)) {
    section.sort((a, b) =>
      Number(b.setup.bestsave === true) - Number(a.setup.bestsave === true) || compareScores(a, b));
    section.reverse();
  }

  // Each section has at least as many candidates as it has legacy slots.
  return slots.map((slot) => sections[sectionOf(slot)].pop()!);
}

type Cycle5Section = "advanced" | "fourPlus" | "three" | "other";

function sectionOf({ qbCondition, setup }: SetupCandidate): Cycle5Section {
  if (qbCondition !== undefined) return "advanced";
  if (setup.placements.length >= 4) return "fourPlus";
  return setup.placements.length === 3 ? "three" : "other";
}

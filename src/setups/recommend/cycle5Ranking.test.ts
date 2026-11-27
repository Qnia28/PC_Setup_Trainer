import { describe, expect, it } from "vitest";
import { limitSetupCandidatesForCycle } from "../core/candidates";
import type { SetupCandidate } from "../query";
import type { SetupVariant } from "../schema";
import { finalizeCycle5Candidates } from "./cycle5Ranking";

function candidate(
  id: string,
  pieceCount: number,
  metrics: Partial<SetupVariant> = {},
  qbCondition?: string,
): SetupCandidate {
  const placements = Array.from({ length: pieceCount }, (_, index) => ({
    id: `${id}-${index}`, piece: "I" as const, cells: [],
  }));
  return {
    setup: {
      id, cycle: 5, family: id, displayName: id, placements,
      pieceSignature: placements.map(({ piece }) => piece),
      difficulty: 1, reviewStatus: "reviewed", ...metrics,
    },
    qbCondition,
    plan: { steps: [], holds: 0 },
    score: [-3, 99],
    reasons: [],
  };
}

describe("Cycle 5 Bestsave ranking", () => {
  it("puts Bestsave before every metric and keeps the exact metric and ID order within each flag", () => {
    const bestsave = { bestsave: true };
    const high = { solveRate: 90, priority: 2, nextPcGPercent: 80, nextPcTPercent: 30 };
    const ranked = [
      candidate("marked-a", 4, { ...high, ...bestsave }),
      candidate("marked-b", 4, { ...high, ...bestsave }),
      candidate("marked-difficult", 4, { ...high, ...bestsave, difficulty: 2 }),
      candidate("marked-less-t", 4, { ...high, ...bestsave, nextPcTPercent: 29 }),
      candidate("marked-less-g", 4, { ...high, ...bestsave, nextPcGPercent: 79 }),
      candidate("marked-less-priority", 4, { ...high, ...bestsave, priority: 1 }),
      candidate("marked-missing-rate", 4, bestsave),
      candidate("regular-high", 4, { solveRate: 100, bestsave: false }),
    ];
    expect(finalizeCycle5Candidates([...ranked].reverse())).toEqual(ranked);
  });

  it("keeps interleaved legacy QB, 4P+, 3P and Other slots", () => {
    const regular = [
      candidate("qb", 3, { solveRate: 100 }, ""),
      candidate("4p", 4, { solveRate: 99 }),
      candidate("3p", 3, { solveRate: 98 }),
      candidate("other", 2, { solveRate: 97 }),
    ];
    const marked = [
      candidate("other-bestsave", 1, { solveRate: 96, bestsave: true }),
      candidate("3p-bestsave", 3, { solveRate: 95, bestsave: true }),
      candidate("5p-bestsave", 5, { solveRate: 94, bestsave: true }),
      candidate("qb-bestsave", 1, { solveRate: 93, bestsave: true }, "oqb"),
    ];
    expect(finalizeCycle5Candidates([...marked, ...regular])).toEqual([...marked].reverse().concat([...regular].reverse()));
  });

  it("can fill a default section slot with an eligible Bestsave below the old cutoff", () => {
    const regular = Array.from({ length: 8 }, (_, index) => candidate(`regular-${index}`, 4, { solveRate: 100 - index }));
    const marked = candidate("marked", 5, { solveRate: 92, bestsave: true });
    const candidates = [...regular, marked];
    expect(limitSetupCandidatesForCycle(candidates, 5)).toEqual(regular);
    expect(finalizeCycle5Candidates(candidates)).toEqual([marked, ...regular.slice(0, 7)]);
  });

  it("can replace only the matching section slot under an explicit global cap", () => {
    const first = candidate("qb-first", 4, { solveRate: 100 }, "qb-first");
    const middle = candidate("4p-regular", 4, { solveRate: 99 });
    const last = candidate("qb-last", 2, { solveRate: 98 }, "qb-last");
    const marked = candidate("4p-marked", 5, { solveRate: 97, bestsave: true });
    const withoutSlot = candidate("3p-marked", 3, { solveRate: 96, bestsave: true });
    expect(finalizeCycle5Candidates([withoutSlot, marked, last, middle, first], 3)).toEqual([first, marked, last]);
  });

  it("matches the legacy limiter with absent and false flags, with or without a global cap", () => {
    const candidates = Array.from({ length: 48 }, (_, index) =>
      candidate(`candidate-${index}`, 2 + index % 3, {
        solveRate: index % 7 === 0 ? undefined : index % 3,
        bestsave: index % 2 === 0 ? false : undefined,
      }, index % 4 === 0 ? "qb" : undefined));
    for (const cap of [undefined, 11]) {
      expect(finalizeCycle5Candidates(candidates, cap)).toEqual(limitSetupCandidatesForCycle(candidates, 5, cap));
    }
  });
});

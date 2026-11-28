import { describe, expect, it } from "vitest";
import rawQbSetups from "../../../setups/QB/cycle-2-advanced-qb-setups.json";
import raw3pSetups from "../../../setups/cycle-2-advanced-3p-setups.json";
import { createBoard, placeCells } from "../../engine/board";
import type { Piece } from "../../engine/types";
import {
  CYCLE2_DUPLICATE_FOLLOWING_THREE as window,
  type Cycle2DuplicateEntry,
  type Cycle2DuplicatePolicy,
} from "../policy/cycle2Duplicate";
import { querySetups, type SetupQuery } from "../query";
import { promotedRegistry } from "../registry/promoted";
import type { BundleOf, BundleRegistry } from "../registry/types";
import type { SetupVariant } from "../schema";

const source = (raw3pSetups as SetupVariant[]).find(({ id }) => id === "cycle2-advanced-odd-tolstojz-001-f000")!;
const left = { ...source, id: "fixture-ost-left" };
const middle = {
  ...(rawQbSetups as SetupVariant[]).find(({ id }) => id === "cycle2-advanced-even-qb-tosz-007-f000")!,
  id: "fixture-ost-middle",
};

const leftEntry = {
  id: "left", sourceOrder: 2, classKey: "OSTT", kind: "direct",
  setupId: left.id, transform: "identity", requiredSavedPiece: "T",
} as const;
const middleEntry = { ...leftEntry, id: "middle", sourceOrder: 1, setupId: middle.id } as const;
const qbEntry = {
  ...middleEntry, kind: "qb", when: { op: "contains", window, pieces: ["J"] },
  saveTargets: ["J"], saveTargetMode: "fixed",
} as const;

const documentedMetrics: Cycle2DuplicatePolicy["metrics"] = [
  { setupId: left.id, direction: "source-basis-ostt", values: { solveRate: 98, saves: 83.1, saveMetricKind: "authored-t-percentage" } },
  { setupId: middle.id, direction: "source-basis-ostt", values: { solveRate: 80 } },
];

function duplicateBundle(
  entries: Cycle2DuplicatePolicy["entries"],
  metrics: Cycle2DuplicatePolicy["metrics"] = [],
): BundleOf<"cycle2-duplicate"> {
  return {
    kind: "cycle2-duplicate", cycle: 2, active: true,
    bundleId: "fixture:duplicate-t", sourcePath: "fixture-duplicate-t-setups.json",
    route: { classKey: "OSTT", sourceDirection: "source-basis" },
    catalog: [left, middle].filter(({ id }) => entries.some(({ setupId }) => setupId === id)),
    policy: { id: "fixture-duplicate-t", cycle: 2, schemaVersion: 3, classId: "t", reviewStatus: "reviewed", entries, metrics },
  };
}

function cycle2Query(hold: Piece | null, next: string): SetupQuery {
  return { cycle: 2, board: createBoard(), active: "O", hold, next: [...next] as Piece[] };
}

function recommendedIds(query: SetupQuery, registry: BundleRegistry) {
  return querySetups(query, registry).map(({ setup }) => setup.id);
}

// This occupied cell intersects the middle form's T but leaves the left form reachable.
const blockedMiddle = placeCells(createBoard(), [{ x: 6, y: 0 }], "I");

describe("Cycle 2 duplicate recommendations", () => {
  it("uses only the exact duplicate route and never falls through to general setup selection", () => {
    // A general bundle whose constraint would otherwise permit this reachable geometry.
    const general: BundleOf<"structured"> = {
      kind: "structured", cycle: 2, active: true, bundleId: "fixture:general", catalog: [source],
      policy: {
        cycle: 2, schemaVersion: 2, metrics: [], selectionRules: [],
        buildConstraints: [{
          id: "general-decoy", candidateSetupIds: [source.id], exactPoolSignature: "OSTT", requiredSavedPiece: "T",
        }],
      },
    };
    const query = cycle2Query("T", "STJIL");
    const duplicate = duplicateBundle([leftEntry]);

    expect(recommendedIds(query, [general, duplicate])).toEqual([left.id]);
    expect(recommendedIds(query, [general])).toEqual([]);
    expect(recommendedIds(query, [general, { ...duplicate, active: false }])).toEqual([]);
  });

  it("leaves distinct-pool recommendations unchanged", () => {
    const registry = promotedRegistry().filter(({ cycle, kind }) => cycle === 2 && kind !== "cycle2-duplicate");
    const query = cycle2Query("T", "ISOJT");
    const baseline = querySetups(query, registry);

    expect(baseline.length).toBeGreaterThan(1);
    expect(querySetups(query, [...registry, duplicateBundle([leftEntry])])).toEqual(baseline);
  });

  it.each([{ hold: "T", buildNext: "ST" }, { hold: null, buildNext: "STT" }] as const)(
    "requires three distinct following-bag pieces for QB with HOLD $hold",
    ({ hold, buildNext }) => {
      const fallback: Cycle2DuplicateEntry = { ...leftEntry, fallback: true };
      const registry = [duplicateBundle([qbEntry, fallback])];
      const query = cycle2Query(hold, `${buildNext}JIL`);

      const candidates = querySetups(query, registry);
      expect(candidates.map(({ setup }) => setup.id)).toEqual([middle.id]);
      expect(candidates[0].policy?.ruleId).toBe(qbEntry.id);
      expect(candidates[0].qbSaveTargets).toEqual(["J"]);
      expect(candidates[0].plan.steps.filter(({ action }) => action === "place").map(({ piece }) => piece).sort())
        .toEqual(["O", "S", "T"]);
      expect(recommendedIds(cycle2Query(hold, `${buildNext}JI`), registry)).toEqual([left.id]);
      expect(recommendedIds(cycle2Query(hold, `${buildNext}JIJ`), registry)).toEqual([left.id]);
      expect(recommendedIds(cycle2Query(hold, `${buildNext}ILO`), registry)).toEqual([left.id]);
      expect(recommendedIds({ ...query, board: blockedMiddle }, registry)).toEqual([left.id]);
    },
  );

  it("suppresses a reachable guarded form only while its guard is reachable", () => {
    const query = cycle2Query("T", "STJIL");
    const guarded = { ...leftEntry, requiresUnbuildableSetupIds: [middle.id] };
    const registry = [duplicateBundle([middleEntry, guarded], documentedMetrics)];

    expect(recommendedIds(query, [duplicateBundle([leftEntry])])).toEqual([left.id]);
    expect(recommendedIds(query, registry)).toEqual([middle.id]);
    expect(recommendedIds({ ...query, includeAllForms: true, maxCandidates: 1 }, registry)).toEqual([middle.id]);
    expect(recommendedIds({ ...query, board: blockedMiddle }, registry)).toEqual([left.id]);
  });

  it("reflects QB observation and returns the mirrored physical setup for the mirrored key", () => {
    const reflected: BundleOf<"cycle2-duplicate"> = {
      ...duplicateBundle([qbEntry]),
      route: { classKey: "OTTZ", sourceDirection: "horizontal-runtime-mirror" },
    };
    const candidates = querySetups(cycle2Query("T", "ZTLIS"), [reflected]);

    expect(candidates.map(({ setup }) => setup.id)).toEqual([`${middle.id}--mirror`]);
    expect(candidates[0].qbSaveTargets).toEqual(["L"]);
    expect(recommendedIds(cycle2Query("T", "ZTJIS"), [reflected])).toEqual([]);
  });

  it("ranks the higher documented solve rate first and then applies maxCandidates", () => {
    const query = cycle2Query("T", "STJIL");
    const registry = [duplicateBundle([middleEntry, leftEntry], documentedMetrics)];
    const ranked = querySetups(query, registry);

    expect(ranked.map(({ setup: { id, solveRate } }) => [id, solveRate])).toEqual([
      [left.id, 98], [middle.id, 80],
    ]);
    expect(ranked[0].reasons).toContain("Documented T-save rate: 83.1%.");
    expect(querySetups({ ...query, maxCandidates: 1 }, registry)).toEqual(ranked.slice(0, 1));
  });
});

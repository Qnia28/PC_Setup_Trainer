import { describe, expect, it } from "vitest";
import rawPolicy from "../../../setups/QB/cycle-2-advanced-qb-policy.json";
import rawSetups from "../../../setups/QB/cycle-2-advanced-qb-setups.json";
import { createBoard } from "../../../src/engine/board";
import { PIECES, type Piece } from "../../../src/engine/types";
import { canonicalSourceSetupId } from "../../../src/setups/core/setupIdentity";
import {
  cycle2AdvancedQbClass,
  cycle2AdvancedQbConditionLabel,
  cycle2AdvancedQbSaveTargets,
  type Cycle2AdvancedQbPolicy,
} from "../../../src/setups/cycle2AdvancedQb";
import { cycle2AdvancedQbRegistryEntry } from "../../../src/setups/cycle2AdvancedQbCatalog";
import { convertCycle2Qb } from "../../../src/setups/policy/convert/cycle2Qb";
import { evaluateCondition } from "../../../src/setups/policy/evaluateCondition";
import type { SelectionEntry } from "../../../src/setups/policy/selectionIr";
import { querySetups } from "../../../src/setups/query";
import { findBuildPlan } from "../../../src/setups/reachability";
import { adaptRegistry } from "../../../src/setups/recommend/registryAdapter";
import type { SetupVariant } from "../../../src/setups/schema";
import { queueViewFor } from "../../../src/setups/view/queueView";

const policy = rawPolicy as unknown as Cycle2AdvancedQbPolicy;
const setups = rawSetups as unknown as SetupVariant[];

function combinations<T>(values: readonly T[], count: number, start = 0, prefix: T[] = []): T[][] {
  if (prefix.length === count) return [prefix];
  const result: T[][] = [];
  for (let index = start; index <= values.length - (count - prefix.length); index += 1) {
    result.push(...combinations(values, count, index + 1, [...prefix, values[index]]));
  }
  return result;
}

function permutations<T>(values: readonly T[]): T[][] {
  if (values.length <= 1) return [[...values]];
  return values.flatMap((value, index) =>
    permutations([...values.slice(0, index), ...values.slice(index + 1)]).map((tail) => [value, ...tail]));
}

const qbBundle = { ...cycle2AdvancedQbRegistryEntry, includeRuntimeDisabled: true };
const [draftEnabledQb] = adaptRegistry([qbBundle]);

function prepareQb(build: string, prefix: string) {
  const [hold, active, ...next] = [...build, ...prefix] as Piece[];
  const query = { cycle: 2 as const, board: createBoard(), hold, active, next, holdAvailable: true };
  return draftEnabledQb.prepare({ query, view: queueViewFor(query)! }, undefined)?.[0];
}

function matchingAlternatives(entry: SelectionEntry, prefix: string) {
  return entry.alternatives.filter(({ when }) =>
    evaluateCondition(when, { "following-bag": [...prefix] as Piece[] }) === "matched");
}

describe("2회차 고급 QB 추천 정책", () => {
  it("승격된 284개 geometry와 policy entry를 일대일로 연결한다", () => {
    expect(setups).toHaveLength(284);
    expect(policy.entries).toHaveLength(284);
    expect(new Set(setups.map(({ id }) => id))).toEqual(new Set(policy.entries.map(({ setupId }) => setupId)));
    expect(setups.every(({ reviewStatus }) => reviewStatus === "reviewed")).toBe(true);
    expect(policy.reviewStatus).toBe("reviewed");
    expect(policy.qbSemantics?.oqbExcluded).toBe(true);
    expect(setups.every(({ displayName, formLabel }) => !/[가-힣]/u.test(`${displayName} ${formLabel ?? ""}`))).toBe(true);
    expect(policy.entries.every(({ conditionLabel, runtimeCondition }) =>
      !/[가-힣]/u.test(`${conditionLabel} ${runtimeCondition.guidance ?? ""} ${runtimeCondition.includeNextBagPatterns.join(" ")}`))).toBe(true);
  });

  it("284개 QB의 최종 세이브 미노를 정규화하고 3P 구축 잔여 미노와 구분한다", () => {
    for (const entry of policy.entries) {
      expect(entry.saveTargets.length, entry.setupId).toBeGreaterThan(0);
      expect(entry.saveTargets, entry.setupId).toEqual([...new Set(entry.saveTargets)].sort());
      expect(entry.saveTargets.every((piece) => PIECES.includes(piece))).toBe(true);
      expect(entry.saveTargetMode).toBe(entry.saveTargets.length === 1 ? "fixed" : "solution-dependent");
      expect(entry.runtimeCondition.includeNextBagPatterns.length).toBeGreaterThan(0);
    }

    const byId = new Map(policy.entries.map((entry) => [entry.setupId, entry]));
    // OIS 3P consumes O/I/S from OISZ, so its build leftover is Z; the
    // documented final QB goal is nevertheless T-save.
    expect(byId.get("cycle2-advanced-even-qb-oisz-005-f000")?.saveTargets).toEqual(["T"]);
    // This source caption omits a target; the two linked solution pages save L or O.
    expect(byId.get("cycle2-advanced-odd-qb-oilzoijs-007-f000")?.saveTargets).toEqual(["L", "O"]);
    expect(cycle2AdvancedQbSaveTargets({ saveTargets: ["L", "O", "S"] }, false)).toEqual(["L", "O", "S"]);
    expect(cycle2AdvancedQbSaveTargets({ saveTargets: ["L", "O", "S"] }, true)).toEqual(["J", "O", "Z"]);
  });

  it("21개 source class와 14개 class mirror로 35개 네 미노 pool을 모두 유일하게 분류한다", () => {
    const classes = combinations(PIECES, 4).map((pool) => cycle2AdvancedQbClass(policy, pool));
    expect(classes).toHaveLength(35);
    expect(classes.every((value) => value !== null)).toBe(true);
    expect(new Set(classes.map((value) => value?.actualPool))).toHaveLength(35);
    expect(new Set(classes.map((value) => value?.sourcePool))).toHaveLength(21);
  });

  it("집합·순서·고정 prefix·대안 표기를 구분한다", () => {
    const cases: [string[], string, number | boolean, [Piece, Piece]?][] = [
      [["OJ"], "TJO", 30],
      [["OLJ"], "JOL", 10],
      [["OLJ"], "JOT", false],
      [["I,L"], "TIL", 20],
      [["I,L"], "TLI", false],
      [["I>L"], "TIL", 20],
      [["[LJ]!T"], "JLT", 0],
      [["[LJ]!T"], "TLJ", false],
      [["L[JZ]!"], "LZJ", 0],
      [["=SIZ"], "SIZ", 0],
      [["=SIZ"], "SZI", false],
      [["IL", "IJ"], "TIJ", true],
      [["LS", "JS"], "TJS", true],
      [["[LJ]!S", "[JS]!L"], "JLS", true],
      [["OLJ 1"], "OLJ", true, ["L", "J"]],
      [["OLJ 1"], "OJL", false, ["L", "J"]],
    ];
    for (const [includeNextBagPatterns, prefix, expected, nextBagOrderBefore] of cases) {
      const [entry] = convertCycle2Qb({
        ...qbBundle,
        policy: { ...policy, entries: [{
          ...policy.entries[0],
          runtimeCondition: { includeNextBagPatterns, nextBagOrderBefore },
        }] },
      }).entries;
      const matches = matchingAlternatives(entry, prefix);
      const message = `${includeNextBagPatterns.join("/")} / ${prefix}`;
      if (typeof expected === "number") {
        expect(Math.min(...matches.map(({ rank }) => rank as number)), message).toBe(expected);
      } else {
        expect(matches.length > 0, message).toBe(expected);
      }
    }
  });

  it("자연어에서 추출한 QB 조건을 셋업명과 분리한다", () => {
    const byId = new Map(policy.entries.map((entry) => [entry.setupId, entry]));
    const ois = byId.get("cycle2-advanced-even-qb-oisz-005-f000")!;
    const oiz = byId.get("cycle2-advanced-even-qb-oisz-007-f000")!;
    expect(ois.runtimeCondition.includeNextBagPatterns).toEqual(["[LJ]!X"]);
    expect(oiz.runtimeCondition.includeNextBagPatterns).toEqual(["[LJ]!X"]);
    expect(ois.runtimeCondition?.buildOrderBefore).toEqual(["S", "Z"]);
    expect(oiz.runtimeCondition?.buildOrderBefore).toEqual(["Z", "S"]);

    const sourceDirection = prepareQb("OISZ", "LJT")!.matches!.map(({ entry }) => entry.id);
    expect(sourceDirection).toContain(ois.id);
    expect(sourceDirection).not.toContain(oiz.id);

    const mirrorDirection = prepareQb("OIZS", "LJT")!.matches!.map(({ entry }) => entry.id);
    expect(mirrorDirection).toContain(oiz.id);
    expect(mirrorDirection).not.toContain(ois.id);
  });

  it("다중 캡션·순서 예외를 축약하지 않는다", () => {
    const ir = convertCycle2Qb(qbBundle);
    const cases = [
      ["cycle2-advanced-odd-qb-oilsoijz-009-f000", ["TIL", "TLJ", "TLZ", "LJZ"], []],
      ["cycle2-advanced-odd-qb-tlsztjsz-013-f000", ["ISZ", "IZS", "SIZ", "ZIS"], ["SZI", "ZSI"]],
      ["cycle2-advanced-odd-qb-olszojsz-009-f000", ["JLS"], ["JSL"]],
      ["cycle2-advanced-odd-qb-olszojsz-010-f000", ["JSL"], ["JLS"]],
      ["cycle2-advanced-odd-qb-oilzoijs-006-f000", ["OLI", "JIL"], []],
    ] as const;
    for (const [setupId, matching, rejected] of cases) {
      const source = policy.entries.find((entry) => entry.setupId === setupId)!;
      const entry = ir.entries.find(({ id }) => id === source.id)!;
      for (const prefix of matching) {
        expect(matchingAlternatives(entry, prefix).length, `${setupId} / ${prefix}`).toBeGreaterThan(0);
      }
      for (const prefix of rejected) {
        expect(matchingAlternatives(entry, prefix), `${setupId} / ${prefix}`).toEqual([]);
      }
    }
  });

  it("정확 조건을 일반 조건보다 우선하고, 특정 조건이 없을 때만 fallback을 쓴다", () => {
    const patternsById = new Map(policy.entries.map(({ setupId, runtimeCondition }) =>
      [setupId, runtimeCondition.includeNextBagPatterns.join("/")]));
    for (const [prefix, expected] of [["TOI", "TOI"], ["ILT", "[IL]!X"], ["TIS", "All Other Cases"]]) {
      const candidates = querySetups({
        cycle: 2, board: createBoard(), hold: "T", active: "O",
        next: ["I", "S", ...[...prefix] as Piece[]], holdAvailable: true,
      }, [qbBundle]).filter(({ qbCondition }) => qbCondition !== undefined);
      expect(candidates.length, prefix).toBeGreaterThan(0);
      const bestRank = candidates[0].score[1];
      const rankedPatterns = candidates.map(({ setup }) => patternsById.get(canonicalSourceSetupId(setup)));
      expect(new Set(rankedPatterns.filter((_pattern, index) => candidates[index].score[1] === bestRank)), prefix)
        .toEqual(new Set([expected]));
      if (expected === "All Other Cases") {
        expect(new Set(rankedPatterns), prefix).toEqual(new Set([expected]));
      } else {
        expect(rankedPatterns, prefix).not.toContain("All Other Cases");
      }
    }
  });

  it("class mirror는 geometry와 관측 prefix를 함께 반전한다", () => {
    const source = prepareQb("TOIS", "OJT")!;
    const mirrored = prepareQb("TOIZ", "OLT")!;
    const forOj = ({ entry }: NonNullable<typeof source.matches>[number]) =>
      entry.dictionary?.includeNextBagPatterns?.includes("OJ");
    expect(source.matches!.filter(forOj).some(({ setupId }) => !setupId.includes("--mirror"))).toBe(true);
    expect(mirrored.matches!.filter(forOj).some(({ setupId }) => setupId.includes("--mirror"))).toBe(true);
    expect(mirrored.search.catalog.every(({ id }) => id.includes("--mirror"))).toBe(true);
    expect(cycle2AdvancedQbConditionLabel({ conditionLabel: "Z" }, true)).toBe("S");
  });

  it("선택된 baseline은 다음 가방 3미노를 놓지 않고 실제 BFS로 구축 가능하다", () => {
    const prefix = [..."OJT"] as Piece[];
    const { search, matches } = prepareQb("TOIS", "OJT")!;
    const bestRank = Math.min(...matches!.filter(({ fallback }) => !fallback).map(({ rank }) => rank));
    const selected = new Set(matches!.filter(({ rank }) => rank === bestRank).map(({ setupId }) => setupId));
    expect(search.placeableNextCount).toBe(2);
    const buildable = permutations([..."TOIS"] as Piece[]).some(([hold, active, first, second]) =>
      search.catalog.some((setup) => selected.has(setup.id) && findBuildPlan(
        setup,
        createBoard(),
        active,
        hold,
        [first, second, ...prefix],
        true,
        search.placeableNextCount,
      ) !== null));
    expect(buildable).toBe(true);
  });

  it("manifest로 활성화된 승격본을 실제 querySetups의 QB 후보로 연결한다", () => {
    expect(cycle2AdvancedQbRegistryEntry.active).toBe(true);
    const candidates = querySetups({
      cycle: 2,
      board: createBoard(),
      hold: "T",
      active: "O",
      next: ["I", "S", "O", "J", "T"],
      holdAvailable: true,
    }).filter(({ qbCondition }) => qbCondition !== undefined);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.some(({ qbCondition }) => qbCondition?.startsWith("OJ"))).toBe(true);
    expect(candidates.every(({ qbSaveTargets }) => (qbSaveTargets?.length ?? 0) > 0)).toBe(true);
    expect(candidates.every(({ setup }) => setup.placements.length === 3 || setup.placements.length === 4)).toBe(true);
    expect(candidates.every(({ plan }) => plan.steps
      .filter(({ action }) => action === "place")
      .every(({ piece }) => ([..."TOIS"] as Piece[]).includes(piece)))).toBe(true);
  });

  it("ILJZ + SJL에서 미러 S QB와 LJ QB를 모두 추천한다", () => {
    const candidates = querySetups({
      cycle: 2,
      board: createBoard(),
      hold: "L",
      active: "I",
      next: ["Z", "J", "S", "J", "L"],
      holdAvailable: true,
    }).filter(({ qbCondition }) => qbCondition !== undefined);

    expect(candidates).toHaveLength(2);
    expect(new Set(candidates.map(({ qbCondition }) => qbCondition))).toEqual(new Set(["S", "LJ"]));
    expect(new Set(candidates.map(({ setup }) => setup.displayName)))
      .toEqual(new Set(["ILJZ S QB", "ILJZ LJ QB"]));
    expect(candidates.every(({ setup }) => setup.id.endsWith("--mirror"))).toBe(true);
  });
});

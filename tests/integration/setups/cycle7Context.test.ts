import { describe, expect, it } from "vitest";
import { createBoard } from "../../../src/engine/board";
import type { Piece } from "../../../src/engine/types";
import { setupCatalog, setupPolicyForCycle, sourceSetupCatalog } from "../../../src/setups/catalog";
import { cycle7QueueContext, fitsCycle7BuildPool } from "../../../src/setups/cycle7Context";
import { cycle7Advanced4pRegistryEntry, cycle7Advanced4pRuntimeReady } from "../../../src/setups/cycle7Advanced4pCatalog";
import { cycle7QbRegistryEntry, cycle7QbRuntimeReady } from "../../../src/setups/cycle7QbCatalog";
import { mirrorPiece } from "../../../src/setups/mirror";
import { convertCycle7Qb } from "../../../src/setups/policy/convert/cycle7Qb";
import { compareScores, querySetups, type SetupQuery } from "../../../src/setups/query";
import { findBuildPlan } from "../../../src/setups/reachability";
import { adaptRegistry } from "../../../src/setups/recommend/registryAdapter";
import { validateSetup } from "../../../src/setups/schema";
import { queueViewFor } from "../../../src/setups/view/queueView";

const [qb, advanced4p] = adaptRegistry([cycle7QbRegistryEntry, cycle7Advanced4pRegistryEntry]);

function cycle7Query(build: string, prefix: string): SetupQuery {
  const [hold, active, ...next] = [...build, ...prefix] as Piece[];
  return { cycle: 7, board: createBoard(), hold, active, next, holdAvailable: true };
}

function rankedQbMatches(build: string, prefix: string) {
  const query = cycle7Query(build, prefix);
  const matches = qb.prepare({ query, view: queueViewFor(query)! }, undefined)?.[0]?.matches ?? [];
  return matches.filter(({ setupId }) => !setupId.includes("--box-"))
    .sort((a, b) => a.rank - b.rank || a.entry.sourceOrder - b.entry.sourceOrder);
}

function* fourPiecePrefixes(prefix = "", remaining = "IJLOSTZ"): Generator<string> {
  if (prefix.length === 4) yield prefix;
  else for (const piece of remaining) yield* fourPiecePrefixes(prefix + piece, remaining.replace(piece, ""));
}

describe("7회차 3+7 큐 경계", () => {
  it("고급 4P runtime은 manifest 활성화, 실행 가능한 셋업, 활성 4P 정책을 요구한다", () => {
    const gate = { runtimeEnabled: true };
    const setups = [{ runtimeEligible: true }];
    const policy = {
      runtimePolicy: { catalogKind: "advanced-4p", integrationState: "active" },
    };
    expect(cycle7Advanced4pRuntimeReady(gate, setups, policy)).toBe(true);
    expect(cycle7Advanced4pRuntimeReady({ runtimeEnabled: false }, setups, policy)).toBe(false);
    expect(cycle7Advanced4pRuntimeReady(gate, [], policy)).toBe(false);
    expect(cycle7Advanced4pRuntimeReady(gate, [{ runtimeEligible: false }], policy)).toBe(false);
    expect(cycle7Advanced4pRuntimeReady(gate, setups, {
      runtimePolicy: { ...policy.runtimePolicy, integrationState: "inactive" },
    })).toBe(false);
    expect(cycle7Advanced4pRegistryEntry.active).toBe(true);
  });

  it("일반 고급 4P는 이전 가방 3개와 다음 가방 첫 미노를 정확히 바인딩한다", () => {
    const candidates = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "T",
      active: "O",
      next: ["L", "S", "I", "J", "Z"],
      holdAvailable: true,
    });
    const advanced = candidates.filter(({ setup, qbCondition }) =>
      qbCondition === undefined && setup.placements.length === 4);
    expect(advanced[0]?.setup.id).toBe("cycle7-4p-002-f000");
    const advanced006 = advanced.find(({ setup }) => setup.id === "cycle7-4p-006-f000");
    expect(advanced006?.goodCycle8EntryRate).toBe(63.77);
    expect(advanced006?.setup.solveRate).toBe(100);
    expect(advanced.some(({ setup }) => setup.id === "cycle7-4p-007-f000")).toBe(false);
    const normalIndex = candidates.findIndex(({ setup, qbCondition }) =>
      qbCondition === undefined && setup.placements.length <= 3);
    const advanced4pIndex = candidates.findIndex(({ setup, qbCondition }) =>
      qbCondition === undefined && setup.placements.length === 4);
    expect(normalIndex).toBeGreaterThanOrEqual(0);
    expect(advanced4pIndex).toBeGreaterThan(normalIndex);

    const wrongFourth = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "T",
      active: "O",
      next: ["L", "I", "J", "S", "Z"],
      holdAvailable: true,
    });
    expect(wrongFourth.some(({ setup }) => setup.id === "cycle7-4p-006-f000")).toBe(false);

    const emptyHold = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: null,
      active: "T",
      next: ["O", "L", "S", "I", "J"],
      holdAvailable: true,
    });
    expect(emptyHold.some(({ setup }) => setup.id === "cycle7-4p-006-f000")).toBe(true);
  });

  it("TLS-LJ에서는 첫 L을 직접 쓰는 TLS-L과 L을 HOLD하는 TLS-J를 모두 추천한다", () => {
    const candidates = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "T",
      active: "L",
      next: ["S", "L", "J", "O", "I"],
      holdAvailable: true,
    });
    const tlsL = candidates.find(({ setup }) => setup.id === "cycle7-4p-026-f000");
    const tlsJ = candidates.find(({ setup }) => setup.id === "cycle7-4p-027-f000");
    expect(tlsL).toBeDefined();
    expect(tlsJ).toBeDefined();
    expect(tlsJ?.plan.steps).toContainEqual(expect.objectContaining({ action: "hold", piece: "L" }));
    expect(tlsJ?.reasons).toContain("HOLD the first L from the next bag and place NEXT[1].");
  });

  it("OIL-TJ는 T를 먼저 HOLD하고 J를 네 번째로 놓을 수 있을 때만 추천한다", () => {
    const queryOil = (prefix: Piece[]) => querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "O",
      active: "I",
      next: ["L", ...prefix, "S", "Z"],
      holdAvailable: true,
    });
    const valid = queryOil(["T", "J"]);
    const oilTj = valid.find(({ setup }) => setup.id === "cycle7-4p-092-f000");
    expect(oilTj).toBeDefined();
    expect(oilTj?.plan.steps).toContainEqual(expect.objectContaining({ action: "hold", piece: "T" }));
    expect(oilTj?.goodCycle8EntryRate).toBe(24.64);
    expect(queryOil(["J", "T"]).some(({ setup }) => setup.id === "cycle7-4p-092-f000")).toBe(false);
  });

  it("OIS-I의 OQB 선행·T/Z 관찰 분기를 초기 4P 하나로 평탄화하지 않는다", () => {
    expect(cycle7Advanced4pRegistryEntry.active).toBe(true);
    const query = cycle7Query("OIS", "ITZL");
    const searches = advanced4p.prepare({ query, view: queueViewFor(query)! }, undefined) ?? [];
    expect(searches.flatMap(({ search }) => search.catalog).some(({ family }) => family === "cycle7-4p-ois-i"))
      .toBe(false);
    const candidates = querySetups(query);
    expect(candidates.some(({ setup }) => setup.family === "cycle7-4p-ois-i")).toBe(false);
  });

  it("QB runtime은 manifest 활성화를 요구한다", () => {
    expect(cycle7QbRuntimeReady({ runtimeEnabled: true })).toBe(true);
    expect(cycle7QbRuntimeReady({ runtimeEnabled: false })).toBe(false);
    expect(cycle7QbRegistryEntry.active).toBe(true);
  });

  it("일반 QB의 LSZ/JSZ·ISZ·OSZ만 분류하고 13개 원본 geometry를 검증한다", () => {
    expect(rankedQbMatches("LSZ", "OJTI")[0]?.setupId).toBe("cycle7-qb-lsz-oj-early");
    expect(rankedQbMatches("JZS", "OLTI")[0]?.setupId).toBe("cycle7-qb-lsz-oj-early--mirror");
    expect(rankedQbMatches("OSZ", "TOIJ")[0]?.setupId).toBe("cycle7-qb-osz-i-early");
    expect(rankedQbMatches("OOI", "TOIJ")).toEqual([]);
    const sourceForms = cycle7QbRegistryEntry.catalog.filter(({ derivedVariant }) => derivedVariant === undefined);
    expect(sourceForms).toHaveLength(13);
    expect(sourceForms.every(({ placements }) => placements.length === 3)).toBe(true);
    expect(sourceForms.every((setup) => validateSetup(setup).length === 0)).toBe(true);
    expect(sourceForms.every(({ displayName, formLabel }) => !/[가-힣]/.test(`${displayName}${formLabel ?? ""}`))).toBe(true);
  });

  it("LSZ + TOIJ 조건에서는 OJ보다 먼저 완성되는 TI를 선택한다", () => {
    expect(rankedQbMatches("LSZ", "TOIJ")[0]?.setupId).toContain("lsz-ti-early");
  });

  it("XSZ QB 정책은 모든 7P4 순열에서 적어도 한 조건을 선택한다", () => {
    const prefixes = [...fourPiecePrefixes()];
    expect(prefixes).toHaveLength(840);
    for (const classId of ["LSZ", "JSZ", "ISZ", "OSZ"] as const) {
      for (const prefix of prefixes) {
        expect(rankedQbMatches(classId, prefix)[0]?.rank ?? Infinity, `${classId} / ${prefix}`)
          .toBeLessThan(Infinity);
      }
    }
  });

  it("LSZ TS Early는 L과 Z가 모두 S보다 앞선 정확히 8개 prefix에서만 Form B를 top-1으로 선택한다", () => {
    const formBPrefixes = [...fourPiecePrefixes()].filter((prefix) =>
      rankedQbMatches("LSZ", prefix)[0]?.setupId === "cycle7-qb-lsz-ts-early-b");
    expect(formBPrefixes.sort()).toEqual([
      "LTZS", "LZST", "LZTS", "TLZS", "TZLS", "ZLST", "ZLTS", "ZTLS",
    ]);
  });

  it("승격된 LSZ TS Form B 분기는 대표 초기 순서에서 3P만 추천하고 해법 미디어를 노출하지 않는다", () => {
    for (const [order, prefix] of [["LSZ", "LTZS"], ["ZSL", "ZTLS"]]) {
      const candidates = querySetups({
        cycle: 7,
        board: createBoard(),
        hold: order[0] as Piece,
        active: order[1] as Piece,
        next: [order[2], ...prefix] as Piece[],
        holdAvailable: true,
      });
      const formB = candidates.find(({ setup }) => setup.id === "cycle7-qb-lsz-ts-early-b");
      expect(formB, `${order}/${prefix}`).toBeDefined();
      expect(formB?.setup.placements, `${order}/${prefix}`).toHaveLength(3);
      expect((formB as typeof formB & { solutionMedia?: unknown })?.solutionMedia, `${order}/${prefix}`).toBeUndefined();
    }
    const formA = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "L",
      active: "S",
      next: ["Z", "S", "T", "L", "O"],
      holdAvailable: true,
    }).find(({ setup }) => setup.id === "cycle7-qb-lsz-ts-early-a");
    expect(formA?.setup.id).toBe("cycle7-qb-lsz-ts-early-a");
    expect(formA?.setup.placements).toHaveLength(3);
  });

  it("JSZ는 LSZ의 source prefix와 form 규칙을 정확히 좌우대칭해 평가한다", () => {
    const sourcePrefixes = ["LTZS", "LZST", "LZTS", "TLZS", "TZLS", "ZLST", "ZLTS", "ZTLS"];
    for (const sourcePrefix of sourcePrefixes) {
      const runtimePrefix = [...sourcePrefix].map((piece) => mirrorPiece(piece as Piece)).join("");
      expect(rankedQbMatches("JSZ", runtimePrefix)[0]?.setupId, `${sourcePrefix}/${runtimePrefix}`)
        .toBe("cycle7-qb-lsz-ts-early-b--mirror");
    }
  });

  it("ISZ QB 이름은 조건 문장 대신 실제 원본·미러 방향을 반영한 짧은 이름을 사용한다", () => {
    const queryIsz = (prefix: string) => querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "I",
      active: "S",
      next: ["Z", ...prefix] as Piece[],
      holdAvailable: true,
    }).find(({ qbCondition }) => qbCondition !== undefined)?.setup.displayName;
    expect(queryIsz("LIOT")).toBe("ISZ L QB");
    expect(queryIsz("JIOT")).toBe("ISZ J QB");
    expect(queryIsz("OIJL")).toBe("ISZ O QB");
    expect(queryIsz("TSZL")).toBe("ISZ TSZ QB");
  });

  it("QB policy의 프런트 노출 문구는 영어다", () => {
    expect(cycle7QbRegistryEntry.policy.entries.every(({ conditionLabel, runtimeDescription }) =>
      !/[가-힣]/u.test(`${conditionLabel} ${runtimeDescription ?? ""}`))).toBe(true);
  });

  it("모든 XSZ QB에 클래스와 실제 방향을 반영한 통일 이름을 적용한다", () => {
    const expected = new Map<string, string>([
      ["LSZ/cycle7-qb-lsz-oz-or-iz-early", "LSZ Z QB"],
      ["LSZ/cycle7-qb-lsz-oj-early", "LSZ OJ QB"],
      ["LSZ/cycle7-qb-lsz-ti-early", "LSZ TI QB"],
      ["LSZ/cycle7-qb-lsz-ts-early-a", "LSZ TS QB (Form A)"],
      ["LSZ/cycle7-qb-lsz-ts-early-b", "LSZ TS QB (Form B)"],
      ["LSZ/cycle7-qb-lsz-l-early-o-visible", "LSZ L QB"],
      ["LSZ/cycle7-qb-lsz-l-early-o-not-visible", "LSZ L QB"],
      ["JSZ/cycle7-qb-lsz-oz-or-iz-early--mirror", "JSZ S QB"],
      ["JSZ/cycle7-qb-lsz-oj-early--mirror", "JSZ OL QB"],
      ["JSZ/cycle7-qb-lsz-ti-early--mirror", "JSZ TI QB"],
      ["JSZ/cycle7-qb-lsz-ts-early-a--mirror", "JSZ TZ QB (Form A)"],
      ["JSZ/cycle7-qb-lsz-ts-early-b--mirror", "JSZ TZ QB (Form B)"],
      ["JSZ/cycle7-qb-lsz-l-early-o-visible--mirror", "JSZ J QB"],
      ["JSZ/cycle7-qb-lsz-l-early-o-not-visible--mirror", "JSZ J QB"],
      ["ISZ/cycle7-qb-isz-l-before-j", "ISZ L QB"],
      ["ISZ/cycle7-qb-isz-l-before-j--mirror", "ISZ J QB"],
      ["ISZ/cycle7-qb-isz-o-before-sz", "ISZ O QB"],
      ["ISZ/cycle7-qb-isz-tsz-early", "ISZ TSZ QB"],
      ["OSZ/cycle7-qb-osz-i-early", "OSZ I QB"],
      ["OSZ/cycle7-qb-osz-jls-or-jlz-early", "OSZ JLS/JLZ QB"],
      ["OSZ/cycle7-qb-osz-all-other", "OSZ Other QB"],
      ["OSZ/cycle7-qb-osz-all-other--mirror", "OSZ Other QB"],
    ]);
    const observed = new Map<string, string>();
    for (const { alternatives } of convertCycle7Qb(cycle7QbRegistryEntry).entries) {
      for (const { targets: [target] } of alternatives) {
        if (target.geometryId !== undefined && target.geometryId !== target.setupId) continue;
        const suffix = target.direction === "mirror" ? "--mirror" : "";
        const key = `${target.applicability!.classKeys![0]}/${target.setupId}${suffix}`;
        const name = target.annotate?.displayName;
        expect(name, key).toBe(expected.get(key));
        observed.set(key, name!);
      }
    }
    expect(observed).toEqual(expected);
  });

  it("ISZ의 O-fourth 예외 18개는 sfinder 검증된 O QB fallback으로 선택한다", () => {
    const exceptions = [
      "ISTO", "ISZO", "ITSO", "ITZO", "IZSO", "IZTO",
      "SITO", "SIZO", "STIO", "SZIO",
      "TISO", "TIZO", "TSIO", "TZIO",
      "ZISO", "ZITO", "ZSIO", "ZTIO",
    ] as const;
    for (const rawPrefix of exceptions) {
      const selected = rankedQbMatches("ISZ", rawPrefix)[0];
      expect(selected?.setupId, rawPrefix).toBe("cycle7-qb-isz-o-before-sz");
      expect(selected?.rank, rawPrefix).toBe(3);
      expect(selected?.entry.annotate?.conditionLabel)
        .toBe("O Visible (4th Included)");
    }
  });

  it("OSZ는 See I 다음에 T 유무와 관계없이 See JLS/JLZ를 우선한다", () => {
    const affectedPrefixes = ["JLST", "JSLT", "LJZT", "LZJT", "SJLT", "ZLJT"] as const;
    for (const rawPrefix of affectedPrefixes) {
      expect(rankedQbMatches("OSZ", rawPrefix).map(({ setupId }) => setupId), rawPrefix)
        .toEqual(["cycle7-qb-osz-jls-or-jlz-early"]);
    }
  });

  it("3P top-1 solve 100% 전수검증을 통과한 7회차 QB와 일반 셋업을 함께 노출한다", () => {
    const candidates = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "S",
      active: "L",
      next: ["Z", "T", "O", "I", "J"],
      holdAvailable: true,
    });
    const qbIndex = candidates.findIndex(({ qbCondition }) => qbCondition !== undefined);
    const normalIndex = candidates.findIndex(({ qbCondition }) => qbCondition === undefined);
    expect(qbIndex).toBeGreaterThanOrEqual(0);
    expect(normalIndex).toBeGreaterThanOrEqual(0);
    expect(candidates.every((candidate, index) => index === 0 ||
      compareScores(candidates[index - 1]!, candidate) <= 0)).toBe(true);
  });

  it("가장 빠른 QB가 BFS에 실패하면 두 번째로 빠른 조건의 QB로 fallback한다", () => {
    const query = {
      cycle: 7 as const,
      hold: "L" as const,
      active: "S" as const,
      next: ["Z", "I", "J", "L", "O"] as Piece[],
      holdAvailable: true,
    };
    const clear = querySetups({ ...query, board: createBoard() })
      .filter(({ qbCondition }) => qbCondition !== undefined);
    expect(clear[0]?.setup.id).toBe("cycle7-qb-lsz-l-early-o-visible");
    expect(clear[0]?.score[1]).toBe(2);

    const blocked = createBoard();
    blocked[0][9] = "I";
    const fallback = querySetups({ ...query, board: blocked })
      .filter(({ qbCondition }) => qbCondition !== undefined);
    expect(fallback[0]?.setup.id).toBe("cycle7-qb-lsz-oj-early");
    expect(fallback[0]?.score[1]).toBe(3);
  });

  it("7회차 QB 조건을 평가할 수 없으면 일반 후보로 fallback한다", () => {
    const candidates = querySetups({
      cycle: 7,
      board: createBoard(),
      hold: "I",
      active: "O",
      next: ["S", "Z"],
      holdAvailable: true,
    });
    expect(candidates.some(({ qbCondition }) => qbCondition !== undefined)).toBe(false);
    expect(candidates.some(({ qbCondition }) => qbCondition === undefined)).toBe(true);
  });
  it("HOLD + ACTIVE + NEXT 1을 구축 풀로 분리한다", () => {
    const context = cycle7QueueContext({
      cycle: 7,
      board: createBoard(),
      hold: "I",
      active: "O",
      next: ["S", "Z", "L", "T", "J"],
    });
    expect(context).toEqual({
      buildPieces: ["I", "O", "S"],
      searchNext: ["S", "Z", "L", "T", "J"],
      placeableNextCount: 1,
    });
  });

  it("HOLD가 비면 ACTIVE + NEXT 2를 구축 풀로 사용한다", () => {
    const context = cycle7QueueContext({
      cycle: 7,
      board: createBoard(),
      hold: null,
      active: "I",
      next: ["O", "S", "Z", "L"],
    });
    expect(context).toEqual({
      buildPieces: ["I", "O", "S"],
      searchNext: ["O", "S", "Z", "L"],
      placeableNextCount: 2,
    });
  });

  it("3P는 정확한 세 미노, OIS/OIZ 2P는 I 세이브 풀에서만 통과한다", () => {
    const threePiece = sourceSetupCatalog.find(({ id }) => id === "pcinfokorea-c7-002-iot")!;
    const ois = sourceSetupCatalog.find(({ id }) => id === "pcinfokorea-c7-024-os")!;
    const oiz = sourceSetupCatalog.find(({ id }) => id === "pcinfokorea-c7-024-oz")!;
    const policy = setupPolicyForCycle(7);
    const pool = (pieces: string) => [...pieces] as Piece[];

    expect(fitsCycle7BuildPool(threePiece, pool("IOT"), policy)).toBe(true);
    expect(fitsCycle7BuildPool(threePiece, pool("JOT"), policy)).toBe(false);
    expect(fitsCycle7BuildPool(ois, pool("IOS"), policy)).toBe(true);
    expect(fitsCycle7BuildPool(ois, pool("LOS"), policy)).toBe(false);
    expect(fitsCycle7BuildPool(oiz, pool("IOZ"), policy)).toBe(true);
    expect(fitsCycle7BuildPool(oiz, pool("JOZ"), policy)).toBe(false);
  });

  it("미러 확장 후에도 2P 세이브 제약을 유지한다", () => {
    const mirrored = setupCatalog.find(({ mirrorOf }) => mirrorOf === "pcinfokorea-c7-024-os");
    if (!mirrored) return;
    expect(fitsCycle7BuildPool(mirrored, ["I", "O", "Z"], setupPolicyForCycle(7))).toBe(true);
    expect(fitsCycle7BuildPool(mirrored, ["J", "O", "Z"], setupPolicyForCycle(7))).toBe(false);
  });

  it("다음 가방 버퍼 미노는 setup geometry에 놓을 수 없다", () => {
    const setup = sourceSetupCatalog.find(({ id }) => id === "pcinfokorea-c7-004-ost")!;
    const plan = findBuildPlan(
      setup,
      createBoard(),
      "O",
      "S",
      ["I", "T"],
      true,
      1,
    );
    expect(plan).toBeNull();
  });

});

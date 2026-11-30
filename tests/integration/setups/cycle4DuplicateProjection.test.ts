import { describe, expect, it } from "vitest";
import {
  convertCycle4Duplicate, cycle4DuplicateOqbPolicy, cycle4DuplicateTargetId, projectCycle4DuplicateCatalog,
} from "../../../src/setups/policy/convert/cycle4Duplicate";
import {
  CYCLE4_DUPLICATE_PAGES, type Cycle4DuplicateEntry, type Cycle4DuplicatePage, type Cycle4DuplicatePolicy,
} from "../../../src/setups/policy/schema/cycle4Duplicate";
import {
  promotedCycle4DuplicateEntries, type Cycle4DuplicateClassIndex, type Cycle4DuplicateManifest,
} from "../../../src/setups/registry/cycle4Duplicate";
import type { BundleOf } from "../../../src/setups/registry/types";
import type { SetupVariant } from "../../../src/setups/schema";

type Bundle = BundleOf<"cycle4-duplicate">;

function setup(id: string, count = 4, shadow = false): SetupVariant {
  return {
    id, family: id, displayName: id, cycle: 4, difficulty: 1, reviewStatus: "reviewed",
    runtimeEligible: !shadow, ...(shadow && { geometryKind: "solution-shadow" as const }),
    pieceSignature: Array.from({ length: count }, () => "I"),
    placements: Array.from({ length: count }, (_, y) => ({
      id: `${id}-${y}`, piece: "I", cells: Array.from({ length: 4 }, (_, x) => ({ x, y })),
    })),
  };
}

function bundle(
  classId: string, classKey: string,
  entries: readonly Cycle4DuplicateEntry[], catalog: readonly SetupVariant[],
  metrics: Cycle4DuplicatePolicy["metrics"] = [], sourceFileClass: Cycle4DuplicatePage = "t",
): Bundle {
  return {
    kind: "cycle4-duplicate", cycle: 4, bundleId: `fixture:${sourceFileClass}`, active: true,
    sourcePath: `cycle-4-duplicate-${sourceFileClass}-setups.json`, catalog,
    route: { classId, classKey, sourceFileClass, sourceDirection: classId === classKey ? "source-basis" : "horizontal-runtime-mirror" },
    policy: { id: `duplicate-${sourceFileClass}`, cycle: 4, schemaVersion: 3, classId: sourceFileClass, reviewStatus: "reviewed", entries, metrics },
  };
}

const prefix = <N extends 1 | 2 | 3>(length: N, ...values: string[]) =>
  ({ op: "prefix-in", window: { base: "following-bag", length }, values } as const);

describe("Cycle 4 duplicate registry and policy projection", () => {
  it("keeps physical reflection separate from authored queue orientation and keeps both guard forms", () => {
    const when = prefix(2, "OZ", "ZO");
    const source = bundle("ISTTZ", "ISTTZ", [
      { id: "primary", classKey: "ISTTZ", sourceOrder: 1, kind: "direct", setupId: "primary", transform: "identity" },
      { id: "primary-other-wall", classKey: "ISTTZ", sourceOrder: 1, kind: "direct", setupId: "primary", transform: "mirror-x" },
      { id: "left", classKey: "ISTTZ", sourceOrder: 2, kind: "qb", setupId: "side", transform: "mirror-x",
        when, requiresUnbuildableSetupIds: ["primary"] },
    ], [setup("primary"), setup("side")], [
      { setupId: "side", direction: "mirror-class-isttz", entryIds: ["left"], values: { solveRate: 99.92 } },
    ]);
    const policy = convertCycle4Duplicate(source);
    const left = policy.entries[2];
    const [alternative] = left.alternatives;
    const [target] = alternative.targets;
    expect(cycle4DuplicateTargetId(target)).toBe("side--mirror");
    expect(alternative.when).toBe(when);
    expect(target.queueBasis.direction).toBe("observed");
    expect(target.annotate.conditionLabel).toBe("Following bag: OZ / ZO");
    expect(left.initialEligibility?.requiresUnbuildableSetupIds).toEqual(["primary", "primary--mirror"]);
    expect(projectCycle4DuplicateCatalog(source, policy).find(({ id }) => id === "side--mirror")?.solveRate).toBe(99.92);
  });

  it("routes computed forms only to the tested key, reflecting the unused piece by explicit transform", () => {
    const drawn = "IOSTT", actual = "IOTTZ";
    const entries = [
      { id: "authored", classKey: drawn, sourceOrder: 1, kind: "direct", setupId: "authored", transform: "identity",
        when: prefix(1, "S") },
      { id: "exact", classKey: actual, sourceOrder: 2, kind: "direct", setupId: "computed", transform: "mirror-x",
        routeScope: "exact", requiredSavedPiece: "S" },
    ] as const;
    const catalog = [setup("authored"), setup("computed")];
    const metrics = [{ setupId: "computed", direction: "mirror-class-iottz", entryIds: ["exact"], values: { solveRate: 87.1 } }];
    expect(convertCycle4Duplicate(bundle(drawn, drawn, entries, catalog, metrics)).entries.map(({ id }) => id)).toEqual(["authored"]);
    const reflected = bundle(drawn, actual, entries, catalog, metrics);
    const policy = convertCycle4Duplicate(reflected);
    const targets = policy.entries.map(({ alternatives }) => alternatives[0].targets[0]);
    expect(targets.map(({ queueBasis }) => queueBasis.direction)).toEqual(["reflected", "observed"]);
    expect(targets[0].annotate.conditionLabel).toBe("Following bag: Z");
    expect(targets[1]).toMatchObject({ transform: "mirror-x", solveRate: 87.1, annotate: { computedSolveRate: true } });
    expect(policy.structured?.buildConstraints).toEqual([{
      id: "exact", candidateSetupIds: ["computed--mirror"], exactPoolSignature: actual, requiredSavedPiece: "Z",
    }]);
  });

  it("keeps a direct card's rate off QBs sharing its physical form, in either orientation and source order", () => {
    const drawn = "IOSTT", reflected = "IOTTZ", setupId = "shared-pco";
    const metrics = ["source-basis-iostt", "mirror-class-iottz"].map((direction) => ({
      setupId, direction, entryIds: ["t-003"], values: { solveRate: 99.7 },
    }));
    const common = { classKey: drawn, setupId, transform: "identity" } as const;
    for (const classKey of [drawn, reflected]) {
      for (const directFirst of [false, true]) {
        const source = bundle(drawn, classKey, [
          { ...common, kind: "qb", id: "t-006", sourceOrder: 2, when: prefix(2, "IS", "SI") },
          { ...common, kind: "qb", id: "t-008", sourceOrder: 3, when: prefix(1, "J") },
          { ...common, kind: "direct", id: "t-003", sourceOrder: directFirst ? 1 : 4 },
        ], [setup(setupId)], metrics);
        const policy = convertCycle4Duplicate(source);
        expect(policy.entries[0].id).toBe(directFirst ? "t-003" : "t-006");
        expect(Object.fromEntries(policy.entries.map(({ id, alternatives }) => [id, alternatives[0].targets[0].solveRate]))).toStrictEqual({
          "t-003": 99.7, "t-006": undefined, "t-008": undefined,
        });
        expect(projectCycle4DuplicateCatalog(source, policy)).toMatchObject([
          { id: classKey === drawn ? setupId : `${setupId}--mirror`, solveRate: 99.7 },
        ]);
      }
    }
  });

  it("compiles a one-lock staged plan with route identity but never projects its shadows into initial geometry", () => {
    const opener: Cycle4DuplicateEntry = {
      kind: "oqb", id: "open", sourceOrder: 1, classKey: "IOOST", setupId: "opener", transform: "identity",
      checkpoint: {
        special: { id: "special", when: prefix(3, "TIO"), setupIds: ["first"] },
        other: { id: "other", setupIds: ["second"] },
      },
    };
    const catalog = [setup("opener", 1), setup("first", 4, true), setup("second", 4, true)];
    const source = bundle("IOOST", "IOOTZ", [opener], catalog, [], "o");
    const selection = convertCycle4Duplicate(source);
    expect(selection.entries[0].alternatives[0].when).toEqual({ op: "always" });
    expect(projectCycle4DuplicateCatalog(source, selection).map(({ id }) => id)).toEqual(["opener--mirror"]);
    const oqb = cycle4DuplicateOqbPolicy(source, selection);
    expect(oqb.catalog).toBe(catalog);
    expect(oqb.plans[0]).toMatchObject({
      id: "IOOTZ:open", policyKind: "cycle4-duplicate-oqb",
      initial: [{ setupId: "opener", transform: "mirror-x" }], orientation: { kind: "selected-ref" },
      checkpoint: {
        placedCount: 1, observe: { kind: "cycle4-duplicate-following-three" },
        branches: [{ id: "special", when: { kind: "sequence-condition", condition: { operator: "prefixIn", values: ["TIO"] } },
          outcome: { kind: "setups", refs: [{ setupId: "first" }] } }],
        fallback: { id: "other", outcome: { kind: "setups", refs: [{ setupId: "second" }] } },
      },
    });
    expect(selection.structured?.continuationOnlySetupIds).toEqual(["first", "second"]);
  });

  it("reflects a 2L destination, extends only replacement supply, and never projects a 2L rate into solveRate", () => {
    const replacement = bundle("IILOT", "IIJOT", [{
      kind: "two-line-pc", id: "replace", sourceOrder: 1, classKey: "IILOT", setupId: "two", transform: "identity",
      when: prefix(1, "L"), twoLinePc: { lineCount: 2, next: { cycle: 8, extraPiece: "T", replacedPiece: "L" } },
    }], [setup("two", 5)], [], "i");
    const reset = bundle("IJLOO", "IJLOO", [{
      kind: "two-line-pc", id: "reset", sourceOrder: 1, classKey: "IJLOO", setupId: "two", transform: "identity",
      twoLinePc: { lineCount: 2, next: { cycle: 1 }, probabilityPercent: 100 },
    }], [setup("two", 5)], [], "o");
    const target = (source: Bundle) => convertCycle4Duplicate(source).entries[0].alternatives[0].targets[0];
    expect(target(replacement)).toMatchObject({
      family: "two-line-pc", expectedPlacementCount: 5, search: { kind: "extend-placeable-next", additional: 1 },
      annotate: { conditionLabel: "Following bag: J", cycle4TwoLinePc: { lineCount: 2, next: { cycle: 8, extraPiece: "T", replacedPiece: "J" } } },
    });
    expect(target(reset).annotate.cycle4TwoLinePc).toEqual({ lineCount: 2, next: { cycle: 1 }, probabilityPercent: 100 });
    expect(target(reset).search).toBeUndefined();
    expect(projectCycle4DuplicateCatalog(reset, convertCycle4Duplicate(reset))[0].solveRate).toBeUndefined();
  });

  it("binds static files to the exact manifest paths and honors every activation gate", () => {
    const index: Cycle4DuplicateClassIndex = {
      schemaVersion: 3, cycle: 4, selector: { kind: "duplicate-five-piece-multiset" },
      classes: {
        IOSTT: { classId: "IOSTT", sourceFileClass: "t", sourceDirection: "source-basis" },
        IOTTZ: { classId: "IOSTT", sourceFileClass: "t", sourceDirection: "horizontal-runtime-mirror" },
      },
    };
    const classIndex = "cycle-4-duplicate-class-index.json";
    const files: Record<string, unknown> = { [classIndex]: index };
    const classFiles = Object.fromEntries(CYCLE4_DUPLICATE_PAGES.map((page) => {
      const source = bundle("IOSTT", "IOSTT", [], [setup(page)], [], page);
      const leaf = {
        setups: source.sourcePath, policy: `cycle-4-duplicate-${page}-policy.json`,
        runtimeEnabled: true, setupsSha256: "", policySha256: "", setupCount: 1, logicalSetupCount: 1,
      };
      files[leaf.setups] = source.catalog;
      files[leaf.policy] = source.policy;
      return [page, leaf];
    })) as NonNullable<Cycle4DuplicateManifest["duplicate"]>["classFiles"];
    const duplicate = { classIndex, classIndexSha256: "", runtimeEnabled: true, setupCount: 5, logicalSetupCount: 5, classFiles };
    const getRoutes = (root = true, section = duplicate) => promotedCycle4DuplicateEntries({ runtimeEnabled: root, duplicate: section }, files);
    const routes = getRoutes();
    expect(routes.map(({ route }) => route.classKey)).toEqual(["IOSTT", "IOTTZ"]);
    expect(routes[0].catalog).toBe(routes[1].catalog);
    expect(routes[1].active).toBe(true);
    expect(getRoutes(false)[1].active).toBe(false);
    expect(getRoutes(true, { ...duplicate, runtimeEnabled: false })[1].active).toBe(false);
    classFiles.t.runtimeEnabled = false;
    expect(getRoutes()[1].active).toBe(false);
    classFiles.t.runtimeEnabled = true;
    files[classFiles.t.policy] = { ...routes[1].policy, reviewStatus: "draft" };
    expect(getRoutes()[1].active).toBe(false);
    expect(promotedCycle4DuplicateEntries({ runtimeEnabled: true }, {})).toEqual([]);
    delete files[classFiles.t.policy];
    expect(() => getRoutes()).toThrow("Missing manifest-bound Cycle 4 duplicate artifact");
  });
});

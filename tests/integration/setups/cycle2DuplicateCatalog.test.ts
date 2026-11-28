import { describe, expect, it } from "vitest";
import { dictionarySources, projectCycle2DuplicateDictionarySource } from "../../../src/dictionary/data";
import { localCells } from "../../../src/engine/pieces";
import type { Piece } from "../../../src/engine/types";
import { sortedSignature } from "../../../src/setups/core/pieces";
import {
  convertCycle2Duplicate, cycle2DuplicateTargetId, projectCycle2DuplicateCatalog,
} from "../../../src/setups/policy/convert/cycle2Duplicate";
import { CYCLE2_DUPLICATE_FOLLOWING_THREE as window, type Cycle2DuplicatePolicy } from "../../../src/setups/policy/cycle2Duplicate";
import { evaluateCondition } from "../../../src/setups/policy/evaluateCondition";
import { cycle2DuplicateRegistryEntries, type Cycle2DuplicateClassIndex, type Cycle2DuplicateManifest } from "../../../src/setups/registry/cycle2Duplicate";
import type { BundleOf } from "../../../src/setups/registry/types";
import type { SetupVariant } from "../../../src/setups/schema";

function geometry(id: string, pieces: Piece[]): SetupVariant {
  return {
    id, cycle: 2, family: id, displayName: id, pieceSignature: pieces, reviewStatus: "reviewed",
    runtimeEligible: true, difficulty: 1,
    placements: pieces.map((piece, index) => ({
      id: `${id}-${index}`, piece,
      cells: localCells(piece, "N").map(({ x, y }) => ({ x: x + 2 + (index % 2) * 5, y: y + 2 * Math.floor(index / 2) })),
    })),
  };
}

const tPolicy: Cycle2DuplicatePolicy = {
  id: "duplicate-t", cycle: 2, schemaVersion: 3, classId: "t", reviewStatus: "reviewed",
  entries: [
    { id: "ostt", classKey: "OSTT", sourceOrder: 2, kind: "direct", setupId: "ts", transform: "identity", requiredSavedPiece: "T" },
    { id: "ottz-retile", classKey: "OTTZ", sourceOrder: 2, kind: "direct", setupId: "tz", transform: "identity", requiredSavedPiece: "T" },
  ],
  metrics: [
    { setupId: "ts", direction: "source-basis-ostt", values: { solveRate: 100, saves: 83.1, saveMetricKind: "authored-t-percentage" } },
    { setupId: "ts", direction: "mirror-class-ottz", values: { solveRate: 99 } },
  ],
};

function bundle(classKey: string, catalog: SetupVariant[], policy: Cycle2DuplicatePolicy,
  sourceDirection: BundleOf<"cycle2-duplicate">["route"]["sourceDirection"] = "source-basis"): BundleOf<"cycle2-duplicate"> {
  return {
    bundleId: `promoted:duplicate-${policy.classId}`, sourcePath: `duplicate-${policy.classId}-setups.json`,
    cycle: 2, kind: "cycle2-duplicate", active: true, route: { classKey, sourceDirection }, catalog, policy,
  };
}

describe("Cycle 2 duplicate catalog", () => {
  it("projects shared stored rows by exact class and orientation, and keeps a same-side identity distinct", () => {
    const catalog = [geometry("ts", ["O", "S", "T"]), geometry("tz", ["O", "T", "Z"])];
    const drawn = bundle("OSTT", catalog, tPolicy);
    const reflected = bundle("OTTZ", catalog, tPolicy, "horizontal-runtime-mirror");
    const drawnPolicy = convertCycle2Duplicate(drawn);
    const reflectedPolicy = convertCycle2Duplicate(reflected);

    expect(projectCycle2DuplicateCatalog(drawn, drawnPolicy)).toMatchObject([
      { id: "ts", solveRate: 100, saves: 83.1, saveMetricKind: "authored-t-percentage" },
    ]);
    const forms = projectCycle2DuplicateCatalog(reflected, reflectedPolicy);
    expect(forms).toMatchObject([
      { id: "ts--mirror", solveRate: 99, saves: undefined },
      { id: "tz", solveRate: undefined, saves: undefined },
    ]);
    expect(forms.map(({ pieceSignature }) => sortedSignature(pieceSignature))).toEqual(["OTZ", "OTZ"]);
    expect(reflectedPolicy.entries.map(({ alternatives: [{ targets: [target] }] }) => target.queueBasis.direction))
      .toEqual(["reflected", "observed"]);
    expect(reflectedPolicy.structured?.buildConstraints).toMatchObject([
      { candidateSetupIds: ["ts--mirror"], exactPoolSignature: "OTTZ", requiredSavedPiece: "T" },
      { candidateSetupIds: ["tz"], exactPoolSignature: "OTTZ", requiredSavedPiece: "T" },
    ]);
    const sharedPolicy: Cycle2DuplicatePolicy = {
      ...tPolicy,
      entries: [
        { id: "s", classKey: "OSTT", sourceOrder: 3, kind: "direct", setupId: "tt", transform: "identity", requiredSavedPiece: "S" },
        { id: "i", classKey: "IOTT", sourceOrder: 4, kind: "direct", setupId: "tt", transform: "identity", requiredSavedPiece: "I" },
      ],
      metrics: [{ setupId: "tt", direction: "source-basis-ostt", values: { solveRate: 98 } }],
    };
    const shared = [geometry("tt", ["O", "T", "T"])];
    const known = bundle("OSTT", shared, sharedPolicy);
    const other = bundle("IOTT", shared, sharedPolicy);
    expect(projectCycle2DuplicateCatalog(known, convertCycle2Duplicate(known))).toMatchObject([{ id: "tt", solveRate: 98 }]);
    expect(projectCycle2DuplicateCatalog(other, convertCycle2Duplicate(other))).toMatchObject([{ id: "tt", solveRate: undefined }]);
  });

  it("preserves separate QB conditions with a complete observation and only reflects the target's queue basis", () => {
    const direct = { op: "contains", window, pieces: ["S"] } as const;
    const pattern = { op: "pattern", window, parts: [{ kind: "permutation", symbols: ["I", "L", "X"] }] } as const;
    const mirrorRule = { kind: "qb", setupId: "jtt", classKey: "JLTT", requiredSavedPiece: "L" } as const;
    const source = bundle("JLTT", [geometry("jtt", ["J", "T", "T"])], {
      ...tPolicy, metrics: [],
      entries: [
        { ...mirrorRule, id: "pattern", sourceOrder: 5, when: pattern, transform: "mirror-x" },
        { ...mirrorRule, id: "direct", sourceOrder: 4, when: direct, transform: "identity" },
        { ...mirrorRule, id: "toi", sourceOrder: 7, when: { op: "multiset", window, pieces: ["T", "O", "I"] }, transform: "identity" },
      ],
    });
    const compiled = convertCycle2Duplicate(source);
    expect(compiled.entries.map(entry => entry.id)).toEqual(["direct", "pattern", "toi"]);
    expect(compiled.entries.every(entry => entry.applicability?.requiredWindows?.[0].distinct === true)).toBe(true);
    const [{ when, targets: [target], fallback }] = compiled.entries[1].alternatives;
    expect(target.annotate?.conditionLabel).toBe("Following bag (3): [IJX]!");
    expect(target.queueBasis.direction).toBe("reflected");
    expect(fallback).toBeUndefined();
    expect(evaluateCondition(when, { "following-bag": ["I", "J", "O"] }, { reflect: true })).toBe("matched");
    expect(evaluateCondition(when, { "following-bag": ["I", "J"] }, { reflect: true })).toBe("unobservable");
    expect(projectCycle2DuplicateCatalog(source, compiled).map(setup => setup.id)).toEqual(["jtt", "jtt--mirror"]);
    const constraints = new Map(compiled.structured?.buildConstraints?.map(({ candidateSetupIds, requiredSavedPiece }) =>
      [candidateSetupIds[0], requiredSavedPiece]));
    expect(constraints).toEqual(new Map([["jtt", "L"], ["jtt--mirror", "J"]]));
  });

  it("keeps fallback as an observable-independent alternative and uses canonical reachability guard IDs", () => {
    const sz = bundle("STZZ", [geometry("ssz", ["S", "S", "Z"]), geometry("sstz", ["S", "S", "T", "Z"])], {
      ...tPolicy, classId: "sz", metrics: [],
      entries: [
        { id: "branch", classKey: "SSTZ", sourceOrder: 9, kind: "qb", setupId: "sstz", transform: "identity",
          when: { op: "before", window, a: "O", b: "L" }, saveTargets: ["T"], saveTargetMode: "fixed" },
        { id: "fallback", classKey: "SSTZ", sourceOrder: 16, kind: "direct", setupId: "ssz", transform: "identity",
          requiredSavedPiece: "T", fallback: true },
      ],
    }, "horizontal-runtime-mirror");
    const [qb, fallback] = convertCycle2Duplicate(sz).entries;
    expect(qb.alternatives[0].targets[0].annotate).toMatchObject({ conditionLabel: "Following bag (3): Order: O → J", saveTargets: ["T"] });
    expect(fallback.applicability?.requiredWindows).toBeUndefined();
    expect(fallback.alternatives[0]).toMatchObject({ fallback: true, when: { op: "always" } });

    const i = bundle("IIJO", [geometry("first", ["I", "L", "O"]), geometry("second", ["I", "I", "O"])], {
      ...tPolicy, classId: "i", metrics: [],
      entries: [
        { id: "first", classKey: "IILO", sourceOrder: 7, kind: "direct", setupId: "first", transform: "identity", requiredSavedPiece: "I" },
        { id: "second", classKey: "IILO", sourceOrder: 8, kind: "direct", setupId: "second", transform: "identity", requiredSavedPiece: "L",
          requiresUnbuildableSetupIds: ["first"] },
      ],
    }, "horizontal-runtime-mirror");
    const compiled = convertCycle2Duplicate(i);
    expect(cycle2DuplicateTargetId(compiled.entries[1].alternatives[0].targets[0])).toBe("second--mirror");
    expect(compiled.structured?.initialEligibility).toEqual([
      { setupIds: ["second"], when: { op: "always" }, requiresUnbuildableSetupIds: ["first"] },
    ]);
  });

  it("registers indexed routes with shared page data and omits inactive leaves from dictionary projection", () => {
    const sets = ["t", "o", "i", "lj", "sz"] as const;
    const catalog = [geometry("ts", ["O", "S", "T"]), geometry("tz", ["O", "T", "Z"])];
    const index: Cycle2DuplicateClassIndex = {
      schemaVersion: 3, cycle: 2, selector: { kind: "duplicate-four-piece-multiset" },
      classes: {
        OSTT: { classId: "OSTT", sourceFileClass: "t", sourceDirection: "source-basis" },
        OTTZ: { classId: "OSTT", sourceFileClass: "t", sourceDirection: "horizontal-runtime-mirror" },
        IOOT: { classId: "IOOT", sourceFileClass: "o", sourceDirection: "source-basis" },
      },
    };
    const duplicate: NonNullable<Cycle2DuplicateManifest["duplicate"]> = {
      classIndex: "index.json", classIndexSha256: "fixture", runtimeEnabled: true, setupCount: 2, logicalSetupCount: 2,
      classFiles: Object.fromEntries(sets.map((page) => [page, {
        setups: `duplicate-${page}-setups.json`, policy: `duplicate-${page}-policy.json`,
        setupsSha256: "fixture", policySha256: "fixture", setupCount: 2, logicalSetupCount: 2, runtimeEnabled: page === "t",
      }])) as NonNullable<Cycle2DuplicateManifest["duplicate"]>["classFiles"],
    };
    const cycle = { runtimeEnabled: true, duplicate };
    const load = (file: string) => file === "index.json" ? index : file.endsWith("-setups.json") ? catalog : tPolicy;
    const entries = cycle2DuplicateRegistryEntries(cycle, load);
    expect(entries.map(({ route, active }) => [route.classKey, active])).toEqual([["OSTT", true], ["OTTZ", true], ["IOOT", false]]);
    expect(entries[0].catalog).toBe(entries[1].catalog);
    expect(entries[0].policy).toBe(entries[1].policy);
    const sources = dictionarySources({ cycles: { 2: cycle } });
    expect(sources.map(({ setups }) => setups)).toEqual(["duplicate-t-setups.json"]);
    const forms = projectCycle2DuplicateDictionarySource(sources[0], entries);
    expect(forms[0].title).toBe("TTOS");
    expect(forms[0].conditions).toEqual(["TTOS", "TTOZ"]);
    expect(forms[0].forms.map(({ solveRate }) => solveRate)).toEqual([100, 99]);
    expect(dictionarySources({ cycles: { 2: { ...cycle, duplicate: { ...duplicate, runtimeEnabled: false } } } })).toEqual([]);
    expect(dictionarySources({ cycles: { 2: { ...cycle, runtimeEnabled: false } } })).toEqual([]);
    const draft = cycle2DuplicateRegistryEntries(cycle, file => file.endsWith("-policy.json") ? { ...tPolicy, reviewStatus: "draft" } : load(file));
    expect(projectCycle2DuplicateDictionarySource(sources[0], draft)).toEqual([]);
  });
});

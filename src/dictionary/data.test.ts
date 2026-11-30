import { describe, expect, it } from "vitest";
import { dictionarySources, projectDictionarySource } from "./data";
import type { StructuredSetupPolicy } from "../setups/policy";
import type { SetupVariant } from "../setups/schema";
import * as sourcePolicy from "./sourcePolicy";

const shape = (id: string): SetupVariant => ({ id, cycle: 3, family: "test", displayName: id, pieceSignature: ["O"],
  placements: [{ id: "o", piece: "O", cells: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }] }],
  difficulty: 1, reviewStatus: "reviewed" });
describe("read-only dictionary data", () => {
  it("respects inherited runtime/condition-compiler gates", () => {
    const sources = dictionarySources({ cycles: { 1: { runtimeEnabled: true, setups: "one.json", qb: { runtimeEnabled: false, setups: "hidden.json" } },
      5: { runtimeEnabled: true, classFiles: { a: { setups: "a.json" }, b: { conditionCompilerReady: false, setups: "b.json" } } },
      6: { runtimeEnabled: false, classFiles: { a: { runtimeEnabled: true, setups: "six.json" } } } } });
    expect(sources.map(source => source.setups)).toEqual(["one.json", "a.json"]);
  });
  it("loads Cycle 4 duplicate pages only through enabled root, duplicate, and page gates", () => {
    const page = { runtimeEnabled: true, setups: "t-setups.json", policy: "t-policy.json" };
    const duplicate = { runtimeEnabled: true, classFiles: { t: page, o: { ...page, setups: "o-setups.json", runtimeEnabled: false } } };
    expect(dictionarySources({ cycles: { 4: { runtimeEnabled: true, duplicate } } })).toEqual([
      { setups: page.setups, policy: page.policy, cycle: 4, qb: false, duplicate: "cycle4-duplicate" },
    ]);
    expect(dictionarySources({ cycles: { 4: { runtimeEnabled: false, duplicate } } })).toEqual([]);
    expect(dictionarySources({ cycles: { 4: { runtimeEnabled: true, duplicate: { ...duplicate, runtimeEnabled: false } } } })).toEqual([]);
  });
  it("projects explicit staged outcomes including terminal/default without dumping policy", () => {
    const policy = { schemaVersion: 2, cycle: 3,
      metrics: [], selectionRules: [{ id: "plan", candidateSetupIds: ["pre"], preconditionSetupIds: ["pre"],
        observation: { kind: "next-bag-prefix", length: 2, runtimeSource: "visible-next-tail-after-precondition" },
        branches: [{ id: "yes", when: { operator: "prefixIn", values: ["IO"] }, preferSetupIds: ["next"],
          stagedAction: "extend-setup", continuationSetupIds: ["next"], instruction: "privateDebug" }],
        default: { preferSetupIds: ["pre"], stagedAction: "solve-from-precondition" },
      }] } satisfies StructuredSetupPolicy;
    const entries = projectDictionarySource({ setups: "synthetic.json", cycle: 3, qb: false },
      [shape("pre"), { ...shape("next"), geometryKind: "solution-shadow" }], policy, sourcePolicy);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "OQB", planId: "plan" });
    expect(entries[0]?.branches.map(branch => [branch.condition, branch.forms.map(form => form.id), branch.note]))
      .toEqual([["Prefix: IO", ["next"], undefined], ["Otherwise", [], "Solve PC from this field"]]);
    expect(JSON.stringify(entries)).not.toContain("privateDebug");
  });
  it("does not manufacture continuation links from similar geometry", () => {
    const entries = projectDictionarySource({ setups: "test.json", cycle: 3, qb: false }, [shape("a"), shape("b")], {}, sourcePolicy);
    expect(entries).toHaveLength(2); expect(entries.every(entry => entry.branches.length === 0)).toBe(true);
  });
  it("excludes drafts from the dictionary", () => {
    const entries = projectDictionarySource({ setups: "test.json", cycle: 3, qb: false },
      [shape("a"), { ...shape("b"), reviewStatus: "draft" }], {}, sourcePolicy);
    expect(entries.flatMap(entry => entry.forms.map(form => form.id))).toEqual(["a"]);
  });
  it("uses the source-direction metric and accepts non-structured ranking metadata", () => {
    const entries = projectDictionarySource({ setups: "test.json", cycle: 8, qb: false }, [shape("a")], {
      rankingHints: { note: "not a structured policy array" }, selectionRules: [],
      metrics: [{ setupId: "a", direction: "T>L", values: { solveRate: 80 } }, { setupId: "a", direction: "T>J", values: { solveRate: 90 } }],
      runtimePolicy: { entries: [{ setupId: "a", sourceClass: "T>L" }] },
    }, sourcePolicy);
    expect(entries[0]?.forms[0]?.solveRate).toBe(80);
  });
  it("projects PC# 3 Good and T rates from the promoted policy", () => {
    const entries = projectDictionarySource({ setups: "test.json", cycle: 3, qb: false }, [shape("a")], {
      metrics: [{ setupId: "a", values: { solveRate: 100, nextPcGPercent: 96.25, nextPcTPercent: 91.5 } }],
      selectionRules: [],
    }, sourcePolicy);
    expect(entries[0]?.forms[0]).toMatchObject({ solveRate: 100, nextPcGPercent: 96.25, nextPcTPercent: 91.5 });
  });
});

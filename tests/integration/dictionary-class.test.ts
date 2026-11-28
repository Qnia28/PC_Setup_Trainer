import { describe, expect, it } from "vitest";
import { loadDictionary } from "../../src/dictionary/data";
import { parseDictionarySearch } from "../../src/dictionary/searchInput";
import { searchDictionaryClass } from "../../src/dictionary/classSearch";
import { canonicalId, groupDictionaryEntries, type DictionaryPc } from "../../src/dictionary/model";
import { setupsForCycle4Class, setupsForCycle6Class } from "../../src/setups/catalog";
import { mirrorSetup } from "../../src/setups/mirror";

async function search(pc: DictionaryPc, value: string) {
  const input = parseDictionarySearch(pc, value);
  if (input.kind !== "class") throw new Error("Expected class input");
  return searchDictionaryClass(await loadDictionary(pc), input);
}
const formIds = (entries: Awaited<ReturnType<typeof search>>) => entries.flatMap(entry => entry.forms.map(form => form.id)).sort();

describe("dictionary class filtering", () => {
  it.each([[2, "TIOS"], [5, "TO"], [6, "TOILSZ"], [4, "NO IJ"], [6, "-I"]] as const)("finds PC# %i / %s without inventing queue order", async (pc, value) => {
    const entries = await search(pc, value);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every(entry => entry.dataCycle === pc)).toBe(true);
    expect(groupDictionaryEntries(entries).length).toBeGreaterThan(0);
  });
  it("treats class permutations equally and retains QB conditions", async () => {
    const entries = await search(2, "TIOS");
    expect(formIds(await search(2, "SOIT"))).toEqual(formIds(entries));
    expect(entries.some(entry => entry.kind === "QB" && entry.conditions.length > 0)).toBe(true);
    expect(entries.flatMap(entry => entry.forms).every(form => form.pieceSignature.every(piece => "TIOS".includes(piece)))).toBe(true);
  });
  it("uses the Cycle 2 QB direction without requiring a following bag", async () => {
    const sourceId = "cycle2-advanced-even-qb-toistoiz-001-f000";
    const source = (await search(2, "TOIS")).find(entry => entry.kind === "QB"
      && entry.forms.some(form => canonicalId(form) === sourceId))!;
    const mirrored = (await search(2, "TOIZ")).find(entry => entry.key === source.key)!;
    expect(mirrored.forms).toEqual(source.forms.map(mirrorSetup));
    expect(mirrored.conditions).toEqual(source.conditions);
  });
  it("finds a PC# 2 duplicate class by its own route and names it after the class", async () => {
    const entries = await search(2, "jltt");
    expect(formIds(await search(2, "TTLJ"))).toEqual(formIds(entries));
    expect(entries.every(entry => entry.title === "TTLJ"
      && entry.forms.every(form => form.displayName === "TTLJ")
      && entry.conditions.every(condition => condition.startsWith("TTLJ")))).toBe(true);
    expect(formIds(entries)).toEqual(expect.arrayContaining(["cycle2-duplicate-t-005-f000", "cycle2-duplicate-t-005-f000--mirror"]));
    expect(await search(2, "TTTS").catch(() => "rejected")).toBe("rejected");
  });
  it("selects the exact mirrored No IJ class, not every shape lacking I/J", async () => {
    const entries = await search(4, "NO IJ");
    expect(formIds(await search(4, "-JI"))).toEqual(formIds(entries));
    expect(formIds(await search(4, "TOLSZ"))).toEqual(formIds(entries));
    const allowed = new Set(setupsForCycle4Class(["I", "J"]).map(form => form.id));
    expect(entries.flatMap(entry => entry.forms).every(form => allowed.has(form.id))).toBe(true);
    expect(formIds(await search(4, "NO IL"))).not.toEqual(formIds(entries));
  });
  it("matches No I to its six-piece pool and excludes inactive QB", async () => {
    const entries = await search(6, "NO I");
    expect(formIds(await search(6, "-I"))).toEqual(formIds(entries));
    expect(formIds(await search(6, "TOLJSZ"))).toEqual(formIds(entries));
    const allowed = new Set(setupsForCycle6Class("I").map(form => form.id));
    expect(entries.flatMap(entry => entry.forms).every(form => allowed.has(form.id))).toBe(true);
    expect(entries.every(entry => entry.kind === "General")).toBe(true);
  });
  it("uses PC# 5 class metadata and preserves unresolved QB conditions", async () => {
    const entries = await search(5, "TO");
    expect(formIds(await search(5, "OT"))).toEqual(formIds(entries));
    expect(entries.every(entry => entry.source === "cycle-5-to" || entry.source === "cycle-5-advanced-to")).toBe(true);
    expect(entries.some(entry => entry.kind === "QB" && entry.conditions.length > 0)).toBe(true);
  });
  it("retains Cycle 5 catalog forms without an initial recommendation target", async () => {
    const entries = await search(5, "OI");
    expect(entries.some(entry => entry.kind === "QB" && !entry.planId
      && entry.forms.some(form => form.id === "cycle5-advanced-oi-009-f000"))).toBe(true);
  });
  it("mirrors PC# 5 class forms without changing stored continuations", async () => {
    const left = await search(5, "IL"), right = await search(5, "IJ");
    const oqb = left.find(entry => entry.kind === "OQB");
    expect(oqb).toBeDefined();
    const mirrored = right.find(entry => entry.key === oqb!.key)!;
    expect(mirrored.forms.map(form => form.id)).toEqual(oqb!.forms.map(form => mirrorSetup(form).id));
    expect(mirrored.branches).toEqual(oqb!.branches);
    expect(canonicalId(mirrored.referenceForm!)).toBe(canonicalId(oqb!.referenceForm!));
  });
});

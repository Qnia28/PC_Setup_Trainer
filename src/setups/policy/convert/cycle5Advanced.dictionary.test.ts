import { expect, it } from "vitest";
import type { Cycle5AdvancedDirectRule } from "../../cycle5AdvancedPolicy";
import { convertCycle5Advanced } from "./cycle5Advanced";

it("keeps the authored dictionary position without changing Cycle 5 recommendation order", () => {
  const source = [30, 10, 10].map<Cycle5AdvancedDirectRule>((sourceOrder, index) => ({
    id: `rule-${index}`, kind: "direct", sourceOrder,
    alternatives: [{
      pattern: { scope: "next-bag-five", parts: [{ kind: "ordered", symbols: ["T"] }] },
      setupRefs: [{ setupId: `setup-${index}` }],
    }],
  }));
  const { entries } = convertCycle5Advanced({
    bundleId: "test", active: true, kind: "cycle5-advanced", cycle: 5, catalog: [],
    policy: { schemaVersion: 3, cycle: 5, classId: "oi", entries: source },
  });

  expect(entries.map(({ id, sourceOrder, dictionaryOrder }) => [id, sourceOrder, dictionaryOrder])).toEqual([
    ["rule-1", 10, 1], ["rule-2", 10, 2], ["rule-0", 30, 0],
  ]);
});

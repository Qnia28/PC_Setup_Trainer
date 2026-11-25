import { expect, it } from "vitest";
import { promotedRegistry } from "../../registry/promoted";
import { compileCycle4NoSzOqb } from "../cycle4NoSzOqb";
import { evaluateCondition } from "../evaluateCondition";
import { convertCycle4NoSzOqb } from "./cycle4NoSzOqb";

it("gates only the No SZ precondition and links the existing checkpoint plan", () => {
  const bundle = promotedRegistry().find((entry) => entry.kind === "cycle4-no-sz-oqb")!;
  const { boxFamily, id, precondition } = bundle.policy;
  const { entries } = convertCycle4NoSzOqb(bundle);
  expect(entries).toHaveLength(1);
  const [entry] = entries;
  expect(entry).toMatchObject({
    id,
    applicability: { classKeys: ["SZ"] },
    gate: { kind: "box-family-unbuildable", family: boxFamily },
    annotate: { conditionLabel: "No SZ OQB" },
  });
  const { plans } = compileCycle4NoSzOqb(bundle);
  expect([entry.then]).toEqual(plans);
  expect(entry.alternatives).toHaveLength(1);
  const [{ when, targets }] = entry.alternatives;
  expect(evaluateCondition(when, {})).toBe("matched");
  expect(targets).toEqual([{
    setupId: precondition.id, binding: "exact", queueBasis: { direction: "observed" }, direction: "source",
  }]);
});

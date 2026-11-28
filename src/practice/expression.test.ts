import { describe, expect, it } from "vitest";
import {
  parsePracticeExpression,
  practiceBasicFromExpression,
  realizePracticeQueue,
  summarizePracticeExpression,
  validatePracticeBasic,
} from "./expression";

describe("practice expression parser", () => {
  it.each([
    ["I", 3],
    ["TS", 5],
    ["ISZ", 7],
    ["ILOT", 2],
    ["[TOLJZ]!", 4],
    ["IJLOST", 6],
    ["*p7", 1],
    ["*p5", 4],
    ["T,[OLJZ]!", 4],
    ["T[OLJZ]!", 4],
    ["[TOLJ]p2", 5],
  ] as const)("derives the cycle of %s from its starting count", (input, cycle) => {
    expect(parsePracticeExpression(input).countCycle).toBe(cycle);
  });

  it("treats [ILLJS]! and L,[ILJS]! as the same start", () => {
    const shorthand = parsePracticeExpression("[ILLJS]!");
    const explicit = parsePracticeExpression("L,[ILJS]!");
    expect(shorthand.duplicateHold).toBe("L");
    expect(shorthand.start).toEqual(explicit.start);
    for (const seed of ["a", "b", "c", "d"]) {
      expect(realizePracticeQueue(shorthand, seed)).toEqual(realizePracticeQueue(explicit, seed));
      expect(realizePracticeQueue(shorthand, seed).start[0]).toBe("L");
    }
  });

  it("keeps a sequential duplicate queue in written order", () => {
    const expression = parsePracticeExpression("ILLJS");
    expect(expression.duplicateHold).toBeNull();
    expect(realizePracticeQueue(expression, "seed").start).toEqual(["I", "L", "L", "J", "S"]);
  });

  it("is deterministic per seed and shuffles across seeds", () => {
    const expression = parsePracticeExpression("[TOLJZ]!");
    expect(realizePracticeQueue(expression, "x")).toEqual(realizePracticeQueue(expression, "x"));
    const orders = new Set(Array.from({ length: 20 }, (_, index) => realizePracticeQueue(expression, `s${index}`).start.join("")));
    expect(orders.size).toBeGreaterThan(1);
    for (const order of orders) expect([...order].sort().join("")).toBe("JLOTZ");
  });

  it("fills a partially specified next bag with the remaining minos", () => {
    const expression = parsePracticeExpression("[TOLJZ]! / IJ");
    const { nextBag } = realizePracticeQueue(expression, "seed");
    expect(nextBag?.slice(0, 2)).toEqual(["I", "J"]);
    expect([...nextBag!].sort().join("")).toBe("IJLOSTZ");
  });

  it("rejects malformed expressions with guidance", () => {
    expect(() => parsePracticeExpression("")).toThrow("Enter a queue");
    expect(() => parsePracticeExpression("TX")).toThrow("Unexpected");
    expect(() => parsePracticeExpression("[TO")).toThrow("Close the bracket");
    expect(() => parsePracticeExpression("[]!")).toThrow("at least one");
    expect(() => parsePracticeExpression("[TO]p3")).toThrow("between 1 and 2");
    expect(() => parsePracticeExpression("IJLOSTZI")).toThrow("1 to 7");
    expect(() => parsePracticeExpression("TS/II")).toThrow("cannot repeat");
    expect(() => parsePracticeExpression("TS/I/J")).toThrow("only once");
    expect(() => parsePracticeExpression("TS/I,*")).toThrow("alone");
  });

  it("summarizes cycle 8, HOLD and unsupported duplicates", () => {
    expect(summarizePracticeExpression(parsePracticeExpression("[TTOILJZ]!"))).toEqual({ cycle: 8, hold: "T" });
    expect(summarizePracticeExpression(parsePracticeExpression("[TOILJSZ]!"))).toEqual({ cycle: 1, hold: null });
    expect(summarizePracticeExpression(parsePracticeExpression("[ILLJS]!"))).toEqual({ cycle: 4, hold: "L", notice: expect.stringContaining("no setup recommendation") });
    expect(summarizePracticeExpression(parsePracticeExpression("TS"))).toEqual({ cycle: 5, hold: "T" });
    expect(summarizePracticeExpression(parsePracticeExpression("TTOS"))).toEqual({ cycle: 2, hold: "T" });
    expect(summarizePracticeExpression(parsePracticeExpression("TTTS"))).toMatchObject({ cycle: 2, notice: expect.stringContaining("no setup recommendation") });
  });
});

describe("practice basic form", () => {
  it("guides the required mino count", () => {
    expect(validatePracticeBasic({ cycle: 4, queue: "TOL", order: "random" })).toEqual({ ok: false, error: "PC# 4 needs 5 minos (3 entered)." });
    expect(validatePracticeBasic({ cycle: 4, queue: "TOLJX", order: "random" })).toMatchObject({ ok: false, error: expect.stringContaining("Use only") });
  });

  it("fills the advanced expression", () => {
    expect(validatePracticeBasic({ cycle: 4, queue: "tolJZ", order: "random" })).toMatchObject({ ok: true, expression: "[TOLJZ]!" });
    expect(validatePracticeBasic({ cycle: 4, queue: "TOLJZ", order: "sequential" })).toMatchObject({ ok: true, expression: "TOLJZ" });
    expect(validatePracticeBasic({ cycle: 4, queue: "", order: "sequential" })).toMatchObject({ ok: true, expression: "*p5" });
    expect(validatePracticeBasic({ cycle: 1, queue: "", order: "random" })).toMatchObject({ ok: true, expression: "*p7" });
    expect(validatePracticeBasic({ cycle: 1, queue: "TTOILJZ", order: "random" })).toMatchObject({ ok: true, hint: expect.stringContaining("PC# 8") });
  });

  it("maps basic-equivalent expressions back", () => {
    expect(practiceBasicFromExpression("[TOLJZ]!")).toEqual({ cycle: 4, queue: "TOLJZ", order: "random" });
    expect(practiceBasicFromExpression("TOLJZ")).toEqual({ cycle: 4, queue: "TOLJZ", order: "sequential" });
    expect(practiceBasicFromExpression("*p2")).toEqual({ cycle: 5, queue: "", order: "random" });
    expect(practiceBasicFromExpression("L,[ILJS]!")).toEqual({ cycle: 4, queue: "LILJS", order: "random" });
    expect(practiceBasicFromExpression("T,[OLJZ]!")).toBeNull();
    expect(practiceBasicFromExpression("[TOLJZ]!/IJ")).toBeNull();
  });
});

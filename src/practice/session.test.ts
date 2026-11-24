import { describe, expect, it } from "vitest";
import { GameSession } from "../engine/game";
import type { GameState } from "../engine/types";
import { cycle1QueueContext, displayCycleForQuery } from "../setups/cycle1Context";
import { cycle4QueueContext } from "../setups/cycle4Context";
import { cycle5QueueContext } from "../setups/cycle5Context";
import { parsePracticeExpression } from "./expression";
import {
  canRestartFromFailure,
  createPracticeStart,
  practiceLinkSearch,
  practiceLockOutcome,
  readPracticeLink,
} from "./session";

function query(state: GameState) {
  return {
    cycle: state.run.cycle,
    board: state.board,
    active: state.active.piece,
    hold: state.hold,
    next: state.bag.queue.slice(0, 5),
    holdAvailable: true,
  };
}

describe("practice start state", () => {
  it("starts PC# 4 with the first mino in HOLD", () => {
    const { state, displayCycle } = createPracticeStart(parsePracticeExpression("TOLJZ"), "seed");
    expect(displayCycle).toBe(4);
    expect(state.hold).toBe("T");
    expect(state.active.piece).toBe("O");
    expect(state.bag.queue.slice(0, 3)).toEqual(["L", "J", "Z"]);
    expect(cycle4QueueContext(query(state))?.missingPieces).toEqual(["I", "S"]);
  });

  it("starts a seven-distinct PC# 1 with an empty HOLD like a new game", () => {
    const { state, displayCycle } = createPracticeStart(parsePracticeExpression("[IJLOSTZ]!"), "seed");
    expect(displayCycle).toBe(1);
    expect(state.hold).toBeNull();
    expect(displayCycleForQuery(query(state))).toBe(1);
  });

  it("starts a duplicate seven as PC# 8 with the duplicate in HOLD", () => {
    for (const seed of ["a", "b", "c"]) {
      const { state, displayCycle } = createPracticeStart(parsePracticeExpression("[TTOILJZ]!"), seed);
      expect(displayCycle).toBe(8);
      expect(state.run.cycle).toBe(1);
      expect(state.hold).toBe("T");
      expect(cycle1QueueContext(query(state))?.replacement?.label).toBe("T>S");
      expect(displayCycleForQuery(query(state))).toBe(8);
    }
  });

  it("keeps a duplicate PC# 5 pair in HOLD and leaves it unsupported for recommendation", () => {
    const { state } = createPracticeStart(parsePracticeExpression("[TT]!"), "seed");
    expect(state.hold).toBe("T");
    expect(state.active.piece).toBe("T");
    expect(cycle5QueueContext(query(state))?.classificationMode).toBe("duplicate-pair-unsupported");
  });

  it("uses the specified next bag after the start", () => {
    const { state } = createPracticeStart(parsePracticeExpression("TS / IJ"), "seed");
    expect(state.hold).toBe("T");
    expect(state.active.piece).toBe("S");
    expect(state.bag.queue.slice(0, 2)).toEqual(["I", "J"]);
    expect([...state.bag.queue.slice(0, 7)].sort().join("")).toBe("IJLOSTZ");
  });

  it("reproduces the same queue for the same seed", () => {
    const expression = parsePracticeExpression("[TOLJZ]!");
    const first = createPracticeStart(expression, "same").state;
    const second = createPracticeStart(expression, "same").state;
    expect(second).toEqual(first);
    const session = new GameSession("unused");
    session.loadState(first);
    expect(session.state).toEqual(first);
    expect(session.state).not.toBe(first);
  });
});

describe("practice attempt rules", () => {
  const base = createPracticeStart(parsePracticeExpression("TS"), "seed").state;

  it("ends at the first Perfect Clear or failure", () => {
    expect(practiceLockOutcome(base, { ...base, run: { ...base.run, pcCount: 1 } })).toBe("success");
    expect(practiceLockOutcome(base, { ...base, run: { ...base.run, status: "failed" } })).toBe("failed");
    expect(practiceLockOutcome(base, base)).toBe("continue");
  });

  it("guards hard-drop restart for 200 ms after failure", () => {
    expect(canRestartFromFailure(null, 1000)).toBe(false);
    expect(canRestartFromFailure(1000, 1199)).toBe(false);
    expect(canRestartFromFailure(1000, 1200)).toBe(true);
  });

  it("round-trips the shared link without personal settings", () => {
    const search = practiceLinkSearch({ expression: "L,[ILJS]! / IJ", seed: "abc" });
    expect(search).not.toContain("change");
    expect(readPracticeLink(search)).toEqual({ expression: "L,[ILJS]! / IJ", seed: "abc" });
  });
});

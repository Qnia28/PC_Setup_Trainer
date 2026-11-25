import { describe, expect, it } from "vitest";
import { fitsPieceMultiset, pieceCounts, piecePairKey, sortedSignature } from "./pieces";

describe("setup piece helpers", () => {
  it("requires the available number of each piece", () => {
    expect(pieceCounts(["I", "T", "I"])).toEqual(new Map([["I", 2], ["T", 1]]));
    expect(fitsPieceMultiset(["T", "I", "I"], ["I", "T", "Z", "I"])).toBe(true);
    expect(fitsPieceMultiset(["T", "I", "I"], ["I", "T", "Z", "T"])).toBe(false);
    expect(fitsPieceMultiset([], ["T"])).toBe(true);
  });

  it("canonicalizes only distinct pairs while signatures preserve repeats", () => {
    expect(piecePairKey(["T", "J"])).toBe("JT");
    expect(piecePairKey(["J", "T"])).toBe("JT");
    expect(piecePairKey(["J", "J"])).toBe("");
    expect(piecePairKey(["J"])).toBe("");
    const pieces = ["T", "J", "J"] as const;
    expect(sortedSignature(pieces)).toBe("JJT");
    expect(pieces).toEqual(["T", "J", "J"]);
  });
});

import { describe, expect, it } from "vitest";
import { createBoard, placeCells } from "../engine/board";
import { occupiedCells } from "../engine/pieces";
import { liveSetupGeometry } from "./liveSetupGeometry";
import type { SetupVariant } from "./schema";

const setup: SetupVariant = {
  id: "two-lines", cycle: 1, family: "test", displayName: "Two lines", difficulty: 1,
  reviewStatus: "reviewed", pieceSignature: ["O", "O", "O", "O", "O", "O"],
  placements: [...[0, 2, 4, 6, 8].map((x) => ({ x, y: 0 })), { x: 0, y: 2 }].map(({ x, y }, i) => ({
    id: `o${i}`, piece: "O", cells: occupiedCells({ piece: "O", orientation: "N", x, y }),
  })),
};

describe("live setup geometry", () => {
  const survivingO = setup.placements[0].cells;
  const board = placeCells(createBoard(), survivingO, "O");

  it("keeps cleared placements as empty and shifts surviving placements through two rows", () => {
    const projected = liveSetupGeometry(setup, board, 2);
    expect(projected.placements.map(({ id }) => id)).toEqual(setup.placements.map(({ id }) => id));
    expect(projected.placements.map(({ cells }) => cells)).toEqual([[], [], [], [], [], survivingO]);
    expect(setup.placements[5].cells).toEqual(occupiedCells({ piece: "O", orientation: "N", x: 0, y: 2 }));
  });

  it("leaves original coordinates for no clear or too few full target rows", () => {
    const noFullRows = { ...setup, placements: setup.placements.slice(0, 4) };
    expect(liveSetupGeometry(setup, board, 0)).toBe(setup);
    expect(liveSetupGeometry(noFullRows, board, 1)).toBe(noFullRows);
    expect(liveSetupGeometry(setup, board, 3)).toBe(setup);
  });

  it("rejects both candidate rows when pieces that filled them did not also leave their surviving cells", () => {
    expect(liveSetupGeometry(setup, board, 1)).toBe(setup);
  });

  it("leaves solution shadows that are already in live coordinates unchanged", () => {
    const solution = { ...setup, geometryKind: "solution-shadow" } as const;
    expect(liveSetupGeometry(solution, board, 2)).toBe(solution);
  });
});

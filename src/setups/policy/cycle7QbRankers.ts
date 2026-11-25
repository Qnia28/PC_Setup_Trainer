import type { Piece } from "../../engine/types";
import type { Cycle7QbRank, Cycle7QbRankerInput } from "./queueCondition";

export function rankCycle7Qb(input: Cycle7QbRankerInput): Cycle7QbRank {
  const rank = numericRank(input);
  return Number.isFinite(rank) ? rank : "ineligible";
}

function numericRank({ rankerId, window, direction }: Cycle7QbRankerInput): number {
  const index = (piece: Piece) => {
    const position = window.indexOf(piece);
    return position < 0 ? Infinity : position;
  };
  const ready = (...pieces: Piece[]) => Math.max(...pieces.map(index));
  const jlsOrJlz = () => Math.min(ready("J", "L", "S"), ready("J", "L", "Z"));

  switch (rankerId) {
    case "oz-or-iz-early": return Math.min(ready("O", "Z"), ready("I", "Z"));
    case "oj-early": return ready("O", "J");
    case "ti-early": return ready("T", "I");
    case "ts-early": return ready("T", "S");
    case "l-early-o-visible": return index("O") !== Infinity ? index("L") : Infinity;
    case "l-early-o-not-visible": return index("O") === Infinity ? 20 + index("L") : Infinity;
    case "l-before-j": {
      const l = Math.min(index("L"), window.length);
      const j = Math.min(index("J"), window.length);
      if (l === j || (direction === "mirror") !== (j < l)) return Infinity;
      return Math.min(l, j);
    }
    case "o-before-sz": return index("O");
    case "tsz-early": return ready("T", "S", "Z");
    case "i-early": return index("I");
    case "jls-or-jlz-early": return index("I") === Infinity ? jlsOrJlz() : Infinity;
    case "all-other": {
      if (index("I") !== Infinity || jlsOrJlz() !== Infinity) return Infinity;
      if ((direction === "mirror") !== (index("J") < index("L"))) return Infinity;
      const t = index("T");
      return t === Infinity ? 100 : t;
    }
  }
}

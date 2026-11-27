import rawManifest from "../../setups/catalog-manifest.json";
import rawCatalog from "../../setups/QB/cycle-7-qb-setups.json";
import rawPolicy from "../../setups/QB/cycle-7-qb-policy.json";
import type { Piece } from "../engine/types";
import { isMirroredRuntimeVariant } from "./core/setupIdentity";
import type { BundleOf } from "./registry/types";
import type { SetupVariant } from "./schema";

export interface Cycle7QbPolicyEntry {
  id: string;
  setupId: string;
  conditionId: string;
  priorPoolClass: "LSZ" | "ISZ" | "OSZ";
  runtimeDescription?: string;
  conditionLabel: string;
  sourceOrder: number;
  mirror: {
    kind: "none" | "class-mirror" | "conditional-horizontal";
    priorPoolClass?: "JSZ";
  };
}

interface Cycle7QbPolicyFile {
  reviewStatus?: string;
  entries: Cycle7QbPolicyEntry[];
  runtimePolicy?: {
    formSelectionRules?: Array<{
      id: string;
      priorPoolClass: "LSZ";
      mirrorClass?: "JSZ";
      conditionId: string;
      visiblePrefixLength: 4;
      allBefore: { pieces: Piece[]; pivot: Piece };
      selectSetupId: string;
      otherwiseSetupId: string;
    }>;
  };
}

interface Cycle7QbManifest {
  cycles?: Record<string, {
    qb?: {
      runtimeEnabled?: boolean;
    };
  }>;
}

export interface Cycle7QbRuntimeBundle {
  setups: SetupVariant[];
  policy: Cycle7QbPolicyFile;
}

const manifest = rawManifest as Cycle7QbManifest;
const sourceCatalog = rawCatalog as unknown as SetupVariant[];
const policy = rawPolicy as unknown as Cycle7QbPolicyFile;

export function cycle7QbRuntimeReady(
  qb: { runtimeEnabled?: boolean } | undefined,
): boolean {
  return qb?.runtimeEnabled === true;
}

export const cycle7QbRegistryEntry: BundleOf<"cycle7-qb"> = {
  kind: "cycle7-qb", cycle: 7,
  bundleId: "promoted:QB/cycle-7-qb-setups.json", sourcePath: "QB/cycle-7-qb-setups.json",
  active: cycle7QbRuntimeReady(manifest.cycles?.["7"]?.qb),
  catalog: sourceCatalog, policy,
};

/** Short, geometry-aware label used by the game UI for Cycle 7 QB candidates. */
export function cycle7QbDisplayName(
  classId: "LSZ" | "JSZ" | "ISZ" | "OSZ",
  entry: Cycle7QbPolicyEntry,
  setup: SetupVariant,
): string {
  const mirrored = isMirroredRuntimeVariant(setup);
  const form = entry.setupId.endsWith("-a") ? " (Form A)"
    : entry.setupId.endsWith("-b") ? " (Form B)"
      : "";
  if (classId === "LSZ") {
    switch (entry.conditionId) {
      case "oz-or-iz-early": return "LSZ Z QB";
      case "oj-early": return "LSZ OJ QB";
      case "ti-early": return "LSZ TI QB";
      case "ts-early": return `LSZ TS QB${form}`;
      case "l-early-o-visible":
      case "l-early-o-not-visible": return "LSZ L QB";
    }
  }
  if (classId === "JSZ") {
    switch (entry.conditionId) {
      case "oz-or-iz-early": return "JSZ S QB";
      case "oj-early": return "JSZ OL QB";
      case "ti-early": return "JSZ TI QB";
      case "ts-early": return `JSZ TZ QB${form}`;
      case "l-early-o-visible":
      case "l-early-o-not-visible": return "JSZ J QB";
    }
  }
  if (classId === "ISZ") {
    switch (entry.conditionId) {
      case "l-before-j": return `ISZ ${mirrored ? "J" : "L"} QB`;
      case "o-before-sz": return "ISZ O QB";
      case "tsz-early": return "ISZ TSZ QB";
    }
  }
  if (classId === "OSZ") {
    switch (entry.conditionId) {
      case "i-early": return "OSZ I QB";
      case "jls-or-jlz-early": return "OSZ JLS/JLZ QB";
      case "all-other": return "OSZ Other QB";
    }
  }
  return `${classId} QB`;
}

/** SEE7 at Cycle 7 start is the previous-bag 3 plus the visible following-bag 4. */
export function cycle7QbNextBag(next: Piece[]): Piece[] | null {
  if (next.length < 5) return null;
  const visibleFollowingBag = next.slice(1, 5);
  return new Set(visibleFollowingBag).size === 4 ? visibleFollowingBag : null;
}

function readyIndex(sequence: Piece[], pieces: Piece[]): number {
  const indices = pieces.map((piece) => sequence.indexOf(piece));
  return indices.some((index) => index < 0) ? Number.POSITIVE_INFINITY : Math.max(...indices);
}

/** Lower means that the source condition becomes usable earlier in the following bag. */
export function cycle7QbConditionRank(
  entry: Cycle7QbPolicyEntry,
  sequence: Piece[],
  setup?: SetupVariant,
): number {
  const index = (piece: Piece) => sequence.indexOf(piece);
  const observedIndex = (piece: Piece) => {
    const value = index(piece);
    return value < 0 ? sequence.length : value;
  };
  const mirrored = setup !== undefined && isMirroredRuntimeVariant(setup);
  switch (entry.conditionId) {
    case "oz-or-iz-early": return Math.min(readyIndex(sequence, ["O", "Z"]), readyIndex(sequence, ["I", "Z"]));
    case "oj-early": return readyIndex(sequence, ["O", "J"]);
    case "ti-early": return readyIndex(sequence, ["T", "I"]);
    case "ts-early": return readyIndex(sequence, ["T", "S"]);
    case "l-early-o-visible": return index("L") >= 0 && index("O") >= 0 ? index("L") : Number.POSITIVE_INFINITY;
    case "l-early-o-not-visible": return index("L") >= 0 && index("O") < 0 ? 20 + index("L") : Number.POSITIVE_INFINITY;
    case "l-before-j": {
      const l = observedIndex("L");
      const j = observedIndex("J");
      if (l === j) return Number.POSITIVE_INFINITY;
      return mirrored === (j < l) ? Math.min(l, j) : Number.POSITIVE_INFINITY;
    }
    case "o-before-sz": {
      const o = index("O");
      // The source wording only guarantees O before S/Z. Sfinder validation extends this
      // branch to the 18 otherwise-uncovered O-fourth prefixes; rank 3 keeps any earlier
      // J/L or exact TSZ branch ahead of this validated fallback.
      return o >= 0 ? o : Number.POSITIVE_INFINITY;
    }
    case "tsz-early": return readyIndex(sequence, ["T", "S", "Z"]);
    case "i-early": return index("I") < 0 ? Number.POSITIVE_INFINITY : index("I");
    case "jls-or-jlz-early": {
      if (index("I") >= 0) return Number.POSITIVE_INFINITY;
      return Math.min(readyIndex(sequence, ["J", "L", "S"]), readyIndex(sequence, ["J", "L", "Z"]));
    }
    case "all-other": {
      if (index("I") >= 0) return Number.POSITIVE_INFINITY;
      if (index("J") >= 0 && index("L") >= 0 && (index("S") >= 0 || index("Z") >= 0)) {
        return Number.POSITIVE_INFINITY;
      }
      const wantsMirror = index("J") >= 0 && (index("L") < 0 || index("J") < index("L"));
      const rank = index("T") >= 0 ? index("T") : 100;
      return mirrored === wantsMirror ? rank : Number.POSITIVE_INFINITY;
    }
    default: return Number.POSITIVE_INFINITY;
  }
}

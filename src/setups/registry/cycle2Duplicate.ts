import classIndex from "../../../setups/cycle-2-duplicate-class-index.json";
import iPolicy from "../../../setups/cycle-2-duplicate-i-policy.json";
import iSetups from "../../../setups/cycle-2-duplicate-i-setups.json";
import ljPolicy from "../../../setups/cycle-2-duplicate-lj-policy.json";
import ljSetups from "../../../setups/cycle-2-duplicate-lj-setups.json";
import oPolicy from "../../../setups/cycle-2-duplicate-o-policy.json";
import oSetups from "../../../setups/cycle-2-duplicate-o-setups.json";
import szPolicy from "../../../setups/cycle-2-duplicate-sz-policy.json";
import szSetups from "../../../setups/cycle-2-duplicate-sz-setups.json";
import tPolicy from "../../../setups/cycle-2-duplicate-t-policy.json";
import tSetups from "../../../setups/cycle-2-duplicate-t-setups.json";
import type { Cycle2DuplicatePage, Cycle2DuplicatePolicy } from "../policy/cycle2Duplicate";
import type { SetupVariant } from "../schema";
import type { BundleClassRoute, BundleOf } from "./types";

interface Cycle2DuplicateManifestLeaf {
  setups: string;
  policy: string;
  setupsSha256: string;
  policySha256: string;
  setupCount: number;
  logicalSetupCount: number;
  runtimeEnabled: boolean;
}

export interface Cycle2DuplicateManifest {
  runtimeEnabled: boolean;
  duplicate?: {
    classIndex: string;
    classIndexSha256: string;
    setupCount: number;
    logicalSetupCount: number;
    runtimeEnabled: boolean;
    classFiles: Record<Cycle2DuplicatePage, Cycle2DuplicateManifestLeaf>;
  };
}

export interface Cycle2DuplicateClassIndex {
  schemaVersion: 3;
  cycle: 2;
  selector: { kind: "duplicate-four-piece-multiset" };
  classes: Record<string, {
    classId: string;
    sourceFileClass: Cycle2DuplicatePage;
    sourceDirection: BundleClassRoute["sourceDirection"];
  }>;
}

// Static imports, not import.meta.glob: PCbot runs this module under tsx without Vite.
const files: Record<string, unknown> = {
  "cycle-2-duplicate-class-index.json": classIndex,
  "cycle-2-duplicate-t-setups.json": tSetups, "cycle-2-duplicate-t-policy.json": tPolicy,
  "cycle-2-duplicate-o-setups.json": oSetups, "cycle-2-duplicate-o-policy.json": oPolicy,
  "cycle-2-duplicate-i-setups.json": iSetups, "cycle-2-duplicate-i-policy.json": iPolicy,
  "cycle-2-duplicate-lj-setups.json": ljSetups, "cycle-2-duplicate-lj-policy.json": ljPolicy,
  "cycle-2-duplicate-sz-setups.json": szSetups, "cycle-2-duplicate-sz-policy.json": szPolicy,
};

export function promotedCycle2DuplicateEntries(cycle: Cycle2DuplicateManifest): BundleOf<"cycle2-duplicate">[] {
  if (!cycle.duplicate) return [];
  return cycle2DuplicateRegistryEntries(cycle, (path) => {
    const file = files[path];
    if (file === undefined) throw new Error(`Missing manifest-bound Cycle 2 duplicate artifact: ${path}`);
    return file;
  });
}

export function cycle2DuplicateRegistryEntries(
  cycle: Cycle2DuplicateManifest,
  load: (path: string) => unknown,
): BundleOf<"cycle2-duplicate">[] {
  const { duplicate } = cycle;
  if (!duplicate) return [];
  const index = load(duplicate.classIndex) as Cycle2DuplicateClassIndex;
  const pages = new Map<Cycle2DuplicatePage, Omit<BundleOf<"cycle2-duplicate">, "route">>();
  for (const page of Object.keys(duplicate.classFiles) as Cycle2DuplicatePage[]) {
    const leaf = duplicate.classFiles[page];
    const policy = load(leaf.policy) as Cycle2DuplicatePolicy;
    pages.set(page, {
      kind: "cycle2-duplicate", cycle: 2,
      bundleId: `promoted:${leaf.setups}`, sourcePath: leaf.setups,
      active: cycle.runtimeEnabled && duplicate.runtimeEnabled && leaf.runtimeEnabled && policy.reviewStatus === "reviewed",
      catalog: load(leaf.setups) as SetupVariant[], policy,
    });
  }
  return Object.entries(index.classes).map(([classKey, { sourceFileClass, sourceDirection }]) => ({
    ...pages.get(sourceFileClass)!,
    route: { classKey, sourceDirection },
  }));
}

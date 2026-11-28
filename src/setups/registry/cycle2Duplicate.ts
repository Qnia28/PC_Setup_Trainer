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

export function promotedCycle2DuplicateEntries(cycle: Cycle2DuplicateManifest): BundleOf<"cycle2-duplicate">[] {
  if (!cycle.duplicate) return [];
  const files = import.meta.glob<unknown>("../../../setups/cycle-2-duplicate-*.json", { eager: true, import: "default" });
  return cycle2DuplicateRegistryEntries(cycle, (path) => {
    const file = files[`../../../setups/${path}`];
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

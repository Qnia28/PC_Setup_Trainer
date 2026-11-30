import { CYCLE4_DUPLICATE_PAGES, type Cycle4DuplicatePage, type Cycle4DuplicatePolicy } from "../policy/schema/cycle4Duplicate";
import type { SetupVariant } from "../schema";
import type { BundleOf } from "./types";

type Cycle4DuplicateBundle = BundleOf<"cycle4-duplicate">;

interface ManifestLeaf {
  setups: string;
  policy: string;
  setupsSha256: string;
  policySha256: string;
  setupCount: number;
  logicalSetupCount: number;
  runtimeEnabled: boolean;
}

export interface Cycle4DuplicateManifest {
  runtimeEnabled: boolean;
  duplicate?: {
    classIndex: string;
    classIndexSha256: string;
    setupCount: number;
    logicalSetupCount: number;
    runtimeEnabled: boolean;
    classFiles: Record<Cycle4DuplicatePage, ManifestLeaf>;
  };
}

export interface Cycle4DuplicateClassIndex {
  schemaVersion: 3;
  cycle: 4;
  selector: { kind: "duplicate-five-piece-multiset" };
  classes: Record<string, Omit<Cycle4DuplicateBundle["route"], "classKey">>;
}

export function promotedCycle4DuplicateEntries(
  cycle: Cycle4DuplicateManifest,
  staticFiles: Readonly<Record<string, unknown>>,
): Cycle4DuplicateBundle[] {
  return cycle4DuplicateRegistryEntries(cycle, (path) => {
    const file = staticFiles[path];
    if (file === undefined) throw new Error(`Missing manifest-bound Cycle 4 duplicate artifact: ${path}`);
    return file;
  });
}

export function cycle4DuplicateRegistryEntries(
  cycle: Cycle4DuplicateManifest,
  load: (path: string) => unknown,
): Cycle4DuplicateBundle[] {
  const { duplicate } = cycle;
  if (!duplicate) return [];
  const index = load(duplicate.classIndex) as Cycle4DuplicateClassIndex;
  const pages = new Map<Cycle4DuplicatePage, Omit<Cycle4DuplicateBundle, "route">>();
  for (const page of CYCLE4_DUPLICATE_PAGES) {
    const leaf = duplicate.classFiles[page];
    const policy = load(leaf.policy) as Cycle4DuplicatePolicy;
    pages.set(page, {
      kind: "cycle4-duplicate", cycle: 4,
      bundleId: `promoted:${leaf.setups}`, sourcePath: leaf.setups,
      active: cycle.runtimeEnabled && duplicate.runtimeEnabled && leaf.runtimeEnabled && policy.reviewStatus === "reviewed",
      catalog: load(leaf.setups) as SetupVariant[], policy,
    });
  }
  return Object.entries(index.classes).map(([classKey, descriptor]) => ({
    ...pages.get(descriptor.sourceFileClass)!,
    route: { classKey, ...descriptor },
  }));
}

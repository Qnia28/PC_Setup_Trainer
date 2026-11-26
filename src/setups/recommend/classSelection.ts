import { setupGeometryKey, mirrorSetup } from "../mirror";
import { expandEquivalentPlacementVariants } from "../placementVariants";
import { convertCycle2Qb } from "../policy/convert/cycle2Qb";
import type { SelectionEntry, SelectionTargetPath } from "../policy/selectionIr";
import type { BundleOf } from "../registry/types";
import { expandBoxSetups } from "../rotation";
import type { SetupVariant } from "../schema";
import type { BundleSelector, RecipeBundle } from "./recipe";

export const cycle2QbSelector = { kind: "cycle2-qb", route: "none" } as const satisfies BundleSelector;
export const cycle5AdvancedSelector = { kind: "cycle5-advanced", route: "class-or-none" } as const satisfies BundleSelector;

type RoutableBundle = Pick<RecipeBundle, "active" | "cycle" | "kind" | "role" | "route">;

export function selectRecipeBundles<B extends RoutableBundle>(
  registry: readonly B[], cycle: B["cycle"], from: BundleSelector, classKey?: string,
): B[] {
  const matching = registry.filter((bundle) =>
    bundle.active && bundle.cycle === cycle && bundle.kind === from.kind
    && (from.role === undefined || from.role === (bundle.role ?? "standard")));
  const classBundles = () => matching.filter(({ route }) => route && route.classKey === classKey);
  const routeLessBundles = () => matching.filter(({ route }) => !route);
  let bundles: B[];
  switch (from.route) {
    case "none": bundles = routeLessBundles(); break;
    case "class": bundles = classBundles(); break;
    case "class-then-none": bundles = [...classBundles(), ...routeLessBundles()]; break;
    case "class-or-none": bundles = matching.filter(({ route }) => !route || route.classKey === classKey); break;
  }
  return from.take === "first" ? bundles.slice(0, 1) : bundles;
}

export type Cycle2QbPath = {
  entry: SelectionEntry;
  target: SelectionTargetPath;
  geometries: () => readonly { setup: SetupVariant; key: string }[];
};

export function indexCycle2QbPaths(bundle: BundleOf<"cycle2-qb">) {
  const byId = new Map(bundle.catalog.map((setup) => [setup.id, setup]));
  const byPool = new Map<string, Cycle2QbPath[]>();
  for (const entry of convertCycle2Qb(bundle).entries) {
    // This converter attaches the same class/direction targets to every alternative.
    for (const target of entry.alternatives[0]?.targets ?? []) {
      const source = byId.get(target.setupId);
      if (!source || source.placements.length !== target.expectedPlacementCount) continue;
      let projected: ReturnType<Cycle2QbPath["geometries"]> | undefined;
      const path: Cycle2QbPath = {
        entry, target,
        geometries: () => projected ??= expandEquivalentPlacementVariants([source]).flatMap((setup) => expandBoxSetups([{
          ...(target.direction === "mirror" ? mirrorSetup(setup) : setup),
          recommendationGroup: `cycle2-advanced-qb:${target.setupId}`,
        }])).map((setup) => ({ setup, key: setupGeometryKey(setup) })),
      };
      for (const pool of target.applicability!.classKeys!) {
        const paths = byPool.get(pool);
        if (paths) paths.push(path);
        else byPool.set(pool, [path]);
      }
    }
  }
  return byPool;
}

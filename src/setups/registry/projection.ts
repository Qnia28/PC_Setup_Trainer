import type { Piece } from "../../engine/types";
import { materializeCycle4Class } from "../cycle4Catalog";
import { materializeCycle5Class } from "../cycle5Catalog";
import { expandMirroredSetups, mirrorSetup } from "../mirror";
import { expandEquivalentPlacementVariants } from "../placementVariants";
import { applyStructuredPolicyMetrics, type StructuredSetupPolicy } from "../policy";
import { expandBoxSetups } from "../rotation";
import { isSolutionShadowSetup, type SetupVariant } from "../schema";
import type { BundleOf } from "./types";

export function projectCatalog(
  catalog: readonly SetupVariant[], policy?: StructuredSetupPolicy,
  mirror: "both" | "source" | "mirror" = "both",
): SetupVariant[] {
  let withMetrics = catalog;
  if (policy?.metrics) withMetrics = applyStructuredPolicyMetrics([...catalog], policy);
  const orient = (setups: SetupVariant[]) => mirror === "both" ? expandMirroredSetups(setups)
    : mirror === "mirror" ? setups.map(mirrorSetup) : setups;
  const initial = withMetrics.filter((setup) => !isSolutionShadowSetup(setup));
  return [
    ...expandBoxSetups(orient(expandEquivalentPlacementVariants(initial))),
    ...orient(withMetrics.filter(isSolutionShadowSetup)),
  ];
}

const projectedCatalogs = new WeakMap<
  BundleOf<"structured"> | BundleOf<"cycle7-advanced-4p">, readonly SetupVariant[]
>();

export function catalogForBundle(
  bundle: BundleOf<"structured"> | BundleOf<"cycle7-advanced-4p">,
): readonly SetupVariant[] {
  if (!bundle.projectSource) return bundle.catalog;
  const cached = projectedCatalogs.get(bundle);
  if (cached) return cached;
  const { route, catalog, policy } = bundle;
  const projected = route && bundle.cycle === 4
    ? materializeCycle4Class(catalog, policy, [...route.classKey] as Piece[], route.sourceDirection)
    : route && bundle.cycle === 5
      ? materializeCycle5Class(catalog, policy, [...route.classKey] as Piece[], route.sourceDirection)
      : projectCatalog(catalog, policy,
        route?.sourceDirection === "horizontal-runtime-mirror" ? "mirror"
          : route && (["J", "L", "S", "Z"].includes(route.classKey)) ? "source" : "both");
  projectedCatalogs.set(bundle, projected);
  return projected;
}

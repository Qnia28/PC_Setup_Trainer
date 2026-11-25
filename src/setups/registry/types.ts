import type { Cycle } from "../../engine/types";
import type { Cycle1AdvancedQbRuntimeBundle } from "../cycle1AdvancedQbCatalog";
import type { Cycle2AdvancedQbPolicy } from "../cycle2AdvancedQb";
import type { Cycle4NoSzOqbPlan } from "../cycle4NoSzOqbPolicy";
import type { Cycle5AdvancedPolicyBundle } from "../cycle5AdvancedPolicy";
import type { Cycle7Advanced4pRuntimeBundle } from "../cycle7Advanced4pCatalog";
import type { Cycle7QbRuntimeBundle } from "../cycle7QbCatalog";
import type { Cycle7TwoPlusTwoPolicy } from "../cycle7TwoPlusTwoPolicy";
import type { Cycle8IoxRuntimeBundle } from "../cycle8IoxCatalog";
import type { Cycle8LjxRuntimeBundle } from "../cycle8LjxCatalog";
import type { Cycle8TxRuntimeBundle } from "../cycle8TxCatalog";
import type { StructuredSetupPolicy } from "../policy";
import type { SetupVariant } from "../schema";

export interface BundleClassRoute {
  classKey: string;
  sourceDirection: "source-basis" | "horizontal-runtime-mirror";
}

interface BundleBase {
  bundleId: string;
  sourcePath?: string;
  active: boolean;
  reportSource?: boolean;
  route?: BundleClassRoute;
  catalog: readonly SetupVariant[];
}

type Bundle<K extends string, C extends number, P> = BundleBase & {
  kind: K;
  cycle: C;
  policy: P;
};

export type RecommendationBundle =
  | (BundleBase & {
      kind: "structured";
      cycle: Cycle;
      policy?: StructuredSetupPolicy;
      role?: "advanced-3p";
      /** Source geometry that still needs projection; promoted loaders cache that projection. */
      projectSource?: boolean;
    })
  | Bundle<"cycle1-advanced-qb", 1, Cycle1AdvancedQbRuntimeBundle["policy"]>
  | (Bundle<"cycle2-qb", 2, Cycle2AdvancedQbPolicy> & { includeRuntimeDisabled?: boolean })
  | Bundle<"cycle4-no-sz-oqb", 4, Cycle4NoSzOqbPlan>
  | (Bundle<"cycle5-advanced", 5, Cycle5AdvancedPolicyBundle> & { requireReviewed?: boolean })
  | Bundle<"cycle7-qb", 7, Cycle7QbRuntimeBundle["policy"]>
  | Bundle<"cycle7-2plus2-qb", 7, Cycle7TwoPlusTwoPolicy>
  | (Bundle<"cycle7-advanced-4p", 7, Cycle7Advanced4pRuntimeBundle["policy"]> & { projectSource?: boolean })
  | (Bundle<"cycle8-iox", 8, Cycle8IoxRuntimeBundle["policy"]> & { extraPiece: "I" | "O" })
  | Bundle<"cycle8-ljx", 8, Cycle8LjxRuntimeBundle["policy"]>
  | Bundle<"cycle8-tx", 8, Cycle8TxRuntimeBundle["policy"]>;

export type BundleOf<K extends RecommendationBundle["kind"]> = Extract<RecommendationBundle, { kind: K }>;
export type BundleRegistry = readonly RecommendationBundle[];

export interface RecommendationSourceIdentity {
  bundleId: string;
  kind: RecommendationBundle["kind"];
}

export function recommendationSourceForBundle(
  { bundleId, kind, reportSource }: RecommendationBundle,
): RecommendationSourceIdentity | undefined {
  return reportSource ? { bundleId, kind } : undefined;
}

export function bundlesFor<K extends RecommendationBundle["kind"]>(
  registry: BundleRegistry, cycle: RecommendationBundle["cycle"], kind: K, classKey?: string,
): BundleOf<K>[] {
  return registry.filter((bundle): bundle is BundleOf<K> =>
    bundle.active && bundle.cycle === cycle && bundle.kind === kind
    && (!bundle.route || bundle.route.classKey === classKey));
}

import type { StagedRecommendationResult, SetupQuery } from "./query";
import type { CooperativeSearchControl } from "./reachability";
import { querySetupsStagedCooperativeWith } from "./recommend/executor";
import { recipeForQuery } from "./recommend/recipes";
import { adaptRegistry } from "./recommend/registryAdapter";
import { promotedRegistry } from "./registry/promoted";
import type { BundleRegistry } from "./registry/types";

export type { RecommendationStage, StagedRecommendationResult } from "./query";

export type RecommendationStageReceiver = (result: StagedRecommendationResult) => void;

/** Runs the querySetups recipe with the cooperative Worker search, emitting each stage. */
export function querySetupsStagedCooperative(
  query: SetupQuery,
  control: CooperativeSearchControl,
  receive: RecommendationStageReceiver,
  registry: BundleRegistry = promotedRegistry(),
): Promise<void> {
  return querySetupsStagedCooperativeWith(recipeForQuery, query, control, receive, adaptRegistry(registry));
}

import manifest from "../../setups/catalog-manifest.json";
import catalog from "../../setups/QB/cycle-7-2plus2-qb-setups.json";
import policy from "../../setups/QB/cycle-7-2plus2-qb-policy.json";
import {
  cycle7TwoPlusTwoLabel,
  cycle7TwoPlusTwoRuntimeReady,
  type Cycle7TwoPlusTwoBundle,
} from "./cycle7TwoPlusTwoPolicy";
import type { BundleOf } from "./registry/types";

const rawBundle = { catalog, policy } as unknown as Cycle7TwoPlusTwoBundle;
const labelBySetupId = new Map(rawBundle.policy.entries.flatMap(entry =>
  entry.candidateSetupIds.map(setupId => [setupId, cycle7TwoPlusTwoLabel(entry)] as const)));
const bundle: Cycle7TwoPlusTwoBundle = {
  policy: rawBundle.policy,
  catalog: rawBundle.catalog.map(setup => ({
    ...setup,
    displayName: labelBySetupId.get(setup.id) ?? setup.displayName,
  })),
};

const cycle = manifest.cycles["7"];
/** Exact physical variants are already materialized; never auto-expand mirrors/boxes here. */
export const cycle7TwoPlusTwoRegistryEntry: BundleOf<"cycle7-2plus2-qb"> = {
  kind: "cycle7-2plus2-qb", cycle: 7,
  bundleId: "promoted:QB/cycle-7-2plus2-qb-setups.json", sourcePath: "QB/cycle-7-2plus2-qb-setups.json",
  active: cycle.runtimeEnabled && cycle7TwoPlusTwoRuntimeReady(cycle.qb2plus2, bundle),
  ...bundle,
};

export function cycle7TwoPlusTwoRuntimeBundle(): Cycle7TwoPlusTwoBundle | null {
  return cycle7TwoPlusTwoRegistryEntry.active ? bundle : null;
}

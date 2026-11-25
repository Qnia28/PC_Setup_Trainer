import rawManifest from "../../setups/catalog-manifest.json";
import rawPolicy from "../../setups/QB/cycle-4-no-sz-oqb-policy.json";
import rawSetups from "../../setups/QB/cycle-4-no-sz-oqb-setups.json";
import { CYCLE4_NO_SZ_OQB_SETUP_PATH, compileCycle4NoSzOqb } from "./cycle4NoSzOqbPolicy";
import type { BundleOf } from "./registry/types";
import type { SetupVariant } from "./schema";

const cycle4 = rawManifest.cycles["4"];
const partition = cycle4.oqb;
const activation = partition.classFiles["no-sz"];

const catalog = rawSetups as SetupVariant[];
export const cycle4NoSzOqbRegistryEntry: BundleOf<"cycle4-no-sz-oqb"> = {
  kind: "cycle4-no-sz-oqb", cycle: 4,
  bundleId: `promoted:${CYCLE4_NO_SZ_OQB_SETUP_PATH}`, sourcePath: CYCLE4_NO_SZ_OQB_SETUP_PATH,
  active: cycle4.runtimeEnabled && cycle4.classFiles["no-sz"].runtimeEnabled
    && partition.runtimeEnabled && activation.runtimeEnabled && activation.conditionCompilerReady,
  catalog, policy: compileCycle4NoSzOqb(rawPolicy, catalog),
};

export const promotedCycle4NoSzOqbPlan = cycle4NoSzOqbRegistryEntry.active
  ? cycle4NoSzOqbRegistryEntry.policy : null;

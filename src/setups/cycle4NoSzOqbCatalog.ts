import rawManifest from "../../setups/catalog-manifest.json";
import rawPolicy from "../../setups/QB/cycle-4-no-sz-oqb-policy.json";
import rawSetups from "../../setups/QB/cycle-4-no-sz-oqb-setups.json";
import { compileCycle4NoSzOqb } from "./cycle4NoSzOqbPolicy";
import type { SetupVariant } from "./schema";

const cycle4 = rawManifest.cycles["4"];
const partition = cycle4.oqb;
const activation = partition.classFiles["no-sz"];

export const promotedCycle4NoSzOqbPlan =
  cycle4.runtimeEnabled && cycle4.classFiles["no-sz"].runtimeEnabled
    && partition.runtimeEnabled && activation.runtimeEnabled && activation.conditionCompilerReady
    ? compileCycle4NoSzOqb(rawPolicy, rawSetups as SetupVariant[])
    : null;

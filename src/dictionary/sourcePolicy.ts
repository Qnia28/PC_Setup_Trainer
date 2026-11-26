import { CYCLE4_NO_SZ_OQB_SETUP_PATH, compileCycle4NoSzOqb } from "../setups/cycle4NoSzOqbPolicy";
import { applyStructuredPolicyMetrics, type StructuredSetupPolicy } from "../setups/policy";
import { convertCycle1AdvancedQb } from "../setups/policy/convert/cycle1AdvancedQb";
import { convertCycle2Qb } from "../setups/policy/convert/cycle2Qb";
import { convertCycle4NoSzOqb } from "../setups/policy/convert/cycle4NoSzOqb";
import { convertCycle5Advanced } from "../setups/policy/convert/cycle5Advanced";
import { convertCycle7Qb } from "../setups/policy/convert/cycle7Qb";
import { convertCycle7TwoPlusTwo } from "../setups/policy/convert/cycle7TwoPlusTwo";
import { convertCycle8Tx } from "../setups/policy/convert/cycle8Tx";
import { convertStructured } from "../setups/policy/convert/structured";
import type { SelectionPolicy } from "../setups/policy/selectionIr";
import type { BundleOf } from "../setups/registry/types";
import type { SetupVariant } from "../setups/schema";
import type { DictionarySource } from "./data";

type DisplayPolicyKind =
  | "structured" | "cycle1-advanced-qb" | "cycle2-qb" | "cycle4-no-sz-oqb" | "cycle5-advanced"
  | "cycle7-qb" | "cycle7-2plus2-qb" | "cycle8-tx";

export function loadDisplayPolicy(source: DictionarySource, catalog: readonly SetupVariant[], rawPolicy: unknown) {
  const { cycle, setups: sourcePath } = source;
  const base = { bundleId: sourcePath, sourcePath, catalog, active: true };
  const display = (kind: DisplayPolicyKind, policy: SelectionPolicy) => ({ kind, policy });

  if (sourcePath === "QB/cycle-1-advanced-qb-setups.json") {
    const kind = "cycle1-advanced-qb";
    return display(kind, convertCycle1AdvancedQb({ ...base, kind, cycle: 1, policy: rawPolicy as BundleOf<typeof kind>["policy"] }));
  }
  if (sourcePath === "QB/cycle-2-advanced-qb-setups.json") {
    const kind = "cycle2-qb";
    return display(kind, convertCycle2Qb({ ...base, kind, cycle: 2, policy: rawPolicy as BundleOf<typeof kind>["policy"] }));
  }
  if (sourcePath === CYCLE4_NO_SZ_OQB_SETUP_PATH) {
    const kind = "cycle4-no-sz-oqb";
    return display(kind, convertCycle4NoSzOqb({ ...base, kind, cycle: 4, policy: compileCycle4NoSzOqb(rawPolicy, catalog) }));
  }
  if (cycle === 5 && source.qb) {
    const kind = "cycle5-advanced";
    return display(kind, convertCycle5Advanced({ ...base, kind, cycle, policy: rawPolicy as BundleOf<typeof kind>["policy"] }));
  }
  if (sourcePath === "QB/cycle-7-qb-setups.json") {
    const kind = "cycle7-qb";
    return display(kind, convertCycle7Qb({ ...base, kind, cycle: 7, policy: rawPolicy as BundleOf<typeof kind>["policy"] }));
  }
  if (sourcePath === "QB/cycle-7-2plus2-qb-setups.json") {
    const kind = "cycle7-2plus2-qb";
    return display(kind, convertCycle7TwoPlusTwo({ ...base, kind, cycle: 7, policy: rawPolicy as BundleOf<typeof kind>["policy"] }));
  }
  if (sourcePath === "cycle-8-tx-setups.json") {
    const kind = "cycle8-tx";
    return display(kind, convertCycle8Tx({ ...base, kind, cycle: 8, policy: rawPolicy as BundleOf<typeof kind>["policy"] }));
  }
  if (cycle === 3 && Array.isArray((rawPolicy as Partial<StructuredSetupPolicy> | undefined)?.selectionRules)) {
    return display("structured", convertStructured({ ...base, kind: "structured", cycle, policy: rawPolicy as StructuredSetupPolicy }));
  }
  return display("structured", { entries: [] });
}

export function dictionaryMetricForms(catalog: readonly SetupVariant[], rawPolicy: unknown): SetupVariant[] {
  const reviewed = catalog.filter(setup => setup.reviewStatus === "reviewed");
  const policy = rawPolicy as (Omit<Partial<StructuredSetupPolicy>, "metrics"> & {
    metrics?: Array<StructuredSetupPolicy["metrics"][number] & { direction?: string }>;
    runtimePolicy?: { entries?: Array<{ setupId: string; sourceClass?: string }> };
  }) | null;
  if (!Array.isArray(policy?.metrics) || !Array.isArray(policy.selectionRules)) return reviewed;

  // Directional metrics must not let the last (mirrored) record overwrite the source rate.
  const sourceClass = new Map(policy.runtimePolicy?.entries?.map(({ setupId, sourceClass }) => [setupId, sourceClass]));
  const metrics = policy.metrics.filter(({ setupId, direction }) => direction === undefined || direction === sourceClass.get(setupId));
  return applyStructuredPolicyMetrics(reviewed, {
    ...policy as StructuredSetupPolicy,
    metrics,
    rankingHints: Array.isArray(policy.rankingHints) ? policy.rankingHints : [],
  });
}

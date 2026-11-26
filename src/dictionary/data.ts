import manifest from "../../setups/catalog-manifest.json";
import { canonicalSourceSetupId } from "../setups/core/setupIdentity";
import { mirrorSetup } from "../setups/mirror";
import type { PolicyCondition } from "../setups/policy";
import { renderConditionText } from "../setups/policy/conditionText";
import type { OqbSetupRef } from "../setups/policy/oqbIr";
import type { SetupVariant } from "../setups/schema";
import type { DictionaryEntry } from "./model";
import { checkpointBranches, groupedConditions, initialConditions, observationText } from "./policyDisplay";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};

export interface DictionarySource { setups: string; policy?: string; cycle: number; qb: boolean }
export function dictionarySources(value: unknown): DictionarySource[] {
  const result: DictionarySource[] = [];
  function visit(value: unknown, cycle: number, active: boolean, qb: boolean) {
    const node = record(value);
    const enabled = active && node.runtimeEnabled !== false && node.conditionCompilerReady !== false;
    if (!enabled) return;
    if (typeof node.setups === "string") result.push({ setups: node.setups,
      policy: typeof node.policy === "string" ? node.policy : undefined, cycle,
      qb: qb || node.setups.startsWith("QB/") });
    for (const [key, child] of Object.entries(node)) {
      if (Array.isArray(child)) child.forEach(item => visit(item, cycle, enabled, qb));
      else if (child && typeof child === "object") visit(child, cycle, enabled, qb || key.startsWith("qb") || key === "advanced");
    }
  }
  for (const [cycle, node] of Object.entries(record(record(value).cycles))) visit(node, Number(cycle), true, false);
  return result;
}

export function conditionText(condition: PolicyCondition): string {
  const values = condition.values?.join(" / ") ?? "";
  switch (condition.operator) {
    case "prefixIn": return `Prefix: ${values}`;
    case "contains": case "containsAll": return `Contains: ${values}`;
    case "orderBefore": return `Order: ${condition.values?.join(" → ")}`;
    case "allOf": return (condition.conditions ?? []).map(conditionText).join(" AND ");
    case "anyOf": return (condition.conditions ?? []).map(conditionText).join(" OR ");
    case "not": return condition.condition ? `NOT (${conditionText(condition.condition)})` : "Excluded";
  }
}
export function projectDictionarySource(
  source: DictionarySource, rawSetups: unknown, rawPolicy: unknown,
  { dictionaryMetricForms, loadDisplayPolicy }: typeof import("./sourcePolicy"),
): DictionaryEntry[] {
  if (!Array.isArray(rawSetups)) throw new Error(`Unable to read setups: ${source.setups}`);
  const catalog = rawSetups as SetupVariant[];
  const { kind, policy } = loadDisplayPolicy(source, catalog, rawPolicy);
  const setups = dictionaryMetricForms(catalog, rawPolicy);
  const byId = new Map(setups.map(setup => [setup.id, setup]));
  const refForms = (refs: readonly OqbSetupRef[]) => refs.flatMap(ref => {
    const setup = byId.get(ref.setupId);
    return setup ? [ref.transform === "mirror-x" ? mirrorSetup(setup) : setup] : [];
  });
  const result: DictionaryEntry[] = [];
  const covered = new Set<string>();
  const add = (id: string, forms: SetupVariant[], extra: Partial<DictionaryEntry> = {}) => {
    if (!forms.length) return;
    forms.forEach(setup => covered.add(canonicalSourceSetupId(setup)));
    result.push({ key: `${source.setups}:${id}`, title: forms[0]!.displayName,
      source: source.setups.replace(/^QB\//, "").replace(/-setups\.json$/, ""), dataCycle: source.cycle,
      kind: source.qb ? "QB" : "General", forms, conditions: [], branches: [], ...extra });
  };

  const entries = kind === "cycle5-advanced"
    ? [...policy.entries].sort((a, b) => a.dictionaryOrder! - b.dictionaryOrder!) : policy.entries;
  for (const entry of entries) {
    const { id, then } = entry;
    if (then) {
      const conditions = entry.gate?.kind === "box-family-unbuildable" ? ["No SZ · Box unbuildable"] : initialConditions(entry);
      add(id, refForms(then.initial), {
        kind: "OQB", planId: id, bestsave: then.initialBestsave, conditions,
        observation: observationText(then.checkpoint), branches: checkpointBranches(then.checkpoint, refForms),
      });
    } else if (kind === "cycle5-advanced") {
      add(id, refForms(entry.alternatives.flatMap(({ targets }) => targets)), {
        planId: id, bestsave: entry.annotate?.bestsave, conditions: initialConditions(entry),
      });
    } else if (kind === "cycle8-tx" && entry.branchId === "direct") {
      const targets = entry.alternatives.flatMap(alternative => alternative.targets);
      const hold = targets[0]?.annotate?.postBuildHold;
      const conditions = initialConditions(entry);
      if (hold) conditions.push(`Hold after setup: ${hold}`);
      add(id, refForms(targets), { kind: "QB", planId: id, conditions });
    } else if (kind === "cycle1-advanced-qb") {
      // Both HOLD cases share the same authored last-two order and display refs.
      const [{ when, targets }] = entry.alternatives;
      const ordered = when.op === "all" && when.of.find(part => part.op === "prefix-in" && part.window.base === "last-two");
      const conditions = ordered && ordered.op === "prefix-in" ? [`Last two pieces: ${[...ordered.values[0]].join(" → ")}`] : [];
      for (const ref of targets) {
        const forms = refForms([ref]).map(form => ({ ...form, solveRate: ref.solveRate ?? form.solveRate }));
        add(`${id}:${ref.setupId}`, forms, { kind: "QB", planId: id, conditions });
      }
    }
  }
  if (kind === "cycle4-no-sz-oqb") return result;

  for (const { then, branches } of policy.structured?.annotations ?? []) {
    if (!then) continue;
    const conditions = branches.map(({ when }) => renderConditionText({ format: "structured", condition: when }));
    add(then.id, refForms(then.initial), { kind: "OQB", planId: then.id,
      branches: checkpointBranches(then.checkpoint, refForms, conditions), observation: observationText(then.checkpoint) });
  }

  const groupedEntries = kind === "cycle2-qb" || kind === "cycle7-qb" || kind === "cycle7-2plus2-qb"
    ? entries.map(entry => ({ entry, ids: new Set(entry.alternatives.flatMap(({ targets }) => targets.map(target => target.setupId))) }))
    : [];
  const groups = new Map<string, SetupVariant[]>();
  for (const setup of setups) {
    if (covered.has(setup.id) || setup.geometryKind === "solution-shadow" || setup.runtimeEligible === false) continue;
    const key = setup.recommendationGroup ?? setup.id;
    const group = groups.get(key) ?? []; group.push(setup); groups.set(key, group);
  }
  for (const [key, forms] of groups) {
    const matches = groupedEntries.filter(({ ids }) => forms.some(form => ids.has(form.id)));
    add(key, forms, { conditions: matches.flatMap(({ entry }) => groupedConditions(entry)),
      bestsave: forms[0]?.bestsave, goodSavePercent: matches[0]?.entry.annotate?.goodSavePercent });
  }
  return result;
}

// Never recurse into ignored review, source, or generated audit workspaces.
const loaders = import.meta.glob([
  "../../setups/*-setups.json", "../../setups/*-policy.json",
  "../../setups/QB/*-setups.json", "../../setups/QB/*-policy.json",
], { import: "default" });
const cache = new Map<number, Promise<DictionaryEntry[]>>();
export function loadDictionary(cycle: number): Promise<DictionaryEntry[]> {
  const cached = cache.get(cycle); if (cached) return cached;
  const sources = dictionarySources(manifest).filter(source => source.cycle === cycle);
  async function load(path: string): Promise<unknown> {
    const loader = loaders[`../../setups/${path}`];
    if (!loader) throw new Error(`Public data file not found: ${path}`);
    return loader();
  }
  const pending = Promise.all([
    import("./sourcePolicy"),
    Promise.all(sources.map(async source => {
      const [setups, policy] = await Promise.all([load(source.setups), source.policy ? load(source.policy) : Promise.resolve({})]);
      return { source, setups, policy };
    })),
  ]).then(async ([sourcePolicy, files]) => {
    const groups = files.map(({ source, setups, policy }) => projectDictionarySource(source, setups, policy, sourcePolicy));
    const { setupCatalog } = await import("../setups/catalog");
    const physical = new Map<string, SetupVariant[]>();
    for (const form of setupCatalog) {
      const id = canonicalSourceSetupId(form), forms = physical.get(id) ?? [];
      forms.push(form); physical.set(id, forms);
    }
    return groups.flat().map(entry => {
      if (entry.kind !== "General") return entry;
      const forms = new Map<string, SetupVariant>();
      for (const source of entry.forms) for (const form of physical.get(source.id) ?? [source]) forms.set(form.id, form);
      return { ...entry, forms: [...forms.values()] };
    });
  }).catch(error => { cache.delete(cycle); throw error; });
  cache.set(cycle, pending);
  return pending;
}

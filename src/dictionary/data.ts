import manifest from "../../setups/catalog-manifest.json";
import { canonicalSourceSetupId } from "../setups/core/setupIdentity";
import { mirrorSetup } from "../setups/mirror";
import type { PolicyCondition } from "../setups/policy";
import { renderConditionText } from "../setups/policy/conditionText";
import { convertCycle2Duplicate, cycle2DuplicateTargetId, projectCycle2DuplicateCatalog } from "../setups/policy/convert/cycle2Duplicate";
import type { OqbSetupRef } from "../setups/policy/oqbIr";
import type { BundleOf } from "../setups/registry/types";
import type { SetupVariant } from "../setups/schema";
import { projectCycle4DuplicateDictionarySource } from "./cycle4Duplicate";
import type { DictionaryEntry } from "./model";
import { checkpointBranches, groupedConditions, initialConditions, observationText } from "./policyDisplay";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {};

export interface DictionarySource {
  setups: string;
  policy?: string;
  cycle: number;
  qb: boolean;
  duplicate?: "cycle2-duplicate" | "cycle4-duplicate";
}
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
      if (key === "duplicate" && (cycle === 2 || cycle === 4)) {
        const duplicate = record(child);
        if (node.runtimeEnabled !== true || duplicate.runtimeEnabled !== true) continue;
        for (const value of Object.values(record(duplicate.classFiles))) {
          const leaf = record(value);
          if (leaf.runtimeEnabled === true && typeof leaf.setups === "string" && typeof leaf.policy === "string") {
            result.push({ setups: leaf.setups, policy: leaf.policy, cycle, qb: false, duplicate: `cycle${cycle}-duplicate` });
          }
        }
        continue;
      }
      if (Array.isArray(child)) child.forEach(item => visit(item, cycle, enabled, qb));
      else if (child && typeof child === "object") visit(child, cycle, enabled, qb || key.startsWith("qb") || key === "advanced");
    }
  }
  for (const [cycle, node] of Object.entries(record(record(value).cycles))) visit(node, Number(cycle), true, false);
  return result;
}

export function projectCycle2DuplicateDictionarySource(
  source: DictionarySource,
  bundles: readonly BundleOf<"cycle2-duplicate">[],
): DictionaryEntry[] {
  const entries = new Map<string, DictionaryEntry>();
  // Drawn routes first: an entry is titled by its source class, and its mirror class follows.
  const ordered = [...bundles].sort((a, b) =>
    Number(a.route.sourceDirection !== "source-basis") - Number(b.route.sourceDirection !== "source-basis"));
  for (const bundle of ordered) {
    if (!bundle.active || bundle.sourcePath !== source.setups) continue;
    const policy = convertCycle2Duplicate(bundle);
    const forms = new Map(projectCycle2DuplicateCatalog(bundle, policy).map((setup) => [setup.id, setup]));
    for (const entry of policy.entries) {
      const [{ targets: [target], fallback }] = entry.alternatives;
      const setup = forms.get(cycle2DuplicateTargetId(target))!;
      const planId = entry.id.replace(/--mirror$/, "");
      const key = `${source.setups}:${planId}`;
      const kind = target.family === "qb" ? "QB" : "General";
      let item = entries.get(key);
      if (!item) {
        item = { key, title: setup.displayName, source: source.setups.replace(/-setups\.json$/, ""),
          dataCycle: 2, kind, forms: [], conditions: [], branches: [], planId };
        entries.set(key, item);
      }
      const guard = policy.structured?.initialEligibility?.find(({ setupIds }) => setupIds.includes(target.setupId));
      const detail = target.annotate?.conditionLabel
        ?? (fallback ? "3P fallback when no QB is reachable" : guard ? "Only if form 1 is unbuildable" : undefined);
      const save = target.annotate?.saveTargets?.join("/");
      item.forms.push(setup);
      item.conditions.push([setup.displayName, detail, save && `Final save: ${save}`].filter(Boolean).join(" · "));
    }
  }
  return [...entries.values()];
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
      if (source.duplicate) {
        const { promotedRegistry } = await import("../setups/registry/promoted");
        const bundles = promotedRegistry();
        const duplicateEntries = source.duplicate === "cycle2-duplicate"
          ? projectCycle2DuplicateDictionarySource(source, bundles.filter((bundle) => bundle.kind === "cycle2-duplicate"))
          : projectCycle4DuplicateDictionarySource(source.setups, bundles.filter((bundle) => bundle.kind === "cycle4-duplicate"));
        return { source, duplicateEntries };
      }
      const [setups, policy] = await Promise.all([load(source.setups), source.policy ? load(source.policy) : Promise.resolve({})]);
      return { source, setups, policy };
    })),
  ]).then(async ([sourcePolicy, files]) => {
    const groups = files.flatMap(file => "duplicateEntries" in file && file.duplicateEntries
      ? file.duplicateEntries.map(entry => ({ entry, duplicate: true }))
      : projectDictionarySource(file.source, file.setups, file.policy, sourcePolicy).map(entry => ({ entry, duplicate: false })));
    const { setupCatalog } = await import("../setups/catalog");
    const physical = new Map<string, SetupVariant[]>();
    for (const form of setupCatalog) {
      const id = canonicalSourceSetupId(form), forms = physical.get(id) ?? [];
      forms.push(form); physical.set(id, forms);
    }
    return groups.map(({ entry, duplicate }) => {
      if (duplicate || entry.kind !== "General") return entry;
      const forms = new Map<string, SetupVariant>();
      for (const source of entry.forms) for (const form of physical.get(source.id) ?? [source]) forms.set(form.id, form);
      return { ...entry, forms: [...forms.values()] };
    });
  }).catch(error => { cache.delete(cycle); throw error; });
  cache.set(cycle, pending);
  return pending;
}

import { convertCycle4Duplicate, cycle4DuplicateTargetId, projectCycle4DuplicateCatalog } from "../setups/policy/convert/cycle4Duplicate";
import { cycle4TwoLineDestination } from "../setups/recommendationLabel";
import type { BundleOf } from "../setups/registry/types";
import type { DictionaryEntry } from "./model";

export function projectCycle4DuplicateDictionarySource(
  path: string,
  bundles: readonly BundleOf<"cycle4-duplicate">[],
): DictionaryEntry[] {
  const entries = new Map<string, DictionaryEntry>();
  const ordered = [...bundles].sort((a, b) =>
    Number(a.route.sourceDirection !== "source-basis") - Number(b.route.sourceDirection !== "source-basis"));
  for (const bundle of ordered) {
    if (!bundle.active || bundle.sourcePath !== path) continue;
    const policy = convertCycle4Duplicate(bundle);
    const forms = new Map(projectCycle4DuplicateCatalog(bundle, policy).map((setup) => [setup.id, setup]));
    for (const { id, then, alternatives: [{ targets: [target] }] } of policy.entries) {
      const { conditionLabel, cycle4TwoLinePc } = target.annotate;
      const setup = { ...forms.get(cycle4DuplicateTargetId(target))!, solveRate: cycle4TwoLinePc ? undefined : target.solveRate };
      const key = `${path}:${id}`;
      let item = entries.get(key);
      if (!item) {
        const kind = cycle4TwoLinePc ? "2L" : then ? "OQB" : target.family === "qb" ? "QB" : "General";
        item = { key, title: setup.displayName, source: path.replace(/-setups\.json$/, ""),
          dataCycle: 4, kind, forms: [], conditions: [], branches: [], planId: id,
          observation: then ? "Read the following three pieces after one placement." : undefined };
        entries.set(key, item);
      }
      item.forms.push(setup);
      if (cycle4TwoLinePc) {
        const { probabilityPercent } = cycle4TwoLinePc;
        item.conditions.push([setup.displayName, conditionLabel, cycle4TwoLineDestination(cycle4TwoLinePc),
          probabilityPercent === undefined ? undefined : `2L ${probabilityPercent}%`].filter(Boolean).join(" · "));
      } else if (conditionLabel) item.conditions.push(`${setup.displayName} · ${conditionLabel}`);
    }
  }
  return [...entries.values()];
}

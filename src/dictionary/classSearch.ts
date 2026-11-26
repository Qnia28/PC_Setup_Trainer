import { PIECES } from "../engine/types";
import { setupPolicyForCycle, setupsForCycle2General, setupsForCycle2Advanced3P, setupsForCycle3Class,
  setupsForCycle4Class, setupsForCycle5Class, setupsForCycle6Class } from "../setups/catalog";
import { fitsCycle2BuildPool } from "../setups/cycle2Context";
import { piecePairKey, sortedSignature } from "../setups/core/pieces";
import { cycle2AdvancedQbRegistryEntry } from "../setups/cycle2AdvancedQbCatalog";
import { promotedCycle5AdvancedEntries } from "../setups/cycle5AdvancedCatalog";
import { expandEquivalentPlacementVariants } from "../setups/placementVariants";
import { mirrorSetup } from "../setups/mirror";
import { cycle2QbSelector, cycle5AdvancedSelector, indexCycle2QbPaths, selectRecipeBundles } from "../setups/recommend/classSelection";
import type { SetupVariant } from "../setups/schema";
import { canonicalId, type DictionaryEntry } from "./model";
import type { DictionarySearchInput } from "./searchInput";

let cycle2QbPaths: ReturnType<typeof indexCycle2QbPaths> | undefined;

/** Catalog membership only. No queue order, future observation, or BFS claim is made. */
export function searchDictionaryClass(entries: DictionaryEntry[], query: Extract<DictionarySearchInput, { kind: "class" }>): DictionaryEntry[] {
  const { pc, pieces } = query;
  const missing = PIECES.filter(piece => !pieces.includes(piece));
  let catalog: SetupVariant[] = [];
  if (pc === 2) catalog = [...setupsForCycle2General(), ...setupsForCycle2Advanced3P()]
    .filter(setup => fitsCycle2BuildPool(setup, pieces, setupPolicyForCycle(2)));
  if (pc === 3) catalog = setupsForCycle3Class(pieces[0]!);
  if (pc === 4) catalog = setupsForCycle4Class(missing);
  if (pc === 5) catalog = setupsForCycle5Class(pieces);
  if (pc === 6) catalog = setupsForCycle6Class(missing[0]!);

  const bySource = new Map<string, SetupVariant[]>();
  for (const setup of catalog) {
    const key = canonicalId(setup), forms = bySource.get(key) ?? [];
    forms.push(setup); bySource.set(key, forms);
  }
  const [qb2] = pc === 2 ? selectRecipeBundles([cycle2AdvancedQbRegistryEntry], 2, cycle2QbSelector) : [];
  const qb2Paths = qb2 ? (cycle2QbPaths ??= indexCycle2QbPaths(qb2)).get(sortedSignature(pieces)) : undefined;
  const [qb5] = pc === 5 ? selectRecipeBundles(promotedCycle5AdvancedEntries, 5, cycle5AdvancedSelector, piecePairKey(pieces)) : [];
  // The class catalog also contains forms that no initial IR target recommends.
  const qb5Ids = new Set(qb5?.catalog.map(setup => setup.id));
  const qb5Mirrored = qb5?.route?.sourceDirection === "horizontal-runtime-mirror";
  return entries.filter(entry => entry.dataCycle === pc).flatMap(entry => {
    let forms: SetupVariant[] = [];
    if (pc === 2 && entry.kind === "QB" && qb2Paths) {
      for (const form of entry.forms) {
        const sourceId = canonicalId(form);
        const paths = qb2Paths.filter(({ target }) => target.setupId === sourceId);
        if (!paths.length) continue;
        const physical = expandEquivalentPlacementVariants([form]);
        for (const { target } of paths) {
          forms.push(...(target.direction === "mirror" ? physical.map(mirrorSetup) : physical));
        }
      }
    } else if (pc === 5 && entry.kind !== "General") {
      if (entry.forms.some(form => qb5Ids.has(canonicalId(form)))) {
        forms = qb5Mirrored ? entry.forms.map(mirrorSetup) : entry.forms;
      }
    } else {
      forms = entry.forms.flatMap(form => bySource.get(canonicalId(form)) ?? []);
    }
    const unique = [...new Map(forms.map(form => [form.id, form])).values()];
    return unique.length ? [{ ...entry, forms: unique, referenceForm: entry.forms[0] }] : [];
  });
}

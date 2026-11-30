import { renderConditionText } from "../setups/policy/conditionText";
import type { OqbBranchOutcome, OqbCheckpoint, OqbObservationSpec, OqbPredicate, OqbSetupRef } from "../setups/policy/oqbIr";
import type { QueueCondition } from "../setups/policy/queueCondition";
import type { SelectionEntry } from "../setups/policy/selectionIr";
import type { SetupVariant } from "../setups/schema";
import type { DictionaryBranch } from "./model";

type RefForms = (refs: readonly OqbSetupRef[]) => SetupVariant[];

export function initialConditions({ alternatives }: SelectionEntry): string[] {
  // Cycle 5 shares one condition object across the targets of a single authored pattern.
  const seen = new Set<QueueCondition>();
  return alternatives.flatMap(({ when, dictionaryFormat }) => {
    if (seen.has(when)) return [];
    seen.add(when);
    if (dictionaryFormat === "cycle5-pattern" && when.op === "pattern") {
      return [renderConditionText({ format: dictionaryFormat, condition: when })];
    }
    if (dictionaryFormat === "cycle8-tx" && when.op === "all") {
      return [renderConditionText({ format: dictionaryFormat, condition: when })];
    }
    return [];
  });
}

export function groupedConditions(entry: SelectionEntry): string[] {
  const [first] = entry.alternatives;
  if (entry.dictionary) {
    const { sourcePool, includeNextBagPatterns } = entry.dictionary;
    const source = first.targets.find(target => target.direction === "source")!;
    // The converter appends nextBagOrderBefore after the pattern, which may itself be a `before`.
    const nextOrder = first.when.op === "all" ? first.when.of.at(-1) : undefined;
    const buildOrder = source.when;
    return [
      source.annotate!.conditionLabel!,
      `Current bag: ${sourcePool}`,
      `Next bag: ${includeNextBagPatterns.join(" / ")}`,
      ...(nextOrder?.op === "before" ? [`Next bag order: ${nextOrder.a} → ${nextOrder.b}`] : []),
      ...(buildOrder?.op === "before" ? [`Build order: ${buildOrder.a} → ${buildOrder.b}`] : []),
    ];
  }
  if (first.when.op === "all") {
    const current = first.when.of.find(condition => condition.op === "multiset" && condition.window.base === "build");
    const next = first.when.of.find(condition => condition.op === "multiset" && condition.window.base === "following-bag");
    if (current?.op === "multiset" && next?.op === "multiset") {
      return [`Current [${current.pieces.join("")}] · Next [${next.pieces.join("")}]`];
    }
  }
  return entry.annotate?.conditionLabel === undefined ? [] : [entry.annotate.conditionLabel];
}

export function observationText({ observe, placedCount }: OqbCheckpoint): string {
  if (observe.kind === "cycle3-visible-next-tail") return `After setup: next bag (${observe.length})`;
  return `After ${placedCount}P: ${observationLabel(observe)}`;
}

function observationLabel(observe: Exclude<OqbObservationSpec, { kind: "cycle3-visible-next-tail" }>): string {
  switch (observe.kind) {
    case "cycle4-visible-following-bag": return "visible next-bag pieces";
    case "cycle4-duplicate-following-three": return "following three pieces";
    case "cycle8-post-build-seven": {
      const observation = observe.branchObservation;
      return observation.kind === "post-build-next-slot" ? `NEXT[${observation.index}]` : "H+A+N";
    }
    case "cycle5-advanced": {
      const { observation } = observe;
      if (observation.kind === "relative-order") return `Order: ${observation.pieces.join(" / ")}`;
      if (observation.kind === "hidden-bag-piece") {
        return `Remaining piece: ${observation.knownRemainingBagPieces.join("")} (${observation.visibleCountFromThatSet} visible)`;
      }
      return `${observation.uiSlot ?? "New NEXT"}`;
    }
  }
}

const txPredicateText = {
  "to-iz-xyo": "[H,A]=[TO] · NEXT=[IZ]!XYO (X≠Y, X/Y≠O)",
  "ti-oz-sio": "H=T · A=I · NEXT=[OZ]!SIO",
  "tz-oi-iox": "H=T · A=Z · NEXT=[OI]!IOX (X≠I/O)",
};

function predicateText(predicate: Exclude<OqbPredicate, { kind: "sequence-condition" }>): string {
  switch (predicate.kind) {
    case "piece-visible": return `${predicate.piece} visible`;
    case "piece-in": return predicate.pieces.join(" / ");
    case "relative-order": return `${predicate.before} → ${predicate.after}`;
    case "cycle8-post-build": return txPredicateText[predicate.predicate];
    case "never": return "Match";
  }
}

export function checkpointBranches(
  checkpoint: OqbCheckpoint, refForms: RefForms, structuredConditions?: readonly string[],
): DictionaryBranch[] {
  const { observe, branches, fallback } = checkpoint;
  const result = branches.map((branch, index) => displayBranch(
    branch.when.kind === "sequence-condition" ? structuredConditions![index]! : predicateText(branch.when), branch, refForms,
  ));
  if (fallback) result.push(displayBranch(
    observe.kind === "cycle4-visible-following-bag" ? "Neither visible" : "Otherwise", fallback, refForms,
  ));
  return result;
}

function displayBranch(condition: string, { outcome }: OqbBranchOutcome, refForms: RefForms): DictionaryBranch {
  switch (outcome.kind) {
    case "setups": {
      const branch: DictionaryBranch = { condition, forms: refForms(outcome.refs) };
      const post = outcome.postCheckpoint;
      if (post?.observe.kind === "cycle5-advanced") {
        const label = observationLabel(post.observe);
        branch.children = checkpointBranches(post, refForms).map(child => ({ ...child, condition: `${label} · ${child.condition}` }));
      }
      return branch;
    }
    case "place-piece": {
      const { piece, cells, resultingPieceCount } = outcome;
      return {
        condition,
        forms: [{ id: "action", cycle: 5, family: "action", displayName: `${piece} placement`,
          pieceSignature: [piece], placements: [{ id: "action", piece, cells: [...cells] }],
          difficulty: 1, reviewStatus: "reviewed" }],
        note: `Add ${piece} → ${resultingPieceCount}P`,
      };
    }
    case "solve-from-precondition": return { condition, forms: [], note: "Solve PC from this field" };
    case "unresolved": return { condition, forms: [] };
  }
}

import { strictEqual } from "node:assert";
import { expect, it } from "vitest";
import { PIECES, type Piece } from "../../../engine/types";
import { cycle2QueueContext } from "../../cycle2Context";
import { cycle3QueueContext } from "../../cycle3Context";
import { mirrorPiece } from "../../mirror";
import { readOqbObservation } from "../../oqb/observations";
import { conditionMatches, type PolicyCondition, type SetupSelectionRule } from "../../policy";
import type { SetupQuery } from "../../query";
import { promotedRegistry } from "../../registry/promoted";
import { queueViewFor } from "../../view/queueView";
import type { QueueView } from "../../view/types";
import { evaluateCondition, resolveWindow } from "../evaluateCondition";
import type { OqbBranchOutcome } from "../oqbIr";
import type { QueueCondition } from "../queueCondition";
import type { StructuredAnnotationRule } from "../selectionIr";
import { convertStructured } from "./structured";

type Windows = QueueView["windows"];
type Counts = { observed: number; unobservable: number };

const bundles = promotedRegistry().flatMap((bundle) =>
  bundle.kind === "structured" ? [{ bundle, compiled: convertStructured(bundle) }] : []);

it("preserves ordered rule, preference, staged target, and build-constraint data", () => {
  for (const { bundle, compiled } of bundles) {
    expect(compiled.entries).toEqual([]);
    if (!bundle.policy) {
      expect(compiled.structured).toBeUndefined();
      continue;
    }
    const { annotations, initialEligibility, continuationOnlySetupIds, buildConstraints } = compiled.structured!;
    const rules = bundle.policy.selectionRules;
    expect(annotations.map(({ id }) => id)).toEqual(rules.map(({ id }) => id));
    expect(buildConstraints).toStrictEqual(bundle.policy.buildConstraints);
    expect(initialEligibility?.map(({ when: _, ...data }) => data)).toStrictEqual(
      rules.flatMap(({ initialEligibility, preconditionSetupIds, candidateSetupIds }) => initialEligibility ? [{
        setupIds: preconditionSetupIds ?? candidateSetupIds,
        requiresUnbuildableSetupIds: initialEligibility.requiresUnbuildableSetupIds,
      }] : []),
    );
    expect(continuationOnlySetupIds).toEqual(rules.flatMap((rule) =>
      bundle.cycle === 3 && rule.observation.runtimeSource && rule.preconditionSetupIds?.length ? [
        ...rule.branches.flatMap((branch) => branch.continuationSetupIds ?? []),
        ...(rule.default?.continuationSetupIds ?? []),
      ] : []));

    for (const [index, rule] of rules.entries()) {
      const annotation = annotations[index];
      const { length, runtimeSource } = rule.observation;
      expect(annotation.observation).toEqual(runtimeSource ? "after-checkpoint"
        : bundle.cycle === 2 ? { base: "following-bag", length }
          : bundle.cycle === 3 ? { base: "new-bag", length }
            : "not-observed");
      expect(annotation.requiresHold).toBe(bundle.cycle === 2 && !runtimeSource ? true : undefined);
      expect(annotation.candidateSetupIds).toStrictEqual(rule.candidateSetupIds);
      expect(annotation.branches.map(({ when: _, ...choice }) => choice)).toStrictEqual(rule.branches.map((branch) => ({
        id: branch.id, preferSetupIds: branch.preferSetupIds, solveRate: branch.resultMetrics?.solveRate,
      })));
      expect(annotation.fallback).toStrictEqual(rule.default ? {
        preferSetupIds: rule.default.preferSetupIds, solveRate: rule.default.resultMetrics?.solveRate,
      } : undefined);

      if (bundle.cycle !== 3 || !runtimeSource || !rule.preconditionSetupIds?.length) {
        expect(annotation.then).toBeUndefined();
        continue;
      }
      const { id, initial, sourceOrder, checkpoint } = annotation.then!;
      expect({ id, sourceOrder }).toEqual({ id: rule.id, sourceOrder: index });
      expect(initial.map(({ setupId }) => setupId)).toEqual(rule.preconditionSetupIds);
      expect(checkpoint.observe).toEqual({ kind: "cycle3-visible-next-tail", length });
      expect(checkpoint.branches.map((branch) => [branch.id, outcomeData(branch)])).toEqual(
        rule.branches.map((branch) => [branch.id, stagedData(branch)]),
      );
      expect(checkpoint.fallback && [checkpoint.fallback.id, outcomeData(checkpoint.fallback)]).toEqual(
        rule.default && ["default", stagedData(rule.default)],
      );
    }
  }
  console.info(`structured converter: ${bundles.length} registry routes; ${
    new Set(bundles.flatMap(({ bundle }) => bundle.policy ? [bundle.policy] : [])).size
  } distinct registry policy objects`);
});

it("matches legacy branch conditions on every full and shorter window, before and after checkpoints", () => {
  const counts: Record<string, Counts> = {};
  const authoredOnly = { observed: 0, unobservable: 0 };
  for (const { bundle, compiled } of bundles) {
    for (const [index, rule] of (bundle.policy?.selectionRules ?? []).entries()) {
      const annotation = compiled.structured!.annotations[index];
      const { length, runtimeSource } = rule.observation;
      const group = `cycle-${bundle.cycle}${runtimeSource ? "-staged" : ""}`;
      const count = counts[group] ??= { observed: 0, unobservable: 0 };
      checkBranches(rule, annotation, {}, undefined, count);

      for (let width = 0; width <= length; width++) {
        for (const pieces of sequences(width)) {
          if (bundle.cycle === 2) {
            for (const hold of ["I", null] as const) {
              const next: Piece[] = hold ? ["S", "Z", ...pieces] : ["I", "S", "Z", ...pieces];
              const query: SetupQuery = { cycle: 2, hold, active: "T", next, board: [] };
              const windows = liveConditionInputs(annotation, queueViewFor(query)!.windows);
              const prefix = cycle2QueueContext(query)!.policyPrefix;
              checkBranches(rule, annotation, windows, prefix?.slice(0, length), count);
            }
          } else if (runtimeSource) {
            const next: Piece[] = width < length ? pieces : ["I", ...pieces];
            checkBranches(rule, annotation, liveConditionInputs(annotation, { next }), undefined, count);
            const checkpoint = annotation.then!.checkpoint;
            const prefix = next.length < length ? undefined : next.slice(-length);
            for (const mirror of [false, true]) {
              const query: SetupQuery = { cycle: 3, hold: "T", active: "L", next, board: [] };
              const reading = readOqbObservation(checkpoint.observe, query, mirror);
              const windows = "source" in reading && reading.source.kind === "sequence"
                ? { next: reading.source.pieces } : {};
              checkBranches(rule, annotation, windows, mirror ? prefix?.map(mirrorPiece) : prefix, count);
            }
          } else if (bundle.cycle === 3) {
            checkBranches(rule, annotation, { "new-bag": pieces }, width === length ? pieces : undefined, count);
          } else {
            const windows = { "following-bag": pieces };
            checkBranches(rule, annotation, liveConditionInputs(annotation, windows), undefined, count);
            if (width === length) checkBranches(rule, annotation, windows, pieces, authoredOnly);
          }
        }
      }
    }
  }
  console.info("structured branch conditions:", JSON.stringify(counts), "authored-only:", authoredOnly.observed);
});

it("matches legacy Cycle 3 eligibility on every slice and on every inferred-last bag", () => {
  const eligibility = { observed: 0, unobservable: 0 };
  const inferred = { bags: 0, branches: 0, eligibility: 0 };
  for (const { bundle, compiled } of bundles) {
    if (bundle.cycle !== 3 || !bundle.policy?.selectionRules.length) continue;
    const { annotations, initialEligibility } = compiled.structured!;
    const eligibleRules = bundle.policy.selectionRules.flatMap((rule) => rule.initialEligibility ? [rule.initialEligibility] : []);

    for (const [index, rule] of eligibleRules.entries()) {
      const { length } = rule.observation;
      const condition = initialEligibility![index].when;
      checkCondition(rule.when, condition, {}, undefined, `eligibility ${index}`, eligibility);
      for (let width = 0; width <= length; width++) {
        for (const pieces of sequences(width)) {
          for (const reflect of [false, true]) {
            checkCondition(rule.when, condition, { "new-bag": pieces },
              width === length ? pieces : undefined, `eligibility ${index}`, eligibility, reflect);
          }
        }
      }
    }

    for (const [active, ...next] of sequences(6, [], true)) {
      const query: SetupQuery = { cycle: 3, hold: bundle.route!.classKey as Piece, active, next, board: [] };
      const { policyPrefix } = cycle3QueueContext(query)!;
      const { windows } = queueViewFor(query)!;
      strictEqual(windows["new-bag"]?.join(""), policyPrefix.join(""));
      inferred.bags++;
      for (const [index, rule] of bundle.policy.selectionRules.entries()) {
        if (rule.observation.runtimeSource) continue;
        const count = { observed: 0, unobservable: 0 };
        checkBranches(rule, annotations[index], windows, policyPrefix.slice(0, rule.observation.length), count);
        inferred.branches += count.observed;
      }
      for (const [index, rule] of eligibleRules.entries()) {
        const count = { observed: 0, unobservable: 0 };
        for (const reflect of [false, true]) {
          checkCondition(rule.when, initialEligibility![index].when, windows,
            policyPrefix.slice(0, rule.observation.length), `inferred eligibility ${index}`, count, reflect);
        }
        inferred.eligibility += count.observed;
      }
    }
  }
  console.info("structured initial eligibility:", JSON.stringify(eligibility), "inferred-last:", JSON.stringify(inferred));
});

function liveConditionInputs(rule: StructuredAnnotationRule, windows: Windows): Windows {
  if (typeof rule.observation === "string"
    || (rule.requiresHold && !resolveWindow(windows, { base: "hold", length: 1 }))) return {};
  return windows;
}

function checkBranches(
  rule: SetupSelectionRule, annotation: StructuredAnnotationRule, windows: Windows,
  prefix: Piece[] | undefined, counts: Counts,
) {
  for (const [index, branch] of rule.branches.entries()) {
    checkCondition(branch.when, annotation.branches[index].when, windows, prefix, branch.id, counts);
  }
}

function checkCondition(
  legacy: PolicyCondition, condition: QueueCondition, windows: Windows, prefix: Piece[] | undefined,
  label: string, counts: Counts, reflect = false,
) {
  const expected = prefix === undefined ? "unobservable"
    : conditionMatches(legacy, reflect ? prefix.map(mirrorPiece) : prefix) ? "matched" : "not-matched";
  strictEqual(evaluateCondition(condition, windows, { reflect }), expected,
    `${label} / ${prefix?.join("") ?? "(unobserved)"} / reflected=${reflect}`);
  counts[prefix === undefined ? "unobservable" : "observed"]++;
}

function* sequences(width: number, prefix: Piece[] = [], distinct = false): Generator<Piece[]> {
  if (prefix.length === width) {
    yield prefix;
    return;
  }
  for (const piece of PIECES) {
    if (!distinct || !prefix.includes(piece)) yield* sequences(width, [...prefix, piece], distinct);
  }
}

function outcomeData({ outcome, instruction }: OqbBranchOutcome) {
  return [outcome.kind, outcome.kind === "setups" ? outcome.refs.map(({ setupId }) => setupId) : [], instruction];
}

function stagedData({ stagedAction, continuationSetupIds, instruction }: NonNullable<SetupSelectionRule["default"]>) {
  return [stagedAction === "extend-setup" ? "setups" : stagedAction ?? "unresolved", continuationSetupIds ?? [], instruction];
}

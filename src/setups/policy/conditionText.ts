import type { PatternPart, QueueCondition, QueueConditionText } from "./queueCondition";

export function renderConditionText(text: QueueConditionText): string {
  switch (text.format) {
    case "structured": return structuredText(text.condition);
    case "cycle5-pattern": {
      const scope = text.condition.window.base === "visible-seven" ? "H+A+N" : "Next bag (5)";
      return `${scope}: ${patternText(text.condition)}`;
    }
    case "cycle8-tx": return txText(text.condition.of);
  }
}

function structuredText(condition: QueueCondition): string {
  switch (condition.op) {
    case "prefix-in": return `Prefix: ${condition.values.join(" / ")}`;
    case "multiset":
    case "contains": return `Contains: ${condition.pieces.join(" / ")}`;
    case "before": return `Order: ${condition.a} → ${condition.b}`;
    case "all": return condition.of.map(structuredText).join(" AND ");
    case "any": return condition.of.map(structuredText).join(" OR ");
    case "not": return `NOT (${structuredText(condition.of)})`;
    case "pattern": return patternText(condition);
    case "always": return "";
  }
}

function patternText({ parts, excludes }: Extract<QueueCondition, { op: "pattern" }>): string {
  const body = (parts: readonly PatternPart[]) => parts.map(({ kind, symbols }) => {
    const pieces = symbols.join("");
    return kind === "permutation" ? `[${pieces}]!` : pieces;
  }).join("");
  return body(parts) + (excludes?.length ? ` (except: ${excludes.map(body).join(" / ")})` : "");
}

function txText(operands: readonly QueueCondition[]): string {
  let hold: string | undefined;
  let permutation: string | undefined;
  let following = "";
  for (const operand of operands) {
    if (operand.op === "prefix-in") {
      if (operand.window.base === "hold") hold = operand.values.join(" / ");
      if (operand.window.base === "next") following = operand.values.join(" / ");
    }
    if (operand.op === "multiset" && operand.window.base === "active-next") {
      permutation = operand.pieces.join("");
    }
  }
  if (hold === undefined || permutation === undefined) {
    throw new Error("Cycle 8 Tx condition text requires HOLD and an ACTIVE+NEXT permutation.");
  }
  return `HOLD ${hold} · [${permutation}]!${following}`;
}

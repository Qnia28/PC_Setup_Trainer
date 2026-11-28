import { PIECES, type Piece } from "../engine/types";

/**
 * Practice-only queue expressions.
 *
 * The syntax follows the sfinder pattern notation (`TOLJZ`, `[TOLJZ]!`,
 * `T,[OLJZ]!`, `[TOLJ]p2`, `*p5`) with two practice extensions:
 *
 * - `/` separates the starting bag remainder from one optional next bag;
 * - bracket pools may repeat a piece. This is intentionally confined to this
 *   module: practice expressions are never written to setup, policy, solver or
 *   sfinder inputs, where duplicated bracket pools are not valid notation.
 */

export type PracticeDisplayCycle = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type PracticeToken =
  | { kind: "fixed"; pieces: Piece[] }
  | { kind: "pick"; pool: Piece[]; count: number };

export interface PracticeExpression {
  /** Starting bag remainder after duplicate-HOLD normalization. */
  start: PracticeToken[];
  startCount: number;
  /** Optional explicitly constrained next bag; unspecified pieces are shuffled in. */
  next: PracticeToken[] | null;
  /** Piece moved to HOLD by the duplicate rule (`[ILLJS]!` -> `L,[ILJS]!`). */
  duplicateHold: Piece | null;
  /** Normal cycle implied by the starting piece count; 7 means Cycle 1 or 8. */
  countCycle: Exclude<PracticeDisplayCycle, 8>;
}

export class PracticeExpressionError extends Error {}

/** Starting minos required by each normal cycle (HOLD + ACTIVE + NEXT of the current bag). */
export const PRACTICE_START_COUNT: Readonly<Record<Exclude<PracticeDisplayCycle, 8>, number>> = {
  1: 7,
  2: 4,
  3: 1,
  4: 5,
  5: 2,
  6: 6,
  7: 3,
};

const CYCLE_BY_START_COUNT: Readonly<Record<number, Exclude<PracticeDisplayCycle, 8>>> = {
  1: 3,
  2: 5,
  3: 7,
  4: 2,
  5: 4,
  6: 6,
  7: 1,
};

function isPiece(value: string): value is Piece {
  return (PIECES as readonly string[]).includes(value);
}

function tokenCount(token: PracticeToken): number {
  return token.kind === "fixed" ? token.pieces.length : token.count;
}

function parseSuffix(text: string, index: number, poolSize: number): { count: number; end: number } {
  if (text[index] === "!") return { count: poolSize, end: index + 1 };
  if (text[index] === "P") {
    const digits = /^\d+/.exec(text.slice(index + 1))?.[0];
    if (!digits) throw new PracticeExpressionError("Write a number after p, for example [TOLJ]p2.");
    const count = Number(digits);
    if (count < 1 || count > poolSize) {
      throw new PracticeExpressionError(`p${count} must be between 1 and ${poolSize} for that group.`);
    }
    return { count, end: index + 1 + digits.length };
  }
  return { count: 1, end: index };
}

function parseTokens(text: string): PracticeToken[] {
  const tokens: PracticeToken[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    if (char === ",") {
      index += 1;
      continue;
    }
    if (isPiece(char)) {
      const last = tokens[tokens.length - 1];
      if (last?.kind === "fixed" && text[index - 1] !== ",") last.pieces.push(char);
      else tokens.push({ kind: "fixed", pieces: [char] });
      index += 1;
      continue;
    }
    if (char === "[") {
      const close = text.indexOf("]", index + 1);
      if (close < 0) throw new PracticeExpressionError("Close the bracket with ].");
      const body = text.slice(index + 1, close);
      if (!body) throw new PracticeExpressionError("Brackets must contain at least one mino.");
      const pool = [...body];
      if (pool.some((piece) => !isPiece(piece))) {
        throw new PracticeExpressionError("Use only I, J, L, O, S, T, and Z inside brackets.");
      }
      const suffix = parseSuffix(text, close + 1, pool.length);
      tokens.push({ kind: "pick", pool: pool as Piece[], count: suffix.count });
      index = suffix.end;
      continue;
    }
    if (char === "*") {
      const suffix = parseSuffix(text, index + 1, PIECES.length);
      tokens.push({ kind: "pick", pool: [...PIECES], count: suffix.count });
      index = suffix.end;
      continue;
    }
    throw new PracticeExpressionError(`Unexpected "${char}". Use minos, [ ]!, [ ]pN, *, commas and /.`);
  }
  return tokens;
}

function pieceCounts(pieces: readonly Piece[]): Map<Piece, number> {
  const counts = new Map<Piece, number>();
  for (const piece of pieces) counts.set(piece, (counts.get(piece) ?? 0) + 1);
  return counts;
}

/** `[ILLJS]!` keeps the doubled L in HOLD and shuffles the rest, i.e. `L,[ILJS]!`. */
function applyDuplicateHold(tokens: PracticeToken[]): { tokens: PracticeToken[]; hold: Piece | null } {
  const first = tokens[0];
  if (!first || first.kind !== "pick" || first.count !== first.pool.length) return { tokens, hold: null };
  const counts = [...pieceCounts(first.pool).entries()];
  const doubled = counts.filter(([, count]) => count === 2);
  if (doubled.length !== 1 || counts.some(([, count]) => count > 2)) return { tokens, hold: null };
  const hold = doubled[0]![0];
  const pool = [...first.pool];
  pool.splice(pool.indexOf(hold), 1);
  return {
    tokens: [{ kind: "fixed", pieces: [hold] }, { kind: "pick", pool, count: pool.length }, ...tokens.slice(1)],
    hold,
  };
}

function validateNextBag(tokens: PracticeToken[]): void {
  const wildcard = tokens.some((token) => token.kind === "pick" && token.pool.length === PIECES.length
    && PIECES.every((piece) => token.pool.includes(piece)));
  if (wildcard && tokens.length > 1) throw new PracticeExpressionError("In the next bag, * must be used alone.");
  const letters = tokens.flatMap((token) => token.kind === "fixed" ? token.pieces : token.pool);
  if (!wildcard && new Set(letters).size !== letters.length) {
    throw new PracticeExpressionError("The next bag cannot repeat a mino.");
  }
  if (tokens.reduce((sum, token) => sum + tokenCount(token), 0) > 7) {
    throw new PracticeExpressionError("The next bag has at most 7 minos.");
  }
}

export function parsePracticeExpression(input: string): PracticeExpression {
  const text = input.toUpperCase().replace(/\s+/g, "");
  if (!text) throw new PracticeExpressionError("Enter a queue expression, for example [TOLJZ]!.");
  const parts = text.split("/");
  if (parts.length > 2) throw new PracticeExpressionError("Use / only once, before the next bag.");
  const parsedStart = parseTokens(parts[0]!);
  const startCount = parsedStart.reduce((sum, token) => sum + tokenCount(token), 0);
  if (startCount < 1 || startCount > 7) {
    throw new PracticeExpressionError(`The starting queue needs 1 to 7 minos (found ${startCount}).`);
  }
  let next: PracticeToken[] | null = null;
  if (parts.length === 2) {
    next = parseTokens(parts[1]!);
    if (next.length === 0) throw new PracticeExpressionError("Write the next bag after /, or remove /.");
    validateNextBag(next);
  }
  const { tokens: start, hold } = applyDuplicateHold(parsedStart);
  return { start, startCount, next, duplicateHold: hold, countCycle: CYCLE_BY_START_COUNT[startCount]! };
}

// ---------------------------------------------------------------------------
// Seeded realization
// ---------------------------------------------------------------------------

export interface PracticeRandom {
  next(): number;
}

export function createPracticeRandom(seed: string): PracticeRandom {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    state ^= seed.charCodeAt(i);
    state = Math.imul(state, 16777619);
  }
  state = state >>> 0 || 0x6d2b79f5;
  return {
    next() {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      state >>>= 0;
      return state / 4294967296;
    },
  };
}

function shuffled<T>(values: readonly T[], random: PracticeRandom): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random.next() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function realizeTokens(tokens: readonly PracticeToken[], random: PracticeRandom): Piece[] {
  return tokens.flatMap((token) => token.kind === "fixed"
    ? token.pieces
    : shuffled(token.pool, random).slice(0, token.count));
}

export interface RealizedPracticeQueue {
  start: Piece[];
  /** Seven-piece bag following the start, or null when it is left to the seeded generator. */
  nextBag: Piece[] | null;
}

export function realizePracticeQueue(expression: PracticeExpression, seed: string): RealizedPracticeQueue {
  const random = createPracticeRandom(`${seed}:practice-queue`);
  const start = realizeTokens(expression.start, random);
  if (!expression.next) return { start, nextBag: null };
  const head = realizeTokens(expression.next, random);
  const rest = shuffled(PIECES.filter((piece) => !head.includes(piece)), random);
  return { start, nextBag: [...head, ...rest] };
}

/** One piece exactly doubled and one exactly missing: the Cycle 8 replacement form. */
export function isReplacementSeven(pieces: readonly Piece[]): boolean {
  if (pieces.length !== 7) return false;
  const counts = pieceCounts(pieces);
  const values = PIECES.map((piece) => counts.get(piece) ?? 0);
  return values.filter((count) => count === 2).length === 1
    && values.filter((count) => count === 0).length === 1
    && values.every((count) => count <= 2);
}

export function hasDuplicatePiece(pieces: readonly Piece[]): boolean {
  return new Set(pieces).size !== pieces.length;
}

/** Cycle 2 has setup data for a start with exactly one duplicated pair. */
function lacksDuplicateSetups(cycle: PracticeDisplayCycle, pieces: readonly Piece[]): boolean {
  return hasDuplicatePiece(pieces) && !(cycle === 2 && new Set(pieces).size === pieces.length - 1);
}

// ---------------------------------------------------------------------------
// Expression description
// ---------------------------------------------------------------------------

/** Starting multiset when it does not depend on random picks; otherwise null. */
function fixedStartPieces(expression: PracticeExpression): Piece[] | null {
  const pieces: Piece[] = [];
  for (const token of expression.start) {
    if (token.kind === "fixed") pieces.push(...token.pieces);
    else if (token.count === token.pool.length) pieces.push(...token.pool);
    else return null;
  }
  return pieces;
}

export interface PracticeExpressionSummary {
  cycle: PracticeDisplayCycle;
  hold: Piece | null;
  /** Necessary limitation shown beside the input. */
  notice?: string;
}

export function summarizePracticeExpression(expression: PracticeExpression): PracticeExpressionSummary {
  const pieces = fixedStartPieces(expression);
  const first = expression.start[0];
  const fixedHead = first?.kind === "fixed" ? first.pieces[0]! : null;
  if (expression.countCycle === 1) {
    if (pieces && isReplacementSeven(pieces)) return { cycle: 8, hold: fixedHead };
    if (pieces && hasDuplicatePiece(pieces)) {
      return { cycle: 1, hold: fixedHead, notice: "Duplicate minos: no setup recommendation." };
    }
    if (!pieces) return { cycle: 1, hold: null, notice: "A duplicate pick starts as PC# 8 with HOLD." };
    return { cycle: 1, hold: null };
  }
  const hold = expression.startCount === 1 || fixedHead ? fixedHead : null;
  if (pieces && lacksDuplicateSetups(expression.countCycle, pieces)) {
    return { cycle: expression.countCycle, hold, notice: "Duplicate minos: no setup recommendation." };
  }
  return { cycle: expression.countCycle, hold };
}

// ---------------------------------------------------------------------------
// Basic form <-> expression
// ---------------------------------------------------------------------------

export type PracticeOrder = "sequential" | "random";

export interface PracticeBasicInput {
  cycle: Exclude<PracticeDisplayCycle, 8>;
  queue: string;
  order: PracticeOrder;
}

export type PracticeBasicValidation =
  | { ok: true; expression: string; hint: string }
  | { ok: false; error: string };

export function normalizeBasicQueue(queue: string): string {
  return queue.toUpperCase().replace(/[\s,]+/g, "");
}

export function basicQueuePlaceholder(cycle: Exclude<PracticeDisplayCycle, 8>): string {
  return cycle === 1 ? "Blank or 7 minos" : `Enter ${PRACTICE_START_COUNT[cycle]} minos`;
}

export function validatePracticeBasic(input: PracticeBasicInput): PracticeBasicValidation {
  const queue = normalizeBasicQueue(input.queue);
  const required = PRACTICE_START_COUNT[input.cycle];
  if (!queue) {
    return { ok: true, expression: `*p${required}`, hint: `Random PC# ${input.cycle} queue.` };
  }
  if ([...queue].some((piece) => !isPiece(piece))) {
    return { ok: false, error: "Use only I, J, L, O, S, T, and Z." };
  }
  if (queue.length !== required) {
    return {
      ok: false,
      error: `PC# ${input.cycle} needs ${required} mino${required === 1 ? "" : "s"} (${queue.length} entered).`,
    };
  }
  const expression = input.order === "random" && queue.length > 1 ? `[${queue}]!` : queue;
  const pieces = [...queue] as Piece[];
  let hint = `PC# ${input.cycle}`;
  if (input.cycle === 1 && isReplacementSeven(pieces)) hint = "PC# 8 (one duplicate mino starts in HOLD)";
  else if (lacksDuplicateSetups(input.cycle, pieces)) hint += " · Duplicate minos: no setup recommendation";
  return { ok: true, expression, hint: `${hint}.` };
}

/** Maps an expression back to the basic form when it has an exact basic equivalent. */
export function practiceBasicFromExpression(input: string): PracticeBasicInput | null {
  const text = input.toUpperCase().replace(/\s+/g, "");
  let queue: string;
  let order: PracticeOrder;
  let match: RegExpExecArray | null;
  if ((match = /^\*P([1-7])$/.exec(text))) {
    const cycle = CYCLE_BY_START_COUNT[Number(match[1])]!;
    return { cycle, queue: "", order: "random" };
  }
  if ((match = /^([IJLOSTZ]{1,7})$/.exec(text))) {
    queue = match[1]!;
    order = "sequential";
  } else if ((match = /^\[([IJLOSTZ]{1,7})\]!$/.exec(text))) {
    queue = match[1]!;
    order = "random";
  } else if ((match = /^([IJLOSTZ]),?\[([IJLOSTZ]{1,6})\]!$/.exec(text))
    && match[2]!.includes(match[1]!)
    && pieceCounts([...match[2]!] as Piece[]).get(match[1] as Piece) === 1
    && [...pieceCounts([...match[2]!] as Piece[]).values()].every((count) => count === 1)) {
    // `L,[ILJS]!` is the explicit form of the basic random queue `LILJS`.
    queue = `${match[1]}${match[2]}`;
    order = "random";
  } else {
    return null;
  }
  return { cycle: CYCLE_BY_START_COUNT[queue.length]!, queue, order };
}

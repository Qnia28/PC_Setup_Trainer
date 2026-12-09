import { calculateCover } from './batch-cover-feature.mjs';
import { calculateCoverPercent } from './batch-cover-percent-feature.mjs';
import { calculateCongruent, calculateCongruentCover } from './batch-congruent-feature.mjs';
import { pcSolver } from './batch-setup.mjs';
import { retryableLoader } from './promise-utils.mjs';

const fourLineSolver = retryableLoader(() => pcSolver(4));

export async function runBatchWorkerRequest({ kind, input }, emitProgress = null) {
  const ready = emitProgress && (() => {
    emitProgress('wasm-ready');
    emitProgress('solve');
  });
  const encode = emitProgress && (() => emitProgress('encode'));
  switch (kind) {
    case 'cover': return calculateCover(input, ready, encode);
    case 'coverpercent':
      return calculateCoverPercent(input, (input?.clear ?? 4) === 4 ? fourLineSolver : undefined, ready, encode);
    case 'congruent': return calculateCongruent(input, undefined, ready, encode);
    case 'congruentcover': return calculateCongruentCover(input, ready, encode);
    default: throw new Error(`unknown batch request ${kind}`);
  }
}

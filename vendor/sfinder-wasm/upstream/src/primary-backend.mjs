// Initial automatic primary policy. Counts are measured AFTER the existing
// exact cardinality kernelization. This selector does not change Fast/exact
// quality classification, budgets, solver tolerances, or the cover objective.
import { PRIMARY_ROUTING_POLICIES, DEFAULT_PRIMARY_ROUTING_POLICY, normalizePrimary } from './cover-policies.mjs';

export function selectPrimaryBackendFromStats(stats, requested = 'auto', {ortoolsAvailable = true} = {}) {
  if (!['auto', 'rust', 'ortools', 'highs'].includes(requested)) {
    throw new RangeError('Invalid primary backend: ' + requested);
  }
  for (const key of ['cases', 'solutions', 'entries']) {
    if (!Number.isSafeInteger(stats[key]) || stats[key] < 0) {
      throw new RangeError('Invalid primary kernel statistic: ' + key);
    }
  }
  if (stats.cases === 0) return 'kernel';
  // Explicit requests are never changed by environment availability.
  if (requested !== 'auto') return requested;
  const t = PRIMARY_ROUTING_POLICIES[DEFAULT_PRIMARY_ROUTING_POLICY].cpSatPrimary;
  return stats.cases >= t.minCases
    && stats.solutions >= t.minSolutions
    && stats.entries >= t.minEntries ? (ortoolsAvailable ? 'ortools' : 'highs') : 'rust';
}

export function selectPrimaryBackend(kernel, requested = 'auto', availability = {}) {
  return selectPrimaryBackendFromStats({
    cases: kernel.cases.length,
    solutions: kernel.solutionIds.length,
    entries: kernel.entryCount ?? kernel.cases.reduce((n, row) => n + row.length, 0),
  }, requested, availability);
}

export function rustQualityCoverBackend(primaryBackend) {
  return primaryBackend === 'rust' ? 'rust' : `${primaryBackend}+rust`;
}

export { normalizePrimary };

export function primaryRequest({ primary = 'auto' } = {}) {
  return normalizePrimary(primary);
}

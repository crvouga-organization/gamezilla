import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import {
  getSystemRegistry,
  type SystemCore,
} from '@platform/test-runtime-shared/registry';
import type { ProductHarness } from './harness';

const STEP_CLAIMS: readonly Omit<
  SystemInvariant<ProductHarness>,
  'needs' | 'trust' | 'timing'
>[] = [
  {
    id: 'app.no-error-screen',
    property: 'noErrorBoundary',
    contract: 'No device ever falls back to the fatal error screen.',
    domain: 'ui',
    guarantee: 'safety',
    scope: 'every device, after every step',
    severity: 'critical',
    evidence: 'the device and the error it shows',
    basis:
      'product/developer-tools/test-world-harness/src/define-product-system.ts',
  },
  {
    id: 'app.account-menu-stays-in-reach',
    property: 'globalActionMenuAlwaysVisible',
    contract:
      'The account menu, or the top bar of a space, is always on screen.',
    domain: 'ui',
    guarantee: 'safety',
    scope: 'the device in use, after every step',
    severity: 'high',
    evidence: 'the device and where it is',
    basis:
      'product/developer-tools/test-world-harness/src/define-product-system.ts',
  },
  {
    id: 'app.search-answers',
    property: 'searchDoesNotHang',
    contract: 'A search always ends in results, nobody, or a reason.',
    domain: 'ui',
    guarantee: 'liveness',
    scope: 'the device in use, after every step',
    severity: 'medium',
    evidence: 'the device whose search is still loading',
    basis: 'product/search/search-harness/src/search-properties.ts',
  },
  {
    id: 'app.next-puzzle-differs',
    property: 'nextPuzzleDifferent',
    contract: 'Moving on to the next puzzle shows another puzzle.',
    domain: 'gameplay',
    guarantee: 'safety',
    scope: 'a device that moves on from a puzzle',
    severity: 'medium',
    evidence: 'the puzzle before and after',
    basis: 'product/games/chess/chess-puzzle-harness/src/chess-properties.ts',
  },
];

export function productInvariants(
  system: SystemCore<ProductHarness, unknown>
): readonly SystemInvariant<ProductHarness>[] {
  const properties = new Set(
    getSystemRegistry(system).properties.map(({ name }) => name)
  );
  return STEP_CLAIMS.filter(
    ({ property }) => property !== undefined && properties.has(property)
  ).map((claim) => ({
    ...claim,
    timing: 'step',
    needs: [],
    trust: 'proven',
  }));
}

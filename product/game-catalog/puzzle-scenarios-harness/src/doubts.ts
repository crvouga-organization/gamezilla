import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';

export type Doubt<About extends string> = {
  readonly about: About;
  readonly claim: string;
  readonly evidence: string;
};

export type Contract<About extends string> = {
  readonly about: About;
  readonly id: string;
  readonly contract: string;
  readonly evidence: string;
  readonly basis: string;
  readonly trust: 'proven' | 'provisional';
};

type Doubtful<About extends string> = {
  readonly doubts: readonly Doubt<About>[];
};

export function doubtInvariant<About extends string, S extends Doubtful<About>>(
  { about, ...contract }: Contract<About>,
  scope: string
): SystemInvariant<S> {
  return {
    ...contract,
    domain: 'gameplay',
    guarantee: 'safety',
    severity: 'high',
    scope,
    timing: 'step',
    needs: [],
    check: ({ surface }) => {
      const found = surface.doubts.find((doubt) => doubt.about === about);
      if (found !== undefined)
        throw new BrokenContract(found.claim, found.evidence);
    },
  };
}

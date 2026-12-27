import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';

type Recovery<S> = Pick<
  SystemInvariant<S>,
  'id' | 'scope' | 'contract' | 'basis' | 'evidence'
> & { readonly check: (surface: S) => void };

export function afterGameFault<S>({
  check,
  ...claim
}: Recovery<S>): SystemInvariant<S> {
  return {
    ...claim,
    domain: 'recovery',
    guarantee: 'recovery',
    timing: 'settled',
    severity: 'critical',
    trust: 'proven',
    needs: [],
    check: ({ surface, timeline }) => {
      const fired = timeline.some(({ sites, action }) =>
        sites?.[action]?.some((site) => site.fired)
      );
      if (fired) check(surface);
    },
  };
}

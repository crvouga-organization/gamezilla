import type { Decision } from '@platform/policy-shared/decision';
import { unlockCtaLabel } from './unlock-copy';
import { useUnlockRun, useUnlockTarget } from './unlock-run';

export type Unlock = {
  readonly label: (decision: Decision) => string | undefined;
  readonly run: (decision: Decision) => void;
};

export function useUnlock(): Unlock {
  const target = useUnlockTarget();
  const run = useUnlockRun(target);
  return {
    label: (decision) => unlockCtaLabel(target(decision)),
    run,
  };
}

import type { Decision } from '@platform/permissions-shared/decision';
import { unlockCtaLabel } from './unlock-copy';
import { useUnlockRun, useUnlockTarget } from './unlock-run';

export type Unlock = {
  readonly label: (decision: Decision) => string | undefined;
  readonly run: (decision: Decision) => void;
};

export function useUnlock(): Unlock {
  const target = useUnlockTarget();
  const run = useUnlockRun();
  return {
    label: (decision) => unlockCtaLabel(target(decision)),
    run,
  };
}

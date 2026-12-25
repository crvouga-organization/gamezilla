import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { type Accessor, createMemo } from 'solid-js';

const NO_DENIAL: Decision = { allowed: true, policyVersion: '' };

export function useOptionalDenialView(
  decision: Accessor<Decision | null>,
  testId: string
): Accessor<DenialView | undefined> {
  const view = useDenialView({
    get decision() {
      return decision() ?? NO_DENIAL;
    },
    testId,
  });
  return createMemo(() => (decision() === null ? undefined : view()));
}

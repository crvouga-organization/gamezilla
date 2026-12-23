import { useDenialView } from '@product/permissions-client/denial-surface';
import type { Decision } from '@platform/permissions-shared/decision';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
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

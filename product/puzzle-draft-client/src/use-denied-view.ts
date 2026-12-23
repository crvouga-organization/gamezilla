import { useDenialView } from '@product/permissions-client/denial-surface';
import type { Decision } from '@platform/permissions-shared/decision';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import type { Accessor } from 'solid-js';

const NOT_DENIED: Decision = { allowed: true, policyVersion: '' };

export function useDeniedView(props: {
  readonly decision: Decision | null;
  readonly testId?: string | undefined;
}): Accessor<DenialView | undefined> {
  const view = useDenialView({
    get decision() {
      return props.decision ?? NOT_DENIED;
    },
    get testId() {
      return props.testId;
    },
  });
  return () =>
    props.decision === null || props.decision.allowed ? undefined : view();
}

import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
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

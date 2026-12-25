import type { DenialView } from '@platform/ui-semantic-client/semantic-state';

export type DenialWayForward = {
  readonly body: string;
  readonly action?: DenialView['action'];
};

export function denialWithWayForward(
  denial: DenialView,
  forward: DenialWayForward
): DenialView {
  return {
    ...denial,
    body: denial.body ?? forward.body,
    action: denial.action ?? forward.action,
  };
}

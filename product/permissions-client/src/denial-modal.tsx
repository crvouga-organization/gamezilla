import type { Decision } from '@platform/permissions-shared/decision';
import type { StateSubject } from '@platform/ui-semantic-client/semantic-state';
import { Refusal } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { useDenialView } from './denial-surface';

export type DenialModalProps = {
  readonly decision: Decision;
  readonly visible: boolean;
  /** Closes the modal; the denial itself stands until its owner answers it. */
  readonly onDismiss: () => void;
  readonly subject?: StateSubject | undefined;
  /**
   * `data-testid` for spec / harness handles; the CTA is `<testId>-action`
   * and "Not now" is `<testId>-dismiss`.
   */
  readonly testId?: string;
};

/**
 * `DenialSurface` as an alert: a centered modal that says what was refused
 * and offers the configured way forward. Taking it closes the modal (so it
 * never covers where it leads); "Not now" closes it and changes nothing.
 * Resolves the `Decision` and renders `Refusal`.
 */
export function DenialModal(props: DenialModalProps): JSX.Element {
  const denial = useDenialView(props);
  return (
    <Refusal
      denial={denial()}
      visible={props.visible}
      onDismiss={() => props.onDismiss()}
    />
  );
}

import { useLingui } from '@platform/lingui-solid-client/macro';
import type { OperationOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  Action,
  type Operation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { useFriendRequestDecision } from './use-friend-request-decision';

type DecisionPillLabels = {
  idle: JSX.Element;
  loading: string;
  error: string;
};

function useDecisionPill(options: {
  decision: ReturnType<typeof useFriendRequestDecision>;
  operation: () => Promise<void>;
  labels: () => DecisionPillLabels;
  outcome: OperationOutcome;
}): Operation {
  return useOperation({
    operation: () => options.decision.run(options.operation),
    get disabled() {
      return options.decision.pending();
    },
    get labels() {
      return options.labels();
    },
    outcome: options.outcome,
  });
}

/**
 * A request's answer: Accept / Decline, the same two words the inbox and the
 * request modal use, so one decision reads alike everywhere.
 */
export function AcceptDeclinePills(props: {
  /** A row's trailing pair: small pills that keep to their labels. */
  compact?: boolean;
  onAccept: () => Promise<void>;
  onDecline: () => Promise<void>;
  acceptTestID?: string | undefined;
  declineTestID?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const decision = useFriendRequestDecision();
  const accept = useDecisionPill({
    decision,
    operation: () => props.onAccept(),
    labels: () => ({
      idle: t`Accept`,
      loading: t`Accepting…`,
      error: t`Couldn't accept`,
    }),
    outcome: 'friend-request-accepted',
  });
  const decline = useDecisionPill({
    decision,
    operation: () => props.onDecline(),
    labels: () => ({
      idle: t`Decline`,
      loading: t`Declining…`,
      error: t`Couldn't decline`,
    }),
    outcome: 'friend-request-declined',
  });
  const compact = (): boolean => props.compact === true;
  return (
    <Section purpose="decisions" scope={compact() ? 'item' : 'task'}>
      <Section purpose="decision" scope={compact() ? 'item' : 'task'}>
        <Action
          purpose="primary"
          scope={compact() ? 'item' : 'task'}
          operation={accept}
          dataSet={
            props.acceptTestID !== undefined
              ? { testid: props.acceptTestID }
              : undefined
          }
        />
      </Section>
      <Section purpose="decision" scope={compact() ? 'item' : 'task'}>
        <Action
          scope={compact() ? 'item' : 'task'}
          purpose="alternative"
          operation={decline}
          dataSet={
            props.declineTestID !== undefined
              ? { testid: props.declineTestID }
              : undefined
          }
        />
      </Section>
    </Section>
  );
}

export function SingleActionPill(props: {
  operation: () => Promise<void>;
  idle: JSX.Element;
  loading: string;
  error: string;
  alternative?: boolean;
  /**
   * A row's trailing control: the small outlined pill every row's single
   * action shares, whatever it does, so the rows end alike.
   */
  compact?: boolean;
  task?: 'invite';
  disabled?: boolean;
  outcome?: OperationOutcome;
  testID?: string | undefined;
}): JSX.Element {
  const labels = {
    get idle() {
      return props.idle;
    },
    get loading() {
      return props.loading;
    },
    get error() {
      return props.error;
    },
  };
  const mutation = useOperation({
    operation: () => props.operation(),
    labels,
    get disabled() {
      return props.disabled ?? false;
    },
    get outcome() {
      return props.outcome;
    },
  });
  const small = (): boolean => props.compact === true;
  return (
    <Action
      scope={small() ? 'item' : 'task'}
      purpose={small() || props.alternative ? 'alternative' : 'primary'}
      task={props.task}
      operation={mutation}
      dataSet={
        props.testID !== undefined ? { testid: props.testID } : undefined
      }
    />
  );
}

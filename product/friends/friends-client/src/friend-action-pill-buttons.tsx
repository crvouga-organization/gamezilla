import { useLingui } from '@platform/lingui-solid-client/macro';
import type { OperationOutcome } from '@platform/ui-semantic-client/semantic-action';
import {
  Action,
  type Operation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';

import type { JSX } from '@solidjs/web';
import { untrack } from 'solid-js';
import { useFriendRequestDecision } from './use-friend-request-decision';

type DecisionPillLabels = {
  idle: JSX.Element;
  loading: string;
  error: string;
};

function useDecisionPill(options: {
  decision: ReturnType<typeof useFriendRequestDecision>;
  available?: (() => boolean) | undefined;
  operation: () => Promise<void>;
  labels: () => DecisionPillLabels;
  outcome: OperationOutcome;
}): Operation {
  const allowed = () => options.available?.() !== false;
  return useOperation({
    operation: () =>
      allowed()
        ? options.decision.run(options.operation)
        : Promise.resolve('declined' as const),
    inlineError: options.available !== undefined,
    get disabled() {
      return options.decision.pending() || !allowed();
    },
    get labels() {
      return options.labels();
    },
    outcome: options.outcome,
  });
}

function RequestAnswer(props: {
  scope: 'item' | 'task';
  purpose: 'primary' | 'alternative';
  operation: Operation;
  name: string | undefined;
  testID: string | undefined;
}): JSX.Element {
  return (
    <Section purpose="decision" scope={props.scope}>
      <Action
        purpose={props.purpose}
        scope={props.scope}
        operation={props.operation}
        name={props.operation.phase() === 'loading' ? undefined : props.name}
        dataSet={
          props.testID !== undefined ? { testid: props.testID } : undefined
        }
      />
    </Section>
  );
}

type AcceptDeclineProps = {
  /** A row's trailing pair: small pills that keep to their labels. */
  compact?: boolean;
  /** The displayed, moderated name when several requests can appear together. */
  requester?: string | undefined;
  /** The inbox keeps the attempted answer and its failure in the request dialog. */
  inboxAnswerAvailable?: (choice: 'accept' | 'decline') => boolean;
  onAccept: () => Promise<void>;
  onDecline: () => Promise<void>;
  acceptTestID?: string | undefined;
  declineTestID?: string | undefined;
};

/** A request's answer, with the sender's name when several requests appear together. */
export function AcceptDeclinePills(props: AcceptDeclineProps): JSX.Element {
  const { t } = useLingui();
  const decision = useFriendRequestDecision();
  const available = untrack(() => props.inboxAnswerAvailable);
  const accept = useDecisionPill({
    decision,
    available: available && (() => available('accept')),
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
    available: available && (() => available('decline')),
    operation: () => props.onDecline(),
    labels: () => ({
      idle: t`Decline`,
      loading: t`Declining…`,
      error: t`Couldn't decline`,
    }),
    outcome: 'friend-request-declined',
  });
  const scope = () => (props.compact ? 'item' : 'task');
  return (
    <Section purpose="decisions" scope={scope()}>
      <RequestAnswer
        scope={scope()}
        purpose="primary"
        operation={accept}
        name={
          props.requester
            ? t`Accept friend request from ${props.requester}`
            : undefined
        }
        testID={props.acceptTestID}
      />
      <RequestAnswer
        scope={scope()}
        purpose="alternative"
        operation={decline}
        name={
          props.requester
            ? t`Decline friend request from ${props.requester}`
            : undefined
        }
        testID={props.declineTestID}
      />
    </Section>
  );
}

export function SingleActionPill(props: {
  operation: () => Promise<void>;
  idle: JSX.Element;
  name?: string | undefined;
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
      name={mutation.phase() === 'loading' ? undefined : props.name}
      dataSet={
        props.testID !== undefined ? { testid: props.testID } : undefined
      }
    />
  );
}

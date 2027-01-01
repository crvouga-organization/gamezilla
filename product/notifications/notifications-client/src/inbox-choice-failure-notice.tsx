import { useLingui } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import { useInboxCard } from './inbox-card-display';
import type {
  InboxChoiceFailure,
  InboxItemFailure,
} from './inbox-choice-failure';

export function useInboxChoiceFailureText(): (
  failure: InboxChoiceFailure
) => string {
  const { t } = useLingui();
  return (failure) => {
    if (failure === 'connection-missing')
      return t`That change needs a connection. Try again when you're back online.`;
    if (failure === 'refused')
      return t`That change wasn't made. The item may no longer be in your inbox.`;
    return t`That change wasn't made. Try again in a moment.`;
  };
}

export function InboxItemFailureNotice(props: {
  readonly failure: InboxItemFailure;
}): JSX.Element {
  const { t } = useLingui();
  const { shown, target } = useInboxCard(() => props.failure.item);
  const labels = {
    archive: () => t`Archive`,
    read: () => t`Mark as read`,
    mute: () => t`Mute turns`,
    unmute: () => t`Unmute turns`,
  };
  return (
    <InboxChoiceFailureNotice
      failure={props.failure.reason}
      choice={labels[props.failure.choice]()}
      subject={target() ?? shown().title}
      retry={() => void props.failure.retry()}
    />
  );
}

type NoticeProps = {
  readonly id?: string;
  readonly failure: InboxChoiceFailure | 'unconfirmed';
  readonly choice: string;
  readonly subject?: string | undefined;
  readonly retry?: (() => void) | undefined;
};

function useFailureMessage(props: NoticeProps) {
  const { t } = useLingui();
  return () => {
    const { choice, subject } = props;
    if (props.failure === 'unconfirmed' && subject)
      return t`Waiting for confirmation of “${choice}” for “${subject}”.`;
    if (props.failure === 'connection-missing')
      return subject
        ? t`${choice} needs a connection for “${subject}”.`
        : t`${choice} needs a connection.`;
    if (props.failure === 'refused')
      return subject
        ? t`${choice} is no longer available for “${subject}”.`
        : t`The inbox refused “${choice}”.`;
    return subject
      ? t`${choice} failed for “${subject}”.`
      : t`${choice} failed.`;
  };
}

export function InboxChoiceFailureNotice(props: NoticeProps): JSX.Element {
  const { t } = useLingui();
  const text = useFailureMessage(props);
  const action = () => {
    const { choice, retry } = props;
    return retry && { label: t`Retry ${choice}`, run: retry };
  };
  return (
    <Switch>
      <Match when={props.failure === 'connection-missing'}>
        <Alert
          id={props.id}
          cause="offline"
          action={action()}
          dataSet={{ testid: Handles.notificationsConnectionMissing }}
        >
          <Phrase purpose="reference" update="event">
            {text()}
          </Phrase>
        </Alert>
      </Match>
      <Match when={props.failure === 'refused'}>
        <Alert
          id={props.id}
          severity="error"
          dataSet={{ testid: Handles.notificationsChoiceRefused }}
        >
          {text()}
        </Alert>
      </Match>
      <Match
        when={props.failure === 'failed' || props.failure === 'unconfirmed'}
      >
        <Alert
          id={props.id}
          severity="error"
          action={action()}
          dataSet={{ testid: Handles.notificationsChoiceFailed }}
        >
          {text()}
        </Alert>
      </Match>
    </Switch>
  );
}

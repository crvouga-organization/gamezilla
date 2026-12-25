import { useLingui } from '@platform/lingui-solid-client/macro';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';
import type { InboxChoiceFailure } from './inbox-choice-failure';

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

/** What the person is told when an inbox choice did not happen. */
export function InboxChoiceFailureNotice(props: {
  readonly failure: InboxChoiceFailure;
}): JSX.Element {
  const text = useInboxChoiceFailureText();
  return (
    <Switch>
      <Match when={props.failure === 'connection-missing'}>
        <Alert
          cause="offline"
          dataSet={{ testid: Handles.notificationsConnectionMissing }}
        >
          {text('connection-missing')}
        </Alert>
      </Match>
      <Match when={props.failure === 'refused'}>
        <Alert
          severity="error"
          dataSet={{ testid: Handles.notificationsChoiceRefused }}
        >
          {text('refused')}
        </Alert>
      </Match>
      <Match when={props.failure === 'failed'}>
        <Alert
          severity="error"
          dataSet={{ testid: Handles.notificationsChoiceFailed }}
        >
          {text('failed')}
        </Alert>
      </Match>
    </Switch>
  );
}

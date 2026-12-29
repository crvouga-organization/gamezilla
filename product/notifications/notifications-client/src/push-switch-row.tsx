import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  Entry,
  PreferenceToggle,
} from '@platform/ui-semantic-client/semantic-collection';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PushSwitch } from './push-switch';

/**
 * Notices from the app while it is closed, on or off for this device. Where
 * they cannot be turned on, the row says what stands in the way instead.
 */
export function PushSwitchRow(props: {
  readonly push: PushSwitch;
  readonly testId: string;
}): JSX.Element {
  const { t } = useLingui();
  const title = () => t`Notify me on this device`;
  const state = () => props.push.state();
  const obstacle = (): string | null => {
    if (state() === 'blocked')
      return t`Blocked. Allow notifications in your browser settings.`;
    if (state() === 'needs-install')
      return t`Add the app to your Home Screen first.`;
    return null;
  };
  return (
    <Show
      when={obstacle()}
      fallback={
        <PreferenceToggle
          title={title()}
          description={
            props.push.failed()
              ? t`Couldn’t turn on. Try again.`
              : t`Your turn, invites and friend requests`
          }
          topic="notifications"
          value={props.push.on()}
          change={(on) => void props.push.change(on)}
          disabled={state() === 'checking'}
          switchDataSet={{ testid: `${props.testId}-switch` }}
          dataSet={{ testid: props.testId, state: state() }}
        />
      }
    >
      {(reason) => (
        <Entry
          behavior="read"
          title={title()}
          description={reason()}
          topic="notifications"
          dataSet={{ testid: props.testId, state: state() }}
        />
      )}
    </Show>
  );
}

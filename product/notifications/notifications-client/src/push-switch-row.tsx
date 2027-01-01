import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { PushSwitch } from './push-switch';

function QuietHours(props: {
  readonly quiet: NonNullable<PushSwitch['quiet']>;
  readonly disabled: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const [saving, setSaving] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const save = async (on: boolean) => {
    setFailed(false);
    setSaving(true);
    try {
      await props.quiet.change(
        on ? dateTimeFormat(undefined).resolvedOptions().timeZone : null
      );
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <PreferenceToggle
      topic="notifications"
      title={t`Quiet hours`}
      description={
        failed()
          ? t`Couldn’t save quiet hours. Try again.`
          : props.quiet.zone()
            ? t`10 pm to 8 am · ${props.quiet.zone()}`
            : t`Hold notices from 10 pm to 8 am local time`
      }
      value={Boolean(props.quiet.zone())}
      disabled={saving() || props.disabled}
      change={(on) => void save(on)}
    />
  );
}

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
  const changing = () => Boolean(props.push.pending?.());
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
        <>
          <PreferenceToggle
            title={title()}
            description={
              props.push.failed()
                ? state() === 'on'
                  ? t`Couldn’t turn off. Try again.`
                  : t`Couldn’t turn on. Try again.`
                : t`Your turn, invites and friend requests`
            }
            topic="notifications"
            value={props.push.on()}
            change={(on) => void props.push.change(on)}
            disabled={state() === 'checking' || changing()}
            switchDataSet={{ testid: `${props.testId}-switch` }}
            dataSet={{ testid: props.testId, state: state() }}
          />
          <Show when={state() === 'on' && props.push.quiet} keyed>
            {(quiet) => <QuietHours quiet={quiet} disabled={changing()} />}
          </Show>
        </>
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

import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { SpaceJoinScreenViewProps } from './space-join-screen-view';

function SpaceJoinButton(props: {
  readonly space: Pick<
    SpaceJoinScreenViewProps,
    'onJoin' | 'joinPending' | 'needsConnection' | 'joinDisabled'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const join = useOperation({
    operation: () => props.space.onJoin(),
    labels: {
      get idle() {
        if (props.space.joinPending) return t`Check if I'm in`;
        return props.space.needsConnection
          ? t`Reconnect and join`
          : t`Join space`;
      },
      get loading() {
        return t`Joining…`;
      },
      get error() {
        return t`Couldn't join`;
      },
    },
    get disabled() {
      return props.space.joinDisabled;
    },
    outcome: 'space-joined',
  });
  return (
    <Action
      purpose="primary"
      scope={
        props.space.joinPending || props.space.needsConnection
          ? 'command'
          : 'turn'
      }
      operation={join}
      dataSet={{ testid: Handles.spaceJoin }}
    />
  );
}

function JoinPromptFooter(props: {
  readonly space: SpaceJoinScreenViewProps;
}): JSX.Element {
  return (
    <Section purpose="navigation">
      <Show
        when={props.space.connection === 'host-offline'}
        fallback={
          <>
            <Show when={props.space.joinPending || props.space.needsConnection}>
              <Action
                scope="command"
                purpose="alternative"
                cue="back"
                label={<Trans>Back to Spaces</Trans>}
                run={() => props.space.onBackToSpaces()}
              />
            </Show>
            <SpaceJoinButton space={props.space} />
          </>
        }
      >
        <Show when={props.space.canLeave}>
          <Action
            scope="choice"
            purpose="alternative"
            label={<Trans>Leave space</Trans>}
            dataSet={{ testid: Handles.spaceLeave }}
            run={() => props.space.onLeave()}
          />
        </Show>
        <Action
          purpose="primary"
          scope="choice"
          cue="back"
          label={<Trans>Back to Spaces</Trans>}
          run={() => props.space.onBackToSpaces()}
        />
      </Show>
    </Section>
  );
}

function SpaceJoinRetryButton(props: {
  readonly onRetry: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const retry = useOperation({
    operation: () => props.onRetry(),
    labels: {
      get idle() {
        return t`Try again`;
      },
      get loading() {
        return t`Checking…`;
      },
      get error() {
        return t`Join unavailable`;
      },
    },
  });
  return (
    <Action
      purpose="primary"
      scope="turn"
      operation={retry}
      dataSet={{ testid: Handles.spaceJoinRetry }}
    />
  );
}

/**
 * A state that cannot join: the way back to Spaces, and while offline,
 * Try again beside it, filled on the right as in every recovery pair. Its
 * `SpaceRecoveryState` stands them right under the message they answer,
 * as on Stopped and Unreachable.
 */
export function SpaceJoinRecoveryActions(props: {
  readonly joining: Pick<
    SpaceJoinScreenViewProps,
    'status' | 'onBackToSpaces' | 'onRetry'
  >;
}): JSX.Element {
  const offline = (): boolean => props.joining.status === 'offline';
  return (
    <>
      <Action
        scope="turn"
        purpose={offline() ? 'alternative' : 'primary'}
        cue="back"
        label={<Trans>Back to Spaces</Trans>}
        run={() => props.joining.onBackToSpaces()}
        dataSet={
          props.joining.status === 'missing'
            ? { testid: Handles.spaceNotFoundBack }
            : offline()
              ? { testid: `${Handles.spacesNeedConnection}-action` }
              : undefined
        }
      />
      <Show when={offline()}>
        <SpaceJoinRetryButton onRetry={props.joining.onRetry} />
      </Show>
    </>
  );
}

/**
 * The join screen's bottom bar while the space is live; a state that cannot
 * join has its ways on under its message instead.
 */
export function SpaceJoinFooter(props: {
  readonly joining: SpaceJoinScreenViewProps;
}): JSX.Element {
  return (
    <Show when={props.joining.status === 'live'}>
      <JoinPromptFooter space={props.joining} />
    </Show>
  );
}

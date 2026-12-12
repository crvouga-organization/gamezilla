import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action, useOperation } from '@pkgs/ui-root-client-ts/semantic-action';

import { StackHorizontal } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { SpaceJoinScreenViewProps } from './space-join-screen-view';

function SpaceJoinButton(props: SpaceJoinScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const join = useOperation({
    operation: () => props.onJoin(),
    labels: {
      get idle() {
        if (props.joinPending) return t`Check if I'm in`;
        return props.needsConnection ? t`Reconnect and join` : t`Join space`;
      },
      get loading() {
        return t`Joining…`;
      },
      get error() {
        return t`Couldn't join`;
      },
    },
    get disabled() {
      return props.joinDisabled;
    },
    successCue: 'space-joined',
  });
  return (
    <Action
      scope="turn"
      operation={join}
      dataSet={{ testid: Handles.spaceJoin }}
    />
  );
}

function JoinPromptFooter(props: SpaceJoinScreenViewProps): JSX.Element {
  return (
    <StackHorizontal gap="sm">
      <Show
        when={props.connection === 'host-offline'}
        fallback={
          <>
            <Show when={props.joinPending || props.needsConnection}>
              <Action
                scope="turn"
                purpose="alternative"
                label={<Trans>Back to Spaces</Trans>}
                run={() => props.onBackToSpaces()}
              />
            </Show>
            <SpaceJoinButton {...props} />
          </>
        }
      >
        <Show when={props.canLeave}>
          <Action
            scope="choice"
            purpose="alternative"
            label={<Trans>Leave space</Trans>}
            dataSet={{ testid: Handles.spaceLeave }}
            run={() => props.onLeave()}
          />
        </Show>
        <Action
          scope="choice"
          label={<Trans>Back to Spaces</Trans>}
          run={() => props.onBackToSpaces()}
        />
      </Show>
    </StackHorizontal>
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
        return t`Still offline`;
      },
    },
  });
  return (
    <Action
      scope="choice"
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
export function SpaceJoinRecoveryActions(
  props: SpaceJoinScreenViewProps
): JSX.Element {
  const offline = (): boolean => props.status === 'offline';
  return (
    <>
      <Action
        scope="choice"
        purpose={offline() ? 'alternative' : undefined}
        label={<Trans>Back to Spaces</Trans>}
        run={() => props.onBackToSpaces()}
        dataSet={
          props.status === 'missing'
            ? { testid: Handles.spaceNotFoundBack }
            : offline()
              ? { testid: `${Handles.spacesNeedConnection}-action` }
              : undefined
        }
      />
      <Show when={offline()}>
        <SpaceJoinRetryButton onRetry={props.onRetry} />
      </Show>
    </>
  );
}

/**
 * The join screen's bottom bar while the space is live; a state that cannot
 * join has its ways on under its message instead.
 */
export function SpaceJoinFooter(props: SpaceJoinScreenViewProps): JSX.Element {
  return (
    <Show when={props.status === 'live'}>
      <JoinPromptFooter {...props} />
    </Show>
  );
}

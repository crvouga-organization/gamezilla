import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import { GameCommand } from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import type { FrameNext, FrameRematch } from './game-frame-view-types';
import type { FramePlayProps } from './game-session-screen-view';

export function useConnectionPause(): () => boolean {
  const session = useSpaceSessionStatus();
  return () => session?.paused === true && !session.following;
}

type Choosing = Pick<FramePlayProps, 'phase' | 'error' | 'onChoose'>;

function pairLine({ state, by }: FrameRematch): string {
  switch (state) {
    case 'offer':
      return t`A rematch starts when you both agree.`;
    case 'offered':
      return t`Rematch offered. Waiting for your opponent.`;
    case 'answer':
      return t`${by} offered you a rematch.`;
    case 'declined':
      return t`${by} declined the rematch.`;
    case 'left':
      return t`${by} left the space, so not everyone can play again.`;
  }
}

function tableLine(rematch: FrameRematch): string {
  const { agreed, total, by } = rematch;
  switch (rematch.state) {
    case 'offer':
      return t`A rematch starts when all ${total} players agree.`;
    case 'offered':
      return t`Rematch offered (${agreed} of ${total} agreed).`;
    case 'answer':
      return t`${by} offered you a rematch. (${agreed} of ${total} agreed)`;
    default:
      return pairLine(rematch);
  }
}

export function rematchLine(next: FrameNext): string | undefined {
  const { rematch } = next;
  if (rematch === null || rematch.total < 2 || next.standings !== undefined)
    return undefined;
  return rematch.total > 2 ? tableLine(rematch) : pairLine(rematch);
}

/** Ask everyone who played for the same game again; alone, it starts at once. */
export function RematchAction(props: {
  readonly session: Choosing;
  readonly quiet?: boolean | undefined;
  readonly label?: JSX.Element;
}): JSX.Element {
  const paused = useConnectionPause();
  return (
    <GameCommand
      intent="rematch"
      disabled={paused()}
      cancelled={props.quiet === true}
      label={
        <Show
          when={props.session.error !== ''}
          fallback={props.label ?? <Trans>Rematch</Trans>}
        >
          <Trans>Retry rematch</Trans>
        </Show>
      }
      dataSet={{ testid: 'game-session-rematch' }}
      run={() => props.session.onChoose({ operation: 'rematch' })}
    />
  );
}

function RematchVotes(props: { readonly rematch: FrameRematch }): JSX.Element {
  return (
    <Show when={props.rematch.total > 2}>
      {' '}
      ({props.rematch.agreed}/{props.rematch.total})
    </Show>
  );
}

function AcceptRematch(props: {
  readonly session: Choosing;
  readonly rematch: FrameRematch;
}): JSX.Element {
  const paused = useConnectionPause();
  return (
    <GameCommand
      intent="accept-rematch"
      disabled={paused()}
      label={
        <>
          <Trans>Accept rematch</Trans>
          <RematchVotes rematch={props.rematch} />
        </>
      }
      dataSet={{ testid: 'game-session-accept-rematch' }}
      run={() => props.session.onChoose({ operation: 'rematch' })}
    />
  );
}

function RematchOffered(props: {
  readonly rematch: FrameRematch;
}): JSX.Element {
  return (
    <Action
      purpose="alternative"
      task="accept"
      disabled
      label={
        <>
          <Trans>Rematch offered</Trans>
          <RematchVotes rematch={props.rematch} />
        </>
      }
      dataSet={{ testid: 'game-session-rematch-offered' }}
    />
  );
}

export function DeclineRematch(props: {
  readonly session: Choosing;
}): JSX.Element {
  const paused = useConnectionPause();
  return (
    <GameCommand
      intent="decline-rematch"
      disabled={paused()}
      label={<Trans>Decline</Trans>}
      dataSet={{ testid: 'game-session-decline-rematch' }}
      run={() => props.session.onChoose({ operation: 'declineRematch' })}
    />
  );
}

/** Nobody can agree any more: the words beside it say why. */
export function RematchClosed(): JSX.Element {
  return (
    <Action
      purpose="alternative"
      task="refresh"
      disabled
      label={<Trans>Rematch</Trans>}
      dataSet={{ testid: 'game-session-rematch-closed' }}
    />
  );
}

/** The one main thing to do about a rematch; `setUp` once someone left, `over` once someone declined. */
export function RematchLead(props: {
  readonly session: Choosing;
  readonly rematch: FrameRematch;
  readonly setUp: JSX.Element;
  readonly over: JSX.Element;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.rematch.state === 'offer'}>
        <RematchAction session={props.session} />
      </Match>
      <Match when={props.rematch.state === 'offered'}>
        <RematchOffered rematch={props.rematch} />
      </Match>
      <Match when={props.rematch.state === 'answer'}>
        <AcceptRematch session={props.session} rematch={props.rematch} />
      </Match>
      <Match when={props.rematch.state === 'declined'}>{props.over}</Match>
      <Match when={props.rematch.state === 'left'}>{props.setUp}</Match>
    </Switch>
  );
}

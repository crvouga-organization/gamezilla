import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Status,
  type StatusMeaning,
} from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import { FramePersonName } from './game-frame-people';
import type { FramePeople } from './game-frame-view-types';
import type {
  GameHistoryOutcome,
  GameHistoryPlayer,
} from './game-history-screen-view';

const OUTCOME_INTENT: Readonly<Record<GameHistoryOutcome, StatusMeaning>> = {
  won: 'success',
  lost: 'destructive',
  draw: 'neutral',
  team: 'neutral',
  cancelled: 'neutral',
};

function HistoryPlayer(props: {
  readonly player: GameHistoryPlayer;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.player.person !== ''}
      fallback={
        <Show
          when={props.player.local}
          fallback={
            <Show
              when={props.player.bot}
              fallback={<Trans>No participant</Trans>}
            >
              <Trans>Bot</Trans>
            </Show>
          }
        >
          <Trans>Player on this device</Trans>
        </Show>
      }
    >
      <FramePersonName
        person={props.player.person}
        plainName={props.player.plainName}
        people={props.people}
      />
      <Show when={props.player.rating}> ({props.player.rating})</Show>
    </Show>
  );
}

export function PlayerNames(props: {
  readonly players: readonly GameHistoryPlayer[];
  readonly join: 'vs' | 'and';
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <For each={props.players}>
      {(player, index) => (
        <>
          <Show when={index() > 0}>
            {' '}
            <Show when={props.join === 'and'} fallback={<Trans>vs</Trans>}>
              &amp;
            </Show>{' '}
          </Show>
          <HistoryPlayer player={player} people={props.people} />
        </>
      )}
    </For>
  );
}

export function HistoryPlayers(props: {
  readonly players: readonly GameHistoryPlayer[];
  readonly played: boolean;
  readonly team?: boolean | undefined;
  readonly people?: FramePeople | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.players.length > 0}
      fallback={<Trans>Nobody else joined</Trans>}
    >
      <Show
        when={props.played}
        fallback={
          <PlayerNames
            players={props.players}
            join={props.team ? 'and' : 'vs'}
            people={props.people}
          />
        }
      >
        <Show when={props.team} fallback={<Trans>vs</Trans>}>
          <Trans>With</Trans>
        </Show>{' '}
        <PlayerNames players={props.players} join="and" people={props.people} />
      </Show>
    </Show>
  );
}

export function OutcomeBadge(props: {
  readonly outcome: GameHistoryOutcome;
}): JSX.Element {
  return (
    <Status
      meaning={OUTCOME_INTENT[props.outcome]}
      dataSet={{ testid: 'game-history-outcome', outcome: props.outcome }}
      label={
        <Switch>
          <Match when={props.outcome === 'won'}>
            <Trans>Won</Trans>
          </Match>
          <Match when={props.outcome === 'lost'}>
            <Trans>Lost</Trans>
          </Match>
          <Match when={props.outcome === 'team'}>
            <Trans>Team result</Trans>
          </Match>
          <Match when={props.outcome === 'draw'}>
            <Trans>Draw</Trans>
          </Match>
          <Match when={props.outcome === 'cancelled'}>
            <Trans>Cancelled</Trans>
          </Match>
        </Switch>
      }
    />
  );
}

import type { OpponentSearchRange } from '@libs/game-matchmaking-search-shared-ts/search-config';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { OpponentSearch } from '@pkgs/game-ui-client-ts/game-subject';
import { MatchSeeker } from '@pkgs/game-ui-client-ts/participants';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import { timeControlWords } from './time-control-name';

export type MultiplayerSearchView = {
  readonly watching?: boolean;
  readonly players: number;
  readonly gameName: string;
  readonly gameId: string;
  readonly goal?: string | undefined;
  readonly timeControl: string | null;
  readonly seconds: number;
  readonly rating?: string | undefined;
  readonly range?: OpponentSearchRange | undefined;
};

function WaitingDescription(props: {
  readonly search: MultiplayerSearchView;
}): JSX.Element {
  const count = () => props.search.players;
  return (
    <Show
      when={!props.search.watching}
      fallback={
        <Narrative purpose="citation" testId="multiplayer-watching-search">
          <Trans>
            Watching the host search for a {props.search.gameName} match.
          </Trans>
        </Narrative>
      }
    >
      <Narrative purpose="citation" testId="multiplayer-waiting">
        <Show
          when={count() > 2}
          fallback={
            <Show
              when={props.search.timeControl}
              fallback={
                <Trans>Looking for a {props.search.gameName} opponent.</Trans>
              }
            >
              {(control) => (
                <Trans>
                  Looking for a {control()} {props.search.gameName} opponent.
                </Trans>
              )}
            </Show>
          }
        >
          <Show
            when={props.search.timeControl}
            fallback={
              <Trans>
                Looking for {count() - 1} other players for{' '}
                {props.search.gameName}. A game needs {count()} players
                including you.
              </Trans>
            }
          >
            {(control) => (
              <Trans>
                Looking for {count() - 1} other players for{' '}
                {props.search.gameName} at {control()}. A game needs {count()}{' '}
                players including you.
              </Trans>
            )}
          </Show>
        </Show>{' '}
        <Trans>
          You may be matched with a bot. Automated players are marked Bot.
        </Trans>
      </Narrative>
    </Show>
  );
}

/** The search's one command: stopping it, named so it is never read as stopping the space. */
export function MultiplayerStopSearch(props: {
  readonly disabled: boolean;
  readonly onStop: () => Promise<void>;
}): JSX.Element {
  return (
    <GameCommand
      intent="stop-search"
      disabled={props.disabled}
      loadingLabel={<Trans>Stopping search…</Trans>}
      label={<Trans>Stop searching</Trans>}
      run={() => props.onStop()}
      dataSet={{ testid: 'multiplayer-stop' }}
    />
  );
}

export type MultiplayerSearchYou = {
  readonly avatar: JSX.Element;
  readonly name: JSX.Element;
};

function SearchSeat(props: {
  readonly you: MultiplayerSearchYou;
  readonly timeControl: string | null;
  readonly rating?: string | undefined;
}): JSX.Element {
  return (
    <MatchSeeker
      person={props.you}
      rating={props.rating}
      timeControl={
        props.timeControl ? timeControlWords(props.timeControl) : null
      }
    />
  );
}

function WaitingDescriptionSlot(props: {
  readonly search: MultiplayerSearchView;
  readonly offline: boolean;
}): JSX.Element {
  return (
    <Show
      when={!props.offline}
      fallback={
        <Narrative purpose="citation" testId="multiplayer-waiting-offline">
          <Show
            when={props.search.watching}
            fallback={
              <Trans>
                Your search can still find a match offline. Reconnect to see its
                progress or stop it.
              </Trans>
            }
          >
            <Trans>Reconnect to see the host’s search progress.</Trans>
          </Show>
        </Narrative>
      }
    >
      <WaitingDescription search={props.search} />
    </Show>
  );
}

function WaitingElapsed(props: {
  readonly search: MultiplayerSearchView;
  readonly offline: boolean;
}): JSX.Element {
  const tick = createMemo(() => ({
    seconds: props.search.seconds,
    offline: props.offline,
  }));
  return (
    <Show when={tick()} keyed>
      {(shown) => (
        <Phrase purpose="citation">
          <ElapsedWords seconds={shown.seconds} offline={shown.offline} />
        </Phrase>
      )}
    </Show>
  );
}

function ElapsedWords(props: {
  readonly seconds: number;
  readonly offline: boolean;
}): JSX.Element {
  const seconds = () => props.seconds;
  return (
    <>
      <Show when={props.offline}>
        <Trans>after</Trans>{' '}
      </Show>
      <Switch
        fallback={
          <>
            <Phrase purpose="reference" testId="multiplayer-waiting-seconds">
              {seconds()}
            </Phrase>{' '}
            <Plural value={seconds()} one="second" other="seconds" />
          </>
        }
      >
        <Match when={seconds() >= 86_400}>
          <Plural
            value={Math.floor(seconds() / 86_400)}
            one="# day"
            other="# days"
          />
        </Match>
        <Match when={seconds() >= 3_600}>
          <Trans>
            {Math.floor(seconds() / 3_600)}h{' '}
            {Math.floor((seconds() % 3_600) / 60)}m
          </Trans>
        </Match>
        <Match when={seconds() >= 60}>
          <Trans>
            {Math.floor(seconds() / 60)}m{' '}
            {String(seconds() % 60).padStart(2, '0')}s
          </Trans>
        </Match>
      </Switch>
    </>
  );
}

function WaitingRange(props: {
  readonly range: OpponentSearchRange;
}): JSX.Element {
  const shown = createMemo(() => ({
    widest: props.range.widest,
    radius: props.range.radius,
    maxRadius: props.range.maxRadius,
  }));
  return (
    <Show when={shown()} keyed>
      {(range) => (
        <Phrase purpose="reference" testId="multiplayer-waiting-range">
          <Show
            when={range.widest}
            fallback={<Trans>Matching within ±{range.radius} rating</Trans>}
          >
            <Trans>Widest rating range (±{range.maxRadius})</Trans>
          </Show>
        </Phrase>
      )}
    </Show>
  );
}

/**
 * What happens next, under the wait: the game opens on this screen by
 * itself, and nothing ends the search but the person or a match.
 */
export function MultiplayerSearchOutlook(props: {
  readonly players: number;
}): JSX.Element {
  return (
    <Narrative purpose="guidance" testId="multiplayer-waiting-outlook">
      <Show
        when={props.players > 2}
        fallback={
          <Trans>
            The game starts here as soon as an opponent is found. The search
            waits until you stop it.
          </Trans>
        }
      >
        <Trans>
          The game starts here as soon as the players are found. The search
          waits until you stop it.
        </Trans>
      </Show>
    </Narrative>
  );
}

/**
 * A waiting search, on the board's place: its state (`Searching…`, what is
 * sought, how long, and the live rating range) over the person's seat with
 * their rating and the clock they chose.
 */
export function MultiplayerWaiting(props: {
  readonly search: MultiplayerSearchView;
  /** The person's own seat; the wait names no one without it. */
  readonly you?: MultiplayerSearchYou | undefined;
  /**
   * No connection: the stage says the search waits for it and resumes by
   * itself, with a still mark in place of the spinner.
   */
  readonly offline?: boolean | undefined;
}): JSX.Element {
  const offline = (): boolean => props.offline === true;
  return (
    <OpponentSearch
      gameId={props.search.gameId}
      state={offline() ? 'offline' : 'waiting'}
      seat={
        <Show when={props.you}>
          {(you) => (
            <SearchSeat
              you={you()}
              timeControl={props.search.timeControl}
              rating={props.search.rating}
            />
          )}
        </Show>
      }
      description={
        <WaitingDescriptionSlot search={props.search} offline={offline()} />
      }
      elapsed={<WaitingElapsed search={props.search} offline={offline()} />}
      detail={
        <Show when={props.search.range}>
          {(range) => <WaitingRange range={range()} />}
        </Show>
      }
    />
  );
}

import type { OpponentSearchRange } from '@libs/game-matchmaking-search-shared-ts/search-config';
import type { PlayStakes } from '@libs/game-matchmaking-shared-ts/game-state';
import type { MatchmakingStatsResult } from '@libs/game-matchmaking-shared-ts/profile-match-queries';
import type { PracticeStanding } from '@libs/game-matchmaking-search-shared-ts/waiting-practice';
import { t } from '@lingui/core/macro';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import {
  type GameSearchStatItem,
  OpponentSearch,
} from '@pkgs/game-ui-client-ts/game-subject';
import { MatchSeeker } from '@pkgs/game-ui-client-ts/participants';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';

import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import { timeControlWords } from './time-control-name';
import {
  SLOW_SEARCH_SECONDS,
  type WaitingCrowd,
  WaitingLine,
} from './waiting-help-view';

export type MultiplayerSearchStats = MatchmakingStatsResult;

export type MultiplayerSearchView = {
  readonly watching?: boolean;
  readonly players: number;
  readonly gameName: string;
  readonly gameId: string;
  readonly goal?: string | undefined;
  readonly timeControl: string | null;
  readonly stakes?: PlayStakes | undefined;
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

export function SearchSeat(props: {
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

export function WaitingDescriptionSlot(props: {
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

export function WaitingElapsed(props: {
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

export function WaitingRange(props: {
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

function TypicalWaitValue(props: {
  readonly seconds: number | null | undefined;
}): JSX.Element {
  return (
    <Switch fallback={<Trans>—</Trans>}>
      <Match
        when={
          props.seconds !== null &&
          props.seconds !== undefined &&
          props.seconds < 5
        }
      >
        <Trans>&lt; 5s</Trans>
      </Match>
      <Match
        when={
          props.seconds !== null &&
          props.seconds !== undefined &&
          props.seconds < 60
        }
      >
        <Trans>~{props.seconds ?? 0}s</Trans>
      </Match>
      <Match
        when={
          props.seconds !== null &&
          props.seconds !== undefined &&
          props.seconds < 3_600
        }
      >
        {(() => {
          const total = props.seconds ?? 0;
          const minutes = Math.floor(total / 60);
          const rem = total % 60;
          return rem === 0 ? (
            <Trans>~{minutes}m</Trans>
          ) : (
            <Trans>
              ~{minutes}m {String(rem).padStart(2, '0')}s
            </Trans>
          );
        })()}
      </Match>
      <Match when={props.seconds !== null && props.seconds !== undefined}>
        <Trans>~{Math.floor((props.seconds ?? 0) / 3_600)}h</Trans>
      </Match>
    </Switch>
  );
}

export function offlineSeatLabel(): string {
  return t`Waiting to reconnect`;
}

export function waitingSeatLabel(search: MultiplayerSearchView): string {
  if (search.watching) return t`Finding players…`;
  if (search.players > 2) {
    const others = search.players - 1;
    return t`Finding ${others} players…`;
  }
  return t`Finding opponent…`;
}

export function searchStatItems(
  stats: MultiplayerSearchStats | null | undefined
): readonly GameSearchStatItem[] | undefined {
  if (stats === undefined) return undefined;
  return [
    {
      label: <Trans>Players online</Trans>,
      value: stats === null ? <Trans>—</Trans> : String(stats.onlinePlayers),
      testId: 'multiplayer-stats-online',
    },
    {
      label: <Trans>Typical wait</Trans>,
      value: <TypicalWaitValue seconds={stats?.typicalWaitSeconds} />,
      testId: 'multiplayer-stats-typical-wait',
    },
    {
      label: <Trans>Searching now</Trans>,
      value: stats === null ? <Trans>—</Trans> : String(stats.searchingInGame),
      testId: 'multiplayer-stats-searching',
    },
    {
      label: <Trans>Active games</Trans>,
      value: stats === null ? <Trans>—</Trans> : String(stats.activeGames),
      testId: 'multiplayer-stats-active-games',
    },
  ];
}

/**
 * What happens next, under the wait: the game opens on this screen by
 * itself, and nothing ends the search but the person or a match. Once the
 * wait is long it says why instead.
 */
export function MultiplayerSearchOutlook(props: {
  readonly search: MultiplayerSearchView;
  readonly crowd: WaitingCrowd | null;
  readonly practice: PracticeStanding | null;
}): JSX.Element {
  return (
    <WaitingLine
      slow={props.search.seconds >= SLOW_SEARCH_SECONDS}
      players={props.search.players}
      crowd={props.crowd}
      practice={props.practice}
    >
      <Show
        when={props.search.players > 2}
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
    </WaitingLine>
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

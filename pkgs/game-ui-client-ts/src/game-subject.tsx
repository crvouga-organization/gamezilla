import { createMemo } from 'solid-js';
import { type GameChoice, GameChoiceGrid } from './game-choice-grid';
import { GameSetupDetails } from './game-lobby/index';
import { CurrentGame, gameMotif } from './game-tile/index';

export { Replay, ReviewMoves } from './game-move-steps/index';

import type { JSX } from '@solidjs/web';
/** Identify the game whose rules and identity apply to this activity. */
export function GameSubject(props: {
  gameId: string;
  children: JSX.Element;
}): JSX.Element {
  const id = createMemo(() => props.gameId);
  return <CurrentGame value={id}>{props.children}</CurrentGame>;
}

import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { FadeSwitch } from '@pkgs/ui-root-client-ts/fade-switch';
import { KeepAlivePane } from '@pkgs/ui-root-client-ts/screen-focus';
import { Signal } from '@pkgs/ui-semantic-client-ts/semantic-status';
import {
  type Accessor,
  createEffect,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import {
  GameSearchStage,
  type GameSearchStageProps,
} from './game-search-stage/index';

/** Explain the current search for an opponent and the conditions for matching. */
export function OpponentSearch(
  props: Pick<
    GameSearchStageProps,
    'description' | 'seat' | 'elapsed' | 'detail'
  > & {
    gameId: string;
    state: 'waiting' | 'offline';
  }
): JSX.Element {
  const offline = () => props.state === 'offline';
  return (
    <GameSearchStage
      motif={gameMotif(props.gameId)}
      title={
        <Show when={!offline()} fallback={<Trans>Search paused</Trans>}>
          <Trans>Searching…</Trans>
        </Show>
      }
      mark={offline() ? <Signal event="disconnected" /> : undefined}
      description={props.description}
      seat={props.seat}
      elapsed={props.elapsed}
      detail={offline() ? undefined : props.detail}
    />
  );
}

/** Preserve the active game location until its route changes. */
export function GameDestination(props: {
  route: string;
  children: JSX.Element;
}): JSX.Element {
  return <FadeSwitch stateKey={props.route}>{props.children}</FadeSwitch>;
}

/**
 * Keep a game's hub/preview view mounted while a sub-screen is open so
 * pressing Back returns to the game preview screen without remounting it.
 */
export function GameHubDeck(props: {
  readonly paneId: string;
  readonly showingHub: Accessor<boolean>;
  readonly hub: () => JSX.Element;
  readonly children: JSX.Element;
}): JSX.Element {
  const [hubMounted, setHubMounted] = createSignal(
    untrack(() => props.showingHub())
  );
  createEffect(
    () => props.showingHub(),
    (atHub) => {
      if (atHub) setHubMounted(true);
    }
  );
  return (
    <>
      <Show when={hubMounted()}>
        <KeepAlivePane active={props.showingHub} paneId={props.paneId}>
          {props.hub()}
        </KeepAlivePane>
      </Show>
      {props.children}
    </>
  );
}

import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Portrait } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { GameCommand } from './game-command/index';
import { GameModeCard, GameOpponentCard } from './game-lobby/index';
import { GameActions } from './game-section/index';

type Op = () => void;
type Decision =
  | {
      task: 'invitation';
      side: string;
      answer: (answer: 'accept' | 'decline') => Promise<void>;
    }
  | { task: 'cancel'; against: 'bots' | 'friends'; request: Op }
  | {
      task: 'arrange';
      locked: boolean;
      randomize: () => Promise<void>;
      done: Op;
    }
  | {
      task: 'commit';
      offline: boolean;
      complete: boolean;
      randomize: Op;
      choose: () => Promise<void>;
    };
function decisions(req: Decision): JSX.Element {
  switch (req.task) {
    case 'invitation':
      return (
        <>
          <GameCommand
            intent="accept-invite"
            label={<Trans>Accept</Trans>}
            dataSet={{ testid: `game-session-${req.side}-accept` }}
            run={() => req.answer('accept')}
          />
          <GameCommand
            intent="decline-invite"
            label={<Trans>Decline</Trans>}
            dataSet={{ testid: `game-session-${req.side}-decline` }}
            run={() => req.answer('decline')}
          />
        </>
      );
    case 'cancel':
      return (
        <Action
          purpose="request-removal"
          label={<Trans>Cancel game</Trans>}
          run={() => req.request()}
          dataSet={{
            testid:
              req.against === 'bots'
                ? 'play-bots-cancel'
                : 'game-session-cancel',
          }}
        />
      );
    default:
      return setupChoices(req);
  }
}
function setupChoices(
  req: Extract<Decision, { task: 'arrange' | 'commit' }>
): JSX.Element {
  switch (req.task) {
    case 'arrange':
      return (
        <>
          <GameCommand
            intent="randomize"
            label={<Trans>Random setup</Trans>}
            dataSet={{ testid: 'game-session-setup-random' }}
            disabled={req.locked}
            run={() => req.randomize()}
          />
          <Action
            purpose="alternative"
            label={<Trans>Done</Trans>}
            run={() => req.done()}
            dataSet={{ testid: 'game-session-setup-done' }}
          />
        </>
      );
    case 'commit':
      return (
        <>
          <Action
            purpose="alternative"
            label={<Trans>Random setup</Trans>}
            dataSet={{ testid: 'multiplayer-setup-random' }}
            disabled={req.offline}
            run={() => req.randomize()}
          />
          <GameCommand
            intent="choose-setup"
            label={<Trans>Choose this setup</Trans>}
            dataSet={{ testid: 'multiplayer-setup-choose' }}
            disabled={!req.complete || req.offline}
            run={() => req.choose()}
          />
        </>
      );
  }
}
/** Offer the choices for one game setup decision and report the selection. */
export function SetupDecision(props: Decision): JSX.Element {
  return (
    <GameActions sizing={props.task === 'commit' ? 'content' : 'fill'}>
      {decisions(props)}
    </GameActions>
  );
}

type Clock = { minutes: number; increment: number };
function ClockTerms(props: {
  readonly minutes: number;
  readonly increment: number;
}): JSX.Element {
  return (
    <Switch fallback={<Trans>Untimed</Trans>}>
      <Match when={props.minutes > 0 && props.increment > 0}>
        <Trans>
          {props.minutes} min + {props.increment} sec
        </Trans>
      </Match>
      <Match when={props.minutes > 0}>
        <Trans>{props.minutes} min</Trans>
      </Match>
    </Switch>
  );
}

type Conditions =
  | { play: 'ranked'; timed: boolean; phase: 'choice' | 'searching' }
  | { play: 'bots' | 'friends'; phase: 'entry' }
  | { play: 'bots' | 'friends'; phase: 'setup'; clock: Clock | 'configurable' };
function modeKey(terms: Conditions) {
  switch (terms.play) {
    case 'ranked':
      return 'multiplayer-find';
    case 'bots':
      return 'play-bots';
    case 'friends':
      return terms.phase === 'entry' ? 'play-friend' : 'game-session';
  }
}
function timeTerms(terms: Conditions): JSX.Element {
  if (terms.play === 'ranked') {
    if (terms.timed) return null;
    return (
      <>
        {'\u00a0· '}
        <Phrase purpose="citation" testId="multiplayer-find-clock">
          <Trans>Untimed</Trans>
        </Phrase>
      </>
    );
  }
  if (terms.phase === 'entry' || terms.clock === 'configurable') return null;
  return (
    <>
      {'\u00a0· '}
      <ClockTerms
        minutes={terms.clock.minutes}
        increment={terms.clock.increment}
      />
    </>
  );
}
function contestName(play: Conditions['play']): JSX.Element {
  switch (play) {
    case 'ranked':
      return <Trans>Ranked match</Trans>;
    case 'friends':
      return <Trans>Play with friends</Trans>;
    case 'bots':
      return <Trans>Play against bots</Trans>;
  }
}
/** Describe what is being played, the goal and the stakes for the participants. */
export function PlayConditions(
  props: Conditions & { name: JSX.Element; goal?: JSX.Element }
): JSX.Element {
  const rated = () => props.play === 'ranked';
  const key = () => modeKey(props);
  return (
    <GameModeCard
      title={props.name}
      summary={props.goal}
      eyebrow={
        <>
          {contestName(props.play)}
          {'\u00a0· '}
          <Phrase
            purpose="citation"
            testId={key() + (rated() ? '-rated' : '-unrated')}
          >
            <Show when={rated()} fallback={<Trans>Unrated</Trans>}>
              <Trans>Rated</Trans>
            </Show>
          </Phrase>
          {timeTerms(props)}
        </>
      }
      dataSet={
        props.phase === 'searching'
          ? undefined
          : { testid: key() + (rated() ? '-conditions' : '-mode') }
      }
    />
  );
}

type BotDifficulty = 'easy' | 'medium' | 'hard';
type Strength = {
  side: string;
  levels: readonly BotDifficulty[];
  selected: BotDifficulty | null | undefined;
  choose: (level: BotDifficulty) => void;
};
function strengthChoice(side: string, level: BotDifficulty): GameChoice {
  const dataSet = { testid: `play-bots-${side}-difficulty-${level}` };
  switch (level) {
    case 'easy':
      return {
        value: level,
        title: <Trans>Easy</Trans>,
        detail: <Trans>Forgiving</Trans>,
        dataSet,
      };
    case 'medium':
      return {
        value: level,
        title: <Trans>Medium</Trans>,
        detail: <Trans>Balanced</Trans>,
        dataSet,
      };
    case 'hard':
      return {
        value: level,
        title: <Trans>Hard</Trans>,
        detail: <Trans>Relentless</Trans>,
        dataSet,
      };
  }
}

function OpponentStrength(props: { strength: Strength }) {
  return (
    <Show when={props.strength.levels.length > 1}>
      <GameChoiceGrid
        label={<Trans>Strength</Trans>}
        choices={props.strength.levels.map((each) =>
          strengthChoice(props.strength.side, each)
        )}
        value={props.strength.selected ?? ''}
        onChange={(value) => {
          const difficulty = props.strength.levels.find(
            (each) => each === value
          );
          if (difficulty !== undefined) props.strength.choose(difficulty);
        }}
      />
    </Show>
  );
}
type Rival =
  | { opponent: 'team'; quickStart: boolean }
  | {
      opponent: 'player';
      identity: JSX.Element;
      name: JSX.Element;
      seat: JSX.Element;
      message: string | undefined;
      id: string;
      strength: Strength;
    };
/** Identify the practice opponent and the available difficulty choices. */
export function PracticeOpponent(props: Rival): JSX.Element {
  const { t } = useLingui();
  return (
    <GameOpponentCard
      avatar={
        props.opponent === 'team' ? (
          <Portrait purpose="opponent" subject="bot" />
        ) : (
          props.identity
        )
      }
      name={props.opponent === 'team' ? <Trans>Bots</Trans> : props.name}
      caption={
        props.opponent === 'team' ? (
          <Trans>They take every other seat.</Trans>
        ) : (
          props.seat
        )
      }
      line={
        props.opponent === 'player'
          ? props.message
          : props.quickStart
            ? t`Ready when you are!`
            : t`Set up your side first, then we play.`
      }
      dataSet={{
        testid: props.opponent === 'team' ? 'play-bots-opponent' : props.id,
      }}
    >
      <Show when={props.opponent === 'player' && props}>
        {(player) => <OpponentStrength strength={player().strength} />}
      </Show>
    </GameOpponentCard>
  );
}

/** The agreed settings and the operation that edits them before play begins. */
export function MatchSettings(props: {
  clock?: Clock | undefined;
  children: JSX.Element;
}): JSX.Element {
  return (
    <GameSetupDetails
      testId="game-session-options"
      title={<Trans>Game settings</Trans>}
      value={
        <Show when={props.clock}>
          {(clock) => (
            <ClockTerms
              minutes={clock().minutes}
              increment={clock().increment}
            />
          )}
        </Show>
      }
    >
      {props.children}
    </GameSetupDetails>
  );
}

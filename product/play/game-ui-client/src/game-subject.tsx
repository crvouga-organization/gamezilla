import { t } from '@lingui/core/macro';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { createMemo } from 'solid-js';
import styles from './game-lobby/game-lobby.module.css';
import { CurrentGame, gameMotif } from './game-tile/index';

export {
  type ReplayPace,
  type ReplaySpeed,
  ReviewMoves,
} from './game-move-steps/index';
export { Replay } from './game-review-screen/index';

import type { JSX } from '@solidjs/web';
/** Identify the game whose rules and identity apply to this activity. */
export function GameSubject(props: {
  gameId: string;
  children: JSX.Element;
}): JSX.Element {
  const id = createMemo(() => props.gameId);
  return <CurrentGame value={id}>{props.children}</CurrentGame>;
}

import { Trans } from '@platform/lingui-solid-client/macro';
import { FadeSwitch } from '@platform/ui-client/fade-switch';
import { KeepAlivePane } from '@platform/ui-client/screen-focus';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import {
  type Accessor,
  createEffect,
  createSignal,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { Playfield, PlaySession } from './game-activity';
import {
  GameSearchBoardOverlay,
  GameSearchDetailsPanel,
  GameSearchFallbackBoard,
  GameSearchPreviewBoard,
  GameSearchStage,
  type GameSearchStageProps,
  type GameSearchStatItem,
  GameSearchStatusPanel,
} from './game-search-stage/index';

export type { GameSearchStatItem };

type OpponentSearchStageProps = {
  readonly gameId: string;
  readonly state: 'waiting' | 'offline';
  readonly seats: number;
  readonly players: JSX.Element;
  readonly notices?: JSX.Element;
  readonly commands?: JSX.Element;
  readonly elapsed: JSX.Element;
  readonly detail?: JSX.Element | undefined;
  readonly stats?: readonly GameSearchStatItem[] | undefined;
  readonly description: JSX.Element;
  readonly outlook?: JSX.Element | undefined;
  readonly board?:
    | {
        readonly field?:
          | 'square-grid'
          | 'card-table'
          | 'board-and-rack'
          | 'board-and-reserves'
          | undefined;
        readonly content: JSX.Element;
        readonly live?: boolean | undefined;
      }
    | undefined;
};

type OpponentSearchInlineProps = Pick<
  GameSearchStageProps,
  'description' | 'seat' | 'elapsed' | 'detail'
> & {
  readonly gameId: string;
  readonly state: 'waiting' | 'offline';
};

function SearchStageLabel(props: { readonly offline: boolean }): JSX.Element {
  return (
    <Show when={!props.offline} fallback={<Trans>Offline</Trans>}>
      <Trans>Searching…</Trans>
    </Show>
  );
}

function PlaySearchBoard(props: {
  readonly search: OpponentSearchStageProps;
  readonly offline: boolean;
}): JSX.Element {
  const motif = () => gameMotif(props.search.gameId);
  const label = () => <SearchStageLabel offline={props.offline} />;
  const mark = () =>
    props.offline ? <Signal event="disconnected" /> : undefined;
  return (
    <Playfield
      source="search"
      participants={props.search.seats}
      field={props.search.board?.field}
      players={props.search.players}
      overlay={
        props.search.board && props.search.board.live !== true ? (
          <GameSearchBoardOverlay
            motif={motif()}
            active={!props.offline}
            label={label()}
            mark={mark()}
          />
        ) : undefined
      }
    >
      <Show
        when={props.search.board}
        fallback={
          <GameSearchFallbackBoard
            motif={motif()}
            active={!props.offline}
            label={label()}
            mark={mark()}
          />
        }
      >
        {(preview) => (
          <GameSearchPreviewBoard live={preview().live === true}>
            {preview().content}
          </GameSearchPreviewBoard>
        )}
      </Show>
    </Playfield>
  );
}

function PlaySearchView(props: OpponentSearchStageProps): JSX.Element {
  const offline = () => props.state === 'offline';
  return (
    <PlaySession
      task="search"
      seats={props.seats}
      notices={props.notices}
      status={
        <GameSearchStatusPanel
          active={!offline()}
          title={<SearchStageLabel offline={offline()} />}
          elapsed={props.elapsed}
          detail={offline() ? undefined : props.detail}
        />
      }
      history={
        <GameSearchDetailsPanel
          stats={props.stats}
          description={props.description}
          outlook={props.outlook}
        />
      }
      commands={props.commands}
    >
      <PlaySearchBoard search={props} offline={offline()} />
    </PlaySession>
  );
}

function InlineSearchView(props: OpponentSearchInlineProps): JSX.Element {
  const offline = () => props.state === 'offline';
  return (
    <GameSearchStage
      motif={gameMotif(props.gameId)}
      title={<SearchStageLabel offline={offline()} />}
      mark={offline() ? <Signal event="disconnected" /> : undefined}
      description={props.description}
      seat={props.seat}
      elapsed={props.elapsed}
      detail={offline() ? undefined : props.detail}
    />
  );
}

/** Explain the current search for an opponent and the conditions for matching. */
export function OpponentSearch(
  props: OpponentSearchInlineProps | OpponentSearchStageProps
): JSX.Element {
  return (
    <Show
      when={'players' in props ? props : null}
      fallback={
        <InlineSearchView
          gameId={props.gameId}
          state={props.state}
          description={props.description}
          elapsed={props.elapsed}
          detail={props.detail}
          seat={'seat' in props ? props.seat : undefined}
        />
      }
    >
      {(stage) => <PlaySearchView {...stage()} />}
    </Show>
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

import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';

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
      task: 'commit';
      scope?: 'match' | 'session' | undefined;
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
    case 'commit': {
      const prefix =
        req.scope === 'session' ? 'game-session-setup' : 'multiplayer-setup';
      return (
        <>
          <Action
            purpose="alternative"
            label={<Trans>Random setup</Trans>}
            dataSet={{ testid: `${prefix}-random` }}
            disabled={req.offline}
            run={() => req.randomize()}
          />
          <GameCommand
            intent="choose-setup"
            label={<Trans>Choose this setup</Trans>}
            dataSet={{ testid: `${prefix}-choose` }}
            disabled={!req.complete || req.offline}
            run={() => req.choose()}
          />
        </>
      );
    }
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
  | {
      play: 'ranked';
      timed: boolean;
      phase: 'choice' | 'searching';
      choosingStakes?: boolean;
      /** A casual match leaves ratings alone; rated unless it says otherwise. */
      stakes?: 'casual' | 'rated' | undefined;
    }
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
        <Phrase purpose="citation" testId="multiplayer-find-clock">
          <Trans>Untimed</Trans>
        </Phrase>
        {terms.choosingStakes ? null : '\u00a0· '}
      </>
    );
  }
  if (terms.play === 'bots' && terms.phase === 'entry') return null;
  const clock =
    terms.phase === 'setup' && terms.clock !== 'configurable'
      ? terms.clock
      : null;
  return (
    <>
      {'\u00a0· '}
      <span
        class={styles['clockSlot']}
        data-clock-slot=""
        data-pending={clock === null ? '' : undefined}
        aria-hidden={clock === null ? 'true' : undefined}
      >
        <Show when={clock}>
          {(known) => (
            <ClockTerms
              minutes={known().minutes}
              increment={known().increment}
            />
          )}
        </Show>
      </span>
    </>
  );
}
const isCasual = (terms: Conditions): boolean =>
  terms.play === 'ranked' && terms.stakes === 'casual';

function UnratedStakes(props: {
  readonly keyName: string;
  readonly lead: JSX.Element;
}): JSX.Element {
  return (
    <>
      {props.lead}
      {'\u00a0· '}
      <Phrase purpose="citation" testId={`${props.keyName}-unrated`}>
        <Trans>Unrated</Trans>
      </Phrase>
    </>
  );
}

function Stakes(props: { readonly terms: Conditions }): JSX.Element {
  const key = () => modeKey(props.terms);
  return (
    <Show
      when={props.terms.play !== 'ranked'}
      fallback={
        <Phrase purpose="citation" testId={`${key()}-rated`}>
          <Show
            when={isCasual(props.terms)}
            fallback={<Trans>Rated match</Trans>}
          >
            <Trans>Casual match</Trans>
          </Show>
        </Phrase>
      }
    >
      <UnratedStakes
        keyName={key()}
        lead={
          <Show
            when={props.terms.play === 'friends'}
            fallback={<Trans>Play against bots</Trans>}
          >
            <Trans>Play with friends</Trans>
          </Show>
        }
      />
    </Show>
  );
}
/**
 * Describe what is being played, the goal and the stakes for the
 * participants. The stakes are said once: a ranked match is a `Rated match`
 * or a `Casual match`, never `Ranked match · Rated`.
 */
export function PlayConditions(
  props: Conditions & {
    name: JSX.Element;
    goal?: JSX.Element;
    help?: JSX.Element;
  }
): JSX.Element {
  const choosing = () => props.play === 'ranked' && props.choosingStakes;
  const rated = () => props.play === 'ranked';
  const key = () => modeKey(props);
  return (
    <GameModeCard
      title={props.name}
      summary={props.phase === 'searching' ? props.goal : undefined}
      help={
        props.help ?? (
          <Show when={props.phase !== 'searching' && props.goal}>
            <Details
              purpose="help"
              title={t`How to play`}
              toggleTestId={key() + '-guide'}
            >
              <Narrative purpose="body">{props.goal}</Narrative>
            </Details>
          </Show>
        )
      }
      eyebrow={
        <Show
          when={rated()}
          fallback={
            <>
              <Stakes terms={props} />
              {timeTerms(props)}
            </>
          }
        >
          <Show when={choosing() && props.play === 'ranked' && props.timed}>
            <Trans>Find a match</Trans>
          </Show>
          {timeTerms(props)}
          <Show when={!choosing()}>
            <Stakes terms={props} />
          </Show>
        </Show>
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
function OpponentStrength(props: { strength: Strength }) {
  const id = () => `play-bots-${props.strength.side}-difficulty`;
  return (
    <Show when={props.strength.levels.length > 1}>
      <Choice
        purpose="preference"
        accessibleName={t`Difficulty`}
        dataSet={{ testid: id(), value: props.strength.selected ?? '' }}
        options={props.strength.levels.map((key) => ({
          key,
          label:
            key === 'easy' ? t`Easy` : key === 'medium' ? t`Medium` : t`Hard`,
          testid: `${id()}-${key}`,
        }))}
        value={props.strength.selected ?? ''}
        change={(value) => {
          const difficulty = props.strength.levels.find(
            (each) => each === value
          );
          if (
            difficulty !== undefined &&
            difficulty !== props.strength.selected
          )
            props.strength.choose(difficulty);
        }}
      />
    </Show>
  );
}
/** Identify the practice opponent and the available difficulty choices. */
export function PracticeOpponent(props: {
  identity: JSX.Element;
  name: JSX.Element;
  seat: JSX.Element;
  message: string | undefined;
  id: string;
  strength: Strength;
}): JSX.Element {
  return (
    <GameOpponentCard
      avatar={props.identity}
      name={props.name}
      caption={props.seat}
      line={props.message}
      dataSet={{ testid: props.id }}
    >
      <OpponentStrength strength={props.strength} />
    </GameOpponentCard>
  );
}

/** The agreed settings and the operation that edits them before play begins. */
export function MatchSettings(props: {
  clock?: Clock | undefined;
  summary?: JSX.Element | undefined;
  children: JSX.Element;
}): JSX.Element {
  return (
    <Details
      purpose="alternatives"
      toggleTestId="game-session-options"
      closeTestId="game-session-options-close"
      title={t`Game settings`}
      summary={
        <>
          <Show when={props.clock}>
            {(clock) => (
              <ClockTerms
                minutes={clock().minutes}
                increment={clock().increment}
              />
            )}
          </Show>
          <Show when={props.summary && props.clock}>{' · '}</Show>
          <Show when={props.summary}>{props.summary}</Show>
        </>
      }
    >
      {props.children}
    </Details>
  );
}

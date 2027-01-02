import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  Details,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import styles from './game-lobby/game-lobby.module.css';
import { CurrentGame, gameMotif } from './game-tile/index';

export { MoveReview } from './game-action-bar/index';
export {
  type ReplayPace,
  type ReplaySpeed,
  ReviewMoves,
} from './game-move-steps/index';
export { GamePlayerRatedName as RatedOpponent } from './game-player-rail/index';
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
import type { StateSubject } from '@platform/ui-semantic-client/semantic-state';
import {
  Signal,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import {
  type Accessor,
  createMemo,
  createSignal,
  createUniqueId,
  Match,
  Show,
  Switch,
  untrack,
} from 'solid-js';
import { Playfield, PlaySession } from './game-activity';
import {
  GameSearchBoardOverlay,
  GameSearchFallbackBoard,
  GameSearchPreviewBoard,
  GameSearchStage,
  type GameSearchStageProps,
  type GameSearchStatItem,
  SearchSummary,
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
          | 'arena'
          | undefined;
        readonly content: JSX.Element;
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
        props.search.board ? (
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
          <GameSearchPreviewBoard>{preview().content}</GameSearchPreviewBoard>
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
        <SearchSummary
          offline={offline()}
          elapsed={props.elapsed}
          detail={props.detail}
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
  createSteadyEffect(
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

import { GameCommand } from './game-command/index';
import { GameModeCard } from './game-lobby/index';
import {
  PresetButtons,
  type SetupPresetOption,
} from './game-menu-screen/preset-buttons';
import { GameActions } from './game-section/index';

type DirectDecision =
  | {
      task: 'invitation';
      side: string;
      describedBy: string;
      answer: (answer: 'accept' | 'decline') => Promise<void>;
    }
  | {
      task: 'commit';
      scope?: 'match' | 'session' | undefined;
      offline: boolean;
      complete: boolean;
      randomize: () => void;
      choose: () => Promise<void>;
    };

type Decision =
  | DirectDecision
  | {
      task: 'presets';
      presets: readonly SetupPresetOption[];
      opening: boolean;
    };

function decisions(req: DirectDecision): JSX.Element {
  switch (req.task) {
    case 'invitation':
      return (
        <>
          <GameCommand
            intent="accept-invite"
            describedBy={req.describedBy}
            label={<Trans>Accept</Trans>}
            dataSet={{ testid: `game-session-${req.side}-accept` }}
            run={() => req.answer('accept')}
          />
          <GameCommand
            intent="decline-invite"
            describedBy={req.describedBy}
            label={<Trans>Decline</Trans>}
            dataSet={{ testid: `game-session-${req.side}-decline` }}
            run={() => req.answer('decline')}
          />
        </>
      );
    case 'commit': {
      const reason = createUniqueId();
      const held = () => req.offline || !req.complete;
      const prefix =
        req.scope === 'session' ? 'game-session-setup' : 'multiplayer-setup';
      return (
        <>
          <Action
            purpose="alternative"
            task="shuffle"
            label={<Trans>Shuffle</Trans>}
            dataSet={{ testid: `${prefix}-random` }}
            describedBy={req.offline ? reason : undefined}
            disabled={req.offline}
            run={() => req.randomize()}
          />
          <GameCommand
            intent="choose-setup"
            label={<Trans>Ready</Trans>}
            dataSet={{ testid: `${prefix}-choose` }}
            describedBy={held() ? reason : undefined}
            disabled={held()}
            run={() => req.choose()}
          />
          <Show when={held()}>
            <Supplement purpose="description" id={reason}>
              {req.offline
                ? t`Reconnect to change or confirm your setup.`
                : t`Finish your setup or choose Shuffle first.`}
            </Supplement>
          </Show>
        </>
      );
    }
  }
}
/** Offer the choices for one game setup decision and report the selection. */
export function SetupDecision(props: Decision): JSX.Element {
  return (
    <Show
      when={props.task === 'presets' ? props : undefined}
      fallback={
        <GameActions sizing={props.task === 'commit' ? 'content' : 'fill'}>
          {props.task === 'presets' ? null : decisions(props)}
        </GameActions>
      }
    >
      {(presets) => (
        <PresetButtons
          presets={presets().presets}
          opening={presets().opening}
        />
      )}
    </Show>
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
      target?: string | undefined;
      phase: 'choice' | 'searching';
      choosingStakes?: boolean;
      /** A casual match leaves ratings alone; only explicit rated games count. */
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
function matchmakingTime(terms: Extract<Conditions, { play: 'ranked' }>) {
  if (terms.timed) return null;
  return (
    <>
      <Phrase purpose="citation" testId="multiplayer-find-clock">
        {terms.target ?? <Trans>Untimed</Trans>}
      </Phrase>
      {terms.choosingStakes ? null : '\u00a0· '}
    </>
  );
}

function timeTerms(terms: Conditions): JSX.Element {
  if (terms.play === 'ranked') return matchmakingTime(terms);
  if (terms.play === 'bots' && terms.phase === 'entry') return null;
  const clock =
    terms.phase === 'setup' && terms.clock !== 'configurable'
      ? terms.clock
      : null;
  return (
    <>
      <Show when={clock}>{'\u00a0· '}</Show>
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
  terms.play === 'ranked' && terms.stakes !== 'rated';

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
function isModeFirstHeader(terms: Conditions): boolean {
  return terms.phase === 'entry' || terms.phase === 'choice';
}

function modeFirstSubject(terms: Conditions): StateSubject | undefined {
  if (!isModeFirstHeader(terms)) return undefined;
  if (terms.play === 'ranked') return 'matchmaking';
  return terms.play === 'bots' ? 'automation' : 'friends';
}

function modeFirstTitle(terms: Conditions): JSX.Element {
  if (terms.play === 'ranked') return <Trans>Find a match</Trans>;
  return terms.play === 'bots' ? (
    <Trans>Play a bot</Trans>
  ) : (
    <Trans>Play with friends</Trans>
  );
}

function ModeFirstEyebrow(props: { readonly terms: Conditions }): JSX.Element {
  const key = () => modeKey(props.terms);
  return (
    <Show
      when={props.terms.play !== 'ranked'}
      fallback={<Trans>Online matchmaking</Trans>}
    >
      <Phrase purpose="citation" testId={`${key()}-unrated`}>
        <Trans>Unrated</Trans>
      </Phrase>
      {timeTerms(props.terms)}
    </Show>
  );
}

/**
 * Describe what is being played, the goal and the stakes for the
 * participants. Before a game is committed (`entry` / `choice`), the header
 * names only the mode so information flows top-down into the Game picker.
 */
export function PlayConditions(
  props: Conditions & {
    name: JSX.Element;
    goal?: JSX.Element;
    help?: JSX.Element;
  }
): JSX.Element {
  const modeFirst = () => isModeFirstHeader(props);
  const choosing = () => props.play === 'ranked' && props.choosingStakes;
  const rated = () => props.play === 'ranked';
  const key = () => modeKey(props);
  return (
    <GameModeCard
      subject={modeFirstSubject(props)}
      title={modeFirst() ? modeFirstTitle(props) : props.name}
      summary={props.phase === 'searching' ? props.goal : undefined}
      help={
        modeFirst()
          ? undefined
          : (props.help ?? (
              <Show when={props.phase !== 'searching' && props.goal}>
                <Details
                  purpose="help"
                  title={t`How to play`}
                  toggleTestId={key() + '-guide'}
                >
                  <Narrative purpose="body">{props.goal}</Narrative>
                </Details>
              </Show>
            ))
      }
      eyebrow={
        <Show when={!modeFirst()} fallback={<ModeFirstEyebrow terms={props} />}>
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

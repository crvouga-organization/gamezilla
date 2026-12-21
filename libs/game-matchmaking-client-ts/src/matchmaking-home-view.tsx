import {
  GameSetupMode,
  useSetupGameName,
} from '@libs/spaces-client-ts/game-setup-mode';
import { GameCommand } from '@pkgs/game-ui-client-ts/game-command';
import { PreparationStep } from '@pkgs/game-ui-client-ts/game-menu-screen';
import { PlayConditions } from '@pkgs/game-ui-client-ts/game-subject';
import { Plural, Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Narrative,
  Phrase,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Allowance } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { MultiplayerGuideView } from './multiplayer-guide-view';
import {
  MultiplayerLobbyPlace,
  type MultiplayerPlaceFrame,
} from './multiplayer-place-frame';
import type { MultiplayerRatingView } from './multiplayer-ratings';
import { MultiplayerRatingsView } from './multiplayer-ratings-view';
import { MultiplayerTimeControlView } from './multiplayer-time-control-view';
import { ReturnOffer } from './return-to-game-offer';
import type { UnfinishedGame } from './use-unfinished-game';

export type MultiplayerFindChoice = {
  readonly modeName?: string | undefined;
  readonly players: number;
  readonly timed: boolean;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly { id: string; name: string }[] | undefined;
  readonly timeControl: string;
  readonly fresh?: boolean | undefined;
};

type FindProps = MultiplayerPlaceFrame & {
  readonly title: string;
  /** How the game is won, in one sentence, where the game says. */
  readonly goal?: string | undefined;
  readonly find: MultiplayerFindChoice;
  /**
   * Searching is refused for now (a guest's daily games are used up): the
   * notice says why and how to go on, and the command waits, held back.
   */
  readonly findRefused?: boolean | undefined;
  /**
   * No connection: said on the dock's status line, right over the held
   * command it explains, never in a card that can be dismissed.
   */
  readonly offline?: boolean | undefined;
  /**
   * The way past a refusal (Sign in, once a guest's games are used): it
   * takes the dock's place, the one filled command, instead of a Find
   * that cannot be pressed.
   */
  readonly forward?:
    | { readonly label: string; readonly onPress: () => void }
    | undefined;
  /**
   * Why searching is refused (a guest's daily games are used), said right
   * over the dock's command that answers it, never a screen away.
   */
  readonly watchAd?: DenialView['action'];
  readonly denial?: DenialView | undefined;
  readonly retry?: boolean;
  readonly ratings: readonly MultiplayerRatingView[];
  readonly onChooseTimeControl: (timeControl: string) => void;
  /** Starts a search, at the chosen time control when the game is timed. */
  readonly onFind: (timeControl: string | undefined) => Promise<void>;
  /**
   * The person's unfinished game, offered in place of the search's command:
   * seeking is never offered while a game is unfinished.
   */
  readonly returnTo?: UnfinishedGame | undefined;
  /** Goes back to that game's board. */
  readonly onReturn?: (() => void) | undefined;
  readonly onReview?: (() => void) | undefined;
  /**
   * How many matched games are left today, said only once few are, with the
   * way to play unlimited (its unlock's label and action).
   */
  readonly gamesLeft?: MatchedGamesLeftView | undefined;
};

export type MatchedGamesLeftView = {
  readonly left: number;
  readonly action?:
    | { readonly label: string; readonly onPress: () => void }
    | undefined;
};

function GamesLeftNotice(props: {
  readonly gamesLeft: MatchedGamesLeftView;
}): JSX.Element {
  const left = () => props.gamesLeft.left;
  return (
    <Allowance
      title={
        <Plural
          value={left()}
          one="# free game left today"
          other="# free games left today"
        />
      }
      body={<Trans>Plus members play unlimited matched games.</Trans>}
      action={
        props.gamesLeft.action === undefined
          ? undefined
          : {
              label: <>{props.gamesLeft.action.label}</>,
              onClick: () => props.gamesLeft.action?.onPress(),
            }
      }
      dataSet={{
        testid: 'multiplayer-games-left',
        left: String(left()),
      }}
    />
  );
}

function PlayersNeeded(props: {
  readonly find: MultiplayerFindChoice;
}): JSX.Element {
  const count = () => props.find.players;
  return (
    <Show
      when={props.find.timed}
      fallback={
        <Trans>
          A game needs {count()} players including you. Find {count() - 1} other
          players.
        </Trans>
      }
    >
      <Trans>
        A game needs {count()} players including you. Find {count() - 1} other
        players at the same clock choice.
      </Trans>
    </Show>
  );
}

function MatchNotes(props: {
  readonly match: Pick<FindProps, 'find'>;
}): JSX.Element {
  return (
    <Narrative purpose="metadata">
      <Show when={props.match.find.players > 2}>
        <Phrase purpose="citation" testId="multiplayer-find-players">
          <PlayersNeeded find={props.match.find} />
        </Phrase>{' '}
      </Show>
      <Phrase purpose="citation" testId="multiplayer-find-space">
        <Show
          when={props.match.find.players > 2}
          fallback={
            <Trans>
              The game opens in this space, where everyone can watch. Your
              opponent plays from their own space.
            </Trans>
          }
        >
          <Trans>
            The game opens in this space, where everyone can watch. Other
            players join from their own spaces.
          </Trans>
        </Show>
      </Phrase>
    </Narrative>
  );
}

function DockDenial(props: { readonly denial: DenialView }): JSX.Element {
  const body = () => props.denial.body;
  return (
    <>
      <Narrative
        purpose="conclusion"
        update="event"
        dataSet={body() === undefined ? props.denial.dataSet : undefined}
      >
        {props.denial.title}
      </Narrative>
      <Show when={body()}>
        {(text) => (
          <Narrative
            purpose="guidance"
            meaning="inactive"
            dataSet={props.denial.dataSet}
          >
            {text()}
          </Narrative>
        )}
      </Show>
    </>
  );
}

function DockOfflineLine(props: { readonly players: number }): JSX.Element {
  return (
    <Narrative
      purpose="turn"
      meaning="warning"
      update="event"
      testId="multiplayer-offline"
    >
      <Show
        when={props.players > 2}
        fallback={<Trans>Connect to find an opponent.</Trans>}
      >
        <Trans>Connect to find players.</Trans>
      </Show>
    </Narrative>
  );
}

function DockFindButton(props: {
  readonly match: Pick<FindProps, 'find' | 'onFind' | 'findRefused' | 'retry'>;
}): JSX.Element {
  const many = () => props.match.find.players > 2;
  return (
    <GameCommand
      intent="find-rival"
      label={
        <Show
          when={props.match.retry}
          fallback={
            <Show when={many()} fallback={<Trans>Find an opponent</Trans>}>
              <Trans>Find players</Trans>
            </Show>
          }
        >
          <Trans>Retry search</Trans>
        </Show>
      }
      run={() =>
        props.match.onFind(
          props.match.find.timed ? props.match.find.timeControl : undefined
        )
      }
      disabled={props.match.findRefused === true}
      dataSet={{ testid: 'multiplayer-find' }}
    />
  );
}

function FindDock(props: { readonly match: FindProps }): JSX.Element {
  return (
    <PreparationStep
      task="search"
      progress={
        <>
          <Show when={props.match.denial}>
            {(denial) => <DockDenial denial={denial()} />}
          </Show>
          <Show when={props.match.offline === true}>
            <DockOfflineLine players={props.match.find.players} />
          </Show>
        </>
      }
    >
      <Show when={props.match.watchAd} keyed>
        {(watch) => (
          <Action
            scope="step"
            label={watch.label}
            run={watch.onPress}
            dataSet={{ testid: 'multiplayer-watch-ad' }}
          />
        )}
      </Show>
      <Show when={props.match.forward} keyed>
        {(forward) => (
          <Action
            scope="step"
            purpose={props.match.watchAd === undefined ? 'primary' : 'support'}
            label={forward.label}
            run={() => forward.onPress()}
            dataSet={{ testid: 'multiplayer-find-forward' }}
          />
        )}
      </Show>
      <Show
        when={
          props.match.forward === undefined && props.match.watchAd === undefined
        }
      >
        <DockFindButton match={props.match} />
      </Show>
    </PreparationStep>
  );
}

function PreviousMatch(props: {
  readonly onReview: FindProps['onReview'];
}): JSX.Element {
  return (
    <Show when={props.onReview} keyed>
      {(review) => (
        <Action
          purpose="alternative"
          task="history"
          label={<Trans>Game record</Trans>}
          run={review}
          dataSet={{ testid: 'multiplayer-review-last' }}
        />
      )}
    </Show>
  );
}

function ModeRatingsLine(props: {
  readonly modeName: string | undefined;
}): JSX.Element {
  return (
    <Show when={props.modeName}>
      {(mode) => (
        <Narrative purpose="metadata">
          <Trans>Your ratings · {mode()}</Trans>
        </Narrative>
      )}
    </Show>
  );
}

function ClockChoice(props: { readonly match: FindProps }): JSX.Element {
  return (
    <Show
      when={props.match.find.timed}
      fallback={
        <MultiplayerRatingsView
          ratings={props.match.ratings}
          modeName={props.match.find.modeName}
        />
      }
    >
      <ModeRatingsLine modeName={props.match.find.modeName} />
      <MultiplayerTimeControlView
        players={props.match.find.players}
        customIncrement={props.match.find.customIncrement}
        presets={props.match.find.presets}
        timeControl={props.match.find.timeControl}
        ratings={props.match.ratings}
        onChoose={props.match.onChooseTimeControl}
      />
    </Show>
  );
}

function MatchDetails(props: { readonly match: FindProps }): JSX.Element {
  return (
    <>
      <MatchNotes match={props.match} />
      <PreviousMatch onReview={props.match.onReview} />
      <MultiplayerGuideView />
    </>
  );
}

/**
 * The setup of finding an opponent: what will be played, then the clock
 * inline with the person's rating at each speed (or the game's one rating
 * when there is no clock to choose), then where the game opens and how a
 * search works, and the search's one command in a dock (or, while the
 * person has an unfinished game, the way back).
 */
export function MatchmakingHomeView(props: FindProps): JSX.Element {
  const gameName = useSetupGameName();
  return (
    <MultiplayerLobbyPlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      notices={props.notices}
      dock={
        <Show when={props.returnTo} fallback={<FindDock match={props} />}>
          {(game) => (
            <PreparationStep task="return">
              <ReturnOffer
                game={game()}
                scope="matchmaking"
                finishFirst
                onReturn={() => props.onReturn?.()}
              />
            </PreparationStep>
          )}
        </Show>
      }
    >
      <PlayConditions
        play="ranked"
        phase="choice"
        timed={props.find.timed}
        name={gameName ?? props.title}
        goal={gameName ? undefined : props.goal}
      />
      <Show when={props.returnTo === undefined}>
        <GameSetupMode activity="matchmaking" />
      </Show>
      <ClockChoice match={props} />
      <Show when={props.find.fresh === true}>
        <Narrative purpose="metadata" testId="multiplayer-unavailable">
          <Phrase purpose="citation" update="event">
            <Trans>
              No ranked game here yet. Your first search starts one.
            </Trans>
          </Phrase>
        </Narrative>
      </Show>
      <Show when={props.returnTo === undefined ? props.gamesLeft : undefined}>
        {(gamesLeft) => <GamesLeftNotice gamesLeft={gamesLeft()} />}
      </Show>
      <MatchDetails match={props} />
    </MultiplayerLobbyPlace>
  );
}

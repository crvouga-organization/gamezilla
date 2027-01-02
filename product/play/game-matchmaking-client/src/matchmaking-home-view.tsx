import { t } from '@lingui/core/macro';
import { Plural, Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import { Allowance } from '@platform/ui-semantic-client/semantic-state';
import {
  type PlayStakes,
  stakesOf,
} from '@product/game-matchmaking-shared/match-choice';
import { createLossAfterFirstConnection } from '@product/game-session-client/settled-connection-loss';
import { GameCommand } from '@product/game-ui-client/game-command';
import { PreparationStep } from '@product/game-ui-client/game-menu-screen';
import { PlayConditions } from '@product/game-ui-client/game-subject';
import {
  GameSetupMode,
  SpaceGameSelect,
  useSetupGameName,
} from '@product/spaces-client/game-setup-mode';
import type { JSX } from '@solidjs/web';
import { createUniqueId, Show } from 'solid-js';
import { MultiplayerGuideView } from './multiplayer-guide-view';
import {
  MultiplayerLobbyPlace,
  MultiplayerMenuPlace,
  type MultiplayerPlaceFrame,
} from './multiplayer-place-frame';
import type { MultiplayerRatingView } from './multiplayer-ratings';
import { MultiplayerRatingsView } from './multiplayer-ratings-view';
import {
  ClockBudget,
  type GamePreset,
  MultiplayerTimeControlView,
} from './multiplayer-time-control-view';
import { ReturnOffer } from './return-to-game-offer';
import { turnLimitText } from './time-control-name';
import type { UnfinishedGame } from './use-unfinished-game';

export type MultiplayerFindChoice = {
  readonly modeName?: string | undefined;
  readonly players: number;
  readonly timed: boolean;
  readonly turnSeconds?: number | undefined;
  readonly customIncrement?: boolean | undefined;
  readonly presets?: readonly GamePreset[] | undefined;
  readonly timeControl: string;
  readonly fresh?: boolean | undefined;
  readonly stakes?: PlayStakes | undefined;
};

type FindProps = MultiplayerPlaceFrame & {
  readonly title: string;
  /** How the game is won, in one sentence, where the game says. */
  readonly goal?: string | undefined;
  readonly find: MultiplayerFindChoice;
  /**
   * Searching is held back (offline or device pending).
   */
  readonly findRefused?: boolean | undefined;
  /**
   * No connection: said on the dock's status line, right over the held
   * command it explains, never in a card that can be dismissed.
   */
  readonly offline?: boolean | undefined;
  readonly retry?: boolean;
  readonly ratings: readonly MultiplayerRatingView[];
  readonly onChooseTimeControl: (timeControl: string) => void;
  readonly onOpenSettings?: (() => void) | undefined;
  readonly onChooseStakes: (stakes: PlayStakes) => void;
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
          one="# matched game left today"
          other="# matched games left today"
        />
      }
      body={<Trans>Resets at midnight UTC.</Trans>}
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
      fallback={<Trans>We’ll find {count() - 1} more players.</Trans>}
    >
      <Trans>
        We’ll find {count() - 1} more players who chose the same time.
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
        <Trans>
          Up to eight people can watch across the players’ spaces. Only friends
          of the host can watch rated games. Choose Nobody under Live spaces
          &amp; online status in Privacy to stop people watching.
        </Trans>
      </Phrase>
    </Narrative>
  );
}

function DockOfflineLine(props: {
  readonly id: string;
  readonly players: number;
}): JSX.Element {
  return (
    <Narrative
      id={props.id}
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
  readonly describedBy: string | undefined;
}): JSX.Element {
  const many = () => props.match.find.players > 2;
  return (
    <GameCommand
      intent="find-rival"
      describedBy={props.describedBy}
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

function StakesLine(props: {
  readonly find: MultiplayerFindChoice;
}): JSX.Element {
  return (
    <Narrative purpose="metadata" testId="multiplayer-stakes-note">
      <Show
        when={stakesOf(props.find) === 'casual'}
        fallback={
          <Trans>
            Only rated opponents. The result counts toward your rating.
          </Trans>
        }
      >
        <Trans>Only casual opponents. Your rating stays the same.</Trans>
      </Show>
    </Narrative>
  );
}

function StakesChoice(props: { readonly match: FindProps }): JSX.Element {
  return (
    <SetupChoice<PlayStakes>
      label={t`Rating`}
      options={[
        {
          key: 'casual',
          label: t`Casual`,
          testid: 'multiplayer-stakes-casual',
        },
        { key: 'rated', label: t`Rated`, testid: 'multiplayer-stakes-rated' },
      ]}
      value={stakesOf(props.match.find)}
      change={props.match.onChooseStakes}
      dataSet={{ testid: 'multiplayer-stakes' }}
    />
  );
}

function FindDock(props: { readonly match: FindProps }): JSX.Element {
  const offlineId = createUniqueId();
  const lost = createLossAfterFirstConnection(
    () => props.match.offline === true
  );
  return (
    <PreparationStep
      task="search"
      progress={
        <Show when={lost()}>
          <DockOfflineLine id={offlineId} players={props.match.find.players} />
        </Show>
      }
    >
      <DockFindButton
        match={props.match}
        describedBy={lost() ? offlineId : undefined}
      />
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

function ClockChoice(props: { readonly match: FindProps }): JSX.Element {
  return (
    <Show when={props.match.find.timed}>
      <MultiplayerTimeControlView
        modeName={props.match.find.modeName}
        customIncrement={props.match.find.customIncrement}
        presets={props.match.find.presets}
        timeControl={props.match.find.timeControl}
        ratings={props.match.ratings}
        onChoose={props.match.onChooseTimeControl}
        onOpen={props.match.onOpenSettings}
      />
    </Show>
  );
}

function MatchGuide(props: { readonly match: FindProps }): JSX.Element {
  const find = () => props.match.find;
  return (
    <MultiplayerGuideView onOpen={props.match.onOpenSettings}>
      <Show when={props.match.goal}>
        {(goal) => <Narrative purpose="metadata">{goal()}</Narrative>}
      </Show>
      <Show
        when={find().timed}
        fallback={
          <MultiplayerRatingsView
            ratings={props.match.ratings}
            modeName={find().modeName}
          />
        }
      >
        <ClockBudget
          players={find().players}
          timeControl={find().timeControl}
        />
      </Show>
      <Show when={find().fresh === true}>
        <Narrative purpose="metadata" testId="multiplayer-unavailable">
          <Phrase purpose="citation" update="event">
            <Trans>Find an opponent to play your first match.</Trans>
          </Phrase>
        </Narrative>
      </Show>
      <MatchNotes match={props.match} />
    </MultiplayerGuideView>
  );
}

function UntimedPace(props: {
  readonly find: MultiplayerFindChoice;
}): JSX.Element {
  return (
    <Show when={!props.find.timed}>
      <Narrative purpose="metadata">
        <Phrase purpose="citation" testId="multiplayer-find-clock">
          {turnLimitText(props.find.turnSeconds) ?? <Trans>Untimed</Trans>}
        </Phrase>
      </Narrative>
    </Show>
  );
}

function MatchSettings(input: { readonly match: FindProps }): JSX.Element {
  const props = input.match;
  const gameName = useSetupGameName();
  return (
    <MultiplayerLobbyPlace
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      notices={props.notices}
      dock={<FindDock match={props} />}
    >
      <PlayConditions
        play="ranked"
        phase="choice"
        choosingStakes
        stakes={stakesOf(props.find)}
        timed={props.find.timed}
        target={turnLimitText(props.find.turnSeconds)}
        name={gameName() ?? props.title}
      />
      <SpaceGameSelect
        onOpen={props.onOpenSettings}
        help={<MatchGuide match={props} />}
      />
      <GameSetupMode activity="matchmaking" onOpen={props.onOpenSettings} />
      <UntimedPace find={props.find} />
      <ClockChoice match={props} />
      <StakesChoice match={props} />
      <StakesLine find={props.find} />
      <Show when={props.gamesLeft}>
        {(gamesLeft) => <GamesLeftNotice gamesLeft={gamesLeft()} />}
      </Show>
      <PreviousMatch onReview={props.onReview} />
    </MultiplayerLobbyPlace>
  );
}

export function MatchmakingHomeView(props: FindProps): JSX.Element {
  return (
    <Show when={props.returnTo} fallback={<MatchSettings match={props} />}>
      {(game) => (
        <MultiplayerMenuPlace
          stage={props.stage}
          title={<Trans>Find a match</Trans>}
          notices={props.notices}
        >
          <ReturnOffer
            game={game()}
            scope="matchmaking"
            finishFirst
            onReturn={() => props.onReturn?.()}
          />
        </MultiplayerMenuPlace>
      )}
    </Show>
  );
}

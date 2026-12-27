import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import { GameActivity } from '@product/game-ui-client/game-activity';
import { Preparation } from '@product/game-ui-client/game-menu-screen';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { MultiplayerStage } from './use-multiplayer-stage';

export type MultiplayerPlaceFrame = {
  readonly stage: MultiplayerStage;
  readonly boardPending?: boolean | undefined;
  /** The clock the game is played at, as its figures (`5+0`); none when untimed. */
  readonly clock?: string | undefined;
  /** What an untimed game is played to (`First to 11`), where the clock would be. */
  readonly target?: string | undefined;
  /** Whether the match moves ratings; rated unless it says otherwise. */
  readonly stakes?: PlayStakes | undefined;
  /** The connection, and a refusal that is not a move on the live board. */
  readonly notices: JSX.Element;
};

function placeMark(
  frame: Pick<MultiplayerPlaceFrame, 'stage'>
): Record<string, string> {
  return { testid: 'multiplayer-screen', stage: frame.stage };
}

function placeScreenId(frame: Pick<MultiplayerPlaceFrame, 'stage'>): string {
  return `matchmaking-${frame.stage}`;
}

/** A hub or a choice: one titled column of rows under the notices. */
export function MultiplayerMenuPlace(
  props: MultiplayerPlaceFrame & {
    readonly title: JSX.Element;
    readonly subtitle?: JSX.Element | undefined;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <Activity
      purpose="task"
      route={placeScreenId(props)}
      title={props.title}
      description={props.subtitle}
      dataSet={placeMark(props)}
    >
      {props.notices}
      {props.children}
    </Activity>
  );
}

/**
 * Before a game: what is about to be played over the one command that
 * starts the search, held at the foot of the
 * screen.
 */
export function MultiplayerLobbyPlace(
  props: MultiplayerPlaceFrame & {
    readonly dock: JSX.Element;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <Preparation activity="matchmaking" stage={props.stage} next={props.dock}>
      {props.notices}
      {props.children}
    </Preparation>
  );
}

/**
 * A stage or a result: the game's own screen, around its board, under the
 * game's name and what is played for (`Rated · 5+0`, `Casual · First to
 * 11`).
 */
export function MultiplayerStagePlace(
  props: Omit<MultiplayerPlaceFrame, 'notices'> & {
    readonly boardMenu?: JSX.Element;
    readonly title: JSX.Element;
    readonly children: JSX.Element;
  }
): JSX.Element {
  return (
    <GameActivity
      activity="match"
      boardMenu={props.boardMenu}
      stage={props.stage}
      clock={props.clock}
      target={props.target}
      stakes={props.stakes}
      name={props.title}
    >
      <Show when={!props.boardPending} fallback={<Loading scope="section" />}>
        {props.children}
      </Show>
    </GameActivity>
  );
}

import type { ClassroomProgress } from '@libs/how-to-play-client-ts/classroom';
import type { GameCourse } from '@libs/how-to-play-client-ts/course';
import { GameHowToPlayView } from '@libs/how-to-play-client-ts/tour';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import type { CompanionSpeaker } from '@pkgs/game-companion-client-ts/guidance';
import {
  type GameMenuChoice,
  GameMenuScreen,
} from '@pkgs/game-ui-client-ts/game-menu-screen';
import { GameHubDeck } from '@pkgs/game-ui-client-ts/game-subject';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCues } from '@pkgs/turn-game-shared-ts/game-cue';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import type { GameMenuPlace } from './game-menu-places';
import { SHARED_GAME_SCREEN } from './shared-game-screens';

export const HOW_TO_PLAY_CHOICE = 'how-to-play';

export type GameMenuChoiceView = {
  readonly screen: string;
  readonly title: JSX.Element;
  readonly status?: JSX.Element | undefined;
};

const destination: Readonly<Record<string, GameMenuChoice['destination']>> = {
  [SHARED_GAME_SCREEN.puzzlesHome]: 'puzzles',
  [SHARED_GAME_SCREEN.puzzleStats]: 'statistics',
  [SHARED_GAME_SCREEN.puzzlePacksHome]: 'puzzles',
  [SHARED_GAME_SCREEN.puzzleBuildHome]: 'buildPuzzle',
  [SHARED_GAME_SCREEN.puzzleHistoryHome]: 'history',
  [SHARED_GAME_SCREEN.vsHuman]: 'sharedPlay',
  [SHARED_GAME_SCREEN.vsBot]: 'practiceBot',
  [SHARED_GAME_SCREEN.matchmakingHome]: 'matchmaking',
  [SHARED_GAME_SCREEN.tournaments]: 'tournaments',
  [SHARED_GAME_SCREEN.historyHome]: 'history',
  [SHARED_GAME_SCREEN.settings]: 'settings',
  study: 'study',
  [HOW_TO_PLAY_CHOICE]: 'instructions',
};

export type GameHomeScreenViewProps = {
  readonly Study?: ((props: GameStudyProps) => JSX.Element) | undefined;
  /** The game's name. */
  readonly title: string;
  readonly gameId: string;
  readonly active?: boolean | undefined;
  readonly speaker?: CompanionSpeaker | undefined;
  /** One line under the name: what the game is. */
  readonly subtitle: JSX.Element;
  /** How many people one game seats; left out for a game played alone. */
  readonly players?: number | undefined;
  /** Practice steps offered behind this device's How to play row. */
  readonly lesson?: GameCourse | undefined;
  /** Sound cues for the game's board transitions during lessons. */
  readonly cues?: GameCues | undefined;
  /** Optional account-synced lesson progress when shown locally. */
  readonly progress?: ClassroomProgress | undefined;
  /** The template screens the game offers, in the one order every game shares. */
  readonly choices: readonly GameMenuChoiceView[];
  readonly onChoose: (screen: string) => void;
  /** The choice tapped and on its way open, marked busy until it shows. */
  readonly opening?: string | undefined;
  /** The small screen this device shows: the choices, or how to play. */
  readonly place: GameMenuPlace;
  readonly onOpen: (place: GameMenuPlace) => void;
};

function menuChoice(
  choice: GameMenuChoiceView,
  onClick: () => void
): GameMenuChoice {
  return {
    key: choice.screen,
    title: choice.title,
    status: choice.status,
    destination: destination[choice.screen] ?? 'play',
    dataSet: { testid: Handles.gameChoice(choice.screen) },
    onClick,
  };
}

function useLessonStanding(
  game: () => GameHomeScreenViewProps
): () => string | undefined {
  const { t } = useLingui();
  return () => {
    const { progress, lesson } = game();
    if (!lesson || !progress || progress.ready?.() === false) return undefined;
    const total = lesson.lessonIds.length;
    const done = lesson.lessonIds.filter(progress.completed).length;
    if (done === 0) return undefined;
    return done === total
      ? t`Course complete`
      : t`${done} of ${total} lessons complete`;
  };
}

function ownChoices(
  game: GameHomeScreenViewProps,
  lessonStanding: string | undefined
): GameMenuChoice[] {
  const rows: GameMenuChoice[] = [];
  if (game.Study)
    rows.push(
      menuChoice(
        {
          screen: 'study',
          title: <Trans>Practice and analysis</Trans>,
        },
        () => game.onOpen({ screen: 'study' })
      )
    );
  if (game.lesson !== undefined)
    rows.push(
      menuChoice(
        {
          screen: HOW_TO_PLAY_CHOICE,
          title: <Trans>How to play</Trans>,
          status: lessonStanding,
        },
        () => game.onOpen({ screen: 'how-to-play' })
      )
    );
  return rows;
}

function GameMenuHub(props: {
  readonly game: GameHomeScreenViewProps;
}): JSX.Element {
  const lessonStanding = useLessonStanding(() => props.game);
  const choices = createMemo((): GameMenuChoice[] => {
    const rows = props.game.choices.map((choice) =>
      menuChoice(choice, () => props.game.onChoose(choice.screen))
    );
    const settings =
      rows.at(-1)?.key === SHARED_GAME_SCREEN.settings ? rows.pop() : undefined;
    rows.push(...ownChoices(props.game, lessonStanding()));
    if (settings) rows.push(settings);
    return rows;
  });
  return (
    <GameMenuScreen
      screenId="game-home"
      dataSet={{ testid: Handles.gameChoices }}
      title={props.game.title}
      gameId={props.game.gameId}
      subtitle={props.game.subtitle}
      players={props.game.players}
      choices={choices()}
      opening={props.game.opening}
    />
  );
}

/**
 * A game's menu in a space, presentational: a hub of the template screens
 * the game offers, with the same treatment for every destination.
 * How to play is a small place of its own behind the hub,
 * opened by its row.
 * `GameMenu` decides which choices the game offers, opens the screen each
 * one names and keeps this device's place.
 */
export function GameHomeScreenView(
  props: GameHomeScreenViewProps
): JSX.Element {
  const cuePort = useGameCuePort();
  const course = createMemo(() => {
    const lesson = props.lesson;
    return lesson && { lesson, gameId: props.gameId };
  });
  const showingHub = createMemo(
    () =>
      props.place.screen === 'home' ||
      (props.place.screen === 'study' && props.Study === undefined)
  );
  return (
    <GameHubDeck
      paneId={`game-home-${props.gameId}`}
      showingHub={showingHub}
      hub={() => <GameMenuHub game={props} />}
    >
      <Show when={props.active !== false}>
        <Switch>
          <Match when={props.place.screen === 'study' && props.Study} keyed>
            {(Study) => (
              <Study onExit={() => props.onOpen({ screen: 'home' })} />
            )}
          </Match>
          <Match when={!showingHub()}>
            <Show when={course()} keyed>
              {({ lesson: { Lessons }, gameId }) => (
                <Lessons>
                  {(lesson) => (
                    <GameHowToPlayView
                      title={props.title}
                      summary={props.subtitle}
                      lesson={lesson}
                      gameId={gameId}
                      speaker={props.speaker}
                      cues={props.cues}
                      onCue={cuePort.play}
                      progress={props.progress}
                      activeId={
                        props.place.screen === 'lesson'
                          ? props.place.id
                          : undefined
                      }
                      onOpen={(id) => props.onOpen({ screen: 'lesson', id })}
                      onSyllabus={() => props.onOpen({ screen: 'how-to-play' })}
                    />
                  )}
                </Lessons>
              )}
            </Show>
          </Match>
        </Switch>
      </Show>
    </GameHubDeck>
  );
}

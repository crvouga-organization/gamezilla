import type { ClassroomProgress } from '@product/how-to-play-client/classroom';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import { SpacesNavProvider } from '@product/spaces-client/spaces-nav-context';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { fn } from 'storybook/test';
import type { GameClientRegistration } from './game-client';
import { GameHomeScreenView } from './game-home-screen-view';
import type { GameMenuPlace } from './game-menu-places';
import { PracticeBesidePlay } from './practice-beside-play';

export class StoryGameCatalog {
  constructor(readonly games: readonly GameClientRegistration[]) {}
}

export function storyGame(
  loaded: Record<string, unknown>,
  choice: { id: string }
) {
  const catalog = loaded['catalogGames'];
  if (!(catalog instanceof StoryGameCatalog))
    throw new Error('The game menu story requires its catalog loader');
  const game = catalog.games.find((entry) => entry.id === choice.id);
  if (!game) throw new Error('Unknown catalog game: ' + choice.id);
  return game;
}

export type StoryGame = ReturnType<typeof storyGame>;

export function GameHowToPlay(props: {
  readonly game: StoryGame;
  readonly place: GameMenuPlace;
  readonly progress?: ClassroomProgress | undefined;
}): JSX.Element {
  const [place, setPlace] = createSignal<GameMenuPlace>(() => props.place);
  return (
    <GameHomeScreenView
      gameId={props.game.id}
      title={props.game.title}
      subtitle={props.game.caption}
      lesson={props.game.lesson}
      cues={props.game.puzzlePacks?.cues ?? props.game.presentation?.cues}
      progress={props.progress}
      choices={[]}
      place={place()}
      onOpen={setPlace}
      onChoose={() => undefined}
    />
  );
}

export function storyLesson(game: StoryGame): GameLesson {
  const lesson = game.lesson;
  if (lesson === undefined) throw new Error(`${game.id} has no lesson`);
  return lesson;
}

export function savedProgress(
  game: StoryGame,
  done: number,
  extra: Partial<ClassroomProgress> = {}
): ClassroomProgress {
  const [ids, setIds] = createSignal(
    new Set(
      storyLesson(game)
        .slice(0, done)
        .map((step) => step.id)
    )
  );
  return {
    completed: (id) => ids().has(id),
    finish: fn(),
    reset: () => void setIds(new Set<string>()),
    ...extra,
  };
}

export function PracticeJourney(props: {
  readonly game: StoryGame;
  readonly progress?: ClassroomProgress;
  readonly children: JSX.Element;
}): JSX.Element {
  const [skills, setSkills] = createSignal<readonly string[]>([]);
  const progress: ClassroomProgress = {
    completed: (id) => skills().includes(id),
    finish: (id) => setSkills((ids) => [...ids, id]),
  };
  return (
    <SpacesNavProvider>
      <PracticeBesidePlay
        gameId={props.game.id}
        title={props.game.title}
        lesson={storyLesson(props.game)}
        cues={props.game.presentation?.cues}
        progress={props.progress ?? progress}
      >
        {props.children}
      </PracticeBesidePlay>
    </SpacesNavProvider>
  );
}

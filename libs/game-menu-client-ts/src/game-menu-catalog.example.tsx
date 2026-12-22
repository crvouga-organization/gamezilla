import type { ClassroomProgress } from '@libs/how-to-play-client-ts/classroom';
import type { GameLesson } from '@libs/how-to-play-client-ts/lesson';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';
import { fn } from 'storybook/test';
import type { GameClientRegistration } from './game-client';
import { GameHomeScreenView } from './game-home-screen-view';
import type { GameMenuPlace } from './game-menu-places';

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

export function storyGameAt(loaded: Record<string, unknown>, index: number) {
  const catalog = loaded['catalogGames'];
  if (!(catalog instanceof StoryGameCatalog))
    throw new Error('The game menu story requires its catalog loader');
  const game = catalog.games[index];
  if (!game) throw new Error(`The catalog has no game ${String(index + 1)}`);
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
      cues={props.game.puzzleContent?.cues ?? props.game.presentation?.cues}
      progress={props.progress}
      choices={[]}
      place={place()}
      onOpen={setPlace}
      onChoose={() => undefined}
    />
  );
}

export function storyLesson(game: StoryGame): GameLesson {
  const lesson = game.lesson?.peek();
  if (lesson === undefined)
    throw new Error(`${game.id} has no downloaded lesson`);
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

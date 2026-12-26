import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import {
  GameScreenProvider,
  useOpenSpaceGameScreen,
  useVisitedGameScreen,
} from '@product/spaces-client/use-game-screen';
import type {
  GameClientAction,
  GameClientDefinition,
} from '@product/spaces-shared/game';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal } from 'solid-js';

function DummyGameScreen(props: {
  readonly id: string;
  readonly onBackToGames: () => void;
}): JSX.Element {
  const nav = useVisitedGameScreen();
  const restore = useOpenSpaceGameScreen('restore');
  const open = useOpenSpaceGameScreen();
  const [requested, request] = createSignal<string | null>(null);
  createEffect(requested, (game) => {
    if (game !== null) restore(game, 'matchmaking');
  });
  return (
    <Observation testId={`opened-${props.id}-${nav.screen()}`}>
      <SampleAction
        testId="dummy-restore-board"
        run={() => request('example-board')}
      >
        Restore board
      </SampleAction>
      <SampleAction
        testId="dummy-restore-race"
        run={() => request('example-race')}
      >
        Restore race
      </SampleAction>
      <SampleAction
        testId="dummy-open-race"
        run={() => open('example-race', 'matchmaking')}
      >
        Open race
      </SampleAction>
      <SampleAction
        testId="dummy-open-puzzles"
        run={() => nav.show('puzzle-library')}
      >
        Puzzle Packs
      </SampleAction>
      <SampleAction testId="dummy-back-to-games" run={props.onBackToGames}>
        Back to games
      </SampleAction>
    </Observation>
  );
}

function makeGame(input: {
  readonly id: string;
  readonly title: string;
  readonly players?: number;
  readonly bots: boolean;
  readonly family?: string;
  readonly mode?: { readonly game: string; readonly name: string };
  readonly actions: readonly GameClientAction[];
}): GameClientDefinition {
  return {
    id: input.id,
    title: input.title,
    bots: input.bots,
    actions: input.actions,
    ...(input.players === undefined ? {} : { players: input.players }),
    ...(input.family === undefined ? {} : { family: input.family }),
    ...(input.mode === undefined ? {} : { mode: input.mode }),
    MainMenu: (props) => (
      <GameScreenProvider game={input.id}>
        <DummyGameScreen id={input.id} onBackToGames={props.onBackToGames} />
      </GameScreenProvider>
    ),
  };
}

export const SAMPLE_GAMES: readonly GameClientDefinition[] = [
  makeGame({
    id: 'example-board',
    title: 'Board Tactics',
    players: 2,
    bots: true,
    actions: [
      { kind: 'puzzle-feed', screen: 'puzzle', featured: true },
      { kind: 'matchmaking', screen: 'matchmaking', featured: true },
      { kind: 'vs-bot', screen: 'vs-bot' },
      { kind: 'vs-human', screen: 'vs-human' },
    ],
  }),
  makeGame({
    id: 'example-race',
    title: 'Neon Trails Duel',
    players: 2,
    bots: true,
    family: 'example-race',
    mode: { game: 'Neon Trails', name: 'Duel' },
    actions: [
      { kind: 'matchmaking', screen: 'matchmaking', featured: true },
      { kind: 'vs-bot', screen: 'vs-bot' },
      { kind: 'vs-human', screen: 'vs-human' },
    ],
  }),
  makeGame({
    id: 'example-puzzle',
    title: 'Path Finder',
    players: 1,
    bots: false,
    actions: [
      { kind: 'puzzle-packs', screen: 'puzzle-library', featured: true },
    ],
  }),
];

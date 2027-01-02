import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { SpaceGameSelect } from '@product/spaces-client/game-setup-mode';
import {
  useOpenSpaceGameScreen,
  useVisitedGameScreen,
} from '@product/spaces-client/use-game-screen';
import { capabilityIdsMap } from '@product/spaces-shared/capability';
import type {
  GameClientAction,
  GameClientDefinition,
} from '@product/spaces-shared/game';
import type {
  SpaceModeDefinition,
  SpaceModeRenderProps,
} from '@product/spaces-shared/space-mode';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal } from 'solid-js';

function DummyModeScreen(props: SpaceModeRenderProps): JSX.Element {
  const nav = useVisitedGameScreen();
  const restore = useOpenSpaceGameScreen('restore');
  const open = useOpenSpaceGameScreen();
  const [requested, request] = createSignal<string | null>(null);
  createEffect(requested, (game) => {
    if (game !== null) restore(game, 'matchmaking');
  });
  return (
    <Observation testId={`opened-${props.game.id}-${nav.screen()}`}>
      <SpaceGameSelect />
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
      <SampleAction
        testId="dummy-back-to-games"
        run={props.navigation.backToModes}
      >
        Back to modes
      </SampleAction>
    </Observation>
  );
}

export const SAMPLE_MODES: readonly SpaceModeDefinition[] = [
  {
    id: 'matchmaking',
    order: 10,
    group: 'play',
    subject: 'matchmaking',
    label: () => 'Find a match',
    requiredCapabilities: ['matchmaking'],
    quickPlayKinds: ['person'],
    Render: DummyModeScreen,
  },
  {
    id: 'vs-human',
    order: 20,
    group: 'play',
    subject: 'friends',
    label: () => 'Play with friends',
    requiredCapabilities: ['vs-human'],
    Render: DummyModeScreen,
  },
  {
    id: 'vs-bot',
    order: 30,
    group: 'play',
    subject: 'automation',
    label: () => 'Play a bot',
    requiredCapabilities: ['vs-bot'],
    quickPlayKinds: ['computer'],
    offlineCapable: true,
    Render: DummyModeScreen,
  },
  {
    id: 'puzzle-library',
    order: 40,
    group: 'puzzles',
    subject: 'archive',
    label: () => 'Puzzle Packs',
    requiredCapabilities: ['puzzle-packs'],
    quickPlayKinds: ['puzzle'],
    offlineCapable: true,
    Render: DummyModeScreen,
  },
  {
    id: 'puzzle',
    order: 50,
    group: 'puzzles',
    subject: 'puzzle',
    label: () => 'Puzzle Feed',
    requiredCapabilities: ['puzzle-feed'],
    quickPlayKinds: ['puzzle'],
    Render: DummyModeScreen,
  },
];

function makeGame(input: {
  readonly id: string;
  readonly title: string;
  readonly players?: number;
  readonly bots: boolean;
  readonly family?: string;
  readonly mode?: { readonly game: string; readonly name: string };
  readonly actions: readonly GameClientAction[];
  readonly capabilities: readonly string[];
}): GameClientDefinition {
  return {
    id: input.id,
    title: input.title,
    bots: input.bots,
    actions: input.actions,
    capabilities: capabilityIdsMap(input.capabilities),
    modes: SAMPLE_MODES,
    ...(input.players === undefined ? {} : { players: input.players }),
    ...(input.family === undefined ? {} : { family: input.family }),
    ...(input.mode === undefined ? {} : { mode: input.mode }),
  };
}

export const SAMPLE_GAMES: readonly GameClientDefinition[] = [
  makeGame({
    id: 'example-board',
    title: 'Board Tactics',
    players: 2,
    bots: true,
    capabilities: ['puzzle-feed', 'matchmaking', 'vs-bot', 'vs-human'],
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
    capabilities: ['matchmaking', 'vs-bot', 'vs-human'],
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
    capabilities: ['puzzle-packs'],
    actions: [
      { kind: 'puzzle-packs', screen: 'puzzle-library', featured: true },
    ],
  }),
];

import { expect, expectTypeOf, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { GameClient } from '@product/game-menu-client/game-client';
import { defineGameClient } from '@product/game-menu-client/game-client';
import { SHARED_GAME_SCREEN } from '@product/game-menu-client/shared-game-screens';
import { SPACE_MODE_REGISTRY } from '@product/game-menu-client/space-modes';
import { defineGame } from '@product/game-session-shared/game-definition';
import { buildSpaceModeCatalog } from '@product/spaces-shared/space-mode';
import {
  client,
  content,
  contentFrame,
  defineUntypedClient,
  history,
  parts,
  plain,
  puzzleFeedPart,
  rules,
  turnAutomation,
  withPuzzles,
} from './game-client-contract-fixtures';

function modeIdsOf(game: GameClient): readonly string[] {
  const defined = defineGameClient(game);
  return buildSpaceModeCatalog(SPACE_MODE_REGISTRY, [
    defined,
  ]).availableModes.map((mode) => mode.id);
}

test('a puzzle-only client needs its player and no turn-game presentation', () => {
  const shared = defineGame({ id: 'race-puzzle', puzzlePacks: content });
  const Player = () => null;
  const defined = defineGameClient({
    shared,
    title: 'Race puzzle',
    caption: 'Reach seven',
    subtitle: () => 'Count on.',
    puzzlePacks: { cues: () => [], Player, frame: contentFrame },
  });
  expect(defined.presentation).toBeUndefined();
  expect(defined.puzzleFeed).toBeUndefined();
  expect(defined.puzzlePacks?.Player).toBe(Player);
  expect(defined.modes.map((mode) => mode.id)).toEqual([
    SHARED_GAME_SCREEN.puzzlePacksHome,
    SHARED_GAME_SCREEN.puzzleBuildHome,
    SHARED_GAME_SCREEN.historyHome,
  ]);
});

// regression: puzzle-only-menu-reads-turn-rules
test('a puzzle-only game registers playing, building and history modes without reading turn rules', () => {
  const game: GameClient = {
    shared: defineGame({ id: 'race-puzzle', puzzlePacks: content }),
    title: 'Race puzzle',
    caption: 'Reach seven',
    subtitle: () => 'Count on.',
    puzzlePacks: { cues: () => [], Player: () => null, frame: contentFrame },
  };
  expect(modeIdsOf(game)).toEqual([
    SHARED_GAME_SCREEN.puzzlePacksHome,
    SHARED_GAME_SCREEN.puzzleBuildHome,
    SHARED_GAME_SCREEN.historyHome,
  ]);
});

const settings = {
  caption: () => 'Laps and developer tools',
  rows: [
    {
      key: 'developer',
      title: () => 'Developer',
      opens: { kind: 'group', rows: [] },
    },
  ],
} as const;

test("a game's settings are rows it declares; settings mode registers last", () => {
  const game: GameClient = {
    ...parts,
    shared: withPuzzles,
    puzzleFeed: puzzleFeedPart,
    settings,
  };
  expect(() => defineGameClient(game)).not.toThrow();
  expect(modeIdsOf(game)).toEqual([
    SHARED_GAME_SCREEN.puzzleFeedHome,
    SHARED_GAME_SCREEN.puzzleSprint,
    SHARED_GAME_SCREEN.puzzleSurvival,
    SHARED_GAME_SCREEN.historyHome,
    SHARED_GAME_SCREEN.settings,
  ]);
});

test('only games with a puzzle feed offer Feed, Sprint and Survival as peer modes', () => {
  const game: GameClient = {
    ...parts,
    shared: withPuzzles,
    puzzleFeed: puzzleFeedPart,
  };
  expect(modeIdsOf(game)).toEqual([
    SHARED_GAME_SCREEN.puzzleFeedHome,
    SHARED_GAME_SCREEN.puzzleSprint,
    SHARED_GAME_SCREEN.puzzleSurvival,
    SHARED_GAME_SCREEN.historyHome,
  ]);
  expect(modeIdsOf(client)).toEqual([SHARED_GAME_SCREEN.historyHome]);
});

test('only a game with a daily schedule offers Daily Puzzle beside its puzzle modes', () => {
  const daily = [{ firstNumber: 1, puzzleIds: ['race/one', 'race/two'] }];
  const feed: GameClient = {
    ...parts,
    shared: defineGame({
      rules,
      turnAutomation,
      capabilities: {
        history,
        puzzles: {
          ...present(withPuzzles.turnGame.capabilities.puzzles, 'puzzles'),
          daily,
        },
      },
    }),
    puzzleFeed: puzzleFeedPart,
  };
  const packs: GameClient = {
    title: parts.title,
    caption: parts.caption,
    subtitle: parts.subtitle,
    shared: defineGame({
      id: 'race-puzzle',
      puzzlePacks: { ...content, daily },
    }),
    puzzlePacks: { cues: () => [], Player: () => null, frame: contentFrame },
  };
  expect(modeIdsOf(feed)).toEqual([
    SHARED_GAME_SCREEN.puzzleFeedHome,
    SHARED_GAME_SCREEN.puzzleDaily,
    SHARED_GAME_SCREEN.puzzleSprint,
    SHARED_GAME_SCREEN.puzzleSurvival,
    SHARED_GAME_SCREEN.historyHome,
  ]);
  expect(modeIdsOf(packs)).toEqual([
    SHARED_GAME_SCREEN.puzzlePacksHome,
    SHARED_GAME_SCREEN.puzzleDaily,
    SHARED_GAME_SCREEN.puzzleBuildHome,
    SHARED_GAME_SCREEN.historyHome,
  ]);
});

test('a game that declares no settings offers no Settings capability', () => {
  expect(modeIdsOf(client)).not.toContain(SHARED_GAME_SCREEN.settings);
});

test('every mode of a game is a template screen of the platform', () => {
  const platform = new Set<string>(Object.values(SHARED_GAME_SCREEN));
  for (const modeId of modeIdsOf({ ...client, settings }))
    expect(platform.has(modeId)).toBe(true);
});

test('a game cannot hand the platform a screen, at type checking and when defined', () => {
  const Screen = () => null;
  expectTypeOf<NonNullable<GameClient['settings']>>().not.toHaveProperty(
    'Screen'
  );
  expectTypeOf<GameClient>().not.toHaveProperty('choices');
  expectTypeOf<GameClient>().not.toHaveProperty('screens');
  expect(() =>
    defineUntypedClient({
      ...parts,
      shared: plain,
      settings: { caption: () => 'Laps', Screen },
    })
  ).toThrow('race: settings.Screen is not part of the contract');
  for (const part of ['choices', 'screens', 'Frame', 'SessionEffects'])
    expect(() =>
      defineUntypedClient({ ...parts, shared: plain, [part]: [] })
    ).toThrow(`race: ${part} is not part of defineGameClient`);
  expect(() =>
    defineUntypedClient({
      ...parts,
      shared: plain,
      choices: [{ screen: 'laps', title: () => 'Laps', Screen }],
    })
  ).toThrow('race: choices is not part of defineGameClient');
  expect(() =>
    defineUntypedClient({
      ...parts,
      shared: plain,
      screens: [{ screen: 'lap-times', Screen }],
    })
  ).toThrow('race: screens is not part of defineGameClient');
});

test('puzzle rendering agrees with standalone and combined registrations', () => {
  const standalone = defineGame({ id: 'race-puzzle', puzzlePacks: content });
  const missingStandalonePlayer = {
    shared: standalone,
    title: 'Race puzzle',
    caption: '',
    subtitle: () => '',
  } as const;
  expectTypeOf(missingStandalonePlayer).not.toExtend<
    GameClient<typeof standalone>
  >();
  expect(() => defineUntypedClient(missingStandalonePlayer)).toThrow(
    'puzzlePacks.Player'
  );
  const combined = defineGame({
    rules,
    capabilities: { history },
    turnAutomation,
    puzzlePacks: content,
  });

  const missingCombinedPlayer = { ...parts, shared: combined };
  expectTypeOf(missingCombinedPlayer).not.toExtend<
    GameClient<typeof combined>
  >();
  expect(() => defineUntypedClient(missingCombinedPlayer)).toThrow(
    'puzzlePacks.Player'
  );
  const Player = () => null;
  expect(
    defineGameClient({
      ...parts,
      shared: combined,
      puzzlePacks: { cues: () => [], Player, frame: contentFrame },
    }).puzzlePacks?.Player
  ).toBe(Player);
  const unexpectedPlayer = {
    ...parts,
    shared: plain,
    puzzlePacks: { cues: () => [], Player, frame: contentFrame },
  };
  expectTypeOf(unexpectedPlayer).not.toExtend<GameClient<typeof plain>>();
  expect(() => defineUntypedClient(unexpectedPlayer)).toThrow(
    'offers no puzzle content'
  );
});

test('a timed matchmaking presentation needs its timeout description', () => {
  const { timeoutDrawDescription: _dropped, ...presentation } =
    parts.presentation;
  const shared = defineGame({
    rules,
    turnAutomation,
    capabilities: {
      history,
      matchmaking: {
        namespace: 'race/',
        clockChoices: true,
        notice: {
          side: (side) => side,
          ending: () => undefined,
          timeoutDraw: () => 'Drawn on time.',
        },
      },
    },
  });
  expect(() => defineUntypedClient({ ...parts, shared, presentation })).toThrow(
    'clock choices need presentation.timeoutDrawDescription'
  );
});

test('a presentation without turn clocks has no timeout-copy obligation', () => {
  const { timeoutDrawDescription: _dropped, ...presentation } =
    parts.presentation;
  expect(() =>
    defineGameClient({ ...parts, shared: plain, presentation })
  ).not.toThrow();
});

test('a presentation without its ending copy is refused at type checking', () => {
  const { endingDescription: _dropped, ...partial } = present(
    client.presentation,
    'client.presentation'
  );

  expectTypeOf({ ...client, presentation: partial }).not.toExtend<GameClient>();
});

test('defineGameClient derives actions from capabilities and rejects unsupported quickActions', () => {
  const shared = defineGame({ id: 'race-puzzle', puzzlePacks: content });
  const defined = defineGameClient({
    shared,
    title: 'Race puzzle',
    caption: 'Reach seven',
    subtitle: () => 'Count on.',
    quickActions: ['puzzle-packs'],
    puzzlePacks: { cues: () => [], Player: () => null, frame: contentFrame },
  });
  expect(defined.actions).toEqual([
    {
      kind: 'puzzle-packs',
      screen: SHARED_GAME_SCREEN.puzzlePacksHome,
      featured: true,
    },
    { kind: 'puzzle-build', screen: SHARED_GAME_SCREEN.puzzleBuildHome },
  ]);
  expect(() =>
    defineGameClient({
      shared,
      title: 'Race puzzle',
      caption: 'Reach seven',
      subtitle: () => 'Count on.',
      quickActions: ['matchmaking'],
      puzzlePacks: {
        cues: () => [],
        Player: () => null,
        frame: contentFrame,
      },
    })
  ).toThrow('quickActions includes "matchmaking"');
});

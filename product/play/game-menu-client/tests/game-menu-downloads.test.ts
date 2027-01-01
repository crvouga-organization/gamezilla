import { expect, test } from 'bun:test';
import { dirname } from 'node:path';
import { startAfresh } from '@platform/cache-shared/fresh-start';
import { defineGameClient } from '@product/game-menu-client/game-client';
import {
  preloadGameMenu,
  warmInTurn,
} from '@product/game-menu-client/game-menu-downloads';
import * as gameScreens from '@product/game-menu-client/shared-game-screens';
import { defineGame } from '@product/game-session-shared/game-definition';
import {
  content,
  contentFrame,
  history,
  parts,
  puzzleFeedPart,
  puzzles,
  rules,
  turnAutomation,
} from './game-client-contract-fixtures';

const SOURCE = new URL('../src/', import.meta.url).pathname;
const LEADS_TO_SCREENS = [
  'shared-game-screens.ts',
  'game-menu-downloads.ts',
  'game-menu-choices.tsx',
];

async function importsOf(
  file: string,
  wanted: 'import-statement' | 'dynamic-import'
): Promise<readonly string[]> {
  const loader = file.endsWith('x') ? 'tsx' : 'ts';
  const source = await Bun.file(file).text();
  return new Bun.Transpiler({ loader })
    .scanImports(source)
    .filter(({ kind }) => kind === wanted)
    .filter(({ path }) => /^(@product\/|@platform\/|\.)/.test(path))
    .map(({ path }) => Bun.resolveSync(path, dirname(file)));
}

async function staticallyReached(entry: string): Promise<ReadonlySet<string>> {
  const reached = new Set([entry]);
  for (const file of reached)
    for (const next of await importsOf(file, 'import-statement'))
      if (/\.tsx?$/.test(next)) reached.add(next);
  return reached;
}

test("a game's choices arrive without any screen behind them", async () => {
  const reached = [...(await staticallyReached(`${SOURCE}game-menu.tsx`))];
  const deferred = await Promise.all(
    LEADS_TO_SCREENS.map((name) =>
      importsOf(`${SOURCE}${name}`, 'dynamic-import')
    )
  );
  const behindAChoice = new Set(deferred.flat());
  expect(behindAChoice.size).toBeGreaterThan(5);
  expect(reached).toContain(`${SOURCE}game-menu-choices.tsx`);
  expect(reached.filter((file) => behindAChoice.has(file))).toEqual([]);
  expect(
    reached.filter(
      (file) =>
        file.includes('/product/play/') &&
        !file.startsWith(SOURCE) &&
        /-(screen|experience)\.tsx$/.test(file)
    )
  ).toEqual([]);
});

test('every deferred screen a choice can lead to is warmed once its choices are here', async () => {
  const game = defineGameClient({
    ...parts,
    shared: defineGame({
      rules,
      turnAutomation,
      capabilities: {
        'vs-human': {},
        history,
        puzzles,
        matchmaking: {
          namespace: 'race/',
          notice: { side: (side) => side, ending: () => undefined },
        },
      },
    }),
    puzzleFeed: puzzleFeedPart,
  });
  await game.preloadMenu();
  const packs = defineGameClient({
    shared: defineGame({ id: 'race-puzzle', puzzlePacks: content }),
    title: parts.title,
    caption: parts.caption,
    subtitle: parts.subtitle,
    puzzlePacks: { cues: () => [], Player: () => null, frame: contentFrame },
    settings: {
      caption: () => 'Board style',
      rows: [
        {
          key: 'board',
          title: () => 'Board',
          opens: { kind: 'group', rows: [] },
        },
      ],
    },
  });
  await packs.preloadMenu();
  for (const part of [
    '@product/game-puzzle-client/puzzle-packs-experience',
    '@product/game-menu-client/game-settings-screen',
  ])
    expect(require.cache[Bun.resolveSync(part, SOURCE)]).toBeDefined();
  const cold = Object.entries(gameScreens).flatMap(([name, screen]) =>
    typeof screen === 'function' && 'isLoaded' in screen && !screen.isLoaded?.()
      ? [name]
      : []
  );
  expect(cold).toEqual([]);
}, 30_000);

test('asking for a menu before any game is downloaded reaches no game', async () => {
  const reached = await staticallyReached(`${SOURCE}game-menu-downloads.ts`);
  expect([...reached].filter((file) => file.includes('/games/'))).toEqual([]);
  await preloadGameMenu({ bots: true });
  expect(gameScreens.PlayBotsScreen.isLoaded?.()).toBe(true);
  expect(gameScreens.PlayFriendScreen.isLoaded?.()).toBe(true);
}, 30_000);

test('later screens wait for the ones before them, and only a failed download is asked for again', async () => {
  const asked: string[] = [];
  const board = Promise.withResolvers<void>();
  let boardAnswer = () => board.promise;
  const download = (name: string) => () => {
    asked.push(name);
    return name === 'board' ? boardAnswer() : Promise.resolve();
  };
  const warm = warmInTurn([
    [download('play'), download('board')],
    [undefined, download('puzzles')],
  ]);
  const first = warm();
  await Promise.resolve();
  expect(asked).toEqual(['play', 'board']);
  board.reject(new Error('offline'));
  await first;
  expect(asked).toEqual(['play', 'board', 'puzzles']);
  boardAnswer = () => Promise.resolve();
  await warm();
  await warm();
  expect(asked).toEqual(['play', 'board', 'puzzles', 'board']);
});

test('an app that starts again warms its screens again', async () => {
  let asked = 0;
  const warm = warmInTurn([
    [
      () => {
        asked += 1;
        return Promise.resolve();
      },
    ],
  ]);
  await warm();
  await warm();
  expect(asked).toBe(1);
  const goBack = startAfresh();
  await warm();
  expect(asked).toBe(2);
  goBack();
});

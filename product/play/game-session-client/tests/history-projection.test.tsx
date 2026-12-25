import { expect, mock, spyOn, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import * as user from '@product/auth-client/use-current-user';
import { GameSessionHandsAttr } from '@product/game-session-shared/game-session-hands';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import * as room from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, createRoot, createSignal, flush } from 'solid-js';
import { useHistoryReplays } from '../src/history-replays';
import { useGameRecords } from '../src/use-game-records';
import { useHistoryRows } from '../src/use-history-rows';
import { replayHost } from './replay-host';
import { fixtureRules } from './review-fixture';
import { pendingSyncEngine } from './synced-clock-fixture';

const rules = {
  ...fixtureRules,
  moves: (after: string, pgn: string, actions: readonly string[]) => [
    { before: 'start', after, label: pgn || actions.join(' ') },
  ],
};
const games = createTurnGames([{ rules, capabilities: {} }]);

test('partial replay pages keep unchanged entries and insert completed lines in source order', async () => {
  const first = {
    id: 'first',
    fen: 'fixture:1',
    pgn: 'one',
    revision: 1,
    outcome: 'draw' as const,
  };
  const last = { ...first, id: 'last' };
  const [source, replace] = createSignal([first, last]);
  const host = replayHost(games);
  const { page, dispose } = createRoot((dispose) => ({
    page: useHistoryReplays(source, () => rules),
    dispose,
  }));
  try {
    flush();
    await host.drain();
    const previous = page.replays();
    replace([last, { ...first, id: 'new' }, { ...first }]);
    flush();
    expect(page.loading()).toBe(true);
    expect([...page.replays().keys()]).toEqual(['last', 'first']);
    expect(page.replays().get('last')).toBe(previous.get('last'));
    await host.drain();
    expect([...page.replays().keys()]).toEqual(['last', 'new', 'first']);
    expect(page.replays().get('first')).toBe(previous.get('first'));
    expect([...previous.keys()]).toEqual(['first', 'last']);
  } finally {
    dispose();
    host.uninstall();
  }
});

function session(id: string, endedAt: number): GameSession {
  return {
    ...newGameSession({ id, creator: 'alice', position: 'fixture:' + id }),
    black: { kind: 'person', person: 'bob' },
    moves: [{ uci: id, san: id }],
    status: 'completed',
    outcome: 'white wins by finish',
    endedAt,
  };
}
const first = session('one', 1);
const second = session('two', 2);

function archive() {
  const model = useGameRecords(() => rules.id);
  return { ...model, rows: useHistoryRows(model) };
}

function gamePresentation(
  i18n: ReturnType<typeof setupI18n>,
  variant: () => string,
  ending: (reason: string) => string
): GamePresentation<JSX.Element> {
  return {
    id: rules.id,
    name: () => 'Fixture',
    canFlip: true,
    Board: () => null,
    historyVariant: variant,
    sideLabel: (side) => i18n.locale + ' ' + side,
    endingDescription: String,
    endingLabel: ending,
    cues: () => [],
    frame: {
      drawOffers: false,
      players: fixedPlayers(2),
      options: [],
      seats: standardSeats(),
      createBoard: boardOnly(() => null),
      turnStatus: () => null,
      result: () => ({ scoreLabel: null, standings: [] }),
    },
  };
}

function mount() {
  const i18n = setupI18n({ locale: 'en', messages: { en: {}, fr: {} } });
  const [owner, changeOwner] = createSignal('alice');
  const [history, update] = createSignal([first, second]);
  const [variant, setVariant] = createSignal('classic');
  const [key, setKey] = createSignal(() => (position: string) => position);
  const ending = mock(String);
  const presentation = gamePresentation(i18n, variant, ending);
  const kv = new KvImplInMemory();
  const spies = [
    spyOn(user, 'useMyId').mockReturnValue(owner),
    spyOn(room, 'useSpaceRoomSelector').mockImplementation((read) =>
      createMemo(() =>
        read({
          ...GameSessionsAttr({ history: history(), current: null }),
          ...GameSessionHandsAttr({
            one: { hands: { white: 'A', black: 'B' } },
          }),
        })
      )
    ),
  ];
  let view: ReturnType<typeof archive> | undefined;
  function Probe() {
    view = archive();
    return null;
  }
  try {
    render(() => (
      <I18nProvider i18n={i18n}>
        <KvProvider value={kv}>
          <SyncEngineProvider value={pendingSyncEngine()}>
            <TurnGamesProvider
              rules={games}
              presentations={[{ ...presentation, historyPositionKey: key() }]}
            >
              <Probe />
            </TurnGamesProvider>
          </SyncEngineProvider>
        </KvProvider>
      </I18nProvider>
    ));
    flush();
    if (!view) throw new Error('Missing history');
    return { ...view, update, ending, changeOwner, i18n, setVariant, setKey };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

test('refreshes update only changed rows and keep indexes through metadata and bookmark changes', () => {
  const model = mount();
  const [two, one] = model.rows();
  const old = model.records();
  expect(one?.notation).toEqual(['one']);
  model.ending.mockClear();
  model.update([
    first,
    { ...second, outcome: 'black wins by finish', endedAt: 0 },
  ]);
  flush();
  expect(model.records()[0]).toBe(old[1]);
  expect(model.rows()[0]).toBe(one);
  const changed = model.rows()[1];
  expect(changed?.outcome).toBe('lost');
  expect(changed?.notation).toBe(two?.notation);
  expect(changed?.positionKey).toBe(two?.positionKey);
  expect(model.ending).toHaveBeenCalledTimes(1);
  const record = model.records()[0];
  if (!record) throw new Error('Missing game');
  model.bookmarks.replay(record).toggle();
  flush();
  expect(model.rows()[0]?.saved).toBe(true);
  expect(model.rows()[0]?.positionKey).toBe(one?.positionKey);
  expect(model.rows()[1]).toBe(changed);
  expect(model.ending).toHaveBeenCalledTimes(1);
  model.update([{ ...first, moves: [{ uci: 'new', san: 'new' }] }]);
  flush();
  expect(model.rows()[0]?.notation).toEqual(['new']);
  expect(model.rows()[0]?.positionKey).not.toBe(one?.positionKey);
});

test('account, localized labels and position rules stay reactive for unchanged moves', () => {
  const model = mount();
  const initial = model.rows()[1];
  expect(initial?.positionKey?.(1)).toBe('fixture:one');
  expect(initial?.positionKey?.boards?.gameId).toBe(rules.id);
  expect(model.records()[1]?.hand).toBe('A');
  model.changeOwner('bob');
  flush();
  expect(model.records()[1]?.hand).toBe('B');
  expect(model.rows()[1]).toMatchObject({ outcome: 'lost', side: 'en black' });
  model.setVariant('new variant');
  flush();
  expect(model.rows()[1]?.variant).toBe('new variant');
  model.i18n.activate('fr');
  flush();
  expect(model.rows()[1]?.side).toBe('fr black');
  expect(model.rows()[1]?.positionKey).toBe(initial?.positionKey);
  model.setKey(() => (position: string) => 'next ' + position);
  flush();
  expect(model.rows()[1]?.positionKey?.(1)).toBe('next fixture:one');
  expect(model.rows()[1]?.notation).toBe(initial?.notation);
});

test('a correction in a long archive projects one row and keeps every other page', () => {
  const model = mount();
  const history = Array.from({ length: 600 }, (_, index) =>
    session(String(index), index)
  );
  model.update(history);
  flush();
  const rows = model.rows();
  expect(rows).toHaveLength(history.length);
  model.ending.mockClear();
  model.update(
    history.map((game, index) =>
      index === 300 ? { ...game, outcome: 'black wins by finish' } : game
    )
  );
  flush();
  const next = model.rows();
  expect(next[299]?.outcome).toBe('lost');
  expect(next.filter((row, index) => row === rows[index])).toHaveLength(599);
  expect(next[299]?.positionKey).toBe(rows[299]?.positionKey);
  expect(model.ending).toHaveBeenCalledTimes(1);
});

test('local saves do not reset matched pagination or cross into another account', () => {
  const model = mount();
  const record = model.records()[0];
  if (!record) throw new Error('Missing game');
  model.bookmarks.toggle();
  flush();
  const filter = model.bookmarks.matched();
  expect(filter).toEqual([]);
  model.bookmarks.replay(record).toggle();
  flush();
  expect(model.bookmarks.matched()).toBe(filter);
  expect(model.bookmarks.has({ ...record, matched: true })).toBe(false);
  expect(model.rows().map((row) => row.id)).toEqual([record.id]);
  model.changeOwner('bob');
  flush();
  expect(model.bookmarks.active()).toBe(false);
  expect(model.rows().map((row) => row.saved)).toEqual([false, false]);
});

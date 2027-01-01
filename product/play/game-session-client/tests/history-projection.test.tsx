import { expect, mock, spyOn, test } from 'bun:test';
import { setupI18n } from '@lingui/core';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import sql from '@platform/sql-shared/sql';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import * as user from '@product/auth-client/use-current-user';
import { MULTIPLAYER_TABLES } from '@product/game-matchmaking-shared/multiplayer-tables';
import { finishedSessions } from '@product/game-session-app-module-shared/tables';
import { GameSessionHandsAttr } from '@product/game-session-shared/game-session-hands';
import {
  type GameSession,
  GameSessionsAttr,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { openConformanceDb } from '@product/permissions-shared/world';
import * as room from '@product/spaces-client/use-space-room-selector';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup, fireEvent, render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createMemo, createRoot, createSignal, flush } from 'solid-js';
import {
  createHistoryControls,
  GameHistoryScreenView,
} from '../src/game-history-screen-view';
import { recordOutcome } from '../src/game-record-label';
import { countOutcomes } from '../src/history-filter';
import { useHistoryReplays } from '../src/history-replays';
import { useGameRecords } from '../src/use-game-records';
import { useHistoryRows } from '../src/use-history-rows';
import { readingFrom } from './history-sql';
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

function mount(engine = pendingSyncEngine(), catalogue = games) {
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
          <SyncEngineProvider value={engine}>
            <TurnGamesProvider
              rules={catalogue}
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

function showHistory(model: ReturnType<typeof archive>) {
  const clock = createHarnessClock();
  const controls = createHistoryControls();
  return renderWithI18n(() => (
    <ClockProvider clock={clock.clock} timers={clock.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <GameHistoryScreenView
          controls={controls}
          records={model.rows()}
          statistics={countOutcomes(model.rows())}
          loading={model.isLoading()}
          onSelect={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

function botGame(id: string, level: 'easy' | 'hard'): GameSession {
  const game = session(id, level === 'hard' ? 2 : 1);
  return {
    ...game,
    mode: 'vs-bot',
    black: { kind: 'bot', person: '' },
    difficulty: { ...game.difficulty, black: level },
  };
}

test('the bot level survives replay projection and distinguishes opponents in search', () => {
  const catalogue = createTurnGames([
    {
      rules,
      capabilities: {
        'vs-bot': { bots: { difficulties: ['easy', 'medium', 'hard'] } },
      },
    },
  ]);
  const model = mount(pendingSyncEngine(), catalogue);
  model.update([botGame('alpha', 'easy'), botGame('beta', 'hard')]);
  flush();
  expect(model.records()[0]?.participants[1]).toMatchObject({
    bot: true,
    botLevel: 'hard',
  });
  expect(model.records()[0]?.participants[0]?.botLevel).toBeUndefined();
  const view = showHistory(model);
  expect(
    view.getAllByTestId('game-history-record').map((row) => row.textContent)
  ).toEqual([
    expect.stringContaining('Bot (hard)'),
    expect.stringContaining('Bot (easy)'),
  ]);
  const search = view.getByLabelText('Search game history');
  for (const [value, name] of [
    ['@HARD', 'Bot (hard)'],
    ['@easy', 'Bot (easy)'],
  ] as const) {
    fireEvent.input(search, { target: { value } });
    flush();
    expect(view.getByTestId('game-history-record')).toHaveTextContent(name);
  }
});

test('each bot on a mixed table retains its own level', () => {
  const catalogue = createTurnGames([
    {
      rules: { ...rules, sides: ['white', 'black', 'red', 'blue'] },
      capabilities: {
        'vs-bot': { bots: { difficulties: ['easy', 'medium', 'hard'] } },
      },
    },
  ]);
  const model = mount(pendingSyncEngine(), catalogue);
  const game = botGame('mixed', 'easy');
  model.update([
    {
      ...game,
      mode: 'vs-human',
      sides: ['white', 'black', 'red', 'blue'],
      red: { kind: 'bot', person: '' },
      blue: { kind: 'person', person: 'carol' },
      difficulty: { ...game.difficulty, red: 'hard' },
    },
  ]);
  flush();
  expect(model.records()[0]?.participants.map((seat) => seat.botLevel)).toEqual(
    [undefined, 'easy', 'hard', undefined]
  );
  expect(model.rows()[0]?.players.map((seat) => seat.plainName)).toEqual([
    'Bot (easy)',
    'Bot (hard)',
    '',
  ]);
});

test('a game with one bot level keeps the generic opponent name', () => {
  const catalogue = createTurnGames([
    { rules, capabilities: { 'vs-bot': { bots: { difficulties: ['easy'] } } } },
  ]);
  const model = mount(pendingSyncEngine(), catalogue);
  model.update([botGame('alpha', 'easy')]);
  flush();
  expect(model.records()[0]?.participants[1]?.botLevel).toBeUndefined();
  const row = showHistory(model).getByTestId('game-history-record');
  expect(row).toHaveTextContent('Bot');
  expect(row).not.toHaveTextContent('Bot (easy)');
});

test('only the players who stayed see a draw by agreement in history', async () => {
  const db = await openConformanceDb([...MULTIPLAYER_TABLES, finishedSessions]);
  try {
    await db.run(sql`INSERT INTO chess_multiplayer_games
      (id,white_id,black_id,red_id,blue_id,outcome,reason,stand_ins,fen,pgn,revision)
      VALUES ('match','bob','carol','alice','dan','draw','agreement','red,blue','fixture:end','moves',4)`);
    const { engine, settled } = readingFrom(db);
    const model = mount(engine);
    model.update([]);
    flush();
    await settled();
    const [record] = model.records();
    if (!record) throw new Error('Missing matched game');
    expect(record.result).toBe('draw');
    expect(recordOutcome(record, 'alice')).toBe('lost');
    expect(recordOutcome(record, 'dan')).toBe('lost');
    expect(recordOutcome(record, 'bob')).toBe('draw');
    expect(recordOutcome(record, 'guest')).toBeNull();
    expect(
      recordOutcome({ ...record, result: 'aborted', winners: [] }, 'alice')
    ).toBe('cancelled');
    const view = showHistory(model);
    const badge = () => view.getByTestId('game-history-outcome').textContent;
    const caption = () => view.getByTestId('game-history-record').textContent;
    const totals = () => view.getByTestId('game-history-statistics');
    expect(badge()).toBe('Lost');
    expect(caption()).toContain('You left before the end');
    expect(totals()).toHaveAttribute('data-losses', '1');
    expect(totals()).toHaveAttribute('data-draws', '0');
    model.changeOwner('bob');
    flush();
    await settled();
    expect(badge()).toBe('Draw');
    expect(caption()).toContain('Drawn by agreement');
    expect(totals()).toHaveAttribute('data-losses', '0');
    expect(totals()).toHaveAttribute('data-draws', '1');
  } finally {
    cleanup();
    await db.disconnect();
  }
});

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

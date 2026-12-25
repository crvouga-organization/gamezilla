import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  createTurnGames,
  type GameRules,
  type HistoryCapability,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameReplayScreenView } from '@product/game-session-client/game-replay-screen-view';
import { replayNotation } from '@product/game-session-client/replay-notation';
import type { GameHistoryRecord } from '@product/game-session-client/use-game-records';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const rules: GameRules = {
  id: 'example',
  recognizes: () => true,
  initial: () => 'default',
  moves: () => [],
  legal: () => [],
  canWin: () => true,
  replay: () => '',
  play: (position, action, history) => ({
    position: position + action,
    history: history + '/' + action,
    label: action,
    winner: null,
    reason: null,
    turn: 'black',
  }),
};
function registry(history?: HistoryCapability) {
  return createTurnGames([{ rules, capabilities: history ? { history } : {} }]);
}
const games = registry({
  record: (position, history, metadata) =>
    JSON.stringify({ position, history, metadata }),
});
const players = [{ plainName: 'Sam' }, { plainName: 'Alex' }];
const record: GameHistoryRecord = {
  id: 'private-session',
  position: 'variant12',
  participants: [
    {
      side: 'black',
      person: 'private-id',
      bot: false,
      local: false,
      rating: '1401',
    },
    { side: 'white', person: 'private-id2', bot: false, local: false },
  ],
  result: 'won',
  winners: ['black'],
  reason: 'timeout',
  moves: [
    { before: 'variant', after: 'variant1', label: 'one' },
    { before: 'variant1', after: 'variant12', label: 'two' },
  ],
  actions: ['1', '2'],
  setup: 'private-setup',
  hand: 'private-hand',
  endedAt: null,
  matched: false,
  timeControl: { minutes: 5, incrementSeconds: 2, daysPerMove: 0 },
};

test('a game between friends exports only the public moves and seat-ordered space metadata', () => {
  expect(replayNotation(record, players, games)).toBe(
    JSON.stringify({
      position: 'variant12',
      history: '/1/2',
      metadata: {
        participants: [
          { name: 'Alex', rating: null },
          { name: 'Sam', rating: '1401' },
        ],
        mode: 'space',
        outcome: 'black',
        reason: 'timeout',
        timeControl: record.timeControl,
      },
    })
  );
});
test.each(['local', 'bot'] as const)(
  'identifies %s play for the notation exporter',
  (mode) => {
    const participants = record.participants.map((player) =>
      player.side === 'white' ? { ...player, [mode]: true } : player
    );
    expect(
      replayNotation({ ...record, participants }, players, games)
    ).toContain(`"mode":"${mode}"`);
  }
);

test.each([
  ['black wins on time', 'timeout'],
  ['black wins by resignation', 'resignation'],
  ['black wins by checkmate', 'checkmate'],
])('exports the ending from the local outcome "%s"', (reason, ending) => {
  expect(replayNotation({ ...record, reason }, players, games)).toContain(
    `"reason":"${ending}"`
  );
});

test('preserves matched history and draws', () => {
  const matched = { ...record, matched: true, pgn: '[SetUp "1"]\n1. e4' };
  const text = replayNotation({ ...matched, result: 'draw' }, players, games);
  expect(text).toContain(JSON.stringify(matched.pgn));
  expect(text).not.toContain('"mode"');
  expect(text).toContain('"rating":"1401"');
  expect(text).toContain('"outcome":"draw"');
});
test('suppresses unsupported, cancelled, inconsistent and unreadable exports', () => {
  expect(replayNotation(record, players, registry())).toBeNull();
  expect(
    replayNotation({ ...record, result: 'aborted' }, players, games)
  ).toBeNull();
  expect(
    replayNotation({ ...record, position: 'wrong' }, players, games)
  ).toBeNull();
  expect(
    replayNotation(
      record,
      players,
      registry({
        record: () => {
          throw new Error('invalid');
        },
      })
    )
  ).toBeNull();
});

test('copy retries after clipboard rejection and copies the whole game at ply zero', async () => {
  const writes: string[] = [];
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="task" viewport={{ width: 375, height: 667 }}>
        <GameReplayScreenView
          players={[]}
          outcome={null}
          endedAt={null}
          ply={0}
          moves={record.moves}
          moveHeading=""
          position={record.moves[0]?.before ?? record.position}
          board={null}
          onSeek={() => undefined}
          onBack={() => undefined}
          notation="whole game"
          copyNotation={async (text) => {
            writes.push(text);
            if (writes.length === 1) throw new Error('denied');
          }}
        />
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(screen.getByTestId('game-session-commands'));
  flush();
  const click = async () => {
    fireEvent.click(screen.getByTestId('game-history-copy-notation'));
    await Promise.resolve();
    flush();
  };
  await click();
  expect(
    screen.getByTestId('game-history-copy-notation').textContent
  ).toContain('Retry');
  await click();
  expect(
    screen.getByTestId('game-history-copy-notation').textContent
  ).toContain('Notation copied');
  expect(writes).toEqual(['whole game', 'whole game']);
});

test('public timing is aligned to moves, preserving gaps and stripping unrelated data', () => {
  const time = { side: 'black' as const, spentMs: 0, remainingMs: 301250 };
  const saved = { ...time, privateHand: 'unrelated' };
  const read = (changes: Partial<GameHistoryRecord>) => {
    const text = replayNotation({ ...record, ...changes }, players, games);
    expect(text).toBeTruthy();
    const value: unknown = JSON.parse(text ?? '');
    if (
      !value ||
      typeof value !== 'object' ||
      !('metadata' in value) ||
      !value.metadata ||
      typeof value.metadata !== 'object'
    )
      throw new Error('Expected replay metadata');
    return 'turnTimes' in value.metadata ? value.metadata.turnTimes : undefined;
  };
  expect(read({ turnTimes: [null, saved] })).toEqual([null, time]);
  expect(read({ turnTimes: [saved] })).toBeUndefined();
  expect(read({ turnTimes: [null, saved], untimed: true })).toBeUndefined();
  expect(
    read({ turnTimes: [null, { ...saved, spentMs: -1 }] })
  ).toBeUndefined();
  expect(
    read({ turnTimes: [null, { ...saved, side: 'red' }] })
  ).toBeUndefined();
});

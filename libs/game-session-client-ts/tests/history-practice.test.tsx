import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import * as user from '@libs/auth-client-ts/use-current-user';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GamePresentation } from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush, untrack } from 'solid-js';
import { notebookKey, readVariations } from '../src/analysis-notebook';
import { HistoryPractice } from '../src/history-practice';
import type { GameHistoryRecord } from '../src/use-game-records';

afterEach(cleanup);

const record: GameHistoryRecord = {
  id: 'one',
  position: 'a',
  participants: [],
  result: 'draw',
  winners: [],
  reason: '',
  moves: [{ before: 'start', after: 'a', action: 'a', label: 'A' }],
  setup: null,
  hand: null,
  endedAt: null,
  matched: false,
};
const rules: GameRules = {
  id: 'fixture',
  initial: () => 'start',
  recognizes: () => true,
  play: (_, action) => ({
    position: action,
    history: '',
    label: action.toUpperCase(),
    turn: action === 'a' ? 'black' : 'white',
    winner: null,
    reason: null,
  }),
  replay: () => 'start',
  legal: (position) => (position === 'start' ? ['a'] : ['b']),
  canWin: () => true,
  moves: () => record.moves,
};
const games = createTurnGames([{ rules, capabilities: {} }]);
const key = JSON.stringify([rules.id, record.id]);

function presentation(
  companion: () => Promise<never>
): GamePresentation<JSX.Element> {
  return {
    id: rules.id,
    name: () => 'Fixture',
    companion,
    canFlip: true,
    Board: () => null,
    sideLabel: String,
    endingDescription: String,
    endingLabel: String,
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

async function mount() {
  const { clock, timers } = createHarnessClock({ startMs: 10 });
  const kv = new KvImplInMemory();
  const [owner, change] = createSignal('alice');
  const scope = JSON.stringify([untrack(owner), key]);
  const entry = {
    index: 0,
    before: 'start',
    actions: ['a', 'b'],
    practice: { black: { due: 0, last: 0, streak: 0, misses: 1 } },
    notes: { 1: 'Private answer' },
  };
  await kv.put(notebookKey(scope), {
    [asKeyword('game.analysis/variations')]: { [scope]: [entry] },
  });
  const load = mock(() => Promise.reject(new Error('Offline')));
  const account = spyOn(user, 'useMyId').mockImplementation(() => owner);
  try {
    renderWithI18n(() => (
      <ClockProvider clock={clock} timers={timers}>
        <TaskContext scope="task">
          <KvProvider value={kv}>
            <TurnGamesProvider
              rules={games}
              presentations={[presentation(load)]}
            >
              <HistoryPractice records={[record]} />
            </TurnGamesProvider>
          </KvProvider>
        </TaskContext>
      </ClockProvider>
    ));
  } finally {
    account.mockRestore();
  }
  return { kv, change, load };
}

function press(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

function visible(id: string) {
  return waitFor(
    () => {
      flush();
      return screen.getByTestId(id);
    },
    { interval: 1 }
  );
}

async function start() {
  press('history-practice-open');
  await visible('history-practice-start');
  press('history-practice-start');
  const prompt = await visible('companion-rehearse-prompt');
  expect(prompt.textContent).toContain('Play as black');
  expect(document.body.textContent).not.toContain('Private answer');
}

test('a held practice save blocks return until the due list can read the new schedule', async () => {
  const { kv, load } = await mount();
  const held = Promise.withResolvers<undefined>();
  const tx = kv.tx.bind(kv);
  kv.tx = async (run) => {
    await held.promise;
    return tx(run);
  };
  await start();
  expect(screen.queryByTestId('history-practice-close')).not.toBeNull();
  press('companion-analysis-legal');
  press('companion-analysis-choice');
  const back = () => screen.getByTestId('history-practice-return');
  try {
    expect(back().hasAttribute('disabled')).toBe(true);
    expect(screen.queryByTestId('history-practice-close')).toBeNull();
    fireEvent.click(back());
    fireEvent.keyDown(back(), { key: 'Escape' });
    flush();
    expect(screen.queryByTestId('companion-rehearse-solution')).not.toBeNull();
    expect(screen.queryByTestId('history-practice-start')).toBeNull();
  } finally {
    held.resolve(undefined);
  }
  await waitFor(() => {
    flush();
    expect(back().hasAttribute('disabled')).toBe(false);
    expect(screen.queryByTestId('history-practice-close')).not.toBeNull();
  });
  press('history-practice-return');
  await visible('history-practice-empty');
  fireEvent.keyDown(screen.getByTestId('history-practice-close'), {
    key: 'Escape',
  });
  flush();
  expect(screen.queryByTestId('history-practice-empty')).toBeNull();
  const [saved] = await readVariations(kv, 'alice', key);
  expect(saved?.practice?.black?.streak).toBe(1);
  expect(saved?.practice?.white).toBeUndefined();
  expect(load).not.toHaveBeenCalled();
});

test('switching the account dismisses an active exercise and scopes the next list to its owner', async () => {
  const { change } = await mount();
  await start();
  change('bob');
  flush();
  expect(screen.queryByTestId('companion-rehearse-prompt')).toBeNull();
  expect(screen.queryByTestId('history-practice-close')).toBeNull();
  press('history-practice-open');
  await visible('history-practice-empty');
  expect(screen.queryByTestId('history-practice-start')).toBeNull();
});

import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { KvProvider } from '@platform/kv-client/solid';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { useMultiplayerGameView } from '@product/game-matchmaking-client/use-multiplayer-game-view';
import { useOwnBoard } from '@product/game-matchmaking-client/use-own-board';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';
import { cleanup } from '@solidjs/testing-library';
import {
  type Block,
  frameFixture,
  MATCH,
  presentationFixture,
  renderMatchFrame,
} from './multiplayer-presentation-fixture';

afterEach(cleanup);

const RULES: GameRules = {
  id: 'fixture',
  recognizes: (position) => position.startsWith('fixture:'),
  initial: () => 'fixture:live',
  play: () => null,
  replay: () => 'fixture:live',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([
  {
    rules: RULES,
    capabilities: { history: { record: () => 'the record' } },
  },
]);

const FINISHED: MultiplayerGame = {
  ...MATCH,
  outcome: 'white',
  reason: 'resignation',
  turn: '',
};

function shownMatch(
  blocks: readonly Block[],
  game: MultiplayerGame = FINISHED,
  profiles: Record<string, string | null> = {}
) {
  let shown: ReturnType<typeof useMultiplayerGameView> | undefined;
  const time = createHarnessClock();
  function Probe() {
    shown = useMultiplayerGameView(
      {
        game: () => game,
        myId: () => 'alice',
        execution: () => undefined,
        presence: () => ({}),
      },
      useOwnBoard(() => game),
      () => true
    );
    return null;
  }
  renderMatchFrame(
    frameFixture(),
    () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <KvProvider value={new KvImplInMemory()}>
          <TurnGamesProvider
            rules={GAMES}
            presentations={[presentationFixture(frameFixture())]}
          >
            <Probe />
          </TurnGamesProvider>
        </KvProvider>
      </ClockProvider>
    ),
    profiles,
    blocks
  );
  return shown?.();
}

const rematchOffered = (...match: Parameters<typeof shownMatch>) =>
  shownMatch(...match)?.rematch;

// regression: rematch-offered-after-block
test('a rematch is not offered to the person who blocked their opponent', () => {
  const block = { blocker: 'alice', blocked: 'bob' };
  expect(rematchOffered([])).toBe('offer');
  expect(rematchOffered([block])).toBe('none');
  expect(
    rematchOffered([block], { ...FINISHED, rematch_offer_by: 'bob' })
  ).toBe('none');
});

test('a rematch stays on offer when the block was lifted, was of someone else or was made by the opponent', () => {
  expect(
    rematchOffered([
      { blocker: 'alice', blocked: 'bob', lifted: true },
      { blocker: 'alice', blocked: 'carol' },
      { blocker: 'bob', blocked: 'alice' },
    ])
  ).toBe('offer');
});

// regression: rematch-offered-to-deleted-account
test('a rematch is not offered against an account that was deleted', () => {
  expect(rematchOffered([], { ...FINISHED, reason: 'account deletion' })).toBe(
    'none'
  );
  expect(rematchOffered([], FINISHED, { bob: null })).toBe('none');
  expect(
    rematchOffered([], { ...FINISHED, black_id: 'deleted:match:black' })
  ).toBe('none');
  expect(rematchOffered([], FINISHED, { bob: 'Bob', carol: null })).toBe(
    'offer'
  );
});

const reportable = (...match: Parameters<typeof shownMatch>) =>
  shownMatch(...match)?.reportable;

test('the opponent of a match with a result can be reported by name', () => {
  expect(reportable([], FINISHED, { bob: 'Bob' })).toEqual([
    { id: 'bob', side: 'black', name: 'Bob' },
  ]);
});

test('nobody can be reported during a match, after an aborted one, or once their account is gone', () => {
  expect(reportable([], MATCH)).toEqual([]);
  expect(reportable([], { ...FINISHED, outcome: 'aborted' })).toEqual([]);
  expect(reportable([], { ...FINISHED, reason: 'account deletion' })).toEqual(
    []
  );
  expect(
    reportable([], { ...FINISHED, black_id: 'deleted:match:black' })
  ).toEqual([]);
});

test('somebody who watched a match cannot report its players', () => {
  expect(reportable([], { ...FINISHED, white_id: 'carol' })).toEqual([]);
});

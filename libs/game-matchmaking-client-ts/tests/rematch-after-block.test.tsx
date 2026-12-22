import { afterEach, expect, test } from 'bun:test';
import { useMultiplayerGameView } from '@libs/game-matchmaking-client-ts/use-multiplayer-game-view';
import { useOwnBoard } from '@libs/game-matchmaking-client-ts/use-own-board';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { KvProvider } from '@pkgs/kv-root-client-ts/solid';
import { KvImplInMemory } from '@pkgs/kv-root-shared-ts/impl-in-memory';
import { TurnGamesProvider } from '@pkgs/turn-game-client-ts/turn-games-context';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';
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

function rematchOffered(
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
  return shown?.()?.rematch;
}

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

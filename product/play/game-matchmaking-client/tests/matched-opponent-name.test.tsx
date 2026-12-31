import { expect, test } from 'bun:test';
import {
  matchVerdict,
  multiplayerResultShown,
} from '@product/game-matchmaking-client/multiplayer-outcome';
import { MultiplayerResultCard } from '@product/game-matchmaking-client/multiplayer-result-card';
import { MultiplayerSeat } from '@product/game-matchmaking-client/multiplayer-seat';
import { useMultiplayerViewer } from '@product/game-matchmaking-client/use-multiplayer-viewer';
import { multiplayerSideOf } from '@product/game-matchmaking-shared/multiplayer-roster';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
} from './multiplayer-presentation-fixture';

function OpponentSeat() {
  const game = { ...MATCH, black_rating: '1500?' };
  const { viewer } = useMultiplayerViewer(
    () => game,
    () => 'alice'
  );
  return (
    <MultiplayerSeat
      game={game}
      position={game.fen}
      side="black"
      own={false}
      near={false}
      viewer={viewer()}
    />
  );
}

// regression: daily-opponent-label-before-profile
test.each(['CrazyGalliform967', 'MarriedKrill967'])(
  'the paired seat shows %s when the live profile arrives, then follows renaming and deletion',
  (name) => {
    const [username, setUsername] = createSignal<string | null>();
    const view = renderMatchFrame(frameFixture(), () => <OpponentSeat />, {
      get bob() {
        return username();
      },
    });
    const seat = view.getByTestId('multiplayer-opponent');
    expect(seat.textContent).toBe('Player (1500?)');
    setUsername(name);
    flush();
    expect(seat.textContent).toBe(`${name} (1500?)`);
    setUsername('bob_atlas');
    flush();
    expect(seat.textContent).toBe('bob_atlas (1500?)');
    setUsername(null);
    flush();
    expect(seat.textContent).toBe('Deleted account (1500?)');
    view.unmount();
  }
);

// regression: opponent-rating-cut-off-behind-a-long-name
test('the rating of an opponent stands beside the name, so only the name is shortened', () => {
  const view = renderMatchFrame(frameFixture(), () => <OpponentSeat />, {
    bob: 'CrazyGalliform967',
  });
  const seat = view.getByTestId('multiplayer-opponent');
  expect([...seat.children].map((part) => part.textContent)).toEqual([
    'CrazyGalliform967',
    '(1500?)',
  ]);
  view.unmount();
});

test('a spectator sees the Bot label even on the orientation seat and never sees You', () => {
  const view = renderMatchFrame(
    frameFixture(),
    () => (
      <MultiplayerSeat
        game={MATCH}
        position={MATCH.fen}
        side="white"
        own
        near
        viewer={{
          myId: 'carol',
          participant: false,
          opponentName: 'Bob',
          opponentRating: '1500',
        }}
      />
    ),
    { alice: { bot: 'Alice' } }
  );
  expect(view.getByTestId('account-automation-alice').textContent).toContain(
    'Bot'
  );
  expect(view.queryByTestId('multiplayer-colour')).toBeNull();
  view.unmount();
});

test('the opponent name alone never determines whether a Bot badge appears', () => {
  const view = renderMatchFrame(frameFixture(), () => <OpponentSeat />, {
    bob: { bot: 'Bob' },
  });
  expect(view.getByTestId('account-automation-bob').textContent).toContain(
    'Bot'
  );
  view.unmount();
  const human = renderMatchFrame(frameFixture(), () => <OpponentSeat />, {
    bob: 'Bob',
  });
  expect(human.queryByTestId('account-automation-bob')).toBeNull();
  human.unmount();
});

// regression: deleted-opponent-nameless-on-result
test.each([
  ['bob', { alice: 'Alice', bob: null }],
  ['bob', { alice: 'Alice', bob: 'Cached name' }],
  ['deleted:match:black', { alice: 'Alice' }],
])('the result names %s as a deleted account', (opponent, profiles) => {
  const view = renderMatchFrame(
    frameFixture(),
    () => (
      <MultiplayerResultCard
        result={multiplayerResultShown(
          {
            ...MATCH,
            black_id: opponent,
            outcome: 'white',
            reason: 'account deletion',
          },
          'alice'
        )}
      />
    ),
    profiles
  );
  const card = view.getByTestId('multiplayer-announcement').textContent;
  expect(card).toContain('Alice');
  expect(card).toContain('Deleted account');
  expect(card).not.toContain('Cached name');
  view.unmount();
});

const SHARED_WIN = {
  ...MATCH,
  red_id: 'carol',
  blue_id: 'dan',
  outcome: 'draw',
  winners: 'black,red',
  reason: 'level on points',
} as const;
const FOUR = { alice: 'Alice', bob: 'Bob', carol: 'Carol', dan: 'Dan' };

test.each([
  ['alice', 'lost', 'Bob and Carol won the multiplayer game.'],
  ['bob', 'won', 'You shared the win with Carol in the multiplayer game.'],
  ['watcher', 'observed', 'Bob and Carol won the multiplayer game.'],
] as const)(
  'a win two players share reads right for %s',
  (myId, verdict, words) => {
    const side = multiplayerSideOf(SHARED_WIN, myId);
    expect(matchVerdict(SHARED_WIN, side)).toBe(verdict);
    const view = renderMatchFrame(
      frameFixture(),
      () => (
        <MultiplayerResultCard
          result={multiplayerResultShown(SHARED_WIN, myId)}
        />
      ),
      FOUR
    );
    const card = view.getByTestId('multiplayer-announcement');
    expect(card).toHaveTextContent(words);
    expect(card).not.toHaveTextContent('drawn');
    view.unmount();
  }
);

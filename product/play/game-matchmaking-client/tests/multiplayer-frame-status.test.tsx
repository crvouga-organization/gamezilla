import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { assertProperty } from '@platform/property-shared/assert-property';
import { MultiplayerStatus } from '@product/game-matchmaking-client/multiplayer-status';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import {
  DRAWN_BY_ABSENCE,
  EVERYONE_LEFT,
  STAYED_AWAY,
} from '@product/game-matchmaking-shared/match-presence';
import fc from 'fast-check';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

const PEOPLE = { alice: 'Alice', bob: 'Bob', carol: 'Carol', dan: 'Dan' };
const FOUR_SEAT_MATCH: MultiplayerGame = {
  ...MATCH,
  black_id: 'bob',
  red_id: 'carol',
  blue_id: 'dan',
};

test.each([MATCH, FOUR_SEAT_MATCH])(
  'a draw names the proposer, tracks consent and explains what a move does',
  (match) => {
    const [game, setGame] = createSignal<MultiplayerGame>({
      ...match,
      draw_offer_by: 'bob',
      draw_votes: match.red_id ? JSON.stringify(['bob', 'carol']) : null,
    });
    const view = renderMatchFrame(
      frameFixture(),
      () => (
        <MultiplayerStatus game={game()} viewer={VIEWER} winnerName="" lowOnTime={null} />
      ),
      PEOPLE
    );
    const line = () => view.getByTestId('multiplayer-announcement');
    expect(line()).toHaveTextContent('Bob offered you a multiplayer draw.');
    expect(line()).toHaveTextContent(match.red_id ? '2/4 agreed' : '1/2 agreed');
    expect(line()).toHaveTextContent('Your move declines.');
    if (match.red_id) {
      setGame({ ...game(), draw_votes: JSON.stringify(['bob', 'carol', 'alice']) });
      flush();
      expect(line()).toHaveTextContent('Bob offered a draw. 3/4 agreed.');
      expect(line()).not.toHaveTextContent('Your move declines.');
    }
    setGame(match);
    flush();
    expect(line()).not.toHaveTextContent('agreed');
    expect(line()).not.toHaveTextContent('offered');
    view.unmount();
  }
);

// regression: multiseat-frame-erases-turn-name
test('frame instructions retain the active person’s name for a four-seat listener', () => {
  const frame = frameFixture({
    turnStatus: () => 'South red circle to move. First to e5 wins.',
  });
  const view = renderMatchFrame(
    frame,
    () => (
      <MultiplayerStatus
        game={FOUR_SEAT_MATCH}
        viewer={{ ...VIEWER, myId: 'bob' }}
        winnerName="Alice"
        lowOnTime={null}
      />
    ),
    PEOPLE
  );
  const announcement = view.getByTestId('multiplayer-announcement');
  expect(announcement).toHaveTextContent("Alice's turn.");
  expect(announcement).toHaveTextContent(
    'South red circle to move. First to e5 wins.'
  );
});

test('four-seat named frame announcements track each active person for players and watchers', () => {
  assertProperty(
    'four-seat frame names survive changing turns',
    fc.property(
      fc.shuffledSubarray(['alice', 'bob', 'carol', 'dan'] as const, {
        minLength: 4,
        maxLength: 4,
      }),
      fc.constantFrom('alice', 'bob', 'carol', 'dan', 'watcher'),
      (turns, myId) => {
        const [game, setGame] = createSignal(FOUR_SEAT_MATCH);
        const frame = frameFixture({ turnStatus: () => 'Move toward e5.' });
        const view = renderMatchFrame(
          frame,
          () => (
            <MultiplayerStatus
              game={game()}
              viewer={{ ...VIEWER, myId, participant: myId !== 'watcher' }}
              winnerName="Alice"
              lowOnTime={null}
            />
          ),
          PEOPLE
        );
        const announcement = view.getByTestId('multiplayer-announcement');
        for (const turn of turns) {
          setGame({ ...FOUR_SEAT_MATCH, turn });
          flush();
          expect(announcement).toHaveTextContent(`${PEOPLE[turn]}'s turn.`);
          expect(announcement).toHaveTextContent('Move toward e5.');
          for (const other of turns.filter((person) => person !== turn))
            expect(announcement).not.toHaveTextContent(
              `${PEOPLE[other]}'s turn.`
            );
        }
        setGame({
          ...FOUR_SEAT_MATCH,
          outcome: 'white',
          reason: 'resignation',
        });
        flush();
        expect(announcement).toHaveTextContent(
          myId === 'alice'
            ? 'You won the multiplayer game.'
            : 'Alice won the multiplayer game.'
        );
        expect(announcement).not.toHaveTextContent("'s turn.");
        expect(announcement).not.toHaveTextContent('Move toward e5.');
        view.unmount();
      }
    )
  );
});

test('the live matched announcement includes the frame shot result and actual viewer', () => {
  // regression: matched-frame-turn-announcement-missing
  const [game, setGame] = createSignal<MultiplayerGame>(MATCH);
  const [viewer, setViewer] = createSignal(VIEWER);
  const frame = frameFixture({
    turnStatus: (position, side, committed) => {
      expect(committed).toEqual([]);
      return `${position}. C3 hit. Viewer: ${side ?? 'watcher'}.`;
    },
  });
  const view = renderMatchFrame(frame, () => (
    <MultiplayerStatus
      game={game()}
      viewer={viewer()}
      winnerName="Bob"
      lowOnTime={null}
    />
  ));
  const announcement = () => view.getByTestId('multiplayer-announcement');
  expect(announcement()).toHaveTextContent(
    'fixture:live. C3 hit. Viewer: white.'
  );
  expect(announcement()).toHaveTextContent('Matched with Bob');
  setGame({ ...MATCH, fen: 'fixture:next' });
  flush();
  expect(announcement()).toHaveTextContent(
    'fixture:next. C3 hit. Viewer: white.'
  );
  setViewer({ ...VIEWER, myId: 'bob' });
  flush();
  expect(announcement()).toHaveTextContent('Viewer: black.');
  setViewer({ ...VIEWER, myId: 'spectator', participant: false });
  flush();
  expect(announcement()).toHaveTextContent('Watching multiplayer Fleet.');
  expect(announcement()).toHaveTextContent('Viewer: watcher.');
});

// regression: match-status-names-nobody
test('a name still being read is left out of the match sentence until it is known', () => {
  const [name, setName] = createSignal('');
  const view = renderMatchFrame(frameFixture(), () => (
    <MultiplayerStatus
      game={MATCH}
      viewer={{ ...VIEWER, opponentName: name() }}
      winnerName=""
      lowOnTime={null}
    />
  ));
  const announcement = () => view.getByTestId('multiplayer-announcement');
  expect(announcement()).not.toHaveTextContent('Matched with');
  expect(announcement()).toHaveTextContent('Your turn.');
  setName('Bob');
  flush();
  expect(announcement()).toHaveTextContent('Matched with Bob, rated 1500.');
});

// regression: match-status-names-nobody
test('a watcher is told who won once the winner’s name is known', () => {
  const [name, setName] = createSignal('');
  const view = renderMatchFrame(frameFixture(), () => (
    <MultiplayerStatus
      game={{ ...MATCH, outcome: 'black', reason: 'resignation' }}
      viewer={{ ...VIEWER, myId: 'carol', participant: false }}
      winnerName={name()}
      lowOnTime={null}
    />
  ));
  const announcement = () => view.getByTestId('multiplayer-announcement');
  expect(announcement()).not.toHaveTextContent('won the multiplayer game.');
  setName('Bob');
  flush();
  expect(announcement()).toHaveTextContent('Bob won the multiplayer game.');
});

test('private setup and terminal outcomes retain their match headline', () => {
  const [game, setGame] = createSignal<MultiplayerGame>({
    ...MATCH,
    setup_ready: 'white',
  });
  const frame = frameFixture({ turnStatus: () => 'Fire at a square.' });
  const view = renderMatchFrame(frame, () => (
    <MultiplayerStatus
      game={game()}
      viewer={VIEWER}
      winnerName="Bob"
      lowOnTime={null}
    />
  ));
  expect(view.queryByText('Fire at a square.')).toBeNull();
  setGame({ ...MATCH, setup_ready: 'white,black' });
  flush();
  expect(view.getByText('Fire at a square.')).toBeInTheDocument();
  setGame({ ...MATCH, outcome: 'black', reason: 'resignation' });
  flush();
  expect(view.getByTestId('multiplayer-announcement')).toHaveTextContent(
    'You lost the multiplayer game.'
  );
  expect(view.queryByText('Fire at a square.')).toBeNull();
  setGame({ ...MATCH, outcome: 'aborted' });
  flush();
  expect(view.getByTestId('multiplayer-announcement')).toHaveTextContent(
    'The multiplayer game was aborted.'
  );
});

test('a game without a frame turn sentence keeps the generic turn headline', () => {
  const frame = frameFixture();
  const view = renderMatchFrame(frame, () => (
    <MultiplayerStatus
      game={MATCH}
      viewer={VIEWER}
      winnerName="Bob"
      lowOnTime={null}
    />
  ));
  expect(view.getByTestId('multiplayer-announcement')).toHaveTextContent(
    'Your turn.'
  );
});

test('live frame announcements track every new position and seat ownership', () => {
  assertProperty(
    'matched frame turn words',
    fc.property(
      fc.nat({ max: 10_000 }),
      fc.constantFrom('alice', 'bob', 'watcher'),
      (revision, myId) => {
        const [game, setGame] = createSignal<MultiplayerGame>(MATCH);
        const frame = frameFixture({
          turnStatus: (position, side) => `${position} / ${side ?? 'watcher'}`,
        });
        const viewer = { ...VIEWER, myId, participant: myId !== 'watcher' };
        const view = renderMatchFrame(frame, () => (
          <MultiplayerStatus
            game={game()}
            viewer={viewer}
            winnerName="Bob"
            lowOnTime={null}
          />
        ));
        const side =
          myId === 'alice' ? 'white' : myId === 'bob' ? 'black' : 'watcher';
        expect(view.getByTestId('multiplayer-announcement')).toHaveTextContent(
          `fixture:live / ${side}`
        );
        setGame({ ...MATCH, fen: `fixture:${revision}` });
        flush();
        expect(view.getByTestId('multiplayer-announcement')).toHaveTextContent(
          `fixture:${revision} / ${side}`
        );
        view.unmount();
      }
    )
  );
});

// regression: two-seat-frame-erases-relative-turn
test('Word Tiles frame text preserves Your turn for Alice', () => {
  const view = renderMatchFrame(
    frameFixture({ turnStatus: () => 'Amber — to play · 86 tiles in the bag' }),
    () => (
      <MultiplayerStatus
        game={MATCH}
        viewer={VIEWER}
        winnerName="Bob"
        lowOnTime={null}
      />
    )
  );
  const announcement = view.getByTestId('multiplayer-announcement');
  expect(announcement).toHaveTextContent('Your turn.');
  expect(announcement).toHaveTextContent(
    'Amber — to play · 86 tiles in the bag'
  );
});

test('two-seat listeners retain their relative turn alongside frame instructions', () => {
  assertProperty(
    'two-seat relative turn survives frame text',
    fc.property(fc.constantFrom('alice', 'bob'), (turn) => {
      const view = renderMatchFrame(
        frameFixture({
          turnStatus: () => 'Amber — to play · 86 tiles in the bag',
        }),
        () => (
          <MultiplayerStatus
            game={{ ...MATCH, turn }}
            viewer={VIEWER}
            winnerName="Bob"
            lowOnTime={null}
          />
        )
      );
      const announcement = view.getByTestId('multiplayer-announcement');
      expect(announcement).toHaveTextContent(
        turn === 'alice' ? 'Your turn.' : "Your opponent's turn."
      );
      expect(announcement).toHaveTextContent(
        'Amber — to play · 86 tiles in the bag'
      );
      view.unmount();
    })
  );
});

// regression: matched-status-words-slide-sideways-when-they-change
test('changed live-play words are a new line, not the old one pushed sideways', () => {
  const [line, setLine] = createSignal('You play the right paddle.');
  const view = renderMatchFrame(frameFixture(), () => (
    <MultiplayerStatus
      game={MATCH}
      viewer={VIEWER}
      winnerName="Bob"
      lowOnTime={null}
      boardLine={line()}
    />
  ));
  const drawn = () =>
    view
      .getByTestId('multiplayer-announcement')
      .querySelector('[data-turn-pill-line="title"]');
  for (const said of [
    'Paused while a player returns.',
    'Reconnecting. Your paddle moves again when the game returns.',
    'You play the right paddle.',
  ]) {
    const before = drawn();
    setLine(said);
    flush();
    expect(drawn()).toHaveTextContent(said);
    expect(before?.isConnected).toBe(false);
  }
});

test('winning adds no mark that would push the turn line sideways', () => {
  const [game, setGame] = createSignal(MATCH);
  const view = renderMatchFrame(
    frameFixture(),
    () => (
      <MultiplayerStatus
        game={game()}
        viewer={VIEWER}
        winnerName="Alice"
        lowOnTime={null}
      />
    ),
    PEOPLE
  );
  const pill = () => view.container.querySelector('[data-turn-pill]');
  const playing = pill()?.getAttribute('data-tone');
  setGame({ ...MATCH, outcome: 'white', reason: 'resignation' });
  flush();
  expect(view.getByTestId('multiplayer-announcement')).toHaveTextContent(
    'You won the multiplayer game.'
  );
  expect(pill()?.getAttribute('data-tone')).toBe(playing ?? '');
});

test('arriving rating changes and rematch offers replace the detail span instead of shifting it in place', () => {
  const [game, setGame] = createSignal({
    ...MATCH,
    outcome: 'white' as const,
    reason: 'resignation',
  });
  const view = renderMatchFrame(
    frameFixture(),
    () => (
      <MultiplayerStatus
        game={game()}
        viewer={VIEWER}
        winnerName="Alice"
        lowOnTime={null}
      />
    ),
    PEOPLE
  );
  const detailSpan = () =>
    view
      .getByTestId('multiplayer-announcement')
      .querySelector('[data-turn-pill-line="detail"] > span');
  const beforeRating = detailSpan();
  expect(beforeRating).toHaveTextContent('By resignation.');
  setGame({
    ...game(),
    white_rating: '1200',
    white_rating_diff: 16,
  });
  flush();
  const afterRating = detailSpan();
  expect(afterRating).toHaveTextContent('+16');
  expect(beforeRating?.isConnected).toBe(false);
  expect(afterRating).not.toBe(beforeRating);
  setGame({
    ...game(),
    rematch_offer_by: 'alice',
  });
  flush();
  const afterRematch = detailSpan();
  expect(afterRematch).toHaveTextContent('Rematch offered.');
  expect(afterRating?.isConnected).toBe(false);
  expect(afterRematch).not.toBe(afterRating);
});

test('an opponent going away replaces the detail span instead of shifting it in place', () => {
  const [due, setDue] = createSignal(false);
  const time = createHarnessClock({ startMs: 100_000 });
  const view = renderMatchFrame(
    frameFixture(),
    () => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <MultiplayerStatus
          game={MATCH}
          viewer={VIEWER}
          winnerName="Alice"
          lowOnTime={null}
          absence={{
            who: 'opponent',
            brings: 'either',
            name: 'Bob',
            deadline: 142_000,
            due: due(),
          }}
        />
      </ClockProvider>
    ),
    PEOPLE
  );
  const detailSpan = () =>
    view
      .getByTestId('multiplayer-announcement')
      .querySelector('[data-turn-pill-line="detail"] > span');
  const waiting = detailSpan();
  expect(waiting).toHaveTextContent(
    'Bob is away. You may claim the win or a draw in a minute or less'
  );
  const countdown = view.getByTestId('game-absence-countdown');
  expect(countdown).toHaveTextContent('0:42');
  expect(countdown.closest('[aria-live="polite"]')).toBeNull();
  time.clock.advance(42_000);
  setDue(true);
  flush();
  expect(countdown.querySelector('[role=timer]')).toHaveTextContent('');
  const claimable = detailSpan();
  expect(claimable).toHaveTextContent('You may claim the win or a draw.');
  expect(waiting?.isConnected).toBe(false);
  expect(claimable).not.toBe(waiting);
});

function resultFor(game: MultiplayerGame, myId: string): string {
  const view = renderMatchFrame(
    frameFixture(),
    () => (
      <MultiplayerStatus
        game={game}
        viewer={{ ...VIEWER, myId, participant: myId !== 'watcher' }}
        winnerName="Alice"
        lowOnTime={null}
      />
    ),
    PEOPLE
  );
  const words = view.getByTestId('multiplayer-announcement').textContent;
  view.unmount();
  return words;
}

test('a claimed win tells each person who was away', () => {
  const claimed: MultiplayerGame = {
    ...MATCH,
    outcome: 'white',
    reason: STAYED_AWAY,
  };
  expect(resultFor(claimed, 'alice')).toContain('The other player stayed away');
  expect(resultFor(claimed, 'watcher')).toContain(
    'The other player stayed away'
  );
  expect(resultFor(claimed, 'bob')).toContain('You were away too long');
  expect(resultFor(claimed, 'bob')).not.toContain('The other player');
});

test('a claimed draw reads the same for everyone and blames nobody', () => {
  const drawn: MultiplayerGame = {
    ...MATCH,
    outcome: 'draw',
    reason: DRAWN_BY_ABSENCE,
  };
  for (const person of ['alice', 'bob', 'watcher'])
    expect(resultFor(drawn, person)).toContain(
      'Drawn because a player stayed away'
    );
});

test('a game everyone else left never tells a person who left that the others did', () => {
  const left: MultiplayerGame = {
    ...FOUR_SEAT_MATCH,
    outcome: 'white',
    reason: EVERYONE_LEFT,
    stand_ins: 'black,red,blue',
  };
  expect(resultFor(left, 'alice')).toContain('Everyone else left');
  expect(resultFor(left, 'bob')).toContain('You left before the end');
  expect(resultFor(left, 'bob')).not.toContain('Everyone else left');
  const stopped: MultiplayerGame = { ...left, outcome: 'aborted' };
  expect(resultFor(stopped, 'alice')).toContain('Everyone else left');
  expect(resultFor(stopped, 'bob')).toContain('Nobody won');
  expect(resultFor(stopped, 'bob')).not.toContain('Everyone else left');
});

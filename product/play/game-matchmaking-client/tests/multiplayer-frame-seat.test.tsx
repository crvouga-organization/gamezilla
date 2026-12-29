import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { assertProperty } from '@platform/property-shared/assert-property';
import { MultiplayerSeat } from '@product/game-matchmaking-client/multiplayer-seat';
import fc from 'fast-check';
import { createSignal, flush } from 'solid-js';
import {
  frameFixture,
  MATCH,
  renderMatchFrame,
  VIEWER,
} from './multiplayer-presentation-fixture';

test('both timed seats show a short setup label until their own choice is confirmed', () => {
  const time = createHarnessClock({ startMs: 1_700_000_000_000 });
  const [ready, setReady] = createSignal('');
  const game = () => ({
    ...MATCH,
    setup_ready: ready(),
    time_control: '5+0',
    white_ms: 300_000,
    black_ms: 300_000,
  });
  const view = renderMatchFrame(frameFixture(), () => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <MultiplayerSeat
        game={game()}
        position={MATCH.fen}
        side="white"
        own
        near
        viewer={VIEWER}
      />
      <MultiplayerSeat
        game={game()}
        position={MATCH.fen}
        side="black"
        own={false}
        near={false}
        viewer={VIEWER}
      />
    </ClockProvider>
  ));
  const chip = (side: string) =>
    view.getByTestId(`multiplayer-setup-readiness-${side}`);
  for (const side of ['white', 'black']) {
    expect(chip(side)).toHaveTextContent('Setup');
    expect(chip(side)).toHaveTextContent('Getting ready');
  }
  setReady('white');
  flush();
  expect(chip('white')).toHaveTextContent(/^Ready$/);
  expect(chip('black')).toHaveTextContent('Setup');
});

test('matched seats retain wall counts and sunk-ship facts in the displayed position', () => {
  // regression: matched-frame-seat-information-missing
  const [position, setPosition] = createSignal('fixture:live');
  const frame = frameFixture(
    {},
    {
      stat: (fen) => ({
        label: 'Walls',
        value: fen === 'fixture:live' ? '9' : '10',
      }),
      facts: (fen, side, committed) => {
        expect(side).toBe('white');
        expect(committed).toEqual([]);
        return fen === 'fixture:live' ? ['Patrol boat sunk'] : [];
      },
      out: (fen) => fen === 'fixture:live',
    }
  );
  const view = renderMatchFrame(frame, () => (
    <MultiplayerSeat
      game={MATCH}
      position={position()}
      side="white"
      own
      near
      viewer={VIEWER}
    />
  ));
  expect(view.getByText('Walls')).toBeInTheDocument();
  expect(view.getByText('9')).toBeInTheDocument();
  expect(view.getByText('Patrol boat sunk')).toBeInTheDocument();
  expect(view.getByText('Out')).toBeInTheDocument();
  setPosition('fixture:review');
  flush();
  expect(view.getByText('10')).toBeInTheDocument();
  expect(view.queryByText('Patrol boat sunk')).toBeNull();
  expect(view.queryByText('Out')).toBeNull();
  expect(MATCH.fen).toBe('fixture:live');
});

// regression: own-rack-counted-beside-the-clock
test('a player’s own seat does not count the rack in view below, every other seat does', () => {
  const frame = frameFixture(
    { playfield: 'board-and-rack' },
    { facts: (_position, side) => [`${side}: 7 tiles`] }
  );
  const seats = (participant: boolean) => () => (
    <>
      <MultiplayerSeat
        game={MATCH}
        position={MATCH.fen}
        side="white"
        own
        near
        viewer={{ ...VIEWER, participant }}
      />
      <MultiplayerSeat
        game={MATCH}
        position={MATCH.fen}
        side="black"
        own={false}
        near={false}
        viewer={{ ...VIEWER, participant }}
      />
    </>
  );
  const player = renderMatchFrame(frame, seats(true));
  expect(player.queryByText('white: 7 tiles')).toBeNull();
  expect(player.getByText('black: 7 tiles')).toBeInTheDocument();
  player.unmount();
  const watcher = renderMatchFrame(frame, seats(false));
  expect(watcher.getByText('white: 7 tiles')).toBeInTheDocument();
  expect(watcher.getByText('black: 7 tiles')).toBeInTheDocument();
});

test('seat statistics follow changing displayed values independently of board orientation', () => {
  assertProperty(
    'matched frame seat statistics',
    fc.property(fc.integer({ min: 0, max: 100 }), (walls) => {
      const frame = frameFixture(
        {},
        {
          stat: (position, side) => ({
            label: `${side} walls`,
            value: position,
          }),
        }
      );
      const [position, setPosition] = createSignal(String(walls));
      const view = renderMatchFrame(frame, () => (
        <MultiplayerSeat
          game={MATCH}
          position={position()}
          side="black"
          own={false}
          near
          viewer={VIEWER}
        />
      ));
      expect(view.getByText('black walls')).toBeInTheDocument();
      expect(view.getByText(String(walls))).toBeInTheDocument();
      setPosition(String(walls + 1));
      flush();
      expect(view.getByText(String(walls + 1))).toBeInTheDocument();
      view.unmount();
    }),
    { examples: [[0]] }
  );
});

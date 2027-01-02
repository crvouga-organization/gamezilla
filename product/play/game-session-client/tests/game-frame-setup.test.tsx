import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameFrameOptions } from '@product/game-session-client/game-frame-options';
import {
  frameStartLine,
  frameViewerNotice,
} from '@product/game-session-client/game-frame-setup-copy';
import { frameStartReason } from '@product/game-session-client/game-frame-start-reason';
import {
  frameOpenSides,
  frameViewerRole,
} from '@product/game-session-client/game-frame-viewer';
import {
  type GameSession,
  type GameSessionParticipant,
  gameSessionStartable,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const THREE: readonly GameSide[] = ['white', 'black', 'red'];

function seated(
  kinds: readonly GameSessionParticipant['kind'][],
  ready: readonly GameSide[] = []
): GameSession {
  const game = newGameSession({
    id: 'g',
    creator: 'alice',
    position: 'start',
    sides: THREE,
  });
  const seats = Object.fromEntries(
    THREE.map((side, index) => [
      side,
      { kind: kinds[index] ?? 'open', person: `p${String(index)}` },
    ])
  );
  return { ...game, ...seats, ready: [...ready] };
}

test('the viewer role comes from the decisions and where the person sits', () => {
  const role = (facts: Partial<Parameters<typeof frameViewerRole>[0]>) =>
    frameViewerRole({
      configures: false,
      joins: true,
      seated: false,
      openSeats: 1,
      ...facts,
    });
  expect(role({ configures: true, seated: true })).toBe('host');
  expect(role({ configures: true, openSeats: 0 })).toBe('host');
  expect(role({ seated: true, openSeats: 0 })).toBe('seated');
  expect(role({})).toBe('member');
  expect(role({ openSeats: 0 })).toBe('watcher');
  expect(role({ joins: false })).toBe('watcher');
});

test('each role is told its place at the table in its own words', () => {
  expect(frameViewerNotice('host', 0)).toBeNull();
  expect(frameViewerNotice('seated', 0)).toBeNull();
  expect(frameViewerNotice('member', 2)).toBe(
    'Sit in an open seat to play, or stay to watch.'
  );
  expect(frameViewerNotice('watcher', 0)).toBe(
    "All seats are taken. You'll watch."
  );
  expect(frameViewerNotice('watcher', 1)).toBe("You're watching this game.");
  expect(frameViewerNotice('watcher', 0, false, 1)).toBe(
    "You'll watch unless a seat opens."
  );
  for (const role of ['member', 'watcher'] as const)
    expect(frameViewerNotice(role, 0)).not.toContain('!');
});

test('the open seats are the ones nobody holds, in seat order', () => {
  expect(frameOpenSides(null)).toEqual([]);
  expect(frameOpenSides(seated(['person', 'open', 'open']))).toEqual([
    'black',
    'red',
  ]);
  expect(frameOpenSides(seated(['person', 'bot', 'closed']))).toEqual([]);
});

test('a start reason names the first blocker and its count', () => {
  const line = (game: GameSession) => frameStartLine(frameStartReason(game));
  expect(line(seated(['person', 'open', 'open']))).toBe(
    '2 seats are still open.'
  );
  expect(line(seated(['person', 'bot', 'closed']))).toBe(
    '1 closed seat needs a player or a bot.'
  );
  expect(line(seated(['person', 'invitation', 'bot'], ['white']))).toBe(
    'Waiting for the invited player to accept.'
  );
  expect(line(seated(['person', 'person', 'bot'], []))).toBe(
    'Waiting for 2 people to be ready.'
  );
  const shared = seated(['person', 'local', 'local'], ['white']);
  expect(line(shared)).toBe('The host needs a seat to play on one device.');
  expect(line({ ...shared, creator: shared.white.person })).toBeNull();
});

function everySeating(
  kinds: readonly GameSessionParticipant['kind'][]
): GameSessionParticipant['kind'][][] {
  return kinds.flatMap((first) =>
    kinds.flatMap((second) =>
      kinds.map((third): GameSessionParticipant['kind'][] => [
        first,
        second,
        third,
      ])
    )
  );
}

test('a game has no start reason exactly when it can start', () => {
  const kinds: GameSessionParticipant['kind'][] = [
    'person',
    'bot',
    'local',
    'invitation',
    'open',
    'closed',
  ];
  const readiness = [0, 1, 2, 3, 4, 5, 6, 7].map((mask) =>
    THREE.filter((_, index) => (mask & (1 << index)) !== 0)
  );
  const seatings = everySeating(kinds);
  const cases = seatings.flatMap((seats) =>
    readiness.map((ready) => ({ seats, ready }))
  );
  for (const { seats, ready } of cases) {
    const game = seated(seats, ready);
    expect(frameStartReason(game) === null).toBe(gameSessionStartable(game));
  }
});

const TARGET: GameOptionGroup = {
  kind: 'count',
  id: 'target-score',
  label: () => 'Round wins to win',
  min: 1,
  max: 9,
  default: 3,
  read: (position) => Number(position.split(':')[0]),
  encode: String,
};
const SIZE: GameOptionGroup = {
  kind: 'choice',
  id: 'size',
  label: () => 'Board',
  options: [
    { value: 's', label: () => 'Small' },
    { value: 'l', label: () => 'Large' },
  ],
  default: 's',
  read: (position) => position.split(':')[1] ?? 's',
  encode: (value) => `size=${value}`,
};

function renderOptions(editable: boolean) {
  const [position, setPosition] = createSignal('3:s');
  const applied: string[] = [];
  let settle: () => void = () => undefined;
  const apply = (choice: string) =>
    new Promise<void>((resolve) => {
      applied.push(choice);
      settle = () => {
        const [target, size] = position().split(':');
        setPosition(
          choice.startsWith('size=')
            ? `${target}:${choice.slice(5)}`
            : `${choice}:${size}`
        );
        resolve();
      };
    });
  renderWithI18n(() => (
    <TaskContext>
      <GameFrameOptions
        options={[TARGET, SIZE]}
        position={position()}
        editable={editable}
        apply={apply}
      />
    </TaskContext>
  ));
  return { applied, settle: () => settle() };
}

test('each rule is built in a turn of its own, after the screen has painted', () => {
  const start = '3:s';
  const { clock, timers } = createHarnessClock();
  const waiting: (() => void)[] = [];
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (callback) => waiting.push(() => callback(0)),
    cancel: () => undefined,
  };
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers} frame={frame}>
      <TaskContext>
        <GameFrameOptions
          options={[TARGET, SIZE]}
          position={start}
          editable
          apply={() => Promise.resolve()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  const shown = (id: string) => screen.queryByTestId(id) !== null;
  expect(shown('game-session-option-target-score-value')).toBe(false);
  expect(shown('game-session-option-size')).toBe(false);

  for (const paint of waiting.splice(0)) paint();
  clock.advance(0);
  flush();

  expect(shown('game-session-option-target-score-value')).toBe(true);
  expect(shown('game-session-option-size')).toBe(true);
});

// regression: nightly-target-score-range-unsaid
test('the host steps a count option, which applies the choice it encodes', async () => {
  const options = renderOptions(true);
  const value = screen.getByTestId('game-session-option-target-score-value');
  expect(value.getAttribute('aria-valuenow')).toBe('3');
  expect(value.getAttribute('aria-valuemin')).toBe('1');
  expect(value.getAttribute('aria-valuemax')).toBe('9');
  expect(
    screen.getByTestId('game-session-option-target-score-range').textContent
  ).toContain('From 1 to 9');
  fireEvent.click(
    screen.getByTestId('game-session-option-target-score-increase')
  );
  expect(value.getAttribute('aria-valuenow')).toBe('4');
  fireEvent.click(
    screen.getByTestId('game-session-option-target-score-increase')
  );
  expect(value.getAttribute('aria-valuenow')).toBe('5');
  expect(options.applied).toEqual(['4']);
  options.settle();
  await Promise.resolve();
  await Promise.resolve();
  expect(options.applied).toEqual(['4', '5']);
  options.settle();
  await Promise.resolve();
  await Promise.resolve();
  expect(value.getAttribute('aria-valuenow')).toBe('5');
});

test('the host picks a choice option from a select', () => {
  const options = renderOptions(true);
  fireEvent.click(screen.getByTestId('game-session-option-size'));
  fireEvent.click(screen.getByTestId('game-session-option-size-l'));
  expect(options.applied).toEqual(['size=l']);
});

test('a choice says what it changes as soon as it is picked', () => {
  const [position, setPosition] = createSignal('usual');
  renderWithI18n(() => (
    <TaskContext>
      <GameFrameOptions
        options={[
          {
            kind: 'choice',
            id: 'rules',
            label: () => 'Rules',
            default: 'usual',
            options: [
              { value: 'usual', label: () => 'Usual' },
              { value: 'shuffled', label: () => 'Shuffled' },
            ],
            summary: (value) => `Plays the ${value} start`,
            read: (at) => at,
            encode: (value) => value,
          },
        ]}
        position={position()}
        editable
        apply={async (value) => {
          setPosition(value);
        }}
      />
    </TaskContext>
  ));
  const summary = () =>
    screen.getByTestId('game-session-option-rules-summary').textContent;
  expect(summary()).toBe('Plays the usual start');
  fireEvent.click(screen.getByTestId('game-session-option-rules-shuffled'));
  expect(summary()).toBe('Plays the shuffled start');
});

test('someone who may not set the game up reads every option, with no control', () => {
  renderOptions(false);
  expect(screen.queryByTestId('game-session-option-target-score-value')).toBe(
    null
  );
  expect(screen.queryByTestId('game-session-option-size')).toBe(null);
  expect(screen.getByText('Round wins to win')).toBeTruthy();
  expect(screen.getByText('3')).toBeTruthy();
  expect(screen.getByText('Small')).toBeTruthy();
});

for (const complete of [true, false]) {
  test(`setup only shows a gallery for a complete preview set (${complete})`, () => {
    const chosen: string[] = [];
    const [position] = createSignal('track');
    const preview = (track: string) => [track];
    renderWithI18n(() => (
      <TaskContext>
        <GameFrameOptions
          options={[
            {
              kind: 'choice',
              id: 'arena',
              label: () => 'Arena',
              default: 'a',
              options: [
                { value: 'a', label: () => 'Open', preview },
                {
                  value: 'b',
                  label: () => 'Maze',
                  ...(complete ? { preview } : {}),
                },
              ],
              read: () => 'a',
              encode: (value) => 'course-' + value,
            },
          ]}
          position={position()}
          editable
          apply={async (value) => {
            chosen.push(value);
          }}
        />
      </TaskContext>
    ));
    const trigger = screen.getByTestId('game-session-option-arena');
    expect(trigger.textContent?.includes('track')).toBe(complete);
    if (complete) {
      fireEvent.click(trigger);
      expect(screen.getAllByText('track')).toHaveLength(3);
    } else {
      expect(screen.getAllByRole('radio')).toHaveLength(2);
    }
    fireEvent.click(screen.getByTestId('game-session-option-arena-b'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(chosen).toEqual(['course-b']);
  });
}

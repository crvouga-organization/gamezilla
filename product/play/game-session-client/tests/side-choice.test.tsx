import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SidesSection } from '@product/game-session-client/game-frame-agreed-view';
import { createFrameChoices } from '@product/game-session-client/game-frame-choice';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

const OPTIONS = {
  players: null,
  groups: [],
  position: 'fixture',
  editable: true,
  clock: { minutes: 0, increment: 0 },
};
const ME = { kind: 'person', person: 'avery-id' } as const;
const FRIEND = { kind: 'person', person: 'jordan-id' } as const;
const OPEN = { kind: 'open' } as const;

function facing(own: GameSide) {
  return (['white', 'black'] as const).map((side) =>
    side === own
      ? setupSeat(side, ME, 'avery', { host: true, own: true, ready: true })
      : setupSeat(side, FRIEND, 'jordan')
  );
}

function hostTable(mode: 'vs-bot' | 'vs-human' = 'vs-human') {
  const [own, setOwn] = createSignal<GameSide>('white');
  const sent: GameSessionInput[] = [];
  const unanswered: { accept: () => void; refuse: () => void }[] = [];
  mountFrame(
    () =>
      setupProps({
        setup: hostSetup({ seats: facing(own()), options: OPTIONS }),
        onChoose: (input) => {
          sent.push(input);
          return new Promise<void>((resolve, reject) => {
            unanswered.push({
              accept: () => {
                if (input.operation === 'take') setOwn(input.side);
                resolve();
              },
              refuse: () => reject(new Error('refused')),
            });
          });
        },
      }),
    390,
    mode
  );
  const settle = async (answer: 'accept' | 'refuse') => {
    present(unanswered.shift(), 'a choice to answer')[answer]();
    await Promise.resolve();
    await Promise.resolve();
    flush();
  };
  return {
    sent,
    settle,
    press: (id: string) => {
      fireEvent.click(screen.getByTestId(id));
      flush();
    },
    shown: () =>
      screen.getByTestId('game-session-play-as').getAttribute('data-value'),
  };
}

// regression: swap-sides-says-nothing
test.each(['vs-bot', 'vs-human'] as const)(
  'the host sees the side they play in %s, and a press shows the other at once',
  async (mode) => {
    const table = hostTable(mode);
    const sides = within(screen.getByRole('radiogroup', { name: 'Play as' }));
    expect(sides.getAllByRole('radio').map((it) => it.textContent)).toEqual([
      'First side',
      'Second side',
    ]);
    expect(table.shown()).toBe('white');
    const second = sides.getByRole('radio', { name: 'Second side' });
    second.focus();
    second.click();
    flush();
    expect(second).toHaveAttribute('aria-checked', 'true');
    expect(table.sent).toEqual([{ operation: 'take', side: 'black' }]);
    await table.settle('accept');
    expect(table.shown()).toBe('black');
    expect(document.activeElement).toBe(second);
  }
);

test('the newest side stays while an earlier press is still on its way', async () => {
  const table = hostTable();
  table.press('game-session-play-as-black');
  table.press('game-session-play-as-white');
  expect(table.shown()).toBe('white');
  expect(table.sent).toEqual([{ operation: 'take', side: 'black' }]);
  await table.settle('accept');
  expect(table.shown()).toBe('white');
  expect(table.sent).toHaveLength(2);
  await table.settle('accept');
  expect(table.shown()).toBe('white');
  expect(table.sent.at(-1)).toEqual({ operation: 'take', side: 'white' });
});

test('a refused side goes back to the one the host has', async () => {
  const table = hostTable();
  table.press('game-session-play-as-black');
  await table.settle('refuse');
  expect(table.shown()).toBe('white');
  table.press('game-session-play-as-black');
  expect(table.sent).toHaveLength(2);
});

test('a time and a side pressed together are sent one after the other', async () => {
  const table = hostTable();
  table.press('game-session-time-5+0');
  table.press('game-session-play-as-black');
  expect(table.sent).toEqual([
    { operation: 'clock', minutes: 5, increment: 0 },
  ]);
  await table.settle('accept');
  expect(table.sent.at(-1)).toEqual({ operation: 'take', side: 'black' });
});

test('a host without a seat swaps the others and is told when it is done', async () => {
  const sent: GameSessionInput[] = [];
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <InteractionHost scope="simulation">
        <TaskContext>
          <SidesSection
            seats={[
              setupSeat('white', OPEN, ''),
              setupSeat('black', FRIEND, 'jordan'),
            ]}
            choices={createFrameChoices()}
            onChoose={async (input) => {
              sent.push(input);
            }}
          />
        </TaskContext>
      </InteractionHost>
    </ClockProvider>
  ));
  expect(screen.queryByTestId('game-session-play-as')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Swap sides' }));
  await waitFor(() => expect(screen.getByText('Sides swapped')).toBeTruthy());
  expect(sent).toEqual([{ operation: 'swap' }]);
});

test.each([
  ['nobody sits yet', [OPEN, OPEN], false],
  ['the seats are kept for named players', [ME, OPEN], true],
] as const)(
  'there is no side to choose when %s',
  (_when, holders, reserved) => {
    const [first, second] = holders;
    mountFrame(() =>
      setupProps({
        setup: hostSetup({
          seats: [
            setupSeat('white', first, '', { own: reserved, reserved }),
            setupSeat('black', second, '', { reserved }),
          ],
          options: OPTIONS,
        }),
      })
    );
    expect(screen.getByTestId('game-session-time')).toBeTruthy();
    expect(screen.queryByTestId('game-session-play-as')).toBeNull();
    expect(screen.queryByTestId('game-session-swap')).toBeNull();
  }
);

test('closed settings of a bot game name the time and the side', () => {
  mountFrame(
    () =>
      setupProps({
        phase: 'none',
        setup: hostSetup({ seats: facing('black'), options: OPTIONS }),
      }),
    390,
    'vs-bot'
  );
  expect(screen.getByTestId('play-bots-settings').textContent).toContain(
    'Untimed · Second side'
  );
});

test.each([
  [true, 'Sit hereYou move from First side'],
  [false, 'Sit here'],
])(
  'an open seat says which one the viewer leaves (seated: %p)',
  (own, text) => {
    mountFrame(() =>
      setupProps({
        setup: hostSetup({
          seats: [
            setupSeat('white', own ? ME : FRIEND, 'avery', { own }),
            setupSeat('black', OPEN, '', {
              canSit: true,
              choices: HOST_CHOICES,
            }),
          ],
        }),
      })
    );
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    flush();
    expect(screen.getByTestId('game-session-black-claim').textContent).toBe(
      text
    );
  }
);

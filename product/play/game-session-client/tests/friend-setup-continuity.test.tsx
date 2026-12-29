import { afterEach, expect, test } from 'bun:test';
import type { FramePhase } from '@product/game-session-client/game-frame-view-types';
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

type Holder = Parameters<typeof setupSeat>[1];
const OPEN: Holder = { kind: 'open' };
const CHOICES = { ...HOST_CHOICES, bots: false };

function friendSetup(first: FramePhase, holder: Holder = OPEN) {
  const [phase, setPhase] = createSignal(first);
  const [seat, setSeat] = createSignal(holder);
  const [clock, setClock] = createSignal({ minutes: 0, increment: 0 });
  const sent: GameSessionInput[] = [];
  mountFrame(() =>
    setupProps({
      phase: phase(),
      canCreate: true,
      entry: { clock: true, local: true, levels: [] },
      setup: hostSetup({
        seats: [
          setupSeat('white', { kind: 'person', person: 'avery-id' }, 'avery', {
            host: true,
            own: true,
            ready: true,
            choices: CHOICES,
          }),
          setupSeat('black', seat(), '', { choices: CHOICES }),
        ],
        options: {
          players: null,
          groups: [],
          position: 'fixture',
          editable: true,
          clock: clock(),
        },
      }),
      onChoose: async (input) => {
        sent.push(input);
        if (input.operation === 'clock') setClock(input);
        if (input.operation === 'untimed')
          setClock({ minutes: 0, increment: 0 });
        if (input.operation === 'local') setSeat({ kind: 'local' });
        if (input.operation === 'open') setSeat(OPEN);
      },
    })
  );
  return { sent, setPhase };
}

const SETTINGS = ['Play on', 'Time control', 'Swap sides'];

function settingsShown() {
  const text = document.body.textContent ?? '';
  return [...SETTINGS]
    .filter((label) => text.includes(label))
    .sort((a, b) => text.indexOf(a) - text.indexOf(b));
}

function timeOptions() {
  const times = screen.getByRole('radiogroup', { name: 'Time control' });
  return within(times)
    .getAllByRole('radio')
    .map((option) => option.textContent);
}

// regression: friend-setup-changes-when-opened
test('opening the table keeps the same settings in the same order', () => {
  const { setPhase } = friendSetup('none');
  expect(settingsShown()).toEqual(SETTINGS);
  expect(screen.getByTestId('game-session-black-person').textContent).toBe(
    'Open seat'
  );
  setPhase('configuring');
  flush();
  expect(settingsShown()).toEqual(SETTINGS);
});

// regression: friend-setup-buttons-jump-when-the-table-opens
test('the buttons keep their place when the table opens', () => {
  const statusRoom = () =>
    document
      .querySelector('[data-component="GameLobbyDock"] > [data-lines]')
      ?.getAttribute('data-lines');
  const { setPhase } = friendSetup('none');
  expect(screen.getByTestId('game-session-create')).toBeVisible();
  const before = statusRoom();
  setPhase('configuring');
  flush();
  expect(screen.queryByTestId('game-session-create')).toBeNull();
  expect(statusRoom()).toBe('2');
  expect(before).toBe('2');
});

test('the same times are in view before and after the table opens', () => {
  friendSetup('none');
  const before = timeOptions();
  cleanup();
  friendSetup('configuring');
  expect(timeOptions()).toEqual(before);
  expect(before).toEqual(['Untimed', '3 + 2', '5 min', '10 min', 'Custom']);
});

test('choosing a time at an open table sends it once', async () => {
  const { sent } = friendSetup('configuring');
  fireEvent.click(screen.getByTestId('game-session-time-3+2'));
  await waitFor(() =>
    expect(screen.getByTestId('game-session-time')).toHaveAttribute(
      'data-value',
      '3+2'
    )
  );
  expect(screen.queryByTestId('game-session-minutes')).toBeNull();
  expect(sent).toEqual([{ operation: 'clock', minutes: 3, increment: 2 }]);
});

test('sides can be swapped before the table opens', () => {
  const { sent } = friendSetup('none');
  fireEvent.click(screen.getByTestId('game-session-swap'));
  expect(sent).toEqual([{ operation: 'swap' }]);
});

test('an open table can move to one device and back', async () => {
  const { sent } = friendSetup('configuring');
  fireEvent.click(screen.getByTestId('friend-device-local'));
  await waitFor(() =>
    expect(screen.getByTestId('friend-device-space')).toBeEnabled()
  );
  fireEvent.click(screen.getByTestId('friend-device-space'));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent).toEqual([
    { operation: 'local', side: 'black' },
    { operation: 'open', side: 'black' },
  ]);
});

test.each([
  { kind: 'person', person: 'jordan-id' },
  { kind: 'invitation', person: 'jordan-id' },
] as const)('a friend at the table holds the device choice: %o', (holder) => {
  const { sent } = friendSetup('configuring', holder);
  fireEvent.click(screen.getByTestId('friend-device-local'));
  expect(sent).toEqual([]);
});

import { afterEach, expect, test } from 'bun:test';
import type { FramePhase } from '@product/game-session-client/game-frame-view-types';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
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

function timeOptions(control: string) {
  fireEvent.click(screen.getByTestId(control));
  flush();
  return screen.getAllByRole('option').map((option) => option.textContent);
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

test('the time menu offers the same choices before and after the table opens', () => {
  friendSetup('none');
  const before = timeOptions('friend-time');
  cleanup();
  friendSetup('configuring');
  expect(timeOptions('game-session-time')).toEqual(before);
  expect(before).toEqual(['Untimed', '3 + 2', '5 min', '10 min', 'Custom']);
});

test('choosing a time at an open table sends it once', async () => {
  const { sent } = friendSetup('configuring');
  fireEvent.click(screen.getByTestId('game-session-time'));
  fireEvent.click(screen.getByTestId('game-session-time-3+2'));
  await waitFor(() =>
    expect(screen.getByTestId('game-session-time').textContent).toContain(
      '3 + 2'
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

import { afterEach, expect, test } from 'bun:test';
import type { FrameSetupSeat } from '@product/game-session-client/game-frame-view-types';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen, waitFor } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

const SIDES = ['white', 'black', 'red', 'blue'] as const;
const LABELS = { white: 'South', black: 'West', red: 'North', blue: 'East' };

function seatOf(
  side: (typeof SIDES)[number],
  own: boolean,
  bots: boolean
): FrameSetupSeat {
  const seat = { sideLabel: LABELS[side], choices: HOST_CHOICES };
  if (own)
    return setupSeat(side, { kind: 'person', person: 'avery-id' }, 'avery', {
      ...seat,
      host: true,
      own: true,
    });
  return bots
    ? setupSeat(side, { kind: 'bot', level: 'easy' }, 'Bot (easy)', seat)
    : setupSeat(side, { kind: 'open' }, '', seat);
}

function sideSetup(mode: 'vs-bot' | 'vs-human', count: number) {
  const [own, setOwn] = createSignal(0);
  const sent: GameSessionInput[] = [];
  const sides = SIDES.slice(0, count);
  mountFrame(
    () =>
      setupProps({
        phase: 'none',
        canCreate: true,
        sides,
        entry: { clock: true, local: true, levels: ['easy', 'medium'] },
        setup: hostSetup({
          seats: sides.map((side, index) =>
            seatOf(side, index === own(), mode === 'vs-bot')
          ),
          options: {
            players: null,
            groups: [],
            position: 'fixture',
            editable: true,
            clock: { minutes: 0, increment: 0 },
          },
        }),
        onChoose: async (input) => {
          sent.push(input);
          if (input.operation === 'swap')
            setOwn((before) => (before + 1 === count ? 0 : before + 1));
        },
      }),
    390,
    mode
  );
  return sent;
}

const chosen = () =>
  screen
    .getByRole('radiogroup', { name: 'Your side' })
    .querySelector('[aria-checked="true"]')?.textContent;

// regression: swapping-sides-against-bots-showed-nothing
test('against a bot you see which side is yours and pick the other one', async () => {
  const sent = sideSetup('vs-bot', 2);
  expect(screen.getByTestId('play-bots-settings').textContent).toContain(
    'South · Untimed'
  );
  fireEvent.click(screen.getByTestId('play-bots-settings'));
  expect(chosen()).toBe('South');
  expect(screen.queryByTestId('game-session-swap')).toBeNull();
  fireEvent.click(screen.getByTestId('game-session-own-side-black'));
  await waitFor(() => expect(chosen()).toBe('West'));
  expect(sent).toEqual([{ operation: 'swap' }]);
  fireEvent.click(screen.getByTestId('game-session-own-side-black'));
  expect(sent).toHaveLength(1);
});

test('a side further round the table is reached in one press', async () => {
  const sent = sideSetup('vs-bot', 4);
  fireEvent.click(screen.getByTestId('play-bots-settings'));
  fireEvent.click(screen.getByTestId('game-session-own-side-blue'));
  await waitFor(() => expect(chosen()).toBe('East'));
  expect(sent).toHaveLength(3);
  const next = screen.getByTestId('game-session-own-side-black');
  await waitFor(() => expect(next).toBeEnabled());
  fireEvent.click(next);
  await waitFor(() => expect(chosen()).toBe('West'));
  expect(sent).toEqual(Array(5).fill({ operation: 'swap' }));
});

test('two players on one device pick a side too, as no seats are listed', async () => {
  const sent = sideSetup('vs-human', 2);
  expect(screen.queryByTestId('game-session-own-side')).toBeNull();
  expect(screen.getByTestId('game-session-swap')).toBeVisible();
  fireEvent.click(screen.getByTestId('friend-device-local'));
  expect(chosen()).toBe('South');
  expect(screen.queryByTestId('game-session-swap')).toBeNull();
  fireEvent.click(screen.getByTestId('game-session-own-side-black'));
  await waitFor(() => expect(chosen()).toBe('West'));
  expect(sent).toEqual([{ operation: 'swap' }]);
});

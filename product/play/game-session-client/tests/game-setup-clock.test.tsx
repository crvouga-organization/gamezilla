import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { hostSetup, mountFrame, setupProps } from './frame-fixture';

afterEach(cleanup);

const shown = (id: string): boolean => screen.queryByTestId(id) !== null;

test('an invalid timed clock edit keeps the previous time and can be corrected', async () => {
  const chosen: unknown[] = [];
  mountFrame(
    () =>
      setupProps({
        onChoose: async (input) => {
          chosen.push(input);
        },
        setup: hostSetup({
          options: {
            players: null,
            groups: [],
            position: 'fixture',
            editable: true,
            clock: { minutes: 5, increment: 0 },
          },
        }),
      }),
    390
  );
  expect(shown('game-session-options')).toBe(false);
  const edit = (id: string, value: string) => {
    const input = present(
      screen.getByTestId('game-session-' + id).querySelector('input'),
      id
    );
    fireEvent.input(input, { target: { value } });
    fireEvent.change(input, { target: { value } });
  };
  fireEvent.click(screen.getByTestId('game-session-time'));
  fireEvent.click(screen.getByTestId('game-session-timed'));
  flush();
  expect(chosen).toEqual([]);
  edit('minutes', '181');
  edit('increment', '61');
  edit('minutes', '10');
  await Promise.resolve();
  expect(chosen).toEqual([]);
  expect(screen.getByText(/The table keeps its previous clock/)).toBeTruthy();
  edit('increment', '4');
  await Promise.resolve();
  expect(chosen).toEqual([{ operation: 'clock', minutes: 10, increment: 4 }]);
});

test.each([390, 1440] as const)(
  'untimed setup at %i shows time control without clock fields',
  async (width) => {
    const [minutes, setMinutes] = createSignal(0);
    mountFrame(
      () =>
        setupProps({
          setup: hostSetup({
            options: {
              players: null,
              groups: [],
              position: 'fixture',
              editable: true,
              clock: { minutes: minutes(), increment: 0 },
            },
          }),
          onChoose: async (input) => {
            if (input.operation === 'clock') setMinutes(input.minutes);
            if (input.operation === 'untimed') setMinutes(0);
          },
        }),
      width
    );
    expect(shown('game-session-minutes')).toBe(false);
    expect(shown('game-session-increment')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-time'));
    fireEvent.click(screen.getByTestId('game-session-timed'));
    flush();
    expect(minutes()).toBe(5);
    expect(shown('game-session-minutes')).toBe(true);
    expect(shown('game-session-increment')).toBe(true);
    await Promise.resolve();
    const field = present(
      screen.getByTestId('game-session-minutes').querySelector('input'),
      'clock field'
    );
    fireEvent.input(field, { target: { value: '181' } });
    fireEvent.click(screen.getByTestId('game-session-time'));
    fireEvent.click(screen.getByTestId('game-session-untimed'));
    await Promise.resolve();
    flush();
    expect(shown('game-session-minutes')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-time'));
    fireEvent.click(screen.getByTestId('game-session-timed'));
    flush();
    expect(minutes()).toBe(5);
  }
);

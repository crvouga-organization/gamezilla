import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { hostSetup, mountFrame, setupProps } from './frame-fixture';

afterEach(cleanup);

const shown = (id: string): boolean => screen.queryByTestId(id) !== null;

test.each([390, 1440] as const)(
  'at %ipx clearing minutes explains which clock Start game will use without losing focus',
  async (width) => {
    const sent: GameSessionInput[] = [];
    mountFrame(
      () =>
        setupProps({
          onChoose: async (input) => {
            sent.push(input);
          },
          setup: hostSetup({
            options: {
              players: null,
              groups: [],
              position: 'fixture',
              editable: true,
              clock: { minutes: 7, increment: 4 },
            },
          }),
        }),
      width
    );
    const minutes = screen.getByRole('spinbutton', {
      name: 'Minutes per side',
    });
    const increment = screen.getByRole('spinbutton', {
      name: 'Seconds added after a move',
    });
    minutes.focus();
    fireEvent.input(minutes, { target: { value: '' } });
    fireEvent.keyDown(minutes, { key: 'Enter' });
    flush();
    expect(minutes).toHaveFocus();
    expect(minutes).toHaveAttribute('aria-invalid', 'true');
    expect(minutes).toHaveAccessibleDescription(
      /Enter a whole number from 1 to 180\. Start game uses 7 min \+ 4 sec per move\./
    );
    expect(increment).toHaveValue(4);
    fireEvent.change(minutes, { target: { value: '' } });
    expect(sent).toEqual([]);
    screen.getByTestId('game-session-start').click();
    await Promise.resolve();
    expect(sent).toEqual([{ operation: 'start' }]);
  }
);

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
  fireEvent.click(screen.getByTestId('game-session-timed'));
  flush();
  expect(chosen).toEqual([]);
  edit('minutes', '181');
  edit('increment', '61');
  edit('minutes', '10');
  await Promise.resolve();
  expect(chosen).toEqual([]);
  const increment = screen.getByRole('spinbutton', {
    name: 'Seconds added after a move',
  });
  expect(increment).toHaveAccessibleDescription(
    'Enter a whole number from 0 to 60. Start game uses 5 min + 0 sec per move.'
  );
  edit('increment', '4');
  await Promise.resolve();
  expect(increment).toHaveAccessibleDescription('0 to 60 seconds');
  expect(increment).not.toHaveAttribute('aria-invalid');
  expect(screen.queryByText(/Start game uses/)).toBeNull();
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
    fireEvent.click(screen.getByTestId('game-session-untimed'));
    await Promise.resolve();
    flush();
    expect(shown('game-session-minutes')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-timed'));
    flush();
    expect(minutes()).toBe(5);
  }
);

function openTable() {
  const [minutes, setMinutes] = createSignal(0);
  const sent: GameSessionInput[] = [];
  const answers: ((accepted: boolean) => void)[] = [];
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
        onChoose: (input) => {
          sent.push(input);
          return new Promise<void>((resolve, reject) => {
            answers.push((accepted) => {
              if (!accepted) return reject(new Error('refused'));
              if (input.operation === 'clock') setMinutes(input.minutes);
              resolve();
            });
          });
        },
      }),
    390
  );
  return {
    sent,
    press: (time: string) => {
      const option = screen.getByTestId('game-session-time-' + time);
      option.focus();
      option.click();
      flush();
      return option;
    },
    answer: async (accepted: boolean) => {
      present(answers.shift(), 'a time to answer')(accepted);
      await Promise.resolve();
      await Promise.resolve();
      flush();
    },
    chosen: () =>
      screen.getByTestId('game-session-time').getAttribute('data-value'),
  };
}

test('an unfinished edit follows the time accepted by the table without replacing the draft', async () => {
  const table = openTable();
  screen.getByTestId('game-session-timed').click();
  flush();
  const minutes = screen.getByRole('spinbutton', { name: 'Minutes per side' });
  minutes.focus();
  fireEvent.input(minutes, { target: { value: '' } });
  flush();
  expect(minutes).toHaveAccessibleDescription(/Start game is still untimed/);
  await table.answer(true);
  expect(minutes).toHaveFocus();
  expect(minutes).toHaveValue(null);
  expect(minutes).toHaveAccessibleDescription(
    /Start game uses 5 min \+ 0 sec per move/
  );
  expect(table.sent).toEqual([
    { operation: 'clock', minutes: 5, increment: 0 },
  ]);
});

test('a time shows at once at an open table and stays in focus while it is sent', async () => {
  const table = openTable();
  const option = table.press('10+0');
  expect(table.chosen()).toBe('10+0');
  expect(option).toBeEnabled();
  await table.answer(true);
  expect(table.chosen()).toBe('10+0');
  expect(document.activeElement).toBe(option);
});

test('a second time waits for the first to arrive and is the one that stays', async () => {
  const table = openTable();
  table.press('10+0');
  table.press('5+0');
  expect(table.chosen()).toBe('5+0');
  expect(table.sent).toEqual([
    { operation: 'clock', minutes: 10, increment: 0 },
  ]);
  await table.answer(true);
  expect(table.chosen()).toBe('5+0');
  await table.answer(true);
  expect(table.chosen()).toBe('5+0');
  expect(table.sent.at(-1)).toEqual({
    operation: 'clock',
    minutes: 5,
    increment: 0,
  });
});

test('a refused time gives way to the one the table has and can be pressed again', async () => {
  const table = openTable();
  table.press('10+0');
  await table.answer(false);
  expect(table.chosen()).toBe('untimed');
  table.press('10+0');
  expect(table.sent).toHaveLength(2);
});

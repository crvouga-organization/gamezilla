import { afterEach, expect, test } from 'bun:test';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import {
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);
const levels = {
  ...HOST_CHOICES,
  difficulties: ['easy', 'medium', 'hard'] as const,
};
const red = setupSeat('red', { kind: 'bot', level: 'easy' }, 'Bot (easy)', {
  sideLabel: 'Third seat',
  choices: { ...levels, difficulty: 'easy' },
});
const blue = setupSeat('blue', { kind: 'bot', level: 'hard' }, 'Bot (hard)', {
  sideLabel: 'Fourth seat',
  choices: { ...levels, difficulty: 'hard' },
});
test.each(['vs-human', 'vs-bot'] as const)(
  'entry chooses each seat separately in %s',
  (mode) => {
    const sent: GameSessionInput[] = [];
    mountFrame(
      () =>
        setupProps({
          phase: 'none',
          sides: ['white', 'black', 'red', 'blue'],
          setup: hostSetup({ seats: [...hostSetup().seats, red, blue] }),
          onChoose: async (input) => {
            sent.push(input);
          },
        }),
      390,
      mode
    );
    const id = 'play-bots-red-difficulty';
    if (mode === 'vs-human') {
      expect(screen.getByTestId(id)).toHaveAttribute('data-value', 'easy');
      expect(screen.getByTestId('play-bots-blue-difficulty')).toHaveAttribute(
        'data-value',
        'hard'
      );
      fireEvent.click(screen.getByTestId(id));
    } else {
      expect(screen.getByTestId(id + '-easy')).toHaveAttribute(
        'aria-checked',
        'true'
      );
      expect(
        screen.getByTestId('play-bots-blue-difficulty-hard')
      ).toHaveAttribute('aria-checked', 'true');
    }
    fireEvent.click(
      screen.getByTestId(id + (mode === 'vs-human' ? '-open' : '-medium'))
    );
    expect(sent).toEqual([
      mode === 'vs-human'
        ? { operation: 'open', side: 'red' }
        : { operation: 'difficulty', side: 'red', difficulty: 'medium' },
    ]);
  }
);

test('an open friends seat can be assigned a specific bot in the lobby', () => {
  const sent: GameSessionInput[] = [];
  mountFrame(() =>
    setupProps({
      setup: hostSetup({
        seats: [
          ...hostSetup().seats,
          setupSeat('red', { kind: 'open' }, 'Open', { choices: levels }),
        ],
      }),
      onChoose: async (input) => {
        sent.push(input);
      },
    })
  );
  fireEvent.click(screen.getByTestId('game-session-red-choices'));
  fireEvent.click(screen.getByTestId('game-session-red-holder'));
  fireEvent.click(screen.getByTestId('play-bots-red-difficulty-hard'));
  expect(sent).toEqual([
    { operation: 'difficulty', side: 'red', difficulty: 'hard' },
  ]);
});

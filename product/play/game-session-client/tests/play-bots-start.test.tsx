import { afterEach, describe, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { FrameStart } from '@product/game-session-client/game-frame-view-types';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import {
  frameProps,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function filled(): (string | undefined)[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      'button[data-variant="solid"]:not([disabled])'
    )
  ).map((button) => button.dataset['testid']);
}

const shown = (id: string): boolean => screen.queryByTestId(id) !== null;

const UNREADY: FrameStart = {
  reason: { kind: 'unready', count: 1 },
  hostStarts: false,
  readiness: { ready: false, blocked: false },
  canStart: true,
};

function entryProps(
  over: Partial<GameSessionScreenViewProps> = {}
): GameSessionScreenViewProps {
  return frameProps({
    phase: 'none',
    status: null,
    viewerSide: null,
    play: FRAME_NO_PLAY,
    record: null,
    ...over,
  });
}

function soloSetup(over: Partial<GameSessionScreenViewProps> = {}) {
  return setupProps({ setup: hostSetup({ start: UNREADY }), ...over });
}

const mountBots = (props: () => GameSessionScreenViewProps) =>
  mountFrame(props, 390, 'vs-bot');

function playBotsStartPart1(): void {
  test('opens on one filled Start game, which starts a game in one press', () => {
    let starts = 0;
    const chosen: GameSessionInput[] = [];
    mountBots(() =>
      entryProps({
        onStartBots: async () => {
          starts += 1;
        },
        onChoose: async (input) => {
          chosen.push(input);
        },
      })
    );
    expect(filled()).toEqual(['game-session-start']);
    expect(screen.getByTestId('game-session-start').textContent).toBe(
      'Start game'
    );
    expect(shown('game-session-ready')).toBe(false);
    expect(screen.getByTestId('play-bots-mode').textContent).toContain(
      'Counting race'
    );
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(starts).toBe(1);
    expect(chosen).toEqual([]);
  });
}

function playBotsStartPart2(): void {
  test('has no separate change options step', () => {
    mountBots(() => entryProps());
    expect(shown('game-session-create')).toBe(false);
  });
}

function botBoardPreparation(): void {
  test('the bot setup screen never shows a private setup board before starting', () => {
    const calls: string[] = [];
    mountBots(() =>
      entryProps({
        quickStart: false,
        setupBoard: 'Your fleet',
        onStartBots: async () => {
          calls.push('start');
        },
        onChoose: async (choice) => {
          calls.push(choice.operation);
        },
      })
    );
    expect(screen.queryByText('Your fleet')).toBeNull();
    expect(shown('game-session-setup-random')).toBe(false);
    // regression: bot-board-setup-omitted-play-bots-mode
    expect(screen.getByTestId('play-bots-mode').textContent).toContain(
      'Play against bots'
    );
    expect(filled()).toEqual(['game-session-start']);
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(calls).toEqual(['start']);
  });
  test('an offline bot game that needs a connection disables Start game', () => {
    mountBots(() =>
      entryProps({
        quickStart: false,
        connection: 'needed',
      })
    );
    expect(
      screen.getByTestId('game-session-start').hasAttribute('disabled')
    ).toBe(true);
  });

  test('a start that was refused says why in a toast and can be pressed again', () => {
    mountBots(() => entryProps({ error: 'The room is closed.' }));
    const refusal = screen.getByTestId('game-session-error');
    expect(refusal.textContent).toContain('The room is closed.');
    expect(refusal.closest('[data-component="ToastStack"]')).not.toBeNull();
    expect(filled()).toEqual(['game-session-start']);
  });
}

function playBotsStartPart3(): void {
  test('someone who may not start a game is told who does', () => {
    mountBots(() => entryProps({ canCreate: false }));
    expect(shown('game-session-start')).toBe(false);
    expect(shown('game-session-create')).toBe(false);
    expect(
      document.querySelector('[data-component="GameLobbyDock"]')
    ).toBeNull();
    expect(document.body.textContent).toContain(
      'Waiting for the host to start a game.'
    );
  });
}

describe('Play Bots before any game', () => {
  playBotsStartPart1();
  playBotsStartPart2();
  botBoardPreparation();
  playBotsStartPart3();
});

test('offline Start states the timing on the button alone', () => {
  mountBots(() => soloSetup({ connection: 'needed' }));
  expect(screen.queryByTestId('game-session-startable')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Start when back online' })
  ).toBeEnabled();
});

function soloBotSetupPart1(): void {
  test('starts in one press, with no readiness to give first', () => {
    let starts = 0;
    const chosen: GameSessionInput[] = [];
    mountBots(() =>
      soloSetup({
        onStartBots: async () => {
          starts += 1;
        },
        onChoose: async (input) => {
          chosen.push(input);
        },
      })
    );
    expect(filled()).toEqual(['game-session-start']);
    expect(shown('game-session-ready')).toBe(false);
    expect(screen.queryByTestId('game-session-startable')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start game' })).toBeEnabled();
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(starts).toBe(1);
    expect(chosen).toEqual([]);
  });
}

function soloBotSetupPart2(): void {
  test.each([390, 1440] as const)(
    'chooses difficulty without a bot card at %i',
    (width) => {
      const chosen: GameSessionInput[] = [];
      mountFrame(
        () =>
          soloSetup({
            onChoose: async (input) => {
              chosen.push(input);
            },
            setup: hostSetup({
              start: UNREADY,
              options: {
                players: null,
                groups: [],
                position: 'fixture',
                editable: true,
                clock: { minutes: 5, increment: 3 },
              },
            }),
          }),
        width,
        'vs-bot'
      );
      expect(shown('play-bots-black-person')).toBe(false);
      expect(shown('play-bots-cancel')).toBe(false);
      expect(
        document.querySelector('[data-component="GameOpponentCard"]')
      ).toBeNull();
      expect(screen.getByLabelText('Difficulty')).toBeVisible();
      const strength = screen.getByTestId('play-bots-black-difficulty');
      expect(strength).toHaveAttribute('data-value', 'medium');
      fireEvent.click(strength);
      fireEvent.click(screen.getByTestId('play-bots-black-difficulty-hard'));
      expect(chosen).toEqual([
        { operation: 'difficulty', side: 'black', difficulty: 'hard' },
      ]);
      expect(filled()).toEqual(['game-session-start']);
      fireEvent.click(screen.getByTestId('game-session-options'));
      expect(screen.getByTestId('game-session-minutes')).not.toBeNull();
      expect(shown('play-bots-opponent-help')).toBe(false);
    }
  );
}

function soloBotSetupPart3(): void {
  test('solo setup omits the redundant player row', () => {
    mountBots(() => soloSetup());
    expect(shown('play-bots-white')).toBe(false);
    expect(shown('play-bots-white-difficulty-easy')).toBe(false);
  });

  test('once ready with only bots to play, Start is the one command', () => {
    let starts = 0;
    mountBots(() =>
      setupProps({
        onStartBots: async () => {
          starts += 1;
        },
      })
    );
    expect(filled()).toEqual(['game-session-start']);
    expect(shown('game-session-ready')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(starts).toBe(1);
  });
}

function soloBotSetupPart4(): void {
  test('a start that was refused says why and can be pressed again', () => {
    mountBots(() => soloSetup({ error: 'The room is closed.' }));
    expect(screen.getByTestId('game-session-error').textContent).toContain(
      'The room is closed.'
    );
    expect(filled()).toEqual(['game-session-start']);
  });
}

describe('a bot set-up where the creator is the only person', () => {
  soloBotSetupPart1();
  soloBotSetupPart2();
  soloBotSetupPart3();
  soloBotSetupPart4();
});

describe('a set-up that includes another person', () => {
  const withGuest = (start: FrameStart) =>
    hostSetup({
      start,
      seats: [
        setupSeat('white', { kind: 'person', person: 'avery-id' }, 'avery', {
          host: true,
          own: true,
        }),
        setupSeat('black', { kind: 'person', person: 'jordan-id' }, 'jordan', {
          ready: true,
        }),
      ],
    });

  test('keeps getting ready and starting as two steps, at a bot table too', () => {
    let starts = 0;
    mountBots(() =>
      soloSetup({
        setup: withGuest(UNREADY),
        onStartBots: async () => {
          starts += 1;
        },
      })
    );
    expect(filled()).toEqual(['game-session-ready']);
    expect(shown('game-session-start')).toBe(false);
    expect(starts).toBe(0);
  });

  test('Play a Friend keeps its two steps when a bot holds the other seat', () => {
    mountFrame(() => soloSetup());
    expect(filled()).toEqual(['game-session-ready']);
    expect(shown('game-session-start')).toBe(false);
    expect(screen.queryByTestId('game-session-startable')).toBeNull();
  });
});

const ARENA_OPTIONS = {
  players: { count: 2, min: 2, max: 4 },
  groups: [
    {
      kind: 'count' as const,
      id: 'target-score',
      label: () => 'Round wins to win',
      min: 1,
      max: 9,
      default: 3,
      read: () => 3,
      encode: String,
    },
    {
      kind: 'choice' as const,
      id: 'arena',
      label: () => 'Arena',
      default: 'open',
      options: [
        { value: 'open', label: () => 'Open grid' },
        { value: 'labyrinth', label: () => 'Labyrinth' },
      ],
      read: () => 'open',
      encode: String,
    },
    {
      kind: 'choice' as const,
      id: 'speed',
      label: () => 'Speed',
      default: 'classic',
      options: [
        { value: 'classic', label: () => 'Classic · 10 steps/s' },
        { value: 'hyper', label: () => 'Hyper · 15 steps/s' },
      ],
      read: () => 'classic',
      encode: String,
    },
  ],
  position: 'fixture',
  editable: true,
  clock: null,
};

describe('pre-setup game options', () => {
  test('bot pre-setup surfaces Arena inline, summarizes remaining rules, hides solo You, and omits read-only Players', () => {
    const chosen: GameSessionInput[] = [];
    mountBots(() =>
      entryProps({
        quickStart: true,
        setup: hostSetup({ start: UNREADY, options: ARENA_OPTIONS }),
        onChoose: async (input) => {
          chosen.push(input);
        },
      })
    );
    expect(shown('play-bots-white')).toBe(false);
    expect(shown('game-session-option-arena-labyrinth')).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-option-arena-labyrinth'));
    expect(chosen).toEqual([{ operation: 'rules', choice: 'labyrinth' }]);

    const toggle = screen.getByTestId('game-session-options');
    expect(toggle.textContent).toContain('Round wins to win: 3 · Classic');
    fireEvent.click(toggle);
    expect(shown('game-session-players')).toBe(false);
    expect(shown('game-session-option-speed')).toBe(true);
    expect(screen.getAllByTestId('game-session-option-arena')).toHaveLength(1);
  });

  test('friend pre-setup surfaces Arena inline and exposes secondary rules before opening a table', () => {
    const chosen: GameSessionInput[] = [];
    mountFrame(() =>
      entryProps({
        quickStart: true,
        setup: hostSetup({ start: UNREADY, options: ARENA_OPTIONS }),
        onChoose: async (input) => {
          chosen.push(input);
        },
      })
    );
    expect(shown('game-session-option-arena-labyrinth')).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-option-arena-labyrinth'));
    expect(chosen).toEqual([{ operation: 'rules', choice: 'labyrinth' }]);
    fireEvent.click(screen.getByTestId('game-session-options'));
    expect(shown('game-session-option-speed')).toBe(true);
    expect(shown('game-session-players')).toBe(false);
  });
});

test('a fixed difficulty starts without a selector', () => {
  const chosen: string[] = [];
  mountBots(() =>
    entryProps({
      entry: { clock: false, levels: ['hard'], local: false },
      onStartBots: async (level) => {
        if (level) chosen.push(level);
      },
    })
  );
  expect(shown('play-bots-difficulty')).toBe(false);
  fireEvent.click(screen.getByTestId('game-session-start'));
  expect(chosen).toEqual(['hard']);
});

test('optional variants stay under Game settings', () => {
  const options = {
    ...ARENA_OPTIONS,
    groups: ARENA_OPTIONS.groups.filter((group) => group.id === 'speed'),
  };
  mountBots(() => entryProps({ setup: hostSetup({ options }) }));
  expect(shown('game-session-option-speed')).toBe(false);
  fireEvent.click(screen.getByTestId('game-session-options'));
  expect(shown('game-session-option-speed')).toBe(true);
});

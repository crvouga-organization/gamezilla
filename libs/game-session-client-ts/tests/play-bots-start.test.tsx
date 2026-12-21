import { afterEach, describe, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import type { FrameStart } from '@libs/game-session-client-ts/game-frame-view-types';
import type { GameSessionScreenViewProps } from '@libs/game-session-client-ts/game-session-screen-view';
import type { GameSessionInput } from '@libs/game-session-shared-ts/game-session-choice';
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
        onStartBots: () =>
          new Promise<void>((resolve) => {
            starts += 1;

            resolve();
          }),
        onChoose: (input) =>
          new Promise<void>((resolve) => {
            chosen.push(input);

            resolve();
          }),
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

function recordBotCall(calls: string[], label: string): Promise<void> {
  calls.push(label);
  return Promise.resolve();
}

function botBoardPreparation(): void {
  test('the first bot screen lets you shuffle and start without opening a table first', () => {
    const calls: string[] = [];
    mountBots(() =>
      entryProps({
        quickStart: false,
        previewComplete: true,
        setupBoard: 'Your fleet',
        onStartBots: async () => {
          return recordBotCall(calls, 'start');
        },
        onRandomSetup: async () => {
          return recordBotCall(calls, 'shuffle');
        },
        onChoose: async (choice) => {
          return recordBotCall(calls, choice.operation);
        },
      })
    );
    expect(screen.getByText('Your fleet')).toBeDefined();
    // regression: bot-board-setup-omitted-play-bots-mode
    expect(screen.getByTestId('play-bots-mode').textContent).toContain(
      'Play against bots'
    );
    expect(filled()).toEqual(['game-session-start']);
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByTestId('game-session-setup-random'));
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(calls).toEqual(['shuffle', 'start']);
  });
  test('the setup board sits in the lobby as a private setup, which gives it the wide measure', () => {
    mountBots(() =>
      entryProps({ quickStart: false, setupBoard: 'Your fleet' })
    );
    const place = screen
      .getByText('Your fleet')
      .closest('[data-place="private-setup"]');
    expect(place?.closest('[data-component="GameLobbyScreen"]')).not.toBeNull();
  });
  test('removing a ship disables start without hiding the board', () => {
    mountBots(() =>
      entryProps({
        quickStart: false,
        previewComplete: false,
        setupBoard: 'Your fleet',
      })
    );
    expect(screen.getByText('Your fleet')).toBeDefined();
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

function soloBotSetupPart1(): void {
  test('starts in one press, with no readiness to give first', () => {
    let starts = 0;
    const chosen: GameSessionInput[] = [];
    mountBots(() =>
      soloSetup({
        onStartBots: () =>
          new Promise<void>((resolve) => {
            starts += 1;

            resolve();
          }),
        onChoose: (input) =>
          new Promise<void>((resolve) => {
            chosen.push(input);

            resolve();
          }),
      })
    );
    expect(filled()).toEqual(['game-session-start']);
    expect(shown('game-session-ready')).toBe(false);
    expect(screen.getByTestId('game-session-startable').textContent).toBe(
      'Ready to start.'
    );
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(starts).toBe(1);
    expect(chosen).toEqual([]);
  });
}

function soloBotSetupPart2(): void {
  test("chooses the bot's strength on its card, with the clock on the same screen", () => {
    const chosen: GameSessionInput[] = [];
    mountBots(() =>
      soloSetup({
        onChoose: (input) =>
          new Promise<void>((resolve) => {
            chosen.push(input);

            resolve();
          }),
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
      })
    );
    const card = screen.getByTestId('play-bots-black-choices');
    expect(card.dataset['component']).toBe('GameOpponentCard');
    expect(card.textContent).toContain('I play a steady game.');
    expect(screen.getByTestId('play-bots-black-person').textContent).toBe(
      'Bot (medium)'
    );
    const medium = screen.getByTestId('play-bots-black-difficulty-medium');
    expect(medium instanceof HTMLInputElement && medium.checked).toBe(true);
    fireEvent.click(screen.getByTestId('play-bots-black-difficulty-hard'));
    expect(chosen).toEqual([
      { operation: 'difficulty', side: 'black', difficulty: 'hard' },
    ]);
    expect(filled()).toEqual(['game-session-start']);
    fireEvent.click(screen.getByTestId('game-session-options'));
    expect(screen.getByTestId('game-session-minutes')).not.toBeNull();
  });
}

function soloBotSetupPart3(): void {
  test("the player's own seat only reads, under the bot", () => {
    mountBots(() => soloSetup());
    expect(screen.getByTestId('play-bots-white').tagName).not.toBe('BUTTON');
    expect(shown('play-bots-white-difficulty-easy')).toBe(false);
  });

  test('once ready with only bots to play, Start is the one command', () => {
    let starts = 0;
    mountBots(() =>
      setupProps({
        onStartBots: () =>
          new Promise<void>((resolve) => {
            starts += 1;

            resolve();
          }),
      })
    );
    expect(filled()).toEqual(['game-session-start']);
    expect(shown('game-session-ready')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-start'));
    expect(starts).toBe(1);
  });

  test('a ready player with a private setup can still take readiness back to rearrange it', () => {
    mountBots(() =>
      setupProps({
        setup: hostSetup({ privateSetup: { complete: true, locked: true } }),
      })
    );
    expect(screen.getByTestId('game-session-ready').textContent).toBe(
      "I'm not ready"
    );
  });

  test('an incomplete private setup is still arranged first', () => {
    mountBots(() =>
      soloSetup({
        setup: hostSetup({
          privateSetup: { complete: false, locked: false },
          start: { ...UNREADY, readiness: { ready: false, blocked: true } },
        }),
      })
    );
    expect(shown('game-session-setup-random')).toBe(true);
    expect(shown('game-session-start')).toBe(false);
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
        onStartBots: () =>
          new Promise<void>((resolve) => {
            starts += 1;

            resolve();
          }),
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
    expect(screen.getByTestId('game-session-startable').textContent).toBe(
      'Everyone else is in. Get ready to start.'
    );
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
        onChoose: (input) =>
          new Promise<void>((resolve) => {
            chosen.push(input);

            resolve();
          }),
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
    expect(shown('game-session-option-speed-hyper')).toBe(true);
    expect(
      screen.getAllByTestId('game-session-option-arena-open')
    ).toHaveLength(1);
  });

  test('friend pre-setup surfaces Arena inline and exposes secondary rules before opening a table', () => {
    const chosen: GameSessionInput[] = [];
    mountFrame(() =>
      entryProps({
        quickStart: true,
        setup: hostSetup({ start: UNREADY, options: ARENA_OPTIONS }),
        onChoose: (input) =>
          new Promise<void>((resolve) => {
            chosen.push(input);

            resolve();
          }),
      })
    );
    expect(shown('game-session-option-arena-labyrinth')).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-option-arena-labyrinth'));
    expect(chosen).toEqual([{ operation: 'rules', choice: 'labyrinth' }]);
    fireEvent.click(screen.getByTestId('game-session-options'));
    expect(shown('game-session-option-speed-hyper')).toBe(true);
    expect(shown('game-session-players')).toBe(false);
  });
});

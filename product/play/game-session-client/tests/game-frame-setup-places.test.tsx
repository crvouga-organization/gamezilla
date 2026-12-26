import { afterEach, describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { FramePhase } from '@product/game-session-client/game-frame-view-types';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import {
  frameProps,
  HOST_CHOICES,
  hostSetup,
  mountFrame,
  setupProps,
  setupSeat,
} from './frame-fixture';

afterEach(cleanup);

function filled(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(
      'button[data-variant="solid"]:not([disabled])'
    )
  );
}

const shown = (id: string): boolean => screen.queryByTestId(id) !== null;

function theLobbyPart1(): void {
  // regression: setup-preview-below-start
  // regression: phone-setup-preview-uninformative
  // regression: setup-preview-tiny
  // regression: setup-how-to-play-misaligned
  // regression: wide-setup-unbalanced
  // regression: setup-desktop-top-strip
  test.each([390, 1440] as const)(
    'at %ipx the lobby holds no board preview and no instructions card',
    (width) => {
      mountFrame(() => setupProps(), width);
      expect(
        document.querySelector('[data-component="GameBoardStage"]')
      ).toBeNull();
      expect(shown('game-session-public')).toBe(false);
      expect(shown('game-session-about')).toBe(false);
      expect(
        document.querySelector('[data-component="GameSection"]')
      ).toBeNull();
    }
  );
}

function theLobbyPart2(): void {
  // regression: setup-seats-nested-cards
  // regression: setup-player-controls-scattered
  // regression: setup-start-far-from-players
  test.each([390, 1440] as const)(
    'at %ipx the seats are one list of rows, Start after them in the same column',
    (width) => {
      mountFrame(() => setupProps(), width);
      const seats = screen.getByTestId('game-session-setup-seats');
      const rows = seats.querySelectorAll('[data-component="MenuRow"]');
      expect(rows).toHaveLength(2);
      expect(seats.querySelector('[data-component="GameSection"]')).toBeNull();
      expect(seats.querySelector('[data-component="Button"]')).toBeNull();
      const start = screen.getByTestId('game-session-start');
      expect(
        seats.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(rows[1]?.textContent).not.toContain('Ready');
      expect(rows[0]?.textContent).toContain('Ready');
    }
  );
}

test('seat names stay with their tags and leave the row available for editing', () => {
  mountFrame(() => setupProps(), 390);
  for (const side of ['white', 'black']) {
    const name = screen.getByTestId(`game-session-${side}-person`);
    const row = screen.getByTestId(`game-session-${side}-choices`);
    expect(row.contains(name)).toBe(true);
    expect(name.closest('.holdsLines2')).toBeNull();
    expect(row.querySelector('[class~="w-2/5"]')).toBeNull();
  }
});

function theLobbyPart3(): void {
  test('a seat the viewer may change opens its choices from the lobby; one they may not only reads', () => {
    mountFrame(() =>
      setupProps({
        setup: hostSetup({
          seats: [
            setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
              host: true,
            }),
            setupSeat('black', { kind: 'open' }, 'Open place', {
              choices: HOST_CHOICES,
            }),
          ],
        }),
      })
    );
    expect(shown('game-session-white-choices')).toBe(false);
    expect(screen.getByTestId('game-session-white').tagName).not.toBe('BUTTON');
    expect(shown('game-session-white-holder')).toBe(false);
    expect(shown('game-session-black-holder')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    const editor = screen.getByRole('dialog');
    expect(
      editor.contains(screen.getByTestId('game-session-black-holder'))
    ).toBe(true);
    fireEvent.click(screen.getByTestId('game-session-seat-close'));
    expect(shown('game-session-black-holder')).toBe(false);
  });
}

function theLobbyPart4(): void {
  test('the lobby opens with what is played and keeps its one command in a dock', () => {
    mountFrame(() =>
      setupProps({ goal: 'Count to ten before the other side does.' })
    );
    const mode = screen.getByTestId('game-session-mode');
    expect(mode.querySelector('h1')?.textContent).toBe('Counting race');
    const goal = 'Count to ten before the other side does.';
    expect(screen.queryByText(goal)).toBeNull();
    fireEvent.click(screen.getByTestId('game-session-guide'));
    expect(screen.getByText(goal)).toBeVisible();
    expect(mode.textContent).toContain('Untimed');
    expect(screen.getByTestId('game-session-unrated').textContent).toBe(
      'Unrated'
    );
    const dock = document.querySelector('[data-component="GameLobbyDock"]');
    expect(screen.queryByTestId('game-session-startable')).toBeNull();
    expect(dock?.contains(screen.getByTestId('game-session-start'))).toBe(true);
    const scroller = document.querySelector('[data-component="ScrollView"]');
    expect(scroller?.contains(dock)).toBe(false);
    expect(scroller?.contains(mode)).toBe(true);
  });
}

function theLobbyPart5(): void {
  test('settings are visible immediately in the lobby', () => {
    mountFrame(() =>
      setupProps({
        setup: hostSetup({
          options: {
            players: null,
            groups: [
              {
                kind: 'count',
                id: 'rounds',
                label: () => 'Rounds',
                min: 1,
                max: 5,
                default: 3,
                read: () => 3,
                encode: (value) => `rounds:${String(value)}`,
              },
            ],
            position: 'fixture',
            editable: true,
            clock: { minutes: 5, increment: 3 },
          },
        }),
      })
    );
    expect(shown('game-session-options')).toBe(false);
    expect(shown('game-session-setup-options')).toBe(true);
    const minutes = screen.getByTestId('game-session-minutes');
    expect(
      minutes.closest('[data-component="GameLobbyScreen"]')
    ).not.toBeNull();
    expect(minutes.closest('[role="dialog"]')).toBeNull();
    expect(shown('game-session-minutes')).toBe(true);
  });
}

function theLobbyPart6(): void {
  test('a time edited on the clock is kept as its field is left', async () => {
    const chosen: unknown[] = [];
    mountFrame(() =>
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
            clock: { minutes: 5, increment: 3 },
          },
        }),
      })
    );
    expect(shown('game-session-options')).toBe(false);
    const minutes = present(
      screen
        .getByTestId('game-session-minutes')
        .querySelector<HTMLInputElement>('input'),
      'the minutes input'
    );
    fireEvent.input(minutes, { target: { value: '10' } });
    fireEvent.change(minutes, { target: { value: '10' } });
    await Promise.resolve();
    expect(chosen).toEqual([{ operation: 'clock', minutes: 10, increment: 3 }]);
  });
}

function theLobbyPart7(): void {
  test('exactly one command is filled: Start when ready, getting ready before that', () => {
    mountFrame(() => setupProps());
    expect(filled().map((button) => button.dataset['testid'])).toEqual([
      'game-session-start',
    ]);
    cleanup();
    mountFrame(() =>
      setupProps({
        setup: hostSetup({
          start: {
            reason: { kind: 'unready', count: 1 },
            hostStarts: false,
            readiness: { ready: false, blocked: false },
            canStart: true,
          },
        }),
      })
    );
    expect(filled().map((button) => button.dataset['testid'])).toEqual([
      'game-session-ready',
    ]);
    expect(screen.queryByTestId('game-session-start')).toBeNull();
    expect(screen.queryByTestId('game-session-startable')).toBeNull();
  });
}

function theLobbyPart8(): void {
  test('the lobby never renders a private setup board', () => {
    mountFrame(() =>
      setupProps({
        setupBoard: (
          <Section purpose="details" dataSet={{ testid: 'private-board' }}>
            {null}
          </Section>
        ),
      })
    );
    expect(shown('private-board')).toBe(false);
    expect(shown('game-session-setup-random')).toBe(false);
  });
}

function theLobbyPart9(): void {
  test('an invitation is answered where the invited person lands', () => {
    const chosen: unknown[] = [];
    mountFrame(() =>
      setupProps({
        viewerSide: null,
        play: FRAME_NO_PLAY,
        onChoose: async (input) => {
          chosen.push(input);
        },
        setup: hostSetup({
          seats: [
            setupSeat('white', { kind: 'person', person: 'a' }, 'avery', {
              host: true,
              ready: true,
            }),
            setupSeat(
              'black',
              { kind: 'invitation', person: 'j' },
              'Invited person: jordan',
              {
                invitation: {
                  mine: true,
                  inviter: 'a',
                  inviterName: 'avery',
                  canAnswer: true,
                  canRevoke: false,
                },
              }
            ),
          ],
          start: {
            reason: { kind: 'invitations', count: 1 },
            hostStarts: false,
            readiness: null,
            canStart: false,
          },
        }),
      })
    );
    expect(
      screen.getByTestId('game-session-black-invitation').textContent
    ).toContain('avery invites you to play Second side.');
    const roster = screen.getByTestId('game-session-setup-seats');
    expect(screen.getByTestId('game-session-startable').textContent).toBe(
      'Accept to play Second side, or decline.'
    );
    const invitation = screen.getByTestId('game-session-black-invitation');
    expect(
      roster.compareDocumentPosition(invitation) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(filled().map((button) => button.dataset['testid'])).toEqual([
      'game-session-black-accept',
    ]);
    fireEvent.click(screen.getByTestId('game-session-black-accept'));
    expect(chosen).toEqual([{ operation: 'accept', side: 'black' }]);
  });
}

describe('the lobby', () => {
  theLobbyPart1();
  theLobbyPart2();
  theLobbyPart3();
  theLobbyPart4();
  theLobbyPart5();
  theLobbyPart6();
  theLobbyPart7();
  theLobbyPart8();
  theLobbyPart9();
});

function aSeatPart1(): void {
  // regression: setup-change-player-vague
  test('names every choice the host has, the holder it has marked', () => {
    mountFrame(() => setupProps());
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    const text = (id: string) => screen.getByTestId(id).textContent ?? '';
    expect(screen.queryByTestId('game-session-black-bot')).toBeNull();
    expect(screen.queryByTestId('custom-black-difficulty-medium')).toBeNull();
    fireEvent.click(screen.getByTestId('game-session-black-holder'));
    expect(screen.getByTestId('game-session-black-local')).toBeTruthy();
    expect(text('game-session-black-invitable')).toContain('jordan');
    expect(text('game-session-black-take')).toContain('Me');
    expect(text('game-session-black-open')).toContain('Open seat');
    expect(text('game-session-black-close')).toContain('Closed seat');
  });
}

function aSeatPart2(): void {
  test('a choice is sent and holds the other rows meanwhile', async () => {
    let accept: () => void = () => undefined;
    const chosen: unknown[] = [];
    mountFrame(() =>
      setupProps({
        onChoose: (input) => {
          chosen.push(input);
          return new Promise<void>((resolve) => {
            accept = resolve;
          });
        },
      })
    );
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    fireEvent.click(screen.getByTestId('game-session-black-holder'));
    fireEvent.click(screen.getByTestId('game-session-black-open'));
    expect(chosen).toEqual([{ operation: 'open', side: 'black' }]);
    expect(screen.getByTestId('game-session-black-holder')).toBeDisabled();
    fireEvent.click(screen.getByTestId('game-session-black-holder'));
    expect(chosen).toHaveLength(1);
    accept();
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.queryByTestId('game-session-black-holder')).toBeNull();
  });
}

function aSeatPart3(): void {
  test('a refused choice keeps every row to try again', async () => {
    mountFrame(() =>
      setupProps({
        error: 'Only the host may change who sits here.',
        onChoose: () => Promise.reject(new Error('refused')),
      })
    );
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    fireEvent.click(screen.getByTestId('game-session-black-holder'));
    fireEvent.click(screen.getByTestId('game-session-black-open'));
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByTestId('game-session-black-holder')).not.toBeDisabled();
    expect(screen.getByTestId('game-session-error').textContent).toContain(
      'Only the host may change who sits here.'
    );
  });
}

function aSeatPart4(): void {
  test('inviting a person is one press, someone seated cannot be pressed', () => {
    const chosen: unknown[] = [];
    mountFrame(() =>
      setupProps({
        onChoose: async (input) => {
          chosen.push(input);
        },
      })
    );
    fireEvent.click(screen.getByTestId('game-session-black-choices'));
    expect(screen.getByTestId('game-session-black-seated')).toBeDisabled();
    fireEvent.click(screen.getByTestId('game-session-black-invitable'));
    expect(chosen).toEqual([
      { operation: 'invite', side: 'black', person: 'jordan-id' },
    ]);
  });
}

describe('a seat', () => {
  aSeatPart1();
  aSeatPart2();
  aSeatPart3();
  aSeatPart4();
});

describe('the confirmation', () => {
  // regression: game-finish-unmounts-confirmation
  test('resignation survives the game finishing under its confirmation', async () => {
    const [phase, setPhase] = createSignal<FramePhase>('active');
    let acknowledge: () => void = () => undefined;
    const acknowledgment = new Promise<void>((resolve) => {
      acknowledge = resolve;
    });
    const choose = async (): Promise<void> => {
      setPhase('completed');
      await acknowledgment;
    };
    const view = mountFrame(() =>
      frameProps({ phase: phase(), onChoose: choose })
    );
    const menu = view.queryByTestId('game-session-commands');
    if (menu !== null) fireEvent.click(menu);
    fireEvent.click(view.getByTestId(`game-session-resign`));
    expect(view.getByTestId(`game-session-resign-confirm`)).toBeInTheDocument();
    fireEvent.click(view.getByTestId(`game-session-resign-confirm`));
    expect(view.queryByTestId(`game-session-resign`)).toBeNull();
    expect(view.queryAllByRole('dialog').length).toBeGreaterThan(0);
    acknowledge();
    const done = await view.findByTestId(`game-session-resign-done`);
    expect(view.getByText('Game finished')).toBeInTheDocument();
    fireEvent.click(done);
    expect(view.queryByTestId(`game-session-resign-done`)).toBeNull();
    const outcome = view.getByRole('dialog', { name: 'Game over' });
    expect(
      outcome.contains(view.getByTestId('game-session-result-headline'))
    ).toBe(true);
  });
});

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
    fireEvent.click(screen.getByTestId('game-session-untimed'));
    await Promise.resolve();
    flush();
    expect(shown('game-session-minutes')).toBe(false);
    fireEvent.click(screen.getByTestId('game-session-timed'));
    flush();
    expect(minutes()).toBe(5);
  }
);

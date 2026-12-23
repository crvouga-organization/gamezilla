import { afterEach, expect, test } from 'bun:test';
import {
  FRAME_NO_NEXT,
  FRAME_NO_PLAY,
} from '@product/game-session-client/game-frame-empty';
import type {
  FramePlaySeat,
  FrameRecord,
} from '@product/game-session-client/game-frame-view-types';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { VisitSession } from '@platform/space-ui-client/testing';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FrameScenario, mountFrame } from './frame-fixture';
import { over } from './frame-place-fixture';

afterEach(cleanup);

function seat(
  side: GameSide,
  name: string,
  deciding: boolean,
  bot = false
): FramePlaySeat {
  return {
    side,
    sideLabel: side === 'white' ? 'White' : 'Black',
    holder: bot
      ? { kind: 'bot', level: 'easy' }
      : { kind: 'person', person: `${name}-id` },
    plainName: name,
    participant: { gameId: 'race', side },
    clock: null,
    stat: null,
    state: null,
    standIn: false,
    committed: false,
    choosing: false,
    facts: [],
    deciding,
    reclaim: false,
  };
}

const RECORD: FrameRecord = {
  earlier: [],
  selection: 'live',
  turns: true,
  moves: [],
  perTurn: 1,
  movers: [],
  displayedPly: 0,
  error: '',
  history: false,
};

const resolved = async (): Promise<void> => undefined;

function botSessionProps(hostDeciding: boolean): GameSessionScreenViewProps {
  return {
    title: 'Race',
    phase: 'active',
    viewerSide: null,
    watchers: 1,
    connection: 'online',
    error: '',
    stopped: false,
    status: {
      lineup: '',
      description: hostDeciding ? 'White to move.' : 'Black to move.',
      plainTurn: true,
      actor: 'none',
      ready: false,
      sending: false,
      minutes: 0,
      increment: 0,
    },
    canCreate: false,
    sides: ['white', 'black'],
    opponents: null,
    setup: null,
    table: {
      shape: 'board',
      near: seat('white', 'bjvouga', hostDeciding),
      others: [seat('black', 'Bot', !hostDeciding, true)],
    },
    play: FRAME_NO_PLAY,
    result: null,
    next: FRAME_NO_NEXT,
    record: RECORD,
    board: <Observation testId="board" />,
    quickStart: true,
    onChoose: resolved,
    onReady: resolved,
    onStartBots: resolved,
    onChallenge: resolved,
    onRandomSetup: resolved,
    onBack: () => undefined,
    onSeek: () => undefined,
    onReturnLive: () => undefined,
    onSelectRecord: () => undefined,
    onOpenHistory: () => undefined,
  };
}

test('a guest spectating a host vs-bot game sees watching status, active mover, and watcher count', () => {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
        <FrameScenario session={() => botSessionProps(true)} mode="vs-bot" />
      </TaskContext>
    </ClockProvider>
  ));

  expect(screen.getByTestId('game-session-watching').textContent).toBe(
    "You're watching. bjvouga to move."
  );
  expect(
    screen.getByTestId('game-session-watchers').getAttribute('data-value')
  ).toBe('1');

  cleanup();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
        <FrameScenario session={() => botSessionProps(false)} mode="vs-bot" />
      </TaskContext>
    </ClockProvider>
  ));

  expect(screen.getByTestId('game-session-watching').textContent).toBe(
    "You're watching. Bot to move."
  );
});

test('a following device spectating a vs-bot game sees watching status and hides the companion during play and at game end', () => {
  const time = createHarnessClock();
  const companion = {
    line: { message: 'Try the left path.' },
    canHint: true,
    onHint: () => undefined,
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 1440, height: 900 }}>
        <VisitSession access="following">
          <FrameScenario
            session={() => ({
              ...botSessionProps(true),
              goal: 'Reach the hill first.',
              ruleReminder: 'Leave everyone a path.',
              companion,
            })}
            mode="vs-bot"
          />
        </VisitSession>
      </TaskContext>
    </ClockProvider>
  ));

  expect(screen.getByTestId('game-session-watching').textContent).toBe(
    "You're watching. bjvouga to move."
  );
  expect(screen.queryByTestId('companion-line')).toBeNull();
  expect(document.querySelector('[data-game-slot="companion"]')).toBeNull();

  cleanup();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 1440, height: 900 }}>
        <VisitSession access="following">
          <FrameScenario
            session={() => ({
              ...over(),
              viewerSide: null,
              goal: 'Reach the hill first.',
              companion,
            })}
            mode="vs-bot"
          />
        </VisitSession>
      </TaskContext>
    </ClockProvider>
  ));

  expect(screen.queryByTestId('companion-line')).toBeNull();
});

test('a spectator keeps the visible turn line when the host has companion guidance', () => {
  mountFrame(
    () => ({
      ...botSessionProps(true),
      companion: {
        line: { message: 'Try the left path.' },
        canHint: true,
        onHint: () => undefined,
      },
    }),
    390,
    'vs-bot'
  );
  const line = screen.getByTestId('game-session-watching');
  expect(line.closest('[data-stage-status]')).not.toBeNull();
  expect(line.getAttribute('role')).toBe('status');
  expect(screen.queryByTestId('play-bots-hint')).toBeNull();
  expect(screen.queryByTestId('companion-line')).toBeNull();
});

test('a spectator of a bot game hears a connection hold before the next turn', () => {
  mountFrame(
    () => ({ ...botSessionProps(true), connection: 'needed' }),
    390,
    'vs-bot'
  );
  expect(
    screen.getByTestId('game-session-connection-needed').textContent
  ).toContain('connection');
  expect(screen.queryByTestId('game-session-watching')).toBeNull();
});

test('a companion greeting does not replace the player’s visible turn', () => {
  mountFrame(
    () => {
      const session = botSessionProps(true);
      return {
        ...session,
        viewerSide: 'white' as const,
        status: session.status && {
          ...session.status,
          actor: 'viewer' as const,
        },
        companion: {
          line: { message: 'Take your time.' },
          canHint: true,
          onHint: () => undefined,
        },
      };
    },
    1440,
    'vs-bot'
  );
  const turn = screen.getByTestId('game-session-status');
  expect(turn).toHaveTextContent('Your turn.');
  expect(turn.closest('[data-stage-status]')).not.toBeNull();
  expect(turn.closest('.sr-only')).toBeNull();
  expect(screen.getByTestId('companion-line')).toHaveTextContent(
    'Take your time.'
  );
});

test('a spectator status uses a turn pill and replaces its line when the turn passes so layout never shifts', () => {
  const [hostDeciding, setHostDeciding] = createSignal(true);
  mountFrame(() => botSessionProps(hostDeciding()), 390, 'vs-bot');
  const watching = screen.getByTestId('game-session-watching');
  expect(watching.closest('[data-turn-pill]')).not.toBeNull();
  const firstLine = watching.querySelector('[data-turn-pill-line="title"]');
  expect(firstLine).toHaveTextContent("You're watching. bjvouga to move.");
  setHostDeciding(false);
  flush();
  const nextLine = watching.querySelector('[data-turn-pill-line="title"]');
  expect(nextLine).toHaveTextContent("You're watching. Bot to move.");
  expect(firstLine?.isConnected).toBe(false);
  expect(nextLine).not.toBe(firstLine);
});

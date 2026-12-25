import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Observation } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  FRAME_NO_NEXT,
  FRAME_NO_PLAY,
} from '@product/game-session-client/game-frame-empty';
import type {
  FramePlaySeat,
  FrameRecord,
} from '@product/game-session-client/game-frame-view-types';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { FrameScenario } from './frame-fixture';

afterEach(cleanup);

function seat(side: GameSide, name: string): FramePlaySeat {
  return {
    side,
    sideLabel: name,
    holder: { kind: 'person', person: `${name}-id` },
    plainName: name,
    participant: { gameId: 'race', side: 'white' as const },
    clock: null,
    stat: { label: 'Wins', value: '0' },
    state: null,
    standIn: false,
    committed: false,
    choosing: false,
    facts: [],
    deciding: false,
    reclaim: false,
  };
}

const RECORD: FrameRecord = {
  earlier: [],
  selection: 'live',
  turns: false,
  moves: [],
  perTurn: 1,
  movers: [],
  displayedPly: 0,
  error: '',
  history: true,
};

const resolved = async (): Promise<void> => undefined;

function props(description: string): GameSessionScreenViewProps {
  return {
    title: 'Light Cycles Trio',
    phase: 'active',
    viewerSide: 'white',
    watchers: 0,
    connection: 'online',
    error: '',
    stopped: false,
    status: {
      lineup: '',
      description,
      plainTurn: false,
      actor: 'none',
      ready: false,
      sending: false,
      minutes: 0,
      increment: 0,
    },
    canCreate: false,
    sides: ['white', 'black', 'red'],
    opponents: null,
    setup: null,
    table: {
      shape: 'rail',
      near: seat('white', 'avery'),
      others: [seat('black', 'jordan'), seat('red', 'morgan')],
    },
    play: { ...FRAME_NO_PLAY, canResign: true },
    result: null,
    next: FRAME_NO_NEXT,
    record: RECORD,
    board: <Observation testId="arena" />,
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

function mountPhone(viewerSide: GameSide | null) {
  const [description, setDescription] = createSignal('Round 1 · first to 3');
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <FrameScenario
          session={() => ({ ...props(description()), viewerSide })}
          mode="vs-human"
        />
      </TaskContext>
    </ClockProvider>
  ));
  return setDescription;
}

// regression: watcher-rail-chip-says-you
test('phone rail: a watcher sees no "You"; the seated viewer still does', () => {
  mountPhone(null);
  const rail = document.querySelector('[data-component="GamePlayerRail"]');
  expect(rail?.textContent?.includes('You')).toBe(false);
  expect(screen.getByTestId('game-session-seat-near')).toBeTruthy();
  cleanup();
  mountPhone('white');
  const seated = document.querySelector('[data-component="GamePlayerRail"]');
  expect(
    screen.getByTestId('game-session-seat-near').textContent?.includes('You')
  ).toBe(true);
  expect(seated?.textContent?.match(/You/g)?.length).toBe(1);
});

test('a spectator hears the next round without leaving the board', () => {
  const change = mountPhone(null);
  expect(screen.getByText('Round 1 · first to 3')).toBeTruthy();
  const announcement = screen.getByTestId('game-session-watching');
  expect(announcement.getAttribute('role')).toBe('status');
  expect(announcement.getAttribute('aria-live')).toBe('polite');
  change('Round 2 · first to 3');
  flush();
  expect(screen.queryByText('Round 1 · first to 3')).toBeNull();
  expect(screen.getByTestId('game-session-watching')).toBe(announcement);
  expect(announcement.contains(screen.getByText('Round 2 · first to 3'))).toBe(
    true
  );
});

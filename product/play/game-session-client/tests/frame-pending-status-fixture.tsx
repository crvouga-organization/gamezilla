import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  boardOnly,
  fixedPlayers,
  standingsByScore,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  GAME_SIDES,
  type GamePositionRules,
  type TurnGames,
} from '@platform/turn-game-shared/game-rules';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { GameSessionFrameModel } from '@product/game-session-client/use-game-session-screen';
import {
  type GameSession,
  type GameSessionSide,
  newGameSession,
} from '@product/game-session-shared/game-session-state';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { TurnGamesProvider } from '@product/turn-game-client/turn-games-context';

import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, flush } from 'solid-js';
import { SyncedClock } from './synced-clock-fixture';

type PendingConnection = 'online' | 'waiting' | 'offline-local' | 'needed';

function pendingGame(): GameSession {
  const game = newGameSession({
    id: 'pending-frame',
    creator: 'alice',
    position: 'fixture:4',
  });
  return {
    ...game,
    status: 'active',
    black: { kind: 'local', person: '' },
  };
}

function pendingSignals(initial: GameSession) {
  const [current, setCurrent] = createSignal(initial);
  const [submitting, setSubmitting] = createSignal(false);
  const [mySide, setMySide] = createSignal<GameSessionSide | null>('white');
  const [error, setError] = createSignal('');
  const [connected, setConnected] = createSignal(true);
  const [waiting, setWaiting] = createSignal(false);
  const [canSubmit, setCanSubmit] = createSignal(true);
  return {
    current,
    setCurrent,
    submitting,
    setSubmitting,
    mySide,
    setMySide,
    error,
    setError,
    connected,
    setConnected,
    waiting,
    setWaiting,
    canSubmit,
    setCanSubmit,
  };
}

type PendingSignals = ReturnType<typeof pendingSignals>;

function pendingModel(
  signals: PendingSignals
): GameSessionFrameModel & { readonly error: Accessor<string> } {
  return {
    current: signals.current,
    submitting: signals.submitting,
    mySide: signals.mySide,
    error: signals.error,
    connected: signals.connected,
    waiting: signals.waiting,
    canSubmit: signals.canSubmit,
    canPlay: () => true,
    movesWait: () => false,
    myId: () => 'alice',
    sharedAvailable: () => false,
    canCancel: () => false,
    awaySince: () => null,
  };
}

function pendingConnection(signals: PendingSignals) {
  return (state: PendingConnection): void => {
    signals.setConnected(state === 'online');
    signals.setWaiting(state === 'waiting');
    signals.setCanSubmit(state !== 'needed');
    flush();
  };
}

function pendingSubmit(signals: PendingSignals) {
  return async (completion: Promise<void>): Promise<void> => {
    signals.setError('');
    signals.setSubmitting(true);
    flush();
    try {
      await completion;
    } catch (cause) {
      signals.setError(cause instanceof Error ? cause.message : 'Refused');
    } finally {
      signals.setSubmitting(false);
      flush();
    }
  };
}

export function pendingFrameModel() {
  const initial = pendingGame();
  const signals = pendingSignals(initial);
  return {
    initial,
    model: pendingModel(signals),
    setCurrent: (game: GameSession) => {
      signals.setCurrent(game);
      flush();
    },
    setMySide: (side: GameSessionSide | null) => {
      signals.setMySide(side);
      flush();
    },
    setConnection: pendingConnection(signals),
    submit: pendingSubmit(signals),
  };
}

const fixturePosition: GamePositionRules = {
  id: 'fixture',
  recognizes: () => true,
  initial: () => 'fixture:4',
};

export const fixtureTurnGames: TurnGames = {
  games: [],
  forPosition: () => fixturePosition,
  byId: () => fixturePosition,
  turnsForPosition: () => undefined,
  simulation: () => undefined,
  forControl: () => fixturePosition,
  offers: () => false,
  capability: () => undefined,
};

export const fixturePresentation: GamePresentation<JSX.Element> = {
  id: 'fixture',
  name: () => 'Reference game',
  canFlip: true,
  cues: () => [],
  Board: () => null,
  sideLabel: (side) => side,
  endingDescription: (reason) => reason,
  endingLabel: (reason) => reason,
  frame: {
    drawOffers: true,
    players: fixedPlayers(2),
    options: [],
    seats: {
      stat: () => null,
      facts: () => [],
      out: () => false,
    },
    createBoard: boardOnly(() => null),
    turnStatus: (_, viewer) =>
      viewer === 'white' ? 'Your turn.' : 'White to move.',
    result: (_, winner) => ({
      scoreLabel: 'Points',
      standings: standingsByScore({
        winner,
        sides: GAME_SIDES,
        score: (side) => GAME_SIDES.length - GAME_SIDES.indexOf(side),
        best: 'highest',
      }),
    }),
  },
};

export function renderPendingFrame(
  children: () => JSX.Element,
  time = createHarnessClock(),
  serverAheadMs = 0
) {
  return renderWithI18n(() => (
    <TaskContext scope="content">
      <ModerationProvider rules={shippedModerationRules()}>
        <SyncedClock time={time} serverAheadMs={serverAheadMs}>
          <TurnGamesProvider
            rules={fixtureTurnGames}
            presentations={[fixturePresentation]}
          >
            {children()}
          </TurnGamesProvider>
        </SyncedClock>
      </ModerationProvider>
    </TaskContext>
  ));
}

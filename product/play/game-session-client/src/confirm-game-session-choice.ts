import type { Clock, Timers } from '@platform/clock-shared/types';
import type { RoomClient } from '@platform/room-client/room-client';
import type {
  RoomCommandPayload,
  RoomError,
  RoomEvent,
  RoomState,
} from '@platform/room-shared/types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { GameSessionChoice } from '@product/game-session-shared/game-session-choice';
import {
  ChangeGameSession,
  ChangeLocalGameSession,
  gameSessionChangeAnswer,
} from '@product/game-session-shared/game-session-commands';
import { localGameSessionChoiceAllowed } from '@product/game-session-shared/game-session-local';
import { GameSessionNoticeAttr } from '@product/game-session-shared/game-session-router';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { gameSessionChoiceWaits } from './game-session-waiting-move';

type GameSessionRoom = RoomClient<
  RoomState,
  RoomCommandPayload,
  RoomEvent,
  string
>;

type ConfirmationArgs = {
  room: GameSessionRoom | undefined;
  timers: Timers;
  clock: Clock;
  mayRunLocally: (operation: GameSessionChoice['operation']) => boolean;
  pending: Set<() => void>;
  rules: TurnGames;
  actor: string;
  chooseLocal?: (choice: GameSessionChoice) => Promise<void> | null;
  onWaiting?: () => void;
  arriving?: () => boolean;
  prepare?: (
    state: RoomState,
    payload: RoomCommandPayload
  ) => RoomCommandPayload;
};

function confirmLocalChoice(
  args: ConfirmationArgs,
  choice: GameSessionChoice
): Promise<string | null> | null {
  const room = args.room;
  if (
    room !== undefined &&
    args.mayRunLocally(choice.operation) &&
    localGameSessionChoiceAllowed(
      GameSessionsAttr.from(room.state.read()).current,
      choice,
      args.rules
    )
  ) {
    const local = ChangeLocalGameSession({
      choice,
      at: Math.floor(args.clock.now()),
    });
    const simulated =
      choice.operation === 'create' ? null : args.chooseLocal?.(choice);
    if (simulated != null) return simulated.then(() => null);
    const { id, error } = room.command(
      args.prepare?.(room.state.read(), local) ?? local
    );
    if (id === null) return Promise.reject(new Error(reason(error)));
    const notice = GameSessionNoticeAttr.from(room.state.read());
    return room.persistence.flush().then(() => {
      if (notice.commandId === id && notice.reason !== '')
        throw new Error(notice.reason);
      return id;
    });
  }
  return null;
}

function reason(error: RoomError | null): string {
  return error && 'reason' in error
    ? (error.reason ?? 'choice failed')
    : 'choice failed';
}

function roomOnline(room: GameSessionRoom): boolean {
  return room.status.read().isConnected && room.status.read().isSynced;
}

function waitsForConnection(
  room: GameSessionRoom,
  choice: GameSessionChoice,
  args: Pick<ConfirmationArgs, 'rules' | 'actor'>
): boolean {
  return gameSessionChoiceWaits(
    GameSessionsAttr.from(room.state.read()).current,
    choice,
    args.rules,
    args.actor
  );
}

const FIRST_CONNECTION_MS = 15_000;

async function firstConnection(
  args: ConfirmationArgs,
  room: GameSessionRoom
): Promise<void> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  args.pending.add(cancel);
  await room
    .whenReady({ timeoutMs: FIRST_CONNECTION_MS, signal: controller.signal })
    .catch((cause: unknown) => {
      throw new Error('connection needed', { cause });
    })
    .finally(() => args.pending.delete(cancel));
}

async function confirmRemote(
  args: ConfirmationArgs,
  room: GameSessionRoom,
  choice: GameSessionChoice
): Promise<string> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  args.pending.add(cancel);
  let timer: unknown;
  const startDeadline = () => {
    timer = args.timers.setTimeout(cancel, 15000);
  };
  const stop = room.status.watch(
    (status) => status.isSynced,
    (synced) => {
      if (synced && timer === undefined) startDeadline();
    },
    { immediate: true }
  );
  try {
    const receipt = room.command(ChangeGameSession(choice));
    const result = await receipt.wait({ signal: controller.signal });
    if (result.kind === 'refused') throw new Error(reason(result.error));
    if (result.kind === 'unknown')
      throw new Error(
        result.reason === 'aborted' && args.pending.has(cancel)
          ? 'confirmation did not arrive'
          : 'game closed before confirmation'
      );
    for (const entry of result.entries) {
      const answer = gameSessionChangeAnswer(entry.event);
      if (answer === null || answer.commandId !== receipt.id) continue;
      if (answer.reason !== '') throw new Error(answer.reason);
      return answer.commandId;
    }
    throw new Error('confirmation did not arrive');
  } finally {
    if (timer !== undefined) args.timers.clearTimeout(timer);
    stop();
    args.pending.delete(cancel);
  }
}

export function confirmGameSessionChoice(
  args: ConfirmationArgs,
  choice: GameSessionChoice
): Promise<string | null> {
  const room = args.room;
  const answering =
    choice.operation === 'accept' || choice.operation === 'decline';
  const local = answering ? null : confirmLocalChoice(args, choice);
  if (local !== null) return local;
  if (room === undefined) return Promise.reject(new Error('connection needed'));
  if (roomOnline(room)) return confirmRemote(args, room, choice);
  if (answering) return Promise.reject(new Error('connection needed'));
  if (waitsForConnection(room, choice, args)) {
    args.onWaiting?.();
    return confirmRemote(args, room, choice);
  }
  return args.arriving?.() === true
    ? firstConnection(args, room).then(() => confirmRemote(args, room, choice))
    : Promise.reject(new Error('connection needed'));
}

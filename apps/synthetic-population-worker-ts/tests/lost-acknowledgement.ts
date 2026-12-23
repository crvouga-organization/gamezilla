import {
  SubmitMatchMove,
  type SubmitMatchMovePayload,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { isMessageEnvelope } from '@pkgs/message-shared-ts/message';
import type { ClientTransport } from '@pkgs/room-root-shared-ts/transport';
import type { LogEntry } from '@pkgs/room-root-shared-ts/types';
import {
  parseClientToServerWire,
  parseServerToClientWire,
  ROOM_WIRE_KIND,
} from '@pkgs/room-root-shared-ts/wire';

type SubmittedMoves = Map<string, SubmitMatchMovePayload>;
type AcceptedMove = {
  readonly commandId: string;
  readonly move: SubmitMatchMovePayload;
};

function watchedTransport(
  transport: ClientTransport,
  watch: {
    readonly sends: (frame: unknown) => void;
    readonly loses: (frame: unknown) => boolean;
    readonly hangUp: () => void;
  }
): ClientTransport {
  return {
    get isConnected() {
      return transport.isConnected;
    },
    connect: () => transport.connect(),
    sendJson(payload) {
      watch.sends(payload);
      transport.sendJson(payload);
    },
    subscribe: (handler) =>
      transport.subscribe((frame) => {
        if (watch.loses(frame)) watch.hangUp();
        else handler(frame);
      }),
    onHandlers: (handlers) => transport.onHandlers(handlers),
    destroy: () => transport.destroy(),
  };
}

export function lostMoveAcknowledgement() {
  let armed = false;
  let accepted: AcceptedMove | null = null;
  let attempts = 0;
  const answers: (readonly LogEntry[])[] = [];
  const observeCommand = (submitted: SubmittedMoves, frame: unknown): void => {
    const command = parseClientToServerWire(frame);
    if (
      command?.kind !== ROOM_WIRE_KIND.command ||
      !isMessageEnvelope(command.payload) ||
      !SubmitMatchMove.is(command.payload)
    )
      return;
    submitted.set(command.id, command.payload.payload);
    if (accepted?.commandId === command.id) attempts += 1;
  };
  const losesAnswer = (submitted: SubmittedMoves, frame: unknown): boolean => {
    const answer = parseServerToClientWire(frame);
    if (
      answer?.kind !== ROOM_WIRE_KIND.committed ||
      answer.commandId === undefined
    )
      return false;
    const move = submitted.get(answer.commandId);
    if (move === undefined) return false;
    const lost = armed;
    if (lost) {
      armed = false;
      accepted = { commandId: answer.commandId, move };
      attempts = 1;
    }
    if (accepted?.commandId === answer.commandId) answers.push(answer.entries);
    return lost;
  };
  return {
    arm: () => {
      armed = true;
    },
    accepted: () => accepted,
    attempts: () => attempts,
    answers: (): readonly (readonly LogEntry[])[] => answers,
    over(transport: ClientTransport, hangUp: () => void): ClientTransport {
      const submitted: SubmittedMoves = new Map();
      return watchedTransport(transport, {
        sends: (frame) => observeCommand(submitted, frame),
        loses: (frame) => losesAnswer(submitted, frame),
        hangUp,
      });
    },
  };
}

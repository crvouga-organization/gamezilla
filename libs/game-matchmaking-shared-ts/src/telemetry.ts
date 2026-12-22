import {
  createDomainEvent,
  telemetrySubjectId,
} from '@libs/observability-shared-ts/domain-event';
import { defineEvent } from '@pkgs/observability-root-shared-ts/event-contract';
import type { SqlTx } from '@pkgs/sql-client-root-shared-ts/interface';
import { GAME_SIDES } from '@pkgs/turn-game-shared-ts/game-rules';
import type { MultiplayerGame } from './game-state';
import { bothHaveMoved } from './game-state';

const attributes = {
  'game.time_control': { type: 'string' },
  'participant.white.id': { type: 'string', required: true },
  'participant.black.id': { type: 'string', required: true },
  'participant.red.id': { type: 'string' },
  'participant.blue.id': { type: 'string' },
  'game.id': { type: 'string', required: true },
  'game.mode': { type: 'string', required: true, values: ['multiplayer'] },
} as const;
export const gameCreatedEvent = createDomainEvent(
  defineEvent({
    name: 'chess.game.created',
    version: 1,
    owner: 'game-session',
    description: 'A multiplayer game was created.',
    delivery: 'reliable',
    attributes,
  })
);
export const gameStartedEvent = createDomainEvent(
  defineEvent({
    name: 'chess.game.started',
    version: 1,
    owner: 'game-session',
    description: 'Both people made their first move.',
    delivery: 'reliable',
    attributes,
  })
);
const REPORTED_OUTCOMES = [...GAME_SIDES, 'draw', 'shared'] as const;
export const gameCompletedEvent = createDomainEvent(
  defineEvent({
    name: 'chess.game.completed',
    version: 1,
    owner: 'game-session',
    description: 'A multiplayer game reached a win or draw.',
    delivery: 'reliable',
    attributes: {
      ...attributes,
      'game.outcome': {
        type: 'string',
        required: true,
        values: REPORTED_OUTCOMES,
      },
    },
  })
);
const gameAbortedEvent = createDomainEvent(
  defineEvent({
    name: 'chess.game.aborted',
    version: 1,
    owner: 'game-session',
    description: 'A multiplayer game ended without a result.',
    delivery: 'reliable',
    attributes,
  })
);
const SETUP_READINESS = ['white', 'black', 'white,black'] as const;
const gameSetupReadyEvent = createDomainEvent(
  defineEvent({
    name: 'chess.setup.chosen',
    version: 1,
    owner: 'game-session',
    description: 'A side of a multiplayer game chose its private setup.',
    delivery: 'reliable',
    attributes: {
      ...attributes,
      'game.setup_ready': {
        type: 'string',
        required: true,
        values: SETUP_READINESS,
      },
    },
  })
);
export const MULTIPLAYER_TELEMETRY = [
  gameCreatedEvent,
  gameSetupReadyEvent,
  gameStartedEvent,
  gameCompletedEvent,
  gameAbortedEvent,
] as const;

function participantAttributes(after: MultiplayerGame) {
  return {
    'participant.white.id': telemetrySubjectId(`subject.id:${after.white_id}`),
    'participant.black.id': telemetrySubjectId(`subject.id:${after.black_id}`),
    ...(after.red_id
      ? {
          'participant.red.id': telemetrySubjectId(
            `subject.id:${after.red_id}`
          ),
        }
      : {}),
    ...(after.blue_id
      ? {
          'participant.blue.id': telemetrySubjectId(
            `subject.id:${after.blue_id}`
          ),
        }
      : {}),
    'game.id': after.id,
    'game.mode': 'multiplayer',
    ...(after.time_control === null
      ? {}
      : { 'game.time_control': after.time_control }),
  } as const;
}

export async function recordGameTransition(
  tx: SqlTx,
  input: {
    readonly before: MultiplayerGame;
    readonly after: MultiplayerGame;
    readonly nowMs: number;
    readonly synthetic?: boolean;
  }
): Promise<void> {
  const { before, after, nowMs } = input;
  const ctx = {
    tx,
    env: { now: () => new Date(nowMs), createId: () => after.id },
  };
  const envelope = {
    id: after.id,
    occurredAtMs: nowMs,
    ...(input.synthetic === undefined ? {} : { synthetic: input.synthetic }),
  };
  const attributes = participantAttributes(after);
  const writes: Promise<unknown>[] = [];
  const ready = SETUP_READINESS.find((sides) => sides === after.setup_ready);
  if (ready !== undefined && before.setup_ready !== after.setup_ready)
    writes.push(
      gameSetupReadyEvent.outbox.enqueue(ctx, {
        envelope: { ...envelope, id: `${after.id}:${ready}` },
        attributes: { ...attributes, 'game.setup_ready': ready },
      })
    );
  if (!bothHaveMoved(before) && bothHaveMoved(after))
    writes.push(gameStartedEvent.outbox.enqueue(ctx, { envelope, attributes }));
  if (before.outcome === 'ongoing' && after.outcome !== 'ongoing') {
    if (after.outcome === 'aborted')
      writes.push(
        gameAbortedEvent.outbox.enqueue(ctx, { envelope, attributes })
      );
    else
      writes.push(
        gameCompletedEvent.outbox.enqueue(ctx, {
          envelope,
          attributes: {
            ...attributes,
            'game.outcome':
              REPORTED_OUTCOMES.find((outcome) => outcome === after.outcome) ??
              'shared',
          },
        })
      );
  }
  await Promise.all(writes);
}

import { expect, test } from 'bun:test';
import { createGameSessionServer } from '@libs/game-session-server-ts/sub-server';
import { OutboxConsumerRegistry } from '@pkgs/outbox-shared-ts/define-consumer';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import {
  createTurnGames,
  type GameRules,
} from '@pkgs/turn-game-shared-ts/game-rules';

const STUB_RULES: GameRules = {
  id: 'stub-turn',
  recognizes: (position) => position.startsWith('stub:'),
  initial: () => 'stub:0',
  play: () => null,
  replay: () => 'stub:0',
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const GAMES = createTurnGames([{ rules: STUB_RULES, capabilities: {} }]);

const ROOMS: RoomServicePort = {
  send: () => Promise.resolve({ ok: true, state: {} }),
  read: () => Promise.resolve({}),
  disconnect: () => Promise.resolve(undefined),
  sendAndDisconnect: () => Promise.resolve({ ok: true, state: {} }),
  hasAuthority: () => Promise.resolve(false),
  setAvailability: () => Promise.resolve(undefined),
  eraseIdentity: () => Promise.resolve(undefined),
};

function deliveryOf(registry: OutboxConsumerRegistry, id: string) {
  return registry.get(id)?.delivery;
}

// regression: outbox-turn-reminder-counted-as-held-back-change
test('a turn reminder is a later nudge, not a change held back', () => {
  const registry = new OutboxConsumerRegistry();
  createGameSessionServer(ROOMS, GAMES).registerOutbox?.(registry);

  expect(deliveryOf(registry, 'chess.multiplayer-turn-reminder')).toBe(
    'unshared'
  );
  expect(deliveryOf(registry, 'chess.multiplayer-notices')).toBeUndefined();
  expect(deliveryOf(registry, 'chess.match-room-state')).toBeUndefined();
  expect(deliveryOf(registry, 'chess.match-room-membership')).toBeUndefined();
  expect(deliveryOf(registry, 'chess.form-opponent-match')).toBeUndefined();
  expect(
    deliveryOf(registry, 'chess.multiplayer-availability')
  ).toBeUndefined();
});

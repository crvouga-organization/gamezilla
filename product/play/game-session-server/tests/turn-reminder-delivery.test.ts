import { expect, test } from 'bun:test';
import { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import {
  createTurnGames,
  type GameRules,
} from '@platform/turn-game-shared/game-rules';
import { createGameSessionServer } from '@product/game-session-server/sub-server';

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
  send: async () => ({ ok: true, state: {} }),
  read: async () => ({}),
  disconnect: async () => undefined,
  sendAndDisconnect: async () => ({ ok: true, state: {} }),
  hasAuthority: async () => false,
  setAvailability: async () => undefined,
  eraseIdentity: async () => undefined,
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

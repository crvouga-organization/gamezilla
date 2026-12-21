import type { SubServer } from '@libs/sub-shared-ts/server';
import { defineSubServer } from '@libs/sub-shared-ts/server';
import { syntheticPublicationExpiryConsumer } from './content-publication';
import { GAME_PUZZLE_PUBSUB_TOPICS } from './puzzle-pubsub-topics';
import { offersPuzzles, type PuzzleGameOffering } from './sub';
import { PUZZLE_TELEMETRY } from './telemetry';

export const GAME_PUZZLE_SERVER = defineSubServer({
  name: 'game-puzzle',
  telemetryEvents: PUZZLE_TELEMETRY,
  pubsubTopics: async () => [...GAME_PUZZLE_PUBSUB_TOPICS],
  registerOutbox: (registry) => {
    registry.register(syntheticPublicationExpiryConsumer);
  },
});

export function gamePuzzleServers(
  games: readonly PuzzleGameOffering[]
): readonly SubServer[] {
  return offersPuzzles(games) ? [GAME_PUZZLE_SERVER] : [];
}

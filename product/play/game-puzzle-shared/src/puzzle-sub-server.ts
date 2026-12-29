import type { SubServer } from '@product/app-module-shared/server';
import { defineSubServer } from '@product/app-module-shared/server';
import { syntheticPublicationExpiryConsumer } from './content-publication';
import {
  puzzleAuthorsLeftTopic,
  puzzleBuiltInContentTopic,
  puzzleContentTopic,
} from './content-topic-map';
import { puzzleCatalogueTopic } from './puzzle-catalogue';
import { offersPuzzles, type PuzzleGameOffering } from './sub';
import { PUZZLE_TELEMETRY } from './telemetry';

export const GAME_PUZZLE_SERVER = defineSubServer({
  name: 'game-puzzle',
  telemetryEvents: PUZZLE_TELEMETRY,
  pubsubTopics: async () => [
    puzzleCatalogueTopic(),
    puzzleContentTopic,
    puzzleBuiltInContentTopic,
    puzzleAuthorsLeftTopic,
  ],
  registerOutbox: (registry) => {
    registry.register(syntheticPublicationExpiryConsumer);
  },
});

export function gamePuzzleServers(
  games: readonly PuzzleGameOffering[]
): readonly SubServer[] {
  return offersPuzzles(games) ? [GAME_PUZZLE_SERVER] : [];
}

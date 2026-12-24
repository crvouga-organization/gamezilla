import { seedHarnessPacks } from '@product/game-puzzle-harness/seed-harness-packs';
import { sokobanPuzzleContent } from '@product/sokoban-shared/sokoban-puzzle-content';
import { sokobanStarterPack } from '@product/sokoban-shared/sokoban-starter-pack';

export async function seedSokobanJourneyPacks(
  sqlClient: Parameters<typeof seedHarnessPacks>[0]
): Promise<void> {
  await seedHarnessPacks(sqlClient, [
    {
      gameId: 'sokoban',
      rulesVersion: sokobanPuzzleContent.rulesVersion,
      packs: [sokobanStarterPack],
    },
  ]);
}

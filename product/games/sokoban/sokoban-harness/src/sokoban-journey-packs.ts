import { seedHarnessPacks } from '@product/game-puzzle-harness/seed-harness-packs';
import { sokobanPuzzlePacks } from '@product/sokoban-shared/sokoban-puzzle-packs';
import { sokobanStarterPack } from '@product/sokoban-shared/sokoban-starter-pack';

export async function seedSokobanJourneyPacks(
  sqlClient: Parameters<typeof seedHarnessPacks>[0]
): Promise<void> {
  await seedHarnessPacks(sqlClient, [
    {
      gameId: 'sokoban',
      rulesVersion: sokobanPuzzlePacks.rulesVersion,
      packs: [sokobanStarterPack],
    },
  ]);
}

import {
  dailyPuzzleIdOf,
  utcDayOf,
} from '@platform/turn-game-shared/daily-puzzles';
import { bundledDocumentId } from '@product/game-puzzle-shared/bundled-content';
import { readContentLibrary } from '@product/game-puzzle-shared/content-library';
import { contentClient } from './content-actions';
import type { ContentHarness } from './content-system';

export const DAILY_GAMES = ['counting', 'other-counting'] as const;
export type DailyGame = (typeof DAILY_GAMES)[number];

export function harnessDay(s: ContentHarness): number {
  return utcDayOf(s.session.ports.clock.now());
}

function dailyPuzzleId(s: ContentHarness, day: number): string {
  const id = dailyPuzzleIdOf(s.content.daily ?? [], day);
  if (id === null) throw new Error('The example game has no puzzle that day');
  return id;
}

export async function dailyRevisionOn(
  s: ContentHarness,
  clientId: string,
  day: number,
  game: DailyGame = 'counting'
) {
  const documentId = bundledDocumentId(game, dailyPuzzleId(s, day));
  const library = await readContentLibrary(contentClient(s, clientId).db);
  const revision = library.revisions.find(
    (entry) => entry.document_id === documentId
  );
  if (revision === undefined)
    throw new Error('The daily puzzle has not reached this device');
  return revision;
}

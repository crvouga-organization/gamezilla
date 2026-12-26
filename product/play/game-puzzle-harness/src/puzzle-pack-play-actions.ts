import { defineAction } from '@platform/test-runtime-shared/define-action';
import { readAttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { packProgress } from '@product/game-puzzle-shared/puzzle-pack-progress';
import {
  discoverContent,
  readPuzzlePacksLibrary,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { startAttemptFor } from './attempt-actions';
import { contentClient } from './content-actions';
import type { ContentHarness } from './content-system';

export async function openPackFor(
  s: ContentHarness,
  clientId: string,
  title: string
): Promise<void> {
  const content = await readPuzzlePacksLibrary(contentClient(s, clientId).db);
  const pack = discoverContent(content, 'counting').find(
    (edition) => edition.kind === 'pack' && storedText(edition.title) === title
  );
  if (pack === undefined) throw new Error('Choose an available pack');
  s.packViews.set(clientId, pack.id);
}

export async function startPackPuzzleFor(
  s: ContentHarness,
  clientId: string,
  title: string
): Promise<void> {
  const content = await readPuzzlePacksLibrary(contentClient(s, clientId).db);
  const play = await readAttemptLibrary(contentClient(s, clientId).db);
  const packRevisionId = s.packViews.get(clientId);
  const progress =
    packRevisionId === undefined
      ? null
      : packProgress({ content, play, packRevisionId });
  const item = progress?.items.find(
    (entry) => storedText(entry.title) === title
  );
  if (item === undefined || packRevisionId === undefined)
    throw new Error('Choose a puzzle from the opened pack');
  await startAttemptFor(s, clientId, {
    title,
    revisionId: item.revisionId,
    packRevisionId,
  });
}

export const openPublishedPack = defineAction({
  pool: false,
  name: 'openPublishedPack',
  act: openPackFor,
});
export const startPublishedPackPuzzle = defineAction({
  pool: false,
  name: 'startPublishedPackPuzzle',
  act: async (
    s: ContentHarness,
    clientId: string,
    title: string,
    pack: string
  ) => {
    await openPackFor(s, clientId, pack);
    await startPackPuzzleFor(s, clientId, title);
  },
});

async function continuePackFor(
  s: ContentHarness,
  clientId: string,
  title: string
): Promise<void> {
  await openPackFor(s, clientId, title);
  const content = await readPuzzlePacksLibrary(contentClient(s, clientId).db);
  const play = await readAttemptLibrary(contentClient(s, clientId).db);
  const packRevisionId = s.packViews.get(clientId);
  if (packRevisionId === undefined)
    throw new Error('Open a published pack before continuing it');
  const next = packProgress({ content, play, packRevisionId })?.next;
  if (next == null) return;
  const attempt = play.attempts.find((entry) => entry.id === next.attemptId);
  if (attempt !== undefined)
    s.playSelections.set(clientId, {
      attemptId: attempt.id,
      positionId: attempt.current_position_id,
    });
  else await startPackPuzzleFor(s, clientId, storedText(next.title));
}

export const continuePublishedPack = defineAction({
  pool: false,
  name: 'continuePublishedPack',
  act: (s: ContentHarness, title: string) =>
    continuePackFor(s, 'bob:phone', title),
});

export const PACK_PLAY_ACTIONS = [
  openPublishedPack,
  startPublishedPackPuzzle,
  continuePublishedPack,
] as const;

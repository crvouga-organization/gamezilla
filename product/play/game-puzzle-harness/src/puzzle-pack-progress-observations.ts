import { readAttemptLibrary } from '@product/game-puzzle-shared/attempt-library';
import { packProgress } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { readPuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { currentAttemptView } from './attempt-observations';
import { contentClient } from './content-actions';
import type { ContentHarness } from './content-system';

export async function rememberedEditionKept(
  s: ContentHarness,
  clientId: string
): Promise<boolean> {
  const view = await currentAttemptView(s, clientId);
  return view !== null && view.editionId === s.rememberedEditions.get(clientId);
}

export async function namedPackProgress(
  s: ContentHarness,
  clientId: string,
  title: string
) {
  const content = await readPuzzlePacksLibrary(contentClient(s, clientId).db);
  const selected = content.revisions.find(
    (edition) =>
      edition.id === s.packViews.get(clientId) &&
      storedText(edition.title) === title
  );
  const pack =
    selected ??
    content.revisions
      .filter(
        (edition) =>
          edition.kind === 'pack' && storedText(edition.title) === title
      )
      .toSorted((a, b) => b.edition - a.edition)[0];
  if (pack === undefined) return null;
  return packProgress({
    content,
    play: await readAttemptLibrary(contentClient(s, clientId).db),
    packRevisionId: pack.id,
  });
}

export async function currentPackProgress(s: ContentHarness, clientId: string) {
  const packRevisionId = s.packViews.get(clientId);
  if (packRevisionId === undefined) return null;
  return packProgress({
    content: await readPuzzlePacksLibrary(contentClient(s, clientId).db),
    play: await readAttemptLibrary(contentClient(s, clientId).db),
    packRevisionId,
  });
}

export async function rememberedPositionRestored(
  s: ContentHarness,
  clientId: string
): Promise<boolean> {
  const view = await currentAttemptView(s, clientId);
  return (
    view !== null &&
    view.state === s.rememberedStates.get(clientId) &&
    view.editionId === s.rememberedEditions.get(clientId)
  );
}

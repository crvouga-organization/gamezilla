import type { ContentAttempt } from '@product/game-puzzle-shared/attempt-types';
import type { ContentGame } from '@product/puzzle-draft-client/game-context';
import type { PuzzlePackPlayContext } from '@product/puzzle-draft-client/puzzle-packs-client';

export function puzzlePackPlayContext(
  attempt: Pick<ContentAttempt, 'mode' | 'pack_revision_id'>,
  game?: Pick<ContentGame, 'section' | 'open'>
): PuzzlePackPlayContext {
  if (attempt.mode === 'playtest')
    return { kind: 'playtest', shellOffersWayOn: true };
  const revisionId = attempt.pack_revision_id;
  if (revisionId === null)
    return { kind: 'standalone', shellOffersWayOn: false };
  const pack = { kind: 'pack', shellOffersWayOn: true } as const;
  if (!game || game.section === 'daily' || revisionId === '') return pack;
  return {
    ...pack,
    onOpenPack: () =>
      game.open({ kind: 'edition', revisionId, packRevisionId: null }),
  };
}

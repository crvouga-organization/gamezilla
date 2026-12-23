import { puzzleLinkPath } from '@libs/game-puzzle-shared-ts/puzzle-link';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import type { Accessor } from 'solid-js';
import type { PuzzleShareModel } from './puzzle-play-screen-model';
import { useShareOut } from './use-share-out';

export function usePuzzleShare(
  puzzleId: Accessor<string | null>
): Accessor<PuzzleShareModel | null> {
  const { t } = useLingui();
  const shareOut = useShareOut();
  const share = (id: string): void =>
    shareOut({
      path: puzzleLinkPath(id),
      copied: t`Puzzle link copied`,
      notShared: t`Couldn't share the link`,
      notCopied: t`Couldn't copy the link`,
    });
  return () => {
    const id = puzzleId();
    return id === null || id.length === 0 ? null : { onShare: () => share(id) };
  };
}

import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';

export function rulesDrawDetail(
  position: string,
  reason: string,
  presentation?: Partial<
    Pick<GamePresentation, 'rulesDrawDescription' | 'endingDescription'>
  >
) {
  if (
    reason === 'timeout' ||
    reason === 'participant withdrew' ||
    reason === 'agreement'
  )
    return undefined;
  return (
    presentation?.rulesDrawDescription?.(position) ??
    presentation?.endingDescription?.(reason)
  );
}

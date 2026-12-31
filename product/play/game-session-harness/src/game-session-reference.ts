import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import type { GameSessionProbe } from './game-session-probe';

export function gameSessionReferenceFor(
  probe: {
    readonly current: Pick<
      NonNullable<GameSessionProbe['current']>,
      'id' | 'revision' | 'status'
    > | null;
    readonly cancelled: Pick<
      NonNullable<GameSessionProbe['cancelled']>,
      'id' | 'revision'
    > | null;
  },
  operation?: GameSessionInput['operation']
) {
  const current = probe.current;
  const terminal =
    current !== null &&
    current.status !== 'configuring' &&
    current.status !== 'active';
  const game =
    current !== null && !(operation === 'create' && terminal)
      ? current
      : operation === 'rematch' || operation === 'start'
        ? probe.cancelled
        : null;
  return {
    gameId: game?.id ?? null,
    revision: game?.revision ?? 0,
  };
}

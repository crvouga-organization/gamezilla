import type { GameBots } from '@platform/turn-game-shared/game-rules';
import { wordTilesActor } from './word-tiles-analysis';
import { pickWordTilesProposal } from './word-tiles-bot';
import { decodePosition } from './word-tiles-position';
import { wordTilesBots } from './word-tiles-rules';

export const scheduledWordTilesBots = {
  ...wordTilesBots,
  search: ({ position, hand, strength, random }, done) => {
    if (hand === null || decodePosition(position)?.pending) return null;
    const actor = wordTilesActor();
    if (!actor.remote) return null;
    const controller = new AbortController();
    const { signal } = controller;
    void actor
      .ask({ kind: 'bot', position, hand, difficulty: strength }, { signal })
      .then(
        (result) => {
          if (!signal.aborted)
            done(
              result.kind === 'bot'
                ? pickWordTilesProposal(result.choices, random)
                : null
            );
        },
        () => {
          if (!signal.aborted) done(null);
        }
      );
    return () => controller.abort();
  },
} satisfies GameBots;

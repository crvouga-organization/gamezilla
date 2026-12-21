import type { PuzzleContentFrame } from '@libs/puzzle-draft-client-ts/puzzle-content-client';
import { t } from '@lingui/core/macro';
import type {
  PuzzleContent,
  PuzzleRules,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import type { AttemptFigure } from './puzzle-pack-stage-screen-view';

export type FigureSource = {
  readonly content: Pick<PuzzleContent, 'statistics'> & {
    readonly rules: Pick<PuzzleRules, 'validateDefinition'>;
  };
  readonly client: {
    readonly frame: Pick<PuzzleContentFrame, 'stats' | 'statTotals'>;
  };
};

export function attemptFigures(
  game: FigureSource,
  definition: string,
  state: string | undefined
): AttemptFigure[] {
  if (state === undefined) return [];
  if (!game.content.rules.validateDefinition(definition).valid) return [];
  const values = game.content.statistics?.(definition, state) ?? {};
  const { stats, statTotals } = game.client.frame;
  return Object.entries(stats).flatMap(([key, label]) => {
    const value = values[key];
    if (value === undefined) return [];
    const totalKey = statTotals?.[key];
    const total = totalKey === undefined ? undefined : values[totalKey];
    return [
      {
        key,
        label: label(),
        value: total === undefined ? String(value) : t`${value} of ${total}`,
      },
    ];
  });
}

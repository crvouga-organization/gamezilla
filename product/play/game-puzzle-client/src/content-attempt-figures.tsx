import type { PuzzleContentFrame } from '@product/puzzle-draft-client/puzzle-content-client';
import { plural, t } from '@lingui/core/macro';
import type {
  PuzzleContent,
  PuzzleRules,
} from '@platform/turn-game-shared/puzzle-content';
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

type FigureValues = Readonly<Record<string, string | undefined>>;

const FIGURE_PHRASES: Readonly<
  Record<string, (value: string, values: FigureValues) => string>
> = {
  connectedPairs: (value) => t`${value} pairs joined`,
  coveredCells: (value, { fillPercent }) =>
    fillPercent === undefined ? t`${value} cells filled` : '',
  fillPercent: (value) => t`${value}% filled`,
  moves: (value) => plural(Number(value), { one: '# move', other: '# moves' }),
  pushes: (value) =>
    plural(Number(value), { one: '# push', other: '# pushes' }),
  score: (value, { target }) =>
    target === undefined ? t`${value} points` : t`${value} of ${target} points`,
  target: (value, { score }) =>
    score === undefined ? t`${value} points to reach` : '',
};

export function attemptStatusLine(figures: readonly AttemptFigure[]): string {
  const values: FigureValues = Object.fromEntries(
    figures.map((figure) => [figure.key, figure.value])
  );
  return figures
    .map(({ key, label, value }) => {
      const phrase = FIGURE_PHRASES[key];
      return phrase === undefined ? `${label} ${value}` : phrase(value, values);
    })
    .filter((phrase) => phrase !== '')
    .join(', ');
}

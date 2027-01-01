import { ACTIVITY_CYCLE } from './activity-indicator.ts';
import tokens from './design-tokens.json' with { type: 'json' };
import {
  readGroup,
  readNumber,
  readPx,
  type TokenTree,
} from './design-tokens.ts';

function metrics(prefix: string, group: TokenTree, unit: 'em' | '%' | 'px') {
  const values = readGroup(tokens, group, unit === 'px' ? readPx : readNumber);
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      `--ui-${prefix}-${key}`,
      `${value}${unit}`,
    ])
  );
}

export const visualMetrics = {
  '--ui-activity-cycle': ACTIVITY_CYCLE,
  ...metrics('tracking', tokens.tracking, 'em'),
  ...metrics('radius', tokens.corner, '%'),
  ...metrics('game-art', tokens.size.gameArt, 'px'),
};

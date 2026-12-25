import { defaultBoardTheme } from '@pkgs/chess-board-root-shared-ts/board-theme';

export type {
  AnimateTransform,
  BoardMotionEnvironment,
} from '@pkgs/chess-board-root-shared-ts/board-motion';
export {
  BOARD_PERF_BUDGETS,
  generatePlyFens,
  measureSync,
} from '@pkgs/chess-board-root-shared-ts/chess-board-bench';
export type { ChessBoardProps } from '@pkgs/chess-board-root-shared-ts/chess-board-types';
export type { PointerSession } from '@pkgs/chess-board-root-shared-ts/pointer-session';
export { defaultBoardTheme };

export function identifyColors(dark: string, light: string): string {
  const theme = defaultBoardTheme();
  if (dark === theme.darkSquare && light === theme.lightSquare)
    return 'default';
  if (dark === 'green' && light === '#f0d9b5') return 'green and cream';
  if (dark === '#b58863' && light === '#f0d9b5') return 'brown and cream';
  return 'unrecognized ' + dark + '/' + light;
}

export const GREEN_CREAM = { darkSquare: 'green', lightSquare: '#f0d9b5' };

export type ArrowAppearance =
  | 'default'
  | 'danger'
  | 'bright green'
  | 'bright green dashed';

export function activityArrow(appearance: ArrowAppearance) {
  return {
    from: 'e2',
    to: 'e4',
    ...(appearance === 'default'
      ? {}
      : { color: appearance === 'danger' ? 'danger' : '#00ff00' }),
    ...(appearance === 'bright green dashed' ? { dashed: true } : {}),
  } as const;
}

const roles = defaultBoardTheme().arrows;
const COLORS: Readonly<Record<string, string>> = {
  [roles.primary.toLowerCase()]: 'green',
  green: 'green',
  [roles.danger.toLowerCase()]: 'red',
  red: 'red',
  [roles.secondary.toLowerCase()]: 'blue',
  blue: 'blue',
  '#00ff00': 'bright green',
  gold: 'gold',
};
export function appearanceColor(color: string | null | undefined) {
  return COLORS[color?.toLowerCase() ?? ''] ?? `unrecognized: ${color}`;
}

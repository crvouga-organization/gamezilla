import type { ColorTokenName } from './colors-types';
import { colorValue, kebab, materialVariables } from './document-palette';

export const GAME_SURFACE_NAMES = [
  'chess',
  'numberlink',
  'connect-four',
  'battleship',
  'quoridor',
  'sokoban',
  'word-tiles',
  'hearts',
  'pong',
  'light-cycles',
] as const;

export type GameSurfaceName = (typeof GAME_SURFACE_NAMES)[number];

type GameSurfaceTokens = {
  readonly background: ColorTokenName;
  readonly surface: ColorTokenName;
  readonly surfaceMuted: ColorTokenName;
  readonly surfaceElevated: ColorTokenName;
  readonly surfaceOverlay: ColorTokenName;
  readonly text: ColorTokenName;
  readonly textSecondary: ColorTokenName;
  readonly border: ColorTokenName;
  readonly outline: ColorTokenName;
  readonly tint: ColorTokenName;
  readonly tintActive: ColorTokenName;
  readonly tintSubtle: ColorTokenName;
  readonly focusRing: ColorTokenName;
  readonly destructive: ColorTokenName;
  readonly warning: ColorTokenName;
  readonly success: ColorTokenName;
  readonly info: ColorTokenName;
  readonly destructiveSurface: ColorTokenName;
  readonly warningSurface: ColorTokenName;
  readonly successSurface: ColorTokenName;
  readonly infoSurface: ColorTokenName;
  readonly onDestructive: ColorTokenName;
  readonly onWarning: ColorTokenName;
  readonly onInfo: ColorTokenName;
  readonly onPrimary: ColorTokenName;
  readonly onSuccess: ColorTokenName;
};

type GameSurfaceSpec = {
  readonly canvas: ColorTokenName;
  readonly surface: ColorTokenName;
  readonly surfaceMuted?: ColorTokenName;
  readonly ink: ColorTokenName;
  readonly muted: ColorTokenName;
  readonly accent: ColorTokenName;
  readonly one: ColorTokenName;
  readonly two: ColorTokenName;
  readonly focusRing?: ColorTokenName;
  readonly destructive?: ColorTokenName;
  readonly destructiveSurface?: ColorTokenName;
  readonly success?: ColorTokenName;
  readonly warning?: ColorTokenName;
  readonly info?: ColorTokenName;
  readonly onDestructive?: ColorTokenName;
  readonly onWarning?: ColorTokenName;
};

function buildGameSurface(spec: GameSurfaceSpec): GameSurfaceTokens {
  return {
    background: spec.canvas,
    surface: spec.surface,
    surfaceMuted: spec.surfaceMuted ?? spec.surface,
    surfaceElevated: spec.surface,
    surfaceOverlay: spec.surface,
    text: spec.ink,
    textSecondary: spec.muted,
    border: spec.surface,
    outline: spec.muted,
    tint: spec.accent,
    tintActive: spec.accent,
    tintSubtle: spec.surface,
    focusRing: spec.focusRing ?? spec.accent,
    destructive: spec.destructive ?? spec.one,
    warning: spec.warning ?? spec.two,
    success: spec.success ?? spec.accent,
    info: spec.info ?? spec.accent,
    destructiveSurface: spec.destructiveSurface ?? spec.surface,
    warningSurface: spec.surface,
    successSurface: spec.surface,
    infoSurface: spec.surface,
    onDestructive: spec.onDestructive ?? spec.canvas,
    onWarning: spec.onWarning ?? spec.canvas,
    onInfo: spec.canvas,
    onPrimary: spec.canvas,
    onSuccess: spec.canvas,
  };
}

const GAME_SURFACES: Readonly<Record<GameSurfaceName, GameSurfaceTokens>> = {
  chess: buildGameSurface({
    canvas: 'boardBorder',
    surface: 'boardDark',
    ink: 'boardCoordOnDark',
    muted: 'boardLight',
    accent: 'boardCoordOnDark',
    one: 'boardCardFace',
    two: 'boardCardInk',
    destructive: 'coral',
    success: 'primary',
    info: 'sky',
  }),
  numberlink: buildGameSurface({
    canvas: 'gameNumberlinkCanvas',
    surface: 'gameNumberlinkSurface',
    ink: 'gameNumberlinkInk',
    muted: 'gameNumberlinkMuted',
    accent: 'gameNumberlinkAccent',
    one: 'gameNumberlinkOne',
    two: 'gameNumberlinkTwo',
  }),
  'connect-four': buildGameSurface({
    canvas: 'gameConnectFourCanvas',
    surface: 'gameConnectFourSurface',
    ink: 'gameConnectFourInk',
    muted: 'gameConnectFourMuted',
    accent: 'gameConnectFourAccent',
    one: 'gameConnectFourOne',
    two: 'gameConnectFourTwo',
    onDestructive: 'gameConnectFourOnOne',
    onWarning: 'gameConnectFourOnTwo',
  }),
  battleship: buildGameSurface({
    canvas: 'gameBattleshipCanvas',
    surface: 'gameBattleshipSurface',
    ink: 'gameBattleshipInk',
    muted: 'gameBattleshipMuted',
    accent: 'gameBattleshipAccent',
    one: 'gameBattleshipOne',
    two: 'gameBattleshipTwo',
  }),
  quoridor: buildGameSurface({
    canvas: 'gameQuoridorCanvas',
    surface: 'gameQuoridorSurface',
    ink: 'gameQuoridorInk',
    muted: 'gameQuoridorMuted',
    accent: 'gameQuoridorAccent',
    one: 'gameQuoridorOne',
    two: 'gameQuoridorTwo',
    success: 'gameQuoridorTwo',
    warning: 'gameQuoridorThree',
    info: 'gameQuoridorFour',
  }),
  sokoban: buildGameSurface({
    canvas: 'gameSokobanCanvas',
    surface: 'gameSokobanSurface',
    surfaceMuted: 'gameSokobanFloorDeep',
    ink: 'gameSokobanInk',
    muted: 'gameSokobanMuted',
    accent: 'gameSokobanAccent',
    focusRing: 'gameSokobanFocus',
    one: 'gameSokobanOne',
    two: 'gameSokobanTwo',
  }),
  'word-tiles': buildGameSurface({
    canvas: 'gameWordTilesCanvas',
    surface: 'gameWordTilesCanvas',
    ink: 'gameWordTilesInk',
    muted: 'gameWordTilesMuted',
    accent: 'gameWordTilesAccent',
    one: 'gameWordTilesOne',
    two: 'gameWordTilesTwo',
    onDestructive: 'boardCardInk',
    onWarning: 'boardCardInk',
  }),
  hearts: buildGameSurface({
    canvas: 'gameHeartsCanvas',
    surface: 'gameHeartsSurface',
    ink: 'gameHeartsInk',
    muted: 'gameHeartsMuted',
    accent: 'gameHeartsAccent',
    one: 'gameHeartsOne',
    two: 'gameHeartsTwo',
  }),
  pong: buildGameSurface({
    canvas: 'gamePongCanvas',
    surface: 'gamePongSurface',
    ink: 'gamePongInk',
    muted: 'gamePongMuted',
    accent: 'gamePongAccent',
    one: 'gamePongOne',
    two: 'gamePongTwo',
  }),
  'light-cycles': buildGameSurface({
    canvas: 'gameLightCyclesCanvas',
    surface: 'gameLightCyclesSurface',
    ink: 'gameLightCyclesInk',
    muted: 'gameLightCyclesMuted',
    accent: 'gameLightCyclesAccent',
    one: 'gameLightCyclesOne',
    two: 'gameLightCyclesTwo',
    destructive: 'gameLightCyclesDanger',
    destructiveSurface: 'gameLightCyclesDanger',
  }),
};

export function accentBlock(): string {
  const lines = materialVariables()
    .filter(([, value]) => value.includes('var(--ui-accent'))
    .map(([name, value]) => `  ${name}: ${value};`);
  if (!lines.length) return '';
  return `:where([data-accent]) {\n${lines.join('\n')}\n}`;
}

function gameSurfaceFinishBlock(): string {
  const lines = materialVariables()
    .filter(
      ([, value]) =>
        value.includes('var(--ui-color-surface') ||
        value.includes('var(--ui-color-background')
    )
    .map(([name, value]) => `  ${name}: ${value};`);
  if (!lines.length) return '';
  return `:where([data-game-surface]) {\n${lines.join('\n')}\n}`;
}

function gameSurfaceBlock(name: GameSurfaceName): string {
  const lines = Object.entries(GAME_SURFACES[name]).map(
    ([role, target]) =>
      `  --ui-color-${kebab(role)}: var(--ui-color-${kebab(target)});`
  );
  if (name === 'pong') {
    for (const player of [
      'player1',
      'player2',
      'player3',
      'player4',
    ] as const) {
      lines.push(`  --ui-color-${player}: ${colorValue(player, 'dark')};`);
    }
  }
  return `[data-game-surface="${name}"] {\n${lines.join('\n')}\n}`;
}

/** The game surface remaps, in sheet order. */
export function gameSurfaceBlocks(): string[] {
  return [
    gameSurfaceFinishBlock(),
    ...GAME_SURFACE_NAMES.map(gameSurfaceBlock),
  ];
}

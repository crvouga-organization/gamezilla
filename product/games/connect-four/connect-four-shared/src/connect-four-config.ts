export const CONNECT_FOUR_ID = 'connect-four';
export const COLUMNS = 7;
export const ROWS = 6;

type ConnectFourMode = 'classic' | 'pop-out';
export type ConnectFourBoardPreset = '7x6' | '8x7' | '9x7-5';
type ConnectFourTargetWins = 1 | 2 | 3;

export type ConnectFourConfig = {
  readonly mode: ConnectFourMode;
  readonly board: ConnectFourBoardPreset;
  readonly targetWins: ConnectFourTargetWins;
};

export type BoardSpec = {
  readonly columns: number;
  readonly rows: number;
  readonly connect: number;
};

export const DEFAULT_CONFIG: ConnectFourConfig = {
  mode: 'classic',
  board: '7x6',
  targetWins: 1,
};

export const BOARD_SPECS: Readonly<Record<ConnectFourBoardPreset, BoardSpec>> =
  {
    '7x6': { columns: COLUMNS, rows: ROWS, connect: 4 },
    '8x7': { columns: 8, rows: 7, connect: 4 },
    '9x7-5': { columns: 9, rows: 7, connect: 5 },
  };

export function maxMovesPerRound(
  game: Pick<BoardSpec, 'columns' | 'rows'> & {
    readonly config: ConnectFourConfig;
  }
): number {
  const cells = game.columns * game.rows;
  return game.config.mode === 'pop-out' ? cells * 2 : cells;
}

const MODE_TO_CHAR: Readonly<Record<ConnectFourMode, string>> = {
  classic: 'c',
  'pop-out': 'p',
};

const CHAR_TO_MODE: Readonly<Record<string, ConnectFourMode>> = {
  c: 'classic',
  p: 'pop-out',
};

const BOARD_TO_CHAR: Readonly<Record<ConnectFourBoardPreset, string>> = {
  '7x6': '7',
  '8x7': '8',
  '9x7-5': '9',
};

const CHAR_TO_BOARD: Readonly<Record<string, ConnectFourBoardPreset>> = {
  '7': '7x6',
  '8': '8x7',
  '9': '9x7-5',
};

export function isDefaultConfig(config: ConnectFourConfig): boolean {
  return (
    config.mode === 'classic' &&
    config.board === '7x6' &&
    config.targetWins === 1
  );
}

export function encodeConfigTag(config: ConnectFourConfig): string {
  return `${MODE_TO_CHAR[config.mode]}${BOARD_TO_CHAR[config.board]}${config.targetWins}`;
}

export function decodeConfigTag(tag: string): ConnectFourConfig | null {
  if (tag.length !== 3) return null;
  const mode = CHAR_TO_MODE[tag[0] ?? ''];
  const board = CHAR_TO_BOARD[tag[1] ?? ''];
  const target = Number(tag[2]);
  if (
    mode === undefined ||
    board === undefined ||
    (target !== 1 && target !== 2 && target !== 3)
  )
    return null;
  return { mode, board, targetWins: target };
}

export function applyConfigChoice(
  config: ConnectFourConfig,
  choice: string
): ConnectFourConfig | null {
  if (choice === 'classic' || choice === 'pop-out')
    return { ...config, mode: choice };
  if (choice === '7x6' || choice === '8x7' || choice === '9x7-5')
    return { ...config, board: choice };
  if (choice === 'series-1') return { ...config, targetWins: 1 };
  if (choice === 'series-2') return { ...config, targetWins: 2 };
  if (choice === 'series-3') return { ...config, targetWins: 3 };
  return null;
}

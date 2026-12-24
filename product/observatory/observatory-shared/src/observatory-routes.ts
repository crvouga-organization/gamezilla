export const ADMINISTRATION_PATH = '/admin';

export const PUZZLE_CATALOGUE_PATH = `${ADMINISTRATION_PATH}/puzzles`;

export const OBSERVATORY_PATH = `${ADMINISTRATION_PATH}/observatory`;

export const ONLINE_NOW_PATH = `${OBSERVATORY_PATH}/online`;

export function liveWatchPath(sessionId: string): string {
  return `${OBSERVATORY_PATH}/live/${sessionId}`;
}

import type { Hint } from './argument-hints';
import { GAMES, ONESELF, stored, words } from './argument-hints';
import { A_GAME_ENDED_AT } from './starting-content';

const PUZZLE_SHELVES = words('', 'sokoban/');
const PUZZLE_GAMES = words('sokoban', 'sokoban', 'chess', 'no-such-game');
const SOMEBODY = stored('user_id');
const STRENGTHS: Hint = {
  source: 'numbers',
  numbers: [0, 1_500, 1_900, 4_000],
};
const TIMES = words(
  '9999-12-31T23:59:59.999Z',
  '2023-11-14T22:13:20.000Z',
  A_GAME_ENDED_AT
);
const NAMES = words(
  'zq',
  'zqa',
  'zqben',
  'Home of zqada',
  'nobody-at-all',
  ' ',
  '%',
  '_',
  '\\',
  "'",
  '\u{1f642}'
);

const HINTS: Readonly<Record<string, Hint>> = {
  'chessPuzzleById.id': stored('puzzle_id'),
  'chessPuzzleImport.namespace': PUZZLE_SHELVES,
  'chessPuzzleNearest.namespace': PUZZLE_SHELVES,
  'chessPuzzleNearest.rating': STRENGTHS,
  'chessPuzzlePool.namespace': PUZZLE_SHELVES,
  'chessPuzzlePool.ratingMax': STRENGTHS,
  'chessPuzzlePool.ratingMin': STRENGTHS,
  'downloadPersonalDataExport.accountId': ONESELF,
  'finishedGameSessions.beforeAt': TIMES,
  'finishedGameSessions.beforeId': stored('finished_session_id'),
  'finishedGameSessions.gameId': words(...GAMES),
  'matchActivity.userId': ONESELF,
  'matchKeptActivity.userId': ONESELF,
  'matchKeptRecord.userId': ONESELF,
  'matchLeaderboard.filter.gameId': words(...GAMES),
  'matchLeaderboard.userId': ONESELF,
  'matchmakingStats.gameId': words(...GAMES),
  'matchmakingStats.timeControl': words('3d', '5+0', 'battleship/3d'),
  'matchRecord.userId': ONESELF,
  'observatory.liveSession.sessionId': stored('live_session_id'),
  'onlineSpaceHosts.spaceIds.*': stored('space_id'),
  'profilesByIds.ids.*': SOMEBODY,
  'puzzleCatalogueSource.key': words('lichess'),
  'puzzleContentAttemptsOwned.beforeAt': TIMES,
  'puzzleContentAttemptsOwned.gameId': PUZZLE_GAMES,
  'puzzleContentAttemptsOwned.sourceId': stored('revision_id'),
  'puzzleContentCompletionsOwned.revisionIds.*': stored('revision_id'),
  'puzzleContentDocumentsById.ids.*': stored('document_id'),
  'puzzleContentEditions.ids.*': stored('revision_id'),
  'puzzleContentOwned.gameId': PUZZLE_GAMES,
  'puzzleContentPackProgress.gameId': PUZZLE_GAMES,
  'puzzleContentPlatformPacks.gameId': PUZZLE_GAMES,
  'puzzleContentPublished.beforeAt': TIMES,
  'puzzleContentPublished.gameId': PUZZLE_GAMES,
  'searchPeople.query': NAMES,
  'searchProfiles.query': NAMES,
};

export const QUESTION_HINTS: ReadonlyMap<string, Hint> = new Map(
  Object.entries(HINTS)
);

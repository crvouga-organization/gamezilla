import type {
  DialogueQuery,
  ResponseRule,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import type { ResponseGroup } from '@pkgs/tts-root-shared-ts/companion-script';
import { tableScript } from '@pkgs/tts-root-shared-ts/table-script';
import { SETBACK } from './practice-voice';

const MINUTE = 60_000;

type Pace = {
  readonly interval: number;
  readonly cooldown: number;
  readonly shared?: boolean;
  readonly rate?: number;
};

export const pacing = {
  ending: { interval: 0, cooldown: 1200 },
  solve: { interval: 0, cooldown: 1800 },
  hint: { interval: 0, cooldown: 800 },
  start: { interval: 1200, cooldown: 4500 },
  intro: { interval: 1200, cooldown: 180_000, shared: true },
  struggle: { interval: 1500, cooldown: 20_000 },
  offer: { interval: 1500, cooldown: 120_000, shared: true },
  retry: { interval: 1500, cooldown: 6000, rate: 6 },
  urgent: { interval: 3000, cooldown: 12_000, rate: 5 },
  review: { interval: 2500, cooldown: 6000, rate: 8 },
  moment: { interval: 4000, cooldown: 20_000, rate: 4 },
  progress: { interval: 10_000, cooldown: 25_000, rate: 3 },
  praise: { interval: 15_000, cooldown: 45_000, shared: true, rate: 2 },
  critique: { interval: 20_000, cooldown: 90_000, shared: true, rate: 2 },
  strategy: { interval: 25_000, cooldown: 120_000, rate: 2 },
  idle: { interval: 25_000, cooldown: 600_000, shared: true, rate: 1 },
} as const satisfies Record<string, Pace>;

type Pacing = keyof typeof pacing;

function rule(
  response: ResponseGroup,
  pace: Pacing,
  criteria: DialogueQuery,
  priority = 0
): ResponseRule<ResponseGroup> {
  const { interval, cooldown, ...rest }: Pace = pacing[pace];
  return {
    response,
    group: response,
    criteria,
    priority,
    interval,
    cooldown: { group: rest.shared ? pace : response, duration: cooldown },
    ...(rest.rate ? { rateLimit: { count: rest.rate, window: MINUTE } } : {}),
  };
}

function oncePerSession(
  found: ResponseRule<ResponseGroup>
): ResponseRule<ResponseGroup> {
  return { ...found, once: found.response };
}

function topics(
  pace: Pacing,
  criteria: DialogueQuery,
  responses: Readonly<Record<string, ResponseGroup>>,
  priority = 0
) {
  return Object.entries(responses).map(([topic, response]) =>
    rule(response, pace, { ...criteria, topic }, priority)
  );
}

function byGame(
  pace: Pacing,
  criteria: DialogueQuery,
  fact: 'family' | 'game',
  responses: Readonly<Record<string, ResponseGroup>>
) {
  return Object.entries(responses).map(([value, response]) =>
    rule(response, pace, { ...criteria, [fact]: value })
  );
}

const reflections = {
  discCenter: 'reviewCenter',
  discWin: 'reviewFour',
  discBlock: 'reviewBlock',
  discSupport: 'reviewBuild',
  discThreat: 'reviewBuild',
  discBuild: 'reviewBuild',
  discFork: 'reviewFork',
  fleetSearch: 'reviewFleet',
  fleetSunk: 'reviewFleet',
  fleetLine: 'reviewHits',
  fleetHit: 'reviewHits',
  heartsPass: 'reviewSuits',
  heartsLead: 'reviewSuits',
  heartsVoid: 'reviewSuits',
  heartsBroken: 'reviewSuits',
  heartsFollow: 'reviewTrick',
  heartsLast: 'reviewTrick',
  heartsRisk: 'reviewTrick',
  pathRace: 'reviewRoute',
  pathAhead: 'reviewRoute',
  pathBehind: 'reviewRoute',
  pathJump: 'reviewRoute',
  pathWin: 'reviewRoute',
  pathWalls: 'reviewWall',
  pathBlock: 'reviewWall',
  wordStart: 'reviewWords',
  wordCross: 'reviewWords',
  wordParallel: 'reviewWords',
  wordStall: 'reviewWords',
  wordBonus: 'reviewWords',
  wordBag: 'reviewRack',
  wordEndgame: 'reviewRack',
  paddleCenter: 'reviewPaddle',
  paddleRally: 'reviewPaddle',
  paddleAhead: 'reviewPaddle',
  paddleBehind: 'reviewPaddle',
  paddleMatch: 'reviewPaddle',
  cycleSpace: 'reviewTrail',
  cycleTurn: 'reviewTrail',
  cycleTrail: 'reviewTrail',
  cycleClash: 'reviewTrail',
  cycleRound: 'reviewTrail',
} satisfies Record<keyof typeof tableScript, ResponseGroup>;

const boardEvents: ReadonlySet<string> = new Set([
  'fleetHit',
  'fleetSunk',
  'cycleTurn',
  'cycleTrail',
  'cycleClash',
  'cycleRound',
]);

function isTableTopic(topic: string): topic is keyof typeof tableScript {
  return Object.hasOwn(tableScript, topic);
}

const boardRules = Object.keys(tableScript)
  .filter(isTableTopic)
  .flatMap((topic) => [
    rule(topic, boardEvents.has(topic) ? 'moment' : 'strategy', {
      concept: 'board',
      topic,
    }),
    rule(topic, 'urgent', { concept: 'board', topic, urgent: true }, 2),
  ]);

const tableMoveRules = Object.keys(tableScript)
  .filter(isTableTopic)
  .map((topic) =>
    rule(topic, boardEvents.has(topic) ? 'moment' : 'strategy', {
      concept: 'movePlayed',
      topic,
    })
  );

const started = { concept: 'gameStarted' };
const ended = (outcome: string) => ({ concept: 'gameEnded', outcome });

const sessionRules = [
  rule('start', 'start', started),
  ...byGame('start', started, 'family', {
    chess: 'chessStart',
    'connect-four': 'connectFourStart',
    battleship: 'battleshipStart',
    hearts: 'heartsStart',
    quoridor: 'quoridorStart',
    'word-tiles': 'wordTilesStart',
    pong: 'pongStart',
    'light-cycles': 'lightCyclesStart',
  }),
  rule('quoridorHillStart', 'start', {
    ...started,
    family: 'quoridor',
    game: 'quoridor-hill',
  }),
  rule('wordTilesCrowdStart', 'start', {
    ...started,
    family: 'word-tiles',
    crowd: true,
  }),
  rule('lightCyclesCrowdStart', 'start', {
    ...started,
    family: 'light-cycles',
    crowd: true,
  }),
  rule('finish', 'ending', { concept: 'gameEnded' }),
  rule('win', 'ending', ended('win')),
  ...byGame('ending', ended('win'), 'family', {
    chess: 'chessWin',
    'connect-four': 'connectFourWin',
    battleship: 'battleshipWin',
    hearts: 'heartsWin',
    quoridor: 'quoridorWin',
    'word-tiles': 'wordTilesWin',
    pong: 'pongWin',
    'light-cycles': 'lightCyclesWin',
  }),
  rule('quoridorHillWin', 'ending', {
    ...ended('win'),
    family: 'quoridor',
    game: 'quoridor-hill',
  }),
  rule('chessMateWin', 'ending', {
    ...ended('win'),
    family: 'chess',
    reason: 'checkmate',
  }),
  oncePerSession(
    rule('winEasy', 'ending', { ...ended('win'), level: 'easy' }, 1)
  ),
  rule('winHard', 'ending', { ...ended('win'), level: 'hard' }, 1),
  rule('lose', 'ending', ended('lose')),
  rule('lose', 'ending', ended('resign')),
  ...byGame('ending', ended('lose'), 'family', {
    chess: 'chessLose',
    'connect-four': 'connectFourLose',
    battleship: 'battleshipLose',
    hearts: 'heartsLose',
    quoridor: 'quoridorLose',
    'word-tiles': 'wordTilesLose',
    pong: 'pongLose',
    'light-cycles': 'lightCyclesLose',
  }),
  rule('chessMatedLose', 'ending', {
    ...ended('lose'),
    family: 'chess',
    reason: 'checkmate',
  }),
  oncePerSession(
    rule('loseHard', 'ending', { ...ended('lose'), level: 'hard' }, 1)
  ),
  rule('draw', 'ending', ended('draw')),
  ...byGame('ending', ended('draw'), 'family', {
    chess: 'chessDraw',
    'connect-four': 'connectFourDraw',
    hearts: 'heartsDraw',
    'word-tiles': 'wordTilesDraw',
    'light-cycles': 'lightCyclesDraw',
  }),
  rule('chessStalemate', 'ending', {
    ...ended('draw'),
    family: 'chess',
    reason: 'stalemate',
  }),
  rule('timeout', 'ending', ended('time-expired')),
  rule('botIdle', 'idle', { concept: 'botIdle' }),
  ...byGame('idle', { concept: 'botIdle' }, 'family', {
    chess: 'chessIdle',
    'connect-four': 'connectFourIdle',
    battleship: 'battleshipIdle',
    hearts: 'heartsIdle',
    quoridor: 'quoridorIdle',
    'word-tiles': 'wordTilesIdle',
    pong: 'pongIdle',
    'light-cycles': 'lightCyclesIdle',
  }),
];

const own = { concept: 'movePlayed', ownMove: true };
const facing = { concept: 'movePlayed', viewerToMove: true };
const slipped = { concept: 'movePlayed', mistake: true };
const played = { concept: 'movePlayed' };

const chessRules = [
  rule('strong', 'praise', { ...own, strong: true }),
  ...topics(
    'praise',
    own,
    {
      brilliant: 'brilliant',
      great: 'strong',
      'wins piece': 'material',
      promotes: 'promotion',
      forks: 'fork',
      pins: 'pin',
      skewers: 'skewer',
      'double check': 'doubleCheck',
      'discovers check': 'discovered',
      castles: 'castled',
      'passed pawn': 'passedPawn',
      'seventh rank': 'seventhRank',
      outpost: 'outpost',
      'open file': 'rookFile',
    },
    1
  ),
  ...topics('praise', played, { recovered: 'recovery' }),
  ...topics('moment', played, { 'found hint': 'foundHint' }),
  ...topics(
    'urgent',
    facing,
    {
      'threat mate': 'mateThreat',
      threat: 'threat',
      'gift mate': 'mateChance',
      'gift piece': 'winningCapture',
      'gift escape': 'kingRoom',
    },
    2
  ),
  rule('missed', 'critique', slipped),
  ...topics('critique', slipped, {
    'slip loose piece': 'hanging',
    'slip free piece': 'slipFreePiece',
    'slip missed mate': 'slipMissedMate',
    'slip allowed mate': 'slipAllowedMate',
    'slip missed fork': 'slipMissedFork',
    'slip opening': 'slipOpening',
    'slip king': 'slipKing',
    'slip sacrifice': 'slipSacrifice',
    'slip swing': 'slipSwing',
  }),
  ...topics('strategy', played, {
    opening: 'opening',
    'plan develop': 'development',
    'plan finish developing': 'development',
    'plan castle': 'castle',
    'plan support queen': 'queenOut',
    'plan simplify': 'trade',
    'plan resist': 'resist',
    'plan mate lone king': 'loneKing',
    'plan king walk': 'endgame',
    'plan push passed pawn': 'pushPawn',
    'plan stop passed pawn': 'stopPawn',
    'plan weak pawn': 'weakPawn',
    'plan open file': 'file',
    'plan attack centre king': 'attackKing',
  }),
  rule('hint', 'hint', { concept: 'hint' }),
  rule('showMove', 'hint', { concept: 'hint', revealed: true }),
];

const puzzleStarted = { concept: 'puzzleStarted' };
const solved = { concept: 'puzzleSolved' };
const puzzleWrong = { concept: 'puzzleWrong' };

const practiceRules = [
  rule('puzzleStart', 'intro', puzzleStarted),
  ...byGame('intro', puzzleStarted, 'game', {
    chess: 'chessPuzzle',
    'connect-four': 'discPuzzle',
    numberlink: 'linkPuzzle',
    sokoban: 'cratePuzzle',
    'word-tiles': 'tilePuzzle',
    quoridor: 'pathPuzzle',
  }),
  rule('puzzleProgress', 'progress', { concept: 'puzzleProgress' }),
  rule('wrong', 'retry', puzzleWrong),
  ...topics('retry', puzzleWrong, {
    'knight fork': 'allowFork',
    'hanging piece': 'hanging',
    check: 'evadeCheck',
    'missed mate': 'missedMateLine',
  }),
  rule('struggle', 'struggle', { concept: SETBACK.puzzle.struggle }),
  rule('struggle', 'struggle', { concept: SETBACK.lesson.struggle }),
  rule('stuck', 'offer', { concept: SETBACK.puzzle.stuck }),
  rule('stuck', 'offer', { concept: SETBACK.lesson.stuck }),
  rule('puzzleHint', 'hint', { concept: 'puzzleHint' }),
  rule('solution', 'hint', { concept: 'puzzleHint', solution: true }),
  rule('solution', 'hint', { concept: 'puzzleRevealed' }),
  rule('puzzleReview', 'review', { concept: 'puzzleReviewed' }),
  rule('puzzleReviewStart', 'review', {
    concept: 'puzzleReviewed',
    phase: 'start',
  }),
  rule('puzzleReviewEnd', 'review', {
    concept: 'puzzleReviewed',
    phase: 'end',
  }),
  rule('puzzle', 'solve', solved),
  ...byGame('solve', solved, 'game', {
    chess: 'chessSolved',
    'connect-four': 'discSolved',
    numberlink: 'linkSolved',
    sokoban: 'crateSolved',
    'word-tiles': 'tileSolved',
    quoridor: 'pathSolved',
  }),
  rule('sequence', 'solve', { ...solved, multipleMoves: true }),
  rule('guided', 'solve', { ...solved, usedHint: true }, 1),
  rule('solvedAfterRetry', 'solve', { ...solved, retried: true }, 2),
  rule('pack', 'ending', { ...solved, packComplete: true }, 3),
  rule('lessonStart', 'start', { concept: 'lessonStarted' }),
  rule('challenge', 'start', { concept: 'lessonStarted', challenge: true }),
  rule('lessonHint', 'hint', { concept: 'lessonHint' }),
  rule('retry', 'retry', { concept: 'lessonAttempt', firstMiss: true }),
  rule('lesson', 'solve', { concept: 'lessonCompleted' }),
  rule('solvedAfterRetry', 'solve', {
    concept: 'lessonCompleted',
    retried: true,
  }),
  rule('guided', 'solve', { concept: 'lessonCompleted', usedHint: true }, 1),
  rule(
    'course',
    'ending',
    { concept: 'lessonCompleted', courseComplete: true },
    2
  ),
];

const reviewed = { concept: 'moveReviewed', perspective: 'player' };

const reviewRules = [
  ...topics('review', { concept: 'boardReviewed' }, reflections),
  rule('review', 'review', { concept: 'replayStep' }),
  rule('reviewStart', 'start', { concept: 'reviewStarted' }),
  rule('report', 'start', { concept: 'reviewReport' }),
  rule('reviewEnd', 'review', { concept: 'reviewEnded' }),
  rule('reviewBetter', 'hint', { concept: 'reviewBetter' }),
  rule('review', 'review', { concept: 'moveReviewed' }),
  rule('reviewOpponent', 'review', {
    concept: 'moveReviewed',
    perspective: 'opponent',
  }),
  rule('reviewLoose', 'review', {
    concept: 'moveReviewed',
    perspective: 'opponent',
    loosePiece: true,
  }),
  rule('reviewStrong', 'review', { ...reviewed, mistake: false }),
  rule('reviewAlternative', 'review', { ...reviewed, mistake: true }),
  rule('reviewCapture', 'review', {
    ...reviewed,
    mistake: true,
    missedCapture: true,
  }),
  rule(
    'reviewMate',
    'review',
    { ...reviewed, mistake: true, missedMate: true },
    1
  ),
];

export const responseRules = [
  ...boardRules,
  ...tableMoveRules,
  ...sessionRules,
  ...chessRules,
  ...practiceRules,
  ...reviewRules,
];

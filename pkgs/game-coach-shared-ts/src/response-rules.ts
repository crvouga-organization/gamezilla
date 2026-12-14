import type {
  DialogueQuery,
  ResponseRule,
} from '@pkgs/dialogue-root-shared-ts/response-rules';
import type { ResponseGroup } from '@pkgs/tts-root-shared-ts/coach-script';
import { tableScript } from '@pkgs/tts-root-shared-ts/table-script';

export const cooldownMs = {
  ending: 1200,
  tactic: 6000,
  praise: 9000,
  solve: 1800,
  review: 5200,
  retry: 5000,
  start: 4500,
  strategy: 16000,
  progress: 7500,
  hint: 1000,
  idle: 30000,
};

function rule(
  response: ResponseGroup,
  group: keyof typeof cooldownMs,
  criteria: DialogueQuery,
  priority = 0
): ResponseRule<ResponseGroup> {
  const direct = group === 'ending' || group === 'solve' || group === 'hint';
  const urgent = group === 'tactic' || group === 'retry';
  const responsive = urgent || group === 'start' || group === 'review';
  const interval = direct ? 0 : responsive ? 1200 : 4200;
  return {
    response,
    group: response,
    criteria,
    priority,
    interval,
    cooldown: { group: response, duration: cooldownMs[group] },
    ...(!direct && { rateLimit: { count: urgent ? 12 : 9, window: 60000 } }),
  };
}

function topics(
  concept: string,
  group: keyof typeof cooldownMs,
  responses: Readonly<Record<string, ResponseGroup>>
) {
  return Object.entries(responses).map(([topic, response]) =>
    rule(response, group, { concept, topic }, 1)
  );
}

const reflections = {
  discCenter: 'reviewCenter',
  discWin: 'reviewFour',
  discBlock: 'reviewBlock',
  discSupport: 'reviewBuild',
  discFork: 'reviewFork',
  fleetSearch: 'reviewFleet',
  fleetSunk: 'reviewFleet',
  fleetLine: 'reviewHits',
  fleetHit: 'reviewHits',
  heartsPass: 'reviewSuits',
  heartsLead: 'reviewSuits',
  heartsFollow: 'reviewTrick',
  heartsRisk: 'reviewTrick',
  heartsBroken: 'reviewSuits',
  pathRace: 'reviewRoute',
  pathJump: 'reviewRoute',
  pathWin: 'reviewRoute',
  pathWalls: 'reviewWall',
  pathBlock: 'reviewWall',
  wordStart: 'reviewWords',
  wordCross: 'reviewWords',
  wordStall: 'reviewWords',
  wordBonus: 'reviewWords',
  wordBag: 'reviewRack',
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

function isTableTopic(topic: string): topic is keyof typeof tableScript {
  return Object.hasOwn(tableScript, topic);
}

const boardRules = Object.keys(tableScript)
  .filter(isTableTopic)
  .flatMap((topic) => [
    rule(topic, 'strategy', { concept: 'board', topic }),
    rule(topic, 'tactic', { concept: 'board', topic, urgent: true }, 2),
  ]);

export const responseRules = [
  ...boardRules,
  ...topics('boardReviewed', 'review', reflections),
  rule('review', 'review', { concept: 'replayStep' }),
  rule('botIdle', 'idle', { concept: 'botIdle' }),
  rule('hint', 'hint', { concept: 'hint' }),
  rule('showMove', 'hint', { concept: 'hint', revealed: true }),
  rule('puzzleStart', 'start', { concept: 'puzzleStarted' }),
  rule('chessPuzzle', 'start', { concept: 'puzzleStarted', game: 'chess' }),
  rule('discCenter', 'start', {
    concept: 'puzzleStarted',
    game: 'connect-four',
  }),
  rule('linkPuzzle', 'start', { concept: 'puzzleStarted', game: 'numberlink' }),
  rule('cratePuzzle', 'start', { concept: 'puzzleStarted', game: 'sokoban' }),
  rule('tilePuzzle', 'start', { concept: 'puzzleStarted', game: 'word-tiles' }),
  rule('pathRace', 'start', { concept: 'puzzleStarted', game: 'quoridor' }),
  rule('puzzleProgress', 'progress', { concept: 'puzzleProgress' }),
  ...topics('puzzleProgress', 'progress', {
    'pair-connected': 'pairConnected',
    'path-cut': 'pathCut',
    push: 'push',
    'crate-home': 'crateHome',
    'word-accepted': 'wordPlayed',
  }),
  rule('wrong', 'retry', { concept: 'puzzleWrong' }),
  ...topics('puzzleWrong', 'retry', {
    'knight fork': 'allowFork',
    'hanging piece': 'hanging',
    check: 'evadeCheck',
  }),
  rule('mateChance', 'retry', { concept: 'puzzleWrong', topic: 'missed mate' }),
  rule('puzzleRetry', 'start', { concept: 'puzzleRetry' }),
  rule('puzzleHint', 'hint', { concept: 'puzzleHint' }),
  rule('solution', 'hint', { concept: 'puzzleHint', solution: true }),
  rule('solution', 'hint', { concept: 'puzzleRevealed' }),
  rule('skip', 'retry', { concept: 'puzzleSkipped' }),
  rule('puzzleIdle', 'idle', { concept: 'puzzleIdle' }),
  rule('linkPuzzle', 'idle', { concept: 'puzzleIdle', game: 'numberlink' }),
  rule('cratePuzzle', 'idle', { concept: 'puzzleIdle', game: 'sokoban' }),
  rule('tilePuzzle', 'idle', { concept: 'puzzleIdle', game: 'word-tiles' }),
  rule('puzzleReview', 'review', { concept: 'puzzleReviewed' }),
  rule('reviewStart', 'review', { concept: 'puzzleReviewed', phase: 'start' }),
  rule('puzzleReviewEnd', 'review', {
    concept: 'puzzleReviewed',
    phase: 'end',
  }),
  rule('guided', 'solve', { concept: 'puzzleSolved', usedHint: true }, 1),
  rule('lessonStart', 'start', { concept: 'lessonStarted' }),
  rule('challenge', 'start', { concept: 'lessonStarted', challenge: true }),
  rule('lessonHint', 'hint', { concept: 'lessonHint' }),
  rule('lessonProgress', 'progress', { concept: 'lessonProgress' }),
  rule('lessonIdle', 'idle', { concept: 'lessonIdle' }),
  rule('wrong', 'retry', { concept: 'lessonAttempt', firstMiss: false }),
  rule('reviewStart', 'start', { concept: 'reviewStarted' }),
  rule('report', 'start', { concept: 'reviewReport' }),
  rule('reviewEnd', 'review', { concept: 'reviewEnded' }),
  rule('reviewBetter', 'hint', { concept: 'reviewBetter' }),
  ...topics('movePlayed', 'praise', {
    'wins piece': 'material',
    castles: 'castled',
    skewers: 'tactic',
    'discovers check': 'tactic',
    'passed pawn': 'passedPawn',
    'open file': 'file',
  }),
  ...topics('movePlayed', 'strategy', {
    opening: 'opening',
    'slip loose piece': 'hanging',
    'slip king': 'king',
    'gift escape': 'king',
    'slip opening': 'development',
    'plan develop': 'development',
    'plan finish developing': 'development',
    'plan castle': 'castle',
    'plan king walk': 'endgame',
    'plan simplify': 'trade',
    'plan open file': 'file',
    'plan push passed pawn': 'passedPawn',
    'plan stop passed pawn': 'passedPawn',
  }),
  rule('missed', 'strategy', { concept: 'movePlayed', mistake: true }),
  rule('start', 'start', { concept: 'gameStarted' }),
  rule('finish', 'ending', { concept: 'gameEnded' }),
  rule('win', 'ending', { concept: 'gameEnded', outcome: 'win' }),
  rule('lose', 'ending', { concept: 'gameEnded', outcome: 'lose' }),
  rule('lose', 'ending', { concept: 'gameEnded', outcome: 'resign' }),
  rule('draw', 'ending', { concept: 'gameEnded', outcome: 'draw' }),
  rule('timeout', 'ending', { concept: 'gameEnded', outcome: 'time-expired' }),
  rule('pack', 'ending', { concept: 'puzzleSolved', packComplete: true }, 3),
  rule('puzzle', 'solve', { concept: 'puzzleSolved' }),
  rule('sequence', 'solve', { concept: 'puzzleSolved', multipleMoves: true }),
  rule(
    'solvedAfterRetry',
    'solve',
    { concept: 'puzzleSolved', retried: true },
    2
  ),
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
  rule('strong', 'praise', {
    concept: 'movePlayed',
    ownMove: true,
    strong: true,
  }),
  rule(
    'fork',
    'praise',
    { concept: 'movePlayed', ownMove: true, topic: 'forks' },
    1
  ),
  rule(
    'pin',
    'praise',
    { concept: 'movePlayed', ownMove: true, topic: 'pins' },
    1
  ),
  rule(
    'promotion',
    'praise',
    { concept: 'movePlayed', ownMove: true, topic: 'promotes' },
    1
  ),
  rule(
    'doubleCheck',
    'praise',
    { concept: 'movePlayed', ownMove: true, topic: 'double check' },
    1
  ),
  rule('recovery', 'praise', { concept: 'movePlayed', topic: 'recovered' }),
  rule('foundHint', 'praise', { concept: 'movePlayed', topic: 'found hint' }),
  rule(
    'mateThreat',
    'tactic',
    { concept: 'movePlayed', viewerToMove: true, topic: 'threat mate' },
    2
  ),
  rule(
    'threat',
    'tactic',
    { concept: 'movePlayed', viewerToMove: true, topic: 'threat' },
    2
  ),
  rule(
    'mateChance',
    'tactic',
    { concept: 'movePlayed', viewerToMove: true, topic: 'gift mate' },
    2
  ),
  rule(
    'winningCapture',
    'tactic',
    { concept: 'movePlayed', viewerToMove: true, topic: 'gift piece' },
    2
  ),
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
  rule('reviewStrong', 'review', {
    concept: 'moveReviewed',
    perspective: 'player',
    mistake: false,
  }),
  rule('reviewAlternative', 'review', {
    concept: 'moveReviewed',
    perspective: 'player',
    mistake: true,
  }),
  rule('reviewCapture', 'review', {
    concept: 'moveReviewed',
    perspective: 'player',
    mistake: true,
    missedCapture: true,
  }),
  rule(
    'reviewMate',
    'review',
    {
      concept: 'moveReviewed',
      perspective: 'player',
      mistake: true,
      missedMate: true,
    },
    1
  ),
];

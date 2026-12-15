export const pongBoard = {
  paddleCenter: [
    'Reset to the middle between hits.',
    'From the center you can reach both corners.',
    'Watch the first bounce, then move.',
    'Level game. Stay patient.',
    'Track where the ball will land, not where it is.',
    'Middle of the court. Stay ready.',
  ],
  paddleRally: [
    'Long rally. Stay smooth.',
    'The ball is getting faster. Move early.',
    'Small moves. Let the ball come to you.',
    'Keep it going. Clean contact.',
  ],
  paddleAhead: [
    'You lead. Keep the same rhythm.',
    'In front. Back to center and stay ready.',
    'Edge hits send sharper angles.',
    'Good point. Do it again.',
    'Ahead. Do not rush the next return.',
  ],
  paddleBehind: [
    'One point at a time.',
    'Reset in the middle and breathe.',
    'Meet the ball with the middle of the paddle.',
    'Move a little earlier on the next one.',
    'Plenty of time. Win this rally.',
    'Reset. The comeback starts now.',
  ],
  paddleMatch: [
    'Match point. Steady hands.',
    'This rally can decide it.',
    'Big point. Clean, simple returns.',
    'Stay calm. One rally at a time.',
  ],
} as const;

export const pongMoments = {
  pongStart: [
    'Stay centered and watch the angles.',
    'First to the target wins. Return everything.',
    'Edges of the paddle make sharp angles.',
    'Ready paddle. Here comes the serve.',
    'Watch the ball, not the paddle.',
    'Center position. Quick feet.',
  ],
  pongWin: [
    'Match won. Steady returns all the way.',
    'You took the match. Good reflexes.',
    'Game over, and it is yours.',
    'Nice match. Those angles worked.',
    'You won the match. Sharp returns.',
    'Match point converted. Nice.',
  ],
  pongLose: [
    'They took the match. Rematch?',
    'Close rallies. Try moving a touch earlier.',
    'Not this one. Center up and go again.',
    'They edged it. Go again?',
    'Fast rallies. You kept up for a long time.',
  ],
  pongIdle: [
    'Ready when you are.',
    'Paddle up. The next point is waiting.',
    'Move to the middle and get set.',
    'Your serve is waiting.',
    'Take a breath. Ready for the next point?',
  ],
} as const;

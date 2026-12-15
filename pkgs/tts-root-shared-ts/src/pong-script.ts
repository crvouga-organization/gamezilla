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
    'Match point, keep it smooth and easy.',
    'This rally could wrap up the match.',
    'Big point here, nice and simple returns.',
    'Stay relaxed, just one rally at a time.',
  ],
} as const;

export const pongMoments = {
  pongStart: [
    'Stay centered and have fun with the angles.',
    'First to the target wins, keep returning it.',
    'Paddle edges send some fun sharp angles.',
    'Paddle ready, here comes the opening serve.',
    'Keep your eyes on the ball, nice and loose.',
    'Hang near center so you can reach everything.',
  ],
  pongWin: [
    'Match won, super steady returns all game.',
    'You took the match, awesome reflexes out there.',
    'Match over, and that one is all yours.',
    'Fun match, those paddle angles worked nicely.',
    'You won the match, really clean returns.',
    'Match point sealed, smooth finish.',
  ],
  pongLose: [
    'They took that match, ready for a rematch?',
    'Super close rallies, try sliding a touch earlier.',
    'Not this round, center up and go again.',
    'They just edged it out, want another go?',
    'Wild rallies, you hung right in there.',
  ],
  pongIdle: [
    'Ready whenever you want to serve.',
    'Paddle up, the next point is ready.',
    'Slide back to the middle whenever you like.',
    'Your serve is waiting when you are ready.',
    'Take a breather, ready for the next rally?',
  ],
} as const;

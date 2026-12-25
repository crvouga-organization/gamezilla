export const pongBoard = {
  paddleRally: [
    'Long rally. Stay smooth and track early.',
    'Speed is building. Move early toward the angle.',
    'Stay calm and meet the ball cleanly.',
  ],
  paddleMatch: [
    'Match point. Keep your returns calm and steady.',
    'This rally could wrap up the match.',
    'Stay relaxed and focus on clean contact.',
  ],
} as const;

export const pongMoments = {
  pongStart: [
    'Stay centered between shots to cover both corners.',
    'Read the bounce early and keep returns steady.',
    'Paddle edges give sharper angles. Have a great match.',
  ],
  pongWin: [
    'Match won. Steady returns from start to finish.',
    'Great reflexes. You sealed the match cleanly.',
    'Well played. Those angles worked nicely.',
  ],
  pongLose: [
    'They edged out that match. Ready for another?',
    'Fast rallies. Sliding a touch earlier helps.',
    'Tough round. Center up for the next one.',
  ],
  pongIdle: [
    'Ready to serve whenever you are.',
    'Settle near the middle before serving.',
    'Take a breather before the next rally.',
  ],
} as const;

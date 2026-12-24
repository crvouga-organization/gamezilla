export const wordTilesBoard = {
  wordStart: [
    'Cover the center star to double your opener.',
    'Start through the center and keep balanced letters.',
    'Play off the center star with clean vowels.',
  ],
  wordEndgame: [
    'Bag is empty. Play your highest tiles soon.',
    'Go out first before leftover tiles cost points.',
    'Plan your final turns to clear your rack.',
  ],
  wordStall: [
    'Too many scoreless turns will end the game.',
    'Any short word keeps the board moving.',
    'Try a quick two-letter hook to score.',
  ],
} as const;

export const wordTilesMoments = {
  wordTilesStart: [
    'Start at the center and aim for crossings.',
    'Build words that hook cleanly for double points.',
    'Balance vowels and consonants as you go.',
  ],
  wordTilesCrowdStart: [
    'Crowded board. Grab open bonus squares early.',
    'More players means tighter lanes. Stay flexible.',
    'Watch what open bonuses your play leaves behind.',
  ],
  wordTilesWin: [
    'Highest score. Great word building all game.',
    'Your crossings and rack balance paid off.',
    'Top score at the table. Well played.',
  ],
  wordTilesLose: [
    'They edged out the score this round.',
    'Close on points. Bonus squares made the difference.',
    'Tough rack draw. Ready for another round?',
  ],
  wordTilesDraw: [
    'Dead even on points. A rare tie.',
    'Exact same score at the end. Well played.',
    'Level on words all the way through.',
  ],
  wordTilesIdle: [
    'Check if one letter hooks onto two words.',
    'Look for an open bonus square within reach.',
    'Even a short crossing word scores cleanly.',
  ],
} as const;

export const connectFourBoard = {
  discWin: [
    'You have four in a row right here.',
    'One drop finishes the game. Spot the gap.',
    "You've got a winning line on the board.",
  ],
  discBlock: [
    'Careful. They have three in a row there.',
    'Block their winning column before anything else.',
    'Their next drop wins unless you cover it.',
  ],
  discFork: [
    'One drop creates two winning threats at once.',
    "Look for a fork. They can't stop both.",
    'Set up two winning spots at the same time.',
  ],
} as const;

export const connectFourMoments = {
  connectFourStart: [
    'Start near the center to build multiple lines.',
    'Control the middle column and watch diagonals.',
    'First to four wins. Keep an eye on theirs.',
  ],
  connectFourWin: [
    'Four in a row. Clean setup all game.',
    'You lined up the threat and closed it.',
    'Connected four. Sharp play from start to finish.',
  ],
  connectFourLose: [
    'They found four first. Check it in review.',
    'That diagonal sneaked through. Good effort.',
    'Close match. Ready for another round?',
  ],
  connectFourDraw: [
    'Full board with no four. Solid defending.',
    'Every column filled. Well-fought draw.',
    'Even match all the way to the top.',
  ],
  connectFourIdle: [
    'Scan the diagonals before you drop.',
    'See which column sets up your next threat.',
    'Check the square above your drop first.',
  ],
} as const;

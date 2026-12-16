export const reviewFlow = {
  reviewStart: [
    "Step through and I'll walk you through it.",
    "Let's look at the key moments together.",
    'Walk through the game to spot where it turned.',
  ],
  report: [
    "Here's how the whole game unfolded.",
    'The key turning points are marked below.',
    'Pick any highlighted move to review it closely.',
  ],
  reviewEnd: [
    'Great review. Carry one takeaway forward.',
    'A clear lesson makes the next game sharper.',
    'Ready for another match whenever you are.',
  ],
  review: [
    'Stepping through. Notice how the threats shift here.',
    'Good place to compare your top options.',
    'Watch how both sides coordinate after this move.',
  ],
  reviewStrong: [
    'Strong move. That keeps you right on track.',
    'Clean choice. Your pieces work well together.',
    'Accurate play that builds real pressure.',
  ],
  reviewAlternative: [
    'A stronger option was available on this turn.',
    'There was a cleaner move to keep the edge.',
    'This is where another plan works even better.',
  ],
  reviewCapture: [
    'There was a winning capture open here.',
    'A loose piece could be won on this turn.',
    'Check the captures available before moving.',
  ],
  reviewMate: [
    'Checkmate was on the board here.',
    'A forcing checkmate wrapped the game up.',
    'Their king had no escape from checks here.',
  ],
  reviewOpponent: [
    'Watch how their move shifts the balance.',
    'See what their piece threatens after this.',
    'Look at how you can answer this pressure.',
  ],
  reviewLoose: [
    'They left a piece undefended on this move.',
    'An opening appeared right after that slip.',
    'That move gave you a clean tactical target.',
  ],
  reviewBetter: [
    'Compare this line with what was played.',
    'This alternative keeps much cleaner control.',
    'Notice how this move changes the threats.',
  ],
  puzzleReview: [
    "You're looking back. Return to the latest move.",
    'Notice how this forcing move limits their replies.',
    'Check how the tactical pieces work together.',
  ],
  puzzleReviewStart: [
    "Let's step cleanly through the solution.",
    'See how the opening move forces the rest.',
    'Step through each move at your own pace.',
  ],
  puzzleReviewEnd: [
    'Keep this pattern in mind for live games.',
    'Nice review. That motif comes up often.',
    'Clean finish. Ready for the next puzzle?',
  ],
} as const;

export const reviewBoards = {
  reviewFour: [
    'A winning four was open right here.',
    'Look for the column that completes four.',
    'That drop wins immediately on the board.',
  ],
  reviewBlock: [
    'They threatened four here. Blocking was essential.',
    'Closing their three-in-a-row keeps you safe.',
    'A timely block stops their immediate win.',
  ],
  reviewFork: [
    'One drop created two winning threats at once.',
    'Double threats leave the defender no escape.',
    'Setting up two threats wins the line.',
  ],
  reviewFleet: [
    'Notice where ships could still fit on the grid.',
    'Each miss narrows down the remaining open water.',
    'Use the remaining ship lengths to guide shots.',
  ],
  reviewHits: [
    'Following a line of hits finishes ships faster.',
    'Check both ends once two hits align.',
    'Probe beside an isolated hit to find direction.',
  ],
  reviewTrick: [
    'Staying under points keeps your score down.',
    'Ducking costly tricks protects your hand.',
    'Watch who holds the high cards left.',
  ],
  reviewSuits: [
    'Tracking voids helps you avoid taking points.',
    'Remember who ran out of each suit early.',
    'Short suits let you shed dangerous cards.',
  ],
  reviewRoute: [
    'Counting shortest paths shows who leads the race.',
    'Look for pawn jumps that save a step.',
    'Direct steps often beat early detours.',
  ],
  reviewWall: [
    'The best walls add more steps for them.',
    'Compare the detour lengths before placing walls.',
    'Save a wall or two for the endgame.',
  ],
  reviewWords: [
    'Crossing words score in both directions at once.',
    'Look for open bonus squares beside existing letters.',
    'Short smart plays keep the score moving.',
  ],
  reviewRack: [
    'Clearing heavy tiles early prevents late penalties.',
    'Balancing vowels and consonants keeps options open.',
    'Plan ahead to empty your rack cleanly.',
  ],
  reviewPaddle: [
    'Returning to center covers both corners smoothly.',
    'Reading the bounce early keeps rallies steady.',
    'Clean center contact handles fast speeds best.',
  ],
  reviewTrail: [
    'Leaving an open exit prevents getting boxed in.',
    'Wider turns preserve space for late rounds.',
    'Watch opposing trails before committing to lanes.',
  ],
} as const;

export const puzzleMistakes = {
  evadeCheck: [
    "You're in check. Deal with that first.",
    'Your king is in check. Get out safely.',
    'Move, block, or capture the checking piece.',
  ],
  allowFork: [
    'That allows a knight fork on your pieces.',
    'Watch their knight hitting two targets at once.',
    'Check their knight jumps before you commit.',
  ],
  missedMateLine: [
    "There's a checkmate here. Can you find it?",
    'You can end this now. Check their king.',
    'Their king is trapped. Find the mate.',
  ],
} as const;

export const reflectionScript = {
  ...reviewFlow,
  ...reviewBoards,
  ...puzzleMistakes,
} as const;

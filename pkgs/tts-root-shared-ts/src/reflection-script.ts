export const reviewFlow = {
  reviewStart: [
    'Let us find the moment that mattered.',
    'Try to predict each move before it appears.',
    'Step through and look for the turning point.',
    'What was your plan going in?',
  ],
  report: [
    'Here is how the game went.',
    'The key moments are marked.',
    'Pick a highlighted move to study.',
    'Do the numbers match how it felt?',
  ],
  reviewEnd: [
    'One lesson from this game?',
    'Which move would you change?',
    'Take one idea into the next game.',
  ],
  review: [
    'What changed with this move?',
    'What would you play here?',
    'Pause here. What is the threat?',
    'Compare this with the move before.',
    'What was the idea behind this one?',
  ],
  reviewStrong: [
    'Good move here. Why does it work?',
    'This one was strong. What did you see?',
    'Worth remembering. What made it good?',
  ],
  reviewAlternative: [
    'A better move was here. Can you find it?',
    'Try a different move in this spot.',
    'What else was worth a look?',
    'Here is where the game could have changed.',
  ],
  reviewCapture: [
    'Something was free to take here.',
    'Which capture did you miss?',
    'Look for the loose piece.',
  ],
  reviewMate: [
    'You had mate here. Spot it?',
    'A checkmate was available. Try every check.',
    'The game could have ended here.',
  ],
  reviewOpponent: [
    'What was their idea here?',
    'How would you answer this move?',
    'Their move. What does it threaten?',
  ],
  reviewLoose: [
    'They left a piece undefended here.',
    'What was yours for the taking?',
    'Which piece could you have won?',
  ],
  reviewBetter: [
    'Compare this with what was played.',
    'This alternative keeps more options.',
    'See how this idea changes the position.',
  ],
  puzzleReview: [
    'Why does this step work?',
    'What did that move force?',
    'Could another order work?',
    'Predict the next step.',
  ],
  puzzleReviewStart: [
    'Let us walk through the solution.',
    'Watch how the first move forces the rest.',
    'Step through it at your own pace.',
  ],
  puzzleReviewEnd: [
    'Which step was the key?',
    'Could you solve it again without help?',
    'Remember this pattern. It comes back.',
  ],
} as const;

export const reviewBoards = {
  reviewCenter: [
    'How many lines ran through the center?',
    'Who controlled the middle column here?',
    'See how center discs reach more lines.',
    'Did the center help here?',
  ],
  reviewFour: [
    'A four was available here. Find it.',
    'Which drop wins on this board?',
    'The winning line was right there.',
    'Can you find the four now?',
  ],
  reviewBlock: [
    'They threatened four here. Where?',
    'Which drop had to be blocked?',
    'This was the moment to defend.',
    'What needed blocking here?',
  ],
  reviewBuild: [
    'What did this drop set up?',
    'Which square sits above this disc?',
    'Did this drop help them next?',
    'What was this drop building?',
  ],
  reviewFork: [
    'Two threats were possible here.',
    'Where could one drop make two wins?',
    'Look for the double threat.',
    'Spot the drop that threatens twice.',
  ],
  reviewFleet: [
    'Where could ships still fit here?',
    'Which squares were already ruled out?',
    'What did the misses tell you?',
    'Where would you shoot here?',
  ],
  reviewHits: [
    'Which way did those hits point?',
    'Where did that ship end?',
    'Did you follow the line of hits?',
    'Which square finishes that ship?',
  ],
  reviewTrick: [
    'Who was winning this trick?',
    'Could you have played under it?',
    'Which card took the points?',
    'Was there a safer card to play?',
  ],
  reviewSuits: [
    'Which suit were you short in?',
    'What did the pass set up?',
    'Who was out of which suit?',
    'Which suit caused trouble?',
  ],
  reviewRoute: [
    'Count both paths at this point.',
    'Who was ahead in the race here?',
    'Was there a shorter route?',
    'Which route was really shortest?',
  ],
  reviewWall: [
    'How many steps did this wall add?',
    'Did the wall cost them more than you?',
    'Was a wall worth it here?',
    'Was there a better wall?',
  ],
  reviewWords: [
    'Where else could that word go?',
    'Was there a crossing worth more?',
    'Which bonus was within reach?',
    'Was there a higher scoring spot?',
  ],
  reviewRack: [
    'Which tiles were left behind?',
    'Was the rack balanced here?',
    'Could you have gone out sooner?',
    'Which letters held you back?',
  ],
  reviewPaddle: [
    'Where did the ball change direction?',
    'Where was your paddle when it passed?',
    'Could you have read that bounce earlier?',
    'Where should your paddle have been?',
  ],
  reviewTrail: [
    'Where was the last open exit?',
    'Which turn closed the space?',
    'Where did the room run out?',
    'Where was the safer turn?',
  ],
} as const;

export const puzzleMistakes = {
  evadeCheck: [
    'You are in check. Deal with that first.',
    'Move, block, or capture the checker.',
    'The king must escape check.',
  ],
  allowFork: [
    'That allows a knight fork.',
    'Watch their knight. It hits two pieces.',
    'A fork is waiting after that move.',
  ],
  missedMateLine: [
    'There was mate. Try the checks.',
    'Look for a finishing check.',
    'Their king is trapped. Find the mate.',
  ],
} as const;

export const reflectionScript = {
  ...reviewFlow,
  ...reviewBoards,
  ...puzzleMistakes,
} as const;

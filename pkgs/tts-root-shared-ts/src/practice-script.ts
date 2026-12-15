export const puzzleStarts = {
  puzzleStart: [
    'What has to happen first?',
    'Picture the finished board.',
    'Find the most constrained piece.',
    'Look before you move.',
    'Start where you have the fewest choices.',
  ],
  chessPuzzle: [
    'Checks, captures, threats. In that order.',
    'What did their last move leave open?',
    'Look for a forcing move.',
    'Find the undefended piece.',
    'Where is their king weakest?',
    'Work out their best reply too.',
  ],
  discPuzzle: [
    'Find the drop that leaves them no answer.',
    'Count every threat on the board.',
    'Which drop makes two threats?',
    'Look for the forcing sequence.',
  ],
  linkPuzzle: [
    'Start with the pair that has one route.',
    'Edges and corners first.',
    'Every cell must be filled.',
    'Which pair is most boxed in?',
    'Run paths along the walls.',
  ],
  cratePuzzle: [
    'Crates only push. They never pull.',
    'Plan the last push first.',
    'Keep crates out of corners.',
    'Which goal is hardest to reach?',
    'Work backward from the goals.',
  ],
  tilePuzzle: [
    'Find the word that uses the most tiles.',
    'Look for letters that hook together.',
    'Can one word score twice?',
    'Try the awkward letters first.',
  ],
  pathPuzzle: [
    'Count both shortest paths first.',
    'Which wall costs them the most?',
    'Find the move that wins the race.',
  ],
} as const;

export const puzzleProgressLines = {
  puzzleProgress: [
    'Good. Keep going.',
    'That is part of it.',
    'Right track. What comes next?',
    'Good step. Now the follow-up.',
    'That works. Do not stop now.',
  ],
} as const;

export const puzzleSetbacks = {
  struggle: [
    'This one is tricky. Take your time.',
    'Tough puzzle. Misses are part of it.',
    'No rush. Look at it fresh.',
    'Hard ones take a few tries.',
    'Breathe. Then try a new idea.',
    'Stay with it. You are learning it.',
  ],
  stuck: [
    'Want a nudge? The hint is right here.',
    'No shame in a hint. It is here.',
    'A hint could get you moving. Right here.',
    'Try the hint. The solve is still yours.',
  ],
  wrong: [
    'Not quite. What did that miss?',
    'Close. Try another idea.',
    'That does not work yet. Look again.',
    'Not that one. What else is forcing?',
    'Almost. Check their best reply.',
    'Not this one. Look for a stronger move.',
  ],
} as const;

export const puzzleHelp = {
  puzzleHint: [
    'Here is a clue.',
    'Start from what lights up.',
    'This should get you moving.',
    'Use the clue and look again.',
  ],
  solution: [
    'Here is the solution. Watch each step.',
    'Follow the line one move at a time.',
    'See how each move sets up the next.',
  ],
} as const;

export const puzzleSolves = {
  puzzle: [
    'Solved.',
    'That is it.',
    'Puzzle complete.',
    'Found it.',
    'Correct.',
    'Exactly that.',
    'There it is.',
    'Well solved.',
  ],
  chessSolved: [
    'That is the tactic.',
    'Forced and correct. Well calculated.',
    'You saw the whole idea.',
    'Clean solution.',
    'That combination works.',
    'You found the forcing line.',
  ],
  discSolved: [
    'They had no answer to that.',
    'Forced win found.',
    'Every drop counted.',
    'That drop left them helpless.',
    'Puzzle cracked.',
  ],
  linkSolved: [
    'Every pair linked, every cell filled.',
    'All connected. Nicely routed.',
    'A perfect fit.',
    'Full board, no crossings.',
    'Every path fits.',
  ],
  crateSolved: [
    'Every crate home.',
    'All crates placed. Good planning.',
    'Warehouse sorted.',
    'Every crate where it belongs.',
    'Clean pushing.',
  ],
  tileSolved: [
    'Great word.',
    'That word does it.',
    'Tiles well used.',
    'The letters found their spot.',
    'Word puzzle solved.',
  ],
  pathSolved: [
    'Race won. Good routing.',
    'That wall timing was perfect.',
    'Shortest path found.',
    'Smart wall work.',
    'The route was yours.',
  ],
  sequence: [
    'You saw the whole sequence.',
    'Each move set up the next.',
    'That full line held together.',
    'You calculated it all the way.',
  ],
  solvedAfterRetry: [
    'You stuck with it. Well earned.',
    'That was a hard one. You got there.',
    'Persistence paid off.',
    'You worked it out yourself.',
    'Every miss taught you something. Solved.',
  ],
  guided: [
    'You took the hint and finished it.',
    'Hint used well. Solved.',
    'The clue was enough. Nice.',
  ],
  pack: [
    'Whole pack solved. Nicely done.',
    'That is every puzzle in the set.',
    'Pack complete. Try a harder one?',
  ],
} as const;

export const lessonLines = {
  lessonStart: [
    'Here is the idea. Try it on the board.',
    'Watch the goal, then make your move.',
    'Let us practice this one.',
    'One idea, one board. Give it a go.',
    'A new skill. Let us try it.',
  ],
  challenge: [
    'Your turn. No help this time.',
    'Show me what you learned.',
    'Try this one on your own.',
    'Challenge time.',
  ],
  lessonHint: [
    'A clue for you.',
    'The hint points the way.',
    'Use this to plan your move.',
  ],
  retry: [
    'Not quite. Read the goal again.',
    'Try a different move.',
    'Close. One more look.',
    'What else could work here?',
  ],
  lesson: [
    'Lesson done.',
    'You have got it.',
    'That is the idea.',
    'Well learned.',
    'Skill learned.',
  ],
  course: [
    'Course complete. Well done.',
    'Every lesson finished.',
    'You worked through the whole course.',
  ],
} as const;

export const practiceScript = {
  ...puzzleStarts,
  ...puzzleProgressLines,
  ...puzzleSetbacks,
  ...puzzleHelp,
  ...puzzleSolves,
  ...lessonLines,
} as const;

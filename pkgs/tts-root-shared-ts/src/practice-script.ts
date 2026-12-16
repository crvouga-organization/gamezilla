export const puzzleStarts = {
  puzzleStart: [
    'Take a calm look. What has to happen first?',
    'Look for the move that forces their hand.',
    'Start where they have the fewest replies.',
    'Check every forcing move before you decide.',
  ],
  chessPuzzle: [
    "What's the strongest move here? Take your time.",
    'Start with the checks and captures.',
    'Something good is hiding here.',
    'Which of their pieces is in trouble?',
    "Look for the move they'd least like to see.",
  ],
  discPuzzle: [
    'Find the drop that leaves them no answer.',
    'Count every threat across the columns.',
    'Look for one drop making two threats.',
  ],
  linkPuzzle: [
    'Start with the pair that has one path.',
    'Work along the edges and corners first.',
    'Look for the most boxed-in pair first.',
  ],
  cratePuzzle: [
    'Plan the last push backward from the goals.',
    'Keep every crate clear of dead corners.',
    'Start with the hardest goal to reach.',
  ],
  tilePuzzle: [
    'Find a play that uses your awkward letters.',
    'Look for a crossing spot that scores twice.',
    'Check which bonus square stays open.',
  ],
  pathPuzzle: [
    'Count both shortest paths before placing walls.',
    'Find the wall that costs them the most steps.',
    'Look for the move that wins the race.',
  ],
} as const;

export const puzzleProgressLines = {
  puzzleProgress: [
    'Right so far. Keep that line going.',
    "That's the idea. Now find the follow-up.",
    'Clean move. Now finish the sequence.',
  ],
} as const;

export const puzzleSetbacks = {
  struggle: [
    'Tricky puzzle. Taking a few tries is normal.',
    'Step back for a second and look fresh.',
    'No rush. Check how they respond first.',
    "Stay with it. You're getting closer.",
  ],
  stuck: [
    'Want a small clue? Tap Hint anytime.',
    'A quick hint might open up the line.',
    'Feel free to use a hint when ready.',
  ],
  wrong: [
    "Not that one. What's their best answer to it?",
    "Good thought, but there's something stronger.",
    'Not quite. Try a check or a capture.',
    'Close. Have another look at the whole board.',
  ],
} as const;

export const puzzleHelp = {
  puzzleHint: [
    'Start with the highlighted piece on the board.',
    'Here is a small clue to get moving.',
    'Use this highlight to find the forcing move.',
  ],
  solution: [
    "Here's the answer. Step through to see why.",
    'Follow the line one move at a time.',
    'See how each move sets up the next.',
  ],
} as const;

export const puzzleSolves = {
  puzzle: [
    'Solved. Well played.',
    "That's it. You saw the whole line.",
    'Got it. Nicely done.',
    'Clean solve. On to the next one.',
  ],
  chessSolved: [
    'Nice eye. That tactic works cleanly.',
    'Cleanly calculated. Right down the forcing line.',
    'You spotted the whole combination.',
    'Sharp tactic. Well solved.',
  ],
  discSolved: [
    'They had no answer to that drop.',
    'Clean forced win. Nicely spotted.',
    'That drop sealed the line completely.',
  ],
  linkSolved: [
    'Every pair linked cleanly across the board.',
    'Clean routing with zero crossings.',
    'All connected smoothly. Well solved.',
  ],
  crateSolved: [
    'Every crate parked right on target.',
    'Smart planning from start to finish.',
    'Warehouse all tidy. Clean pushing.',
  ],
  tileSolved: [
    'Great word. Smart way to use those tiles.',
    'Clean placement. That scored nicely.',
    'Nicely spotted across those letters.',
  ],
  pathSolved: [
    'Race won. Smart wall timing there.',
    'Shortest route found. Clean work.',
    'Great routing to seal the finish.',
  ],
  sequence: [
    'You saw the whole sequence from start to finish.',
    'Every step flowed smoothly into the next.',
    'Clean calculation all the way through.',
  ],
  solvedAfterRetry: [
    'Way to stick with it. Cleanly solved.',
    'Persistence paid off on a tricky one.',
    'You worked that out cleanly in the end.',
  ],
  guided: [
    'Good use of the clue. Nicely solved.',
    'Just needed a quick nudge. Well done.',
    'You took the hint and nailed the line.',
  ],
  pack: [
    'Whole pack complete. Nicely done.',
    "That's every puzzle in this set cleared.",
    'Pack finished. Ready for the next challenge?',
  ],
} as const;

export const lessonLines = {
  lessonStart: [
    "Let's walk through this idea together.",
    'Check the goal and try your first move.',
    'Take a look at how this pattern works.',
  ],
  challenge: [
    'Your turn. Try solving this one solo.',
    "Let's put that new idea into practice.",
    'Give this round a try on your own.',
  ],
  lessonHint: [
    'Here is a gentle clue for this step.',
    'Follow the guide to see the idea.',
    'Use this hint to plan the next move.',
  ],
  retry: [
    'Not quite. Take another look at the goal.',
    'Close. Give another move a try.',
    'Check what else could work here.',
  ],
  lesson: [
    'Lesson complete. Clean work.',
    "You've got the hang of this pattern.",
    'Nicely learned. Ready for the next step.',
  ],
  course: [
    'Course complete. Great work all the way through.',
    "That's every lesson finished. Nicely done.",
    'You mastered the whole set. Well played.',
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

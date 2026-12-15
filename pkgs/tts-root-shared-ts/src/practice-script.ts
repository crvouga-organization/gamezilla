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
    'Nice step, keep that rolling.',
    'Ooh, that is part of it.',
    'Right on track, what comes next?',
    'Smooth move, now for the follow-up.',
    'That works nicely, keep it going.',
  ],
} as const;

export const puzzleSetbacks = {
  struggle: [
    'This one is a little sneaky, take your time.',
    'Tricky puzzle, a few tries is totally normal.',
    'No rush at all, look at it fresh.',
    'The fun ones usually take a couple tries.',
    'Take a breath and try a new angle.',
    'Stick with it, you are getting warmer.',
  ],
  stuck: [
    'Want a small nudge? The hint is right here.',
    'Zero shame in a hint, it is right here.',
    'A quick clue might unlock it, right here.',
    'Try a hint if you like, the solve is yours.',
  ],
  wrong: [
    'Not quite that one, what did it miss?',
    'Ooh, close, try another idea.',
    'That does not quite do it, take another look.',
    'Not that move, what else looks forcing?',
    'Almost there, check how they reply.',
    'Hmm, not this one, try another angle.',
  ],
} as const;

export const puzzleHelp = {
  puzzleHint: [
    'Here is a little clue for you.',
    'Start from what lights up on the board.',
    'This nudge should help get things moving.',
    'Take that clue and give it another look.',
  ],
  solution: [
    'Here is how it works, watch each step.',
    'Let us follow the line one move at a time.',
    'See how each move sets up the next.',
  ],
} as const;

export const puzzleSolves = {
  puzzle: [
    'Hey, nicely solved.',
    'Ooh, that is the one.',
    'Clean solve, puzzle complete.',
    'You found it, nicely done.',
    'Spot on, that did the trick.',
    'Exactly right, smooth work.',
    'There it is, clean finish.',
    'Well solved, that was neat.',
  ],
  chessSolved: [
    'Ooh, that is the tactic, nice eye.',
    'Forced and clean, really well calculated.',
    'You saw the whole idea, nice.',
    'Such a clean chess solution.',
    'That little combination worked like a charm.',
    'You spotted the forcing line right away.',
  ],
  discSolved: [
    'They had zero answer to that drop.',
    'Clean forced win, nicely spotted.',
    'Every single drop lined up nicely.',
    'That drop wrapped the whole thing up.',
    'Puzzle cracked, nice connect four vision.',
  ],
  linkSolved: [
    'Every pair linked and every cell filled, so satisfying.',
    'All connected, that routing looks super clean.',
    'Like puzzle pieces snapping into place.',
    'Full board with zero crossings, nice.',
    'Every path fits together cleanly.',
  ],
  crateSolved: [
    'Every crate right where it belongs.',
    'All crates parked, really smart planning.',
    'Warehouse all tidy, nice pushing.',
    'Every single crate made it home.',
    'Clean warehouse work, well planned.',
  ],
  tileSolved: [
    'Ooh, what a great word.',
    'That word did the trick nicely.',
    'Smart way to use those tiles.',
    'Those letters found the sweet spot.',
    'Word puzzle solved, nice vocabulary.',
  ],
  pathSolved: [
    'Race won, really clever routing.',
    'That wall timing was spot on.',
    'Shortest path found, smooth work.',
    'Smart wall work to seal the route.',
    'That route was all yours.',
  ],
  sequence: [
    'You saw the whole sequence from start to finish.',
    'Each step flowed right into the next.',
    'That whole line held together nicely.',
    'You read it all the way through.',
  ],
  solvedAfterRetry: [
    'You stuck with it, that feels good.',
    'That was a tricky one, and you got it.',
    'Persistence paid off nicely there.',
    'You worked it all out yourself.',
    'Those tries paid off, cleanly solved.',
  ],
  guided: [
    'You took the hint and ran with it.',
    'Good use of the clue, nicely solved.',
    'Just needed a tiny nudge, nice.',
  ],
  pack: [
    'Whole pack cleared, nicely done.',
    'That is every single puzzle in the set.',
    'Pack complete, ready for a new challenge?',
  ],
} as const;

export const lessonLines = {
  lessonStart: [
    'Here is a neat idea, give it a try.',
    'Check out the goal, then play around with it.',
    'Let us practice this one together.',
    'One simple idea, go ahead and try it.',
    'Fun new trick to try out on the board.',
  ],
  challenge: [
    'Your turn now, give it a solo try.',
    'Let us see that new trick in action.',
    'Try this one on your own, you got it.',
    'Little challenge round, have fun with it.',
  ],
  lessonHint: [
    'Here is a gentle clue for you.',
    'This little hint points the way.',
    'Use this clue to plan your next move.',
  ],
  retry: [
    'Not quite, take a quick look at the goal.',
    'Give another move a try.',
    'Super close, take one more look.',
    'Hmm, what else could work here?',
  ],
  lesson: [
    'Lesson complete, smooth work.',
    'You have totally got the hang of this.',
    'Yep, that is the whole idea.',
    'Well learned, nice and easy.',
    'New skill unlocked, nicely done.',
  ],
  course: [
    'Whole course finished, awesome job.',
    'Every lesson done and dusted.',
    'You cruised through the whole course, nice.',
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

export const strategyScript = {
  development: [
    'Which piece can help in the center?',
    'Try bringing a new piece into play.',
    'How can your knights and bishops help?',
    'Give your pieces room to work together.',
  ],
  opening: [
    "There's a name for this opening.",
    'What is the plan behind this opening?',
    'Look at how the center is taking shape.',
  ],
  castle: [
    'Is it time to castle?',
    'Could you tuck your king away?',
    'Check whether you can castle safely.',
  ],
  castled: [
    'Castled. Now check the rook.',
    'Your king and rook both moved.',
    'What did castling do for your rook?',
  ],
  king: [
    'How safe is your king?',
    'Check the squares around your king.',
    'Where could your king escape?',
  ],
  endgame: [
    'Can your king help out now?',
    'Look for a way to activate your king.',
    'Which pawn needs help from the king?',
  ],
  passedPawn: [
    'Keep an eye on that passed pawn.',
    'How far can that pawn get?',
    'Count the steps to promotion.',
  ],
  trade: [
    'Which trades would help you?',
    'Can you simplify and keep the lead?',
    'Look for a fair exchange of pieces.',
  ],
  hanging: [
    'Check what you left undefended.',
    'Which piece needs a defender?',
    'What can they take after that move?',
  ],
  missed: [
    'Was there a stronger move?',
    'What did that move overlook?',
    'Think back to your other options.',
    'We can revisit that one in review.',
  ],
  file: [
    'Can a rook use that open file?',
    'Which rook belongs on the open file?',
    'Look down the open file.',
  ],
  tactic: [
    'Look at what your pieces do together.',
    'See how that limits their choices?',
    'That move sets up a threat.',
  ],
  material: [
    'That wins material.',
    'You came out ahead in that exchange.',
    'Nice find. Count the pieces now.',
  ],
} as const;

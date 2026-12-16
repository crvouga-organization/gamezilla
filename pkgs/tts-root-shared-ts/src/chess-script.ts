export const chessMoments = {
  chessStart: [
    'Good to see you. Take your time with this one.',
    "Fresh board. Let's build a steady opening.",
    'Bring your pieces out early and watch the center.',
    'Claim the center and tuck your king away safely.',
    'Look for checks, captures, and threats each turn.',
    'Develop your knights and bishops toward the middle.',
  ],
  chessWin: [
    'Nice win. Your whole plan held together.',
    'Well played. You converted that advantage cleanly.',
    'Great game. Your pieces worked together smoothly.',
    'You stayed in control from start to finish.',
    'Sharp technique. You closed that out nicely.',
  ],
  chessMateWin: [
    'Checkmate. Nowhere left for their king to go.',
    'Checkmate. What a clean finish.',
    'That mating net closed right up. Well played.',
    'Checkmate. Your attack landed right on target.',
  ],
  chessLose: [
    'Tough game. The review will show the turning point.',
    'They broke through first. Ready to check the key move?',
    'Good battle. One idea in review can flip this.',
    'Not this round, though you created real chances.',
    "There's plenty to take from this game in review.",
  ],
  chessMatedLose: [
    'Checkmate. Tough finish after a real fight.',
    "Their attack broke through. Let's spot where it turned.",
    'Their mating attack landed. The review shows the defense.',
  ],
  chessDraw: [
    'A calm draw. Neither side could break through.',
    'Half a point each. Solid chess all around.',
    'Balanced right to the end. Fair draw.',
    'Even at the finish. Good defending.',
  ],
  chessStalemate: [
    'Stalemate. Their king has no legal moves left.',
    'No legal moves and no check. That ends in stalemate.',
    'Watch for stalemate when closing in on a lone king.',
  ],
  chessIdle: [
    'No rush. Scan for checks, captures, and threats.',
    'Look at what their last move just changed.',
    'See which of your pieces wants a better square.',
    'Make sure your key pieces all stay defended.',
  ],
} as const;

export const chessMerits = {
  strong: [
    'Strong move. Nice eye for the position.',
    "That's right where I was looking too.",
    'Spot on. Really sharp choice.',
    'Great find. That was the best move here.',
    'You found the strongest idea on the board.',
  ],
  brilliant: [
    'Brilliant sacrifice. And it completely works.',
    'Bold sacrifice. That opens everything up.',
    'A fearless sacrifice, and completely sound.',
    'Incredible find. Not many players spot that sacrifice.',
  ],
  fork: [
    'Nice fork. Two targets hit at once.',
    'One move, two threats. That wins material.',
    "Clean fork. They can't save both pieces.",
    'Classic knight fork. Great tactical vision.',
  ],
  pin: [
    'Strong pin. That piece is stuck in place.',
    'Good pin. Now you can pile pressure onto it.',
    'Pinned down nicely. Now look to attack it again.',
    "They can't move that piece without losing more.",
  ],
  skewer: [
    'Clean skewer. The piece behind it falls next.',
    'Nice skewer right down that open line.',
    'Sharp skewer. When the front piece moves, you win.',
  ],
  discovered: [
    'Great discovered check. The line opened right up.',
    'Clever discovery. Both pieces join the attack.',
    'Moving one piece unleashed the attacker behind it.',
  ],
  doubleCheck: [
    'Double check. Their king has to move.',
    'Two checks at once. Nothing can block both.',
    'Double check. The king is forced to run.',
  ],
  promotion: [
    'Promoted. A brand new queen joins the board.',
    'That pawn marched all the way across.',
    'Promotion complete. Now press your advantage.',
  ],
  material: [
    'Nice catch. You pick up real material.',
    'That trade works cleanly in your favor.',
    'Free material. Great tactical alertness.',
    'You are ahead now. Keep things simple and safe.',
  ],
  castled: [
    'Nice castling. King safe and rook active.',
    'Good timing. Your king has a safe shelter now.',
    'King tucked away. Now your rooks can connect.',
  ],
  passedPawn: [
    'Passed pawn created. Support it down the board.',
    'That pawn has an open lane ahead.',
    'Strong passed pawn. Keep an escort behind it.',
  ],
  seventhRank: [
    'Rook on the seventh rank. Real pressure there.',
    'Your rook broke straight into their back ranks.',
    'Active rook on the seventh. That ties them down.',
  ],
  outpost: [
    'Great knight outpost. No pawn can chase it.',
    'That knight just claimed a permanent square.',
    'Strong central square for your knight.',
  ],
  rookFile: [
    'Rook on the open file. Right where it belongs.',
    'Your rook controls that open file now.',
    'Open file claimed. Consider doubling rooks next.',
  ],
  recovery: [
    'Nice recovery. Back on steady ground.',
    'Calm reply. That stabilizes the position right away.',
    'Good response. You steadied the board nicely.',
    'Smart bounce back after a tricky spot.',
  ],
  foundHint: [
    "That's the one. Nicely spotted.",
    'Yes. You worked out the whole idea.',
    'Exact move. Great follow-through.',
  ],
} as const;

export const chessThreats = {
  mateThreat: [
    "Watch out. They're threatening checkmate on your king.",
    'Checkmate threat here. Defend that key square first.',
    'Your king needs cover right away against mate.',
    'Find the calm defense that stops checkmate.',
  ],
  threat: [
    'Careful. One of your pieces is under attack.',
    "Look closely at what their last move's attacking.",
    'Check which piece of yours needs protection.',
    'They just created a threat. Answer it first.',
    'Pause and check your own pieces before attacking.',
  ],
  mateChance: [
    "There's a checkmate hiding right here.",
    'Their king is exposed. Look at your checks.',
    'One forcing check wraps this up.',
    'Checkmate is on the board. Can you spot it?',
  ],
  winningCapture: [
    "They left a piece undefended. It's yours.",
    'Look closely. One of their pieces is loose.',
    "Check every capture. Something's free to win.",
    'Count the defenders. One piece has no backup.',
  ],
  kingRoom: [
    'They missed their chance. Give your king room.',
    'Close escape. Time to shore up your king.',
    'Good moment to bring defenders near your king.',
  ],
} as const;

export const chessSlips = {
  hanging: [
    'That leaves a piece without enough defense.',
    'Watch out. Something was left undefended there.',
    'Check what that move just stopped guarding.',
    'Pause to count defenders before letting go.',
  ],
  slipFreePiece: [
    'There was a free piece waiting to be taken.',
    'A winning capture slipped by on that turn.',
    'Scan for loose enemy pieces before moving.',
  ],
  slipMissedMate: [
    'There was checkmate there. Check every forcing move.',
    'Checkmate slipped by. Their king had no escape.',
    'A mating line was open. Keep watching their king.',
  ],
  slipAllowedMate: [
    'Careful. That opens the door to checkmate.',
    'Your king just lost its shelter against mate.',
    'Their next move could mate. Look to defend.',
  ],
  slipMissedFork: [
    'There was a fork hiding in that position.',
    'One move could have hit two targets.',
    'Look for knight or pawn squares hitting twice.',
  ],
  slipOpening: [
    'Bring out a new piece before moving one twice.',
    'Early on, focus on developing toward the center.',
    'Hold edge pawns and bring your pieces out.',
  ],
  slipKing: [
    'Careful moving pawns in front of your king.',
    'That weakens the shelter around your king.',
    'Your king becomes a little easier to target.',
  ],
  slipSacrifice: [
    "That sacrifice doesn't quite give enough back.",
    'Check their best reply before giving up material.',
    'Make sure a sacrifice has a clear follow-up.',
  ],
  slipSwing: [
    'That lets them back into the game.',
    'The balance just shifted. Stay sharp on defense.',
    'They have counterplay now. Watch their threats.',
  ],
  missed: [
    'There was a stronger move in that position.',
    "Not quite the best. We'll see why in review.",
    'A cleaner option was available there.',
    'Good thought, though a stronger line was open.',
  ],
} as const;

export const chessPlans = {
  opening: [
    "You're in a named opening now.",
    'Classic book opening. Follow the main plan.',
    'Solid opening setup. Keep developing smoothly.',
  ],
  development: [
    'Bring another minor piece into the game.',
    'Develop your knights and bishops toward the center.',
    'Get all your pieces working before attacking.',
    'Look for the piece that still sits at home.',
  ],
  castle: [
    'Good moment to castle and shelter your king.',
    'Tuck the king away and connect your rooks.',
    'Castle soon before the center opens up.',
  ],
  queenOut: [
    'Your queen is out early. Bring backup out.',
    'Support your queen with knights and bishops.',
    'Keep your queen safe while your pieces develop.',
  ],
  trade: [
    "You're ahead. Clean trades make life simpler.",
    'Fair trades favor you when ahead on material.',
    'Simplify down to an easy winning endgame.',
  ],
  resist: [
    'Behind on material. Keep pieces on the board.',
    'Avoid easy trades and create active counterplay.',
    'Stay active and make them solve problems.',
  ],
  loneKing: [
    'Drive their king cleanly toward the edge.',
    'Use your king to help deliver checkmate.',
    'Leave their king a square to avoid stalemate.',
  ],
  endgame: [
    'Endgame time. Activate your king toward the middle.',
    'Bring your king into play to support pawns.',
    'Kings become strong fighters in the endgame.',
  ],
  pushPawn: [
    'Push that passed pawn with solid support.',
    'Place a rook behind your passed pawn.',
    'Escort your passed pawn down the board.',
  ],
  stopPawn: [
    'Blockade their passed pawn before it rolls.',
    'Put a piece in front of that pawn.',
    'Bring your king over to stop their pawn.',
  ],
  weakPawn: [
    'Target their weak pawn with steady pressure.',
    'Pile attackers onto the pawn without pawn backup.',
    'Isolated pawns make great long-term targets.',
  ],
  file: [
    'Claim that open file with a rook.',
    'Put a rook on the open file.',
    'Open files belong to your heavy pieces.',
  ],
  attackKing: [
    'Their king is still central. Open lines there.',
    'Strike in the center before they can castle.',
    'Bring attackers toward their uncastled king.',
  ],
} as const;

export const chessHints = {
  hint: [
    "Here's a nudge in the right direction.",
    'Take a closer look around this spot.',
    'Start with this piece and trace its moves.',
  ],
  showMove: [
    "Here's the strongest move I see here.",
    "Try this move. It's the cleanest continuation.",
    "This is the move I'd play here.",
  ],
} as const;

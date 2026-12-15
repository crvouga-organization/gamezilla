export const chessMoments = {
  chessStart: [
    'Center, develop, castle. Then attack.',
    'Knights and bishops out early.',
    'Before each move, check what they threaten.',
    'Take the center and get your king safe.',
    'Checks, captures, threats. Every move.',
    'Develop fast and keep your pieces protected.',
    'A fresh board. Play with purpose.',
  ],
  chessWin: [
    'You won. Your plan held together.',
    'Well played. You converted the advantage.',
    'That is the game. Clean technique.',
    'A win. Your pieces worked as a team.',
    'You kept control from start to finish.',
    'Good game. Your attack paid off.',
  ],
  chessMateWin: [
    'Checkmate. Nowhere left for the king.',
    'Mate on the board. Well finished.',
    'You saw the mating net close.',
    'Checkmate. That attack landed.',
  ],
  chessLose: [
    'Tough game. The review shows the turning point.',
    'They got there first. Want to find the key moment?',
    'Losses teach the most. Let us look back.',
    'Not this time. One idea to fix, then go again.',
    'Their pieces got more active. We can fix that.',
    'Keep the game. The lessons are in there.',
  ],
  chessMatedLose: [
    'Checkmate. Painful, but you played it out.',
    'Their attack got through. Let us see how.',
    'Their attack landed. The review can show where.',
  ],
  chessDraw: [
    'A draw. Neither side could break through.',
    'Half a point each. Solid game.',
    'Balanced to the end. A fair draw.',
    'Equal to the end. Good defending.',
    'A draw. Both sides held firm.',
  ],
  chessStalemate: [
    'Stalemate. Their king had no legal move.',
    'No moves but no check. That is a draw.',
    'Stalemate. When winning, leave the king a square.',
  ],
  chessIdle: [
    'Start with checks and captures.',
    'What is their last move aiming at?',
    'Find your least active piece.',
    'Is every piece of yours protected?',
    'Which of their pieces is undefended?',
    'Look for a move that improves your worst piece.',
  ],
} as const;

export const chessMerits = {
  strong: [
    'Strong move.',
    'That is the move I wanted to see.',
    'Exactly right.',
    'Good find. That was the best here.',
    'You picked the strongest option.',
  ],
  brilliant: [
    'Brilliant. Not many would find that.',
    'A real sacrifice, and it works.',
    'Bold and correct. Beautiful.',
    'That sacrifice is the real deal.',
    'Brave and precise.',
  ],
  fork: [
    'A fork. Two pieces hit at once.',
    'One move, two targets.',
    'They cannot save both.',
    'Forked. Collect the loose one next.',
    'Fork. Pick up the free piece next.',
    'A knight fork. Classic.',
  ],
  pin: [
    'Pinned. That piece cannot move freely.',
    'Good pin. Now pile on.',
    'That piece is stuck shielding another.',
    'Pin it, then attack it again.',
    'The pinned piece is frozen. Use that.',
  ],
  skewer: [
    'A skewer. The piece behind is next.',
    'Skewered. Front piece moves, back piece falls.',
    'Nice skewer down that line.',
  ],
  discovered: [
    'Discovered check. The line opened up.',
    'A discovery. Two pieces attack at once.',
    'Moving one piece unleashed another.',
  ],
  doubleCheck: [
    'Double check. The king must move.',
    'Two checks at once. Nothing can block both.',
    'Double check. The strongest kind.',
  ],
  promotion: [
    'Promoted. A new queen joins the fight.',
    'That pawn made it all the way.',
    'Eight ranks later, a new piece.',
  ],
  material: [
    'You won material.',
    'That exchange came out in your favor.',
    'Free material. Good eyes.',
    'Up material now. Trade down and simplify.',
    'A free piece. Keep it safe now.',
  ],
  castled: [
    'Castled. King safe, rook in play.',
    'Good. Your king has shelter now.',
    'Castling done. Connect your rooks next.',
    'King tucked away. Now the rooks can talk.',
  ],
  passedPawn: [
    'A passed pawn. Nothing can block it but pieces.',
    'That pawn has a clear road.',
    'Passed pawns must be pushed.',
    'A passed pawn. Push it with support.',
  ],
  seventhRank: [
    'Rook on the seventh. It eats pawns there.',
    'Your rook has reached their back ranks.',
    'Seventh rank rook. Very active.',
  ],
  outpost: [
    'A knight on an outpost. No pawn can chase it.',
    'That knight has a permanent home now.',
    'Great square for a knight.',
  ],
  rookFile: [
    'Rook on the open file. Right where it belongs.',
    'Your rook controls the open file.',
    'Open file taken. Double rooks there next?',
  ],
  recovery: [
    'Good recovery.',
    'Back on track.',
    'That steadies things.',
    'Strong reply after a tough moment.',
  ],
  foundHint: [
    'You found it.',
    'That is the idea. Well worked out.',
    'Yes. You followed the clue.',
  ],
} as const;

export const chessThreats = {
  mateThreat: [
    'They threaten mate. Defend your king.',
    'Checkmate is coming unless you stop it.',
    'Mate threat. Cover the key square.',
    'Find the move that stops mate.',
  ],
  threat: [
    'Something of yours is under attack.',
    'What did their last move attack?',
    'Check which piece needs help.',
    'Their move made a threat. Answer it.',
    'Before you attack, look at your own pieces.',
    'They are attacking something. Find it first.',
  ],
  mateChance: [
    'There is a checkmate here.',
    'Their king is exposed. Look for mate.',
    'Try every check. One may finish it.',
    'Mate is on the board. Find it.',
    'Their king has no shelter. Check it.',
  ],
  winningCapture: [
    'They left a piece loose.',
    'Something of theirs is free to take.',
    'Look for an undefended piece.',
    'A capture wins material here.',
    'Count the defenders. Something is loose.',
  ],
  kingRoom: [
    'They missed their chance. Give your king air.',
    'You survived that one. Make your king safe.',
    'A second chance. Shore up the king.',
  ],
} as const;

export const chessSlips = {
  hanging: [
    'That piece is unprotected now.',
    'Something was left hanging.',
    'Check what that move stopped guarding.',
    'Before you let go, count the defenders.',
  ],
  slipFreePiece: [
    'There was a free piece to take.',
    'A capture slipped by.',
    'Scan for loose pieces before moving.',
  ],
  slipMissedMate: [
    'There was a mate. Try every check first.',
    'Checkmate was there. Their king had no room.',
    'A mating move went by. Look for it again.',
  ],
  slipAllowedMate: [
    'That allows mate. Your king needs help.',
    'Careful. Their next move could be mate.',
    'Your king just lost its cover.',
  ],
  slipMissedFork: [
    'A fork was available there.',
    'One move could have hit two pieces.',
    'Look for squares that attack two things.',
  ],
  slipOpening: [
    'Develop new pieces before moving old ones.',
    'Early on, every move should bring a piece out.',
    'Edge pawns can wait. Pieces first.',
  ],
  slipKing: [
    'Careful with the pawns near your king.',
    'That weakens your king shelter.',
    'Your king is more exposed now.',
  ],
  slipSacrifice: [
    'That sacrifice does not quite work.',
    'Check their best reply before giving material.',
    'Make sure a sacrifice gets something back.',
  ],
  slipSwing: [
    'That one shifts the balance.',
    'The game is closer now. Stay sharp.',
    'They have chances now. Look at their threats.',
  ],
  missed: [
    'There was a stronger move.',
    'Not the best. We can look in review.',
    'A better option was available.',
    'Take a moment longer on the next one.',
    'A stronger idea was there. Keep looking.',
  ],
} as const;

export const chessPlans = {
  opening: [
    'You are in a known opening.',
    'This opening has a name. Check it on screen.',
    'Book move. Opening theory supports it.',
    'Known territory. Follow the main ideas.',
  ],
  development: [
    'Bring another piece into the game.',
    'Which piece is still at home?',
    'Knights and bishops toward the center.',
    'Develop before you attack.',
    'Every piece wants a job.',
    'Get the minor pieces out first.',
  ],
  castle: [
    'Time to castle.',
    'Your king is safer after castling.',
    'Tuck the king away and free the rook.',
    'Castle soon. The center may open.',
    'Get the king out of the middle.',
  ],
  queenOut: [
    'Your queen is out alone. Bring support.',
    'The queen needs friends before she attacks.',
    'An early queen becomes a target.',
  ],
  trade: [
    'You are ahead. Trade pieces, keep pawns.',
    'Simplify. Every trade helps the side ahead.',
    'Fair trades favor you now.',
    'Trade down. Fewer pieces, clearer win.',
  ],
  resist: [
    'Behind on material. Avoid easy trades.',
    'Keep pieces on and make it complicated.',
    'Look for active counterplay.',
    'Stay active. Look for tricks.',
  ],
  loneKing: [
    'Push their king to the edge.',
    'Use your king to help deliver mate.',
    'Careful of stalemate. Leave them a move.',
    'Box the king in, one rank at a time.',
  ],
  endgame: [
    'Endgame. Your king is a fighter now.',
    'Bring your king toward the center.',
    'Few pieces left. Activate the king.',
    'Kings are strong in the endgame. Use yours.',
  ],
  pushPawn: [
    'Push that passed pawn.',
    'Escort your pawn toward promotion.',
    'Rooks belong behind passed pawns.',
    'Clear the path and push.',
  ],
  stopPawn: [
    'Their passed pawn is dangerous. Blockade it.',
    'Put a piece in front of that pawn.',
    'Can your king catch that pawn?',
    'Stop that pawn before it gets going.',
  ],
  weakPawn: [
    'Their pawn there is weak. Target it.',
    'Pile up on the pawn that cannot be defended.',
    'Isolated pawns are easy targets.',
    'Aim your pieces at the weak pawn.',
  ],
  file: [
    'An open file. Put a rook on it.',
    'Rooks love open files.',
    'Which rook goes to the open file?',
    'Double your rooks on that file.',
  ],
  attackKing: [
    'Their king is stuck in the center. Open lines.',
    'Attack before their king gets castled.',
    'Bring pieces toward their uncastled king.',
    'Open the center while their king is there.',
  ],
} as const;

export const chessHints = {
  hint: [
    'Here is a nudge.',
    'Let me point you in a direction.',
    'Think about this.',
    'Try looking here.',
  ],
  showMove: [
    'Here is the move.',
    'This is what I would play.',
    'Try this one.',
  ],
} as const;

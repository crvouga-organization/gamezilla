export const chessMoments = {
  chessStart: [
    'Take the center, get developed, and castle when ready.',
    'Let us bring those knights and bishops out early.',
    'Easy rhythm, check what they are aiming at.',
    'Claim the center and tuck your king somewhere cozy.',
    'Look for checks, captures, and threats along the way.',
    'Bring your pieces into the fun early on.',
    'Fresh chess board, let us see what you cook up.',
  ],
  chessWin: [
    'Nice win, your whole plan held together smoothly.',
    'Well played, you converted that advantage cleanly.',
    'That wraps up the chess game, clean technique.',
    'Great win, your pieces worked like a team.',
    'You stayed in control from start to finish.',
    'Fun game, your attack came together nicely.',
  ],
  chessMateWin: [
    'Checkmate, nowhere left for their king to run.',
    'Mate on the board, what a clean finish.',
    'Ooh, that mating net closed right up.',
    'Checkmate, that attack landed right on target.',
  ],
  chessLose: [
    'Tough game, the review will show the turning point.',
    'They got there first, want to check the key moment?',
    'Losses are packed with fun clues, let us look back.',
    'Not this game, pick one idea and run it back.',
    'Their pieces got lively, we can turn that around.',
    'Keep this game handy, there are good lessons inside.',
  ],
  chessMatedLose: [
    'Ah, checkmate, tough finish, you played it out.',
    'Their attack sneaked through, let us see how.',
    'Their mating attack landed, the review shows where.',
  ],
  chessDraw: [
    'A calm draw, neither side could break through.',
    'Half a point each, really solid chess.',
    'Balanced right to the end, fair draw.',
    'Dead equal at the end, nice defending.',
    'A draw, both sides held their ground.',
  ],
  chessStalemate: [
    'Ooh, stalemate, their king ran out of legal moves.',
    'No legal moves and no check, that is stalemate.',
    'Sneaky stalemate, always leave their king a square.',
  ],
  chessIdle: [
    'No rush, try scanning for checks and captures.',
    'Take a peek at what their last move eyes.',
    'Which of your pieces would love a better square?',
    'Double check that your pieces all have backup.',
    'Any of their pieces hanging out undefended?',
    'Maybe improve your sleepiest piece next.',
  ],
} as const;

export const chessMerits = {
  strong: [
    'Ooh, strong move, nice eye.',
    'That is right where I was looking too.',
    'Spot on, really sharp choice.',
    'Good find, that was the best move here.',
    'You picked the strongest option on the board.',
  ],
  brilliant: [
    'Whoa, brilliant find, not many people spot that.',
    'A real sacrifice, and it actually works.',
    'Bold and clean, what a pretty move.',
    'That sacrifice is the real deal, nice.',
    'Super brave and right on the money.',
  ],
  fork: [
    'Ooh, sneaky fork, two pieces hit at once.',
    'One smooth move, two targets in trouble.',
    'Nice fork, they cannot save both pieces.',
    'Forked them nicely, collect the loose one next.',
    'Classic fork, pick up the extra piece next.',
    'A knight fork, always feels so good.',
  ],
  pin: [
    'Nice pin, now that piece is stuck right there.',
    'Good pin, now you can pile on it.',
    'That piece is frozen shielding the one behind it.',
    'Pinned it down, now try attacking it again.',
    'The pinned piece cannot budge, put that to work.',
  ],
  skewer: [
    'Ooh, a skewer, the piece behind is next.',
    'Clean skewer, front piece moves and back piece falls.',
    'Nice skewer right down that open line.',
  ],
  discovered: [
    'Sneaky discovered check, the line opened right up.',
    'Nice discovery, two pieces jumped into the attack.',
    'Moving one piece unleashed the one hiding behind it.',
  ],
  doubleCheck: [
    'Double check, smooth, their king has to move.',
    'Two checks at once, nothing can block both.',
    'Double check, that is the truest kind of trouble.',
  ],
  promotion: [
    'Promoted, a brand new queen joins the party.',
    'That little pawn made it all the way across.',
    'Eight ranks later, welcome to the new piece.',
  ],
  material: [
    'Nice, you picked up some extra material.',
    'That trade came out nicely in your favor.',
    'Free material, really sharp eyes.',
    'Up material now, trading down makes life easy.',
    'A free piece, now keep everything cozy and safe.',
  ],
  castled: [
    'Castled nicely, king cozy and rook in the game.',
    'Nice, your king has a safe home now.',
    'Castling done, time to connect those rooks next.',
    'King tucked away, now your rooks can team up.',
  ],
  passedPawn: [
    'Ooh, a passed pawn with an open road ahead.',
    'That pawn has a clear lane to run.',
    'Passed pawns love to march forward.',
    'Nice passed pawn, escort it with some backup.',
  ],
  seventhRank: [
    'Rook on the seventh, it loves munching pawns there.',
    'Your rook sneaked right into their back ranks.',
    'Seventh rank rook, super active and fun.',
  ],
  outpost: [
    'A knight on an outpost, no pawn can shoo it.',
    'That knight just found a cozy permanent home.',
    'What a sweet square for a knight.',
  ],
  rookFile: [
    'Rook on the open file, right where it shines.',
    'Your rook owns that open file now.',
    'Open file claimed, maybe double rooks there next.',
  ],
  recovery: [
    'Nice recovery, right back in the groove.',
    'Smooth bounce back, right back on track.',
    'That steadies the board really nicely.',
    'Calm reply after a tricky moment.',
  ],
  foundHint: [
    'Hey, you found it, nice work.',
    'That is the idea, really well worked out.',
    'Yep, you followed that clue right to it.',
  ],
} as const;

export const chessThreats = {
  mateThreat: [
    'Heads up, they are eyeing checkmate on your king.',
    'Watch out gently, checkmate is lurking unless you defend.',
    'Little mate threat here, cover that key square.',
    'Let us find the calm move that stops mate.',
  ],
  threat: [
    'Heads up, something of yours is under attack.',
    'Take a look at what their last move targets.',
    'Check which of your pieces could use a hand.',
    'Their move set up a threat, let us answer it.',
    'Before attacking, peek at your own pieces first.',
    'They are eyeing something of yours, spot it first.',
  ],
  mateChance: [
    'Ooh, there is a checkmate hiding here.',
    'Their king looks breezy, take a look for mate.',
    'Try checking the king, one move finishes it.',
    'Checkmate is right on the board, can you spot it?',
    'Their king has no cover, look for a check.',
  ],
  winningCapture: [
    'Ooh, they left a piece hanging out loose.',
    'Something of theirs looks free for the taking.',
    'Scan around for an undefended piece.',
    'There is a nice capture waiting here.',
    'Count the defenders, something looks unprotected.',
  ],
  kingRoom: [
    'Phew, they missed it, give your king some air.',
    'You dodged that one, time to shelter your king.',
    'Nice escape, let us shore up your king.',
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
    'Good moment to castle and get cozy.',
    'Your king will be much comfier after castling.',
    'Tuck the king away and bring the rook out.',
    'Castle soon before the center opens up.',
    'Get that king tucked safely off the middle.',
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
    'Here is a gentle nudge for you.',
    'Let me point you in a fun direction.',
    'Take a peek over here.',
    'Try looking around this spot.',
  ],
  showMove: [
    'Here is the move I had in mind.',
    'This is the one I would play here.',
    'Try giving this move a go.',
  ],
} as const;

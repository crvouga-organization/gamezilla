import { t } from '@lingui/core/macro';
import { chessSideInCheck } from '@product/chess-game-shared/chess-game';
import { playablePosition } from '@product/chess-match-shared/chess-position';
import type { TurnLessonPlan } from '@product/how-to-play-client/lesson';

const moves = (position: string) =>
  playablePosition(position)?.moves({ verbose: true }) ?? [];
const canCastle = (position: string) =>
  moves(position).some(
    (move) => move.isKingsideCastle() || move.isQueensideCastle()
  );
const canPromote = (position: string) =>
  moves(position).some((move) => move.isPromotion());
const canPass = (position: string) =>
  moves(position).some((move) => move.isEnPassant());

const drawByStalemate = () =>
  t`That is stalemate. Black has no move, but the king is safe, so it’s a draw. Try giving check as you close the last way out.`;
const underpromotion = () =>
  t`A lone bishop or knight can’t give mate here. That would be a draw. Choose the queen this time.`;

export const chessCourse: readonly [
  TurnLessonPlan,
  TurnLessonPlan,
  ...TurnLessonPlan[],
] = [
  {
    id: 'advance-a-pawn',
    before: [],
    title: () => t`Advance a pawn`,
    objective: () => t`Make your first move as White.`,
    explanation: () =>
      t`You’re White, so you go first. Then you take turns. Find e along the bottom and 2 up the side. They meet at e2. The small piece there is a pawn. It walks straight ahead one square. On its first move it can go two if both squares are empty.`,
    prompt: () =>
      t`You’re White. Select the pawn on e2, then e4, two squares ahead.`,
    turns: [
      {
        action: 'e2e4',
        mistakes: {
          e2e3: () =>
            t`One step works too! You went one square. Try two this time, all the way to e4.`,
        },
        retry: () =>
          t`That’s a legal start. Try the pawn on e2. Moving it two squares opens a path for your bishop.`,
      },
    ],
    success: () =>
      t`You made your first move! Black goes next. Play the computer on easy or learn how to take a piece.`,
  },
  {
    id: 'capture-diagonally',
    before: ['e2e4', 'd7d5'],
    title: () => t`Capture diagonally`,
    objective: () => t`Take Black’s pawn and stand in its place.`,
    explanation: () =>
      t`To capture, land on the other piece’s square. That piece comes off the board. A pawn walks straight ahead but takes one step diagonally forward to capture. You can never take your own pieces.`,
    prompt: () =>
      t`Black moved a pawn next to your path. Move from e4 up and left to d5 to take it.`,
    turns: [
      {
        action: 'e4d5',
        mistakes: {
          e4e5: () =>
            t`Straight ahead lets the other pawn stay. Step one square up and left onto d5 to take it.`,
        },
        retry: () =>
          t`The pawn on e4 is close enough to take Black’s pawn. Try stepping onto its square.`,
      },
    ],
    success: () =>
      t`Your pawn took its place. Walk straight, capture diagonally.`,
  },
  {
    id: 'develop-a-knight',
    before: ['e2e4', 'e7e5'],
    title: () => t`Develop a knight`,
    objective: () => t`Jump over your pawns and attack the center.`,
    explanation: () =>
      t`The horse is a knight. Count two squares in a straight line, then one to the side. It jumps right over pieces. Only the landing square counts.`,
    prompt: () =>
      t`Knights jump in an L. From g1 go two squares up and one left to f3.`,
    turns: [
      {
        action: 'g1f3',
        mistakes: {
          b1c3: () =>
            t`That’s a good jump with the other knight. Try again with g1 so you can reach Black’s pawn on e5.`,
        },
        retry: () =>
          t`Try again with the horse on g1. Land closer to the middle so you can take the pawn on e5 next.`,
      },
    ],
    success: () =>
      t`Your knight jumped over a pawn. From here it can take the pawn on e5.`,
  },
  {
    id: 'open-a-diagonal',
    before: ['e2e4', 'e7e5'],
    title: () => t`Open a diagonal`,
    objective: () => t`Slide a bishop out along a diagonal.`,
    explanation: () =>
      t`A bishop slides from corner to corner of each square. It can go as far as the way is clear, always on the same color. It can take the first enemy piece in its path.`,
    prompt: () =>
      t`Follow the light squares from the bishop on f1 to c4. Your pawn made room for it.`,
    turns: [
      {
        action: 'f1c4',
        mistakes: {
          f1b5: () =>
            t`You found the diagonal! Stop one square sooner, on c4, to point at the pawn on f7.`,
        },
        retry: () =>
          t`Trace a slanting line from f1 through e2 and d3. Stop at c4 so your bishop looks at f7.`,
      },
    ],
    success: () =>
      t`Your bishop can now see Black’s pawn on f7, three more squares along a diagonal.`,
  },
  {
    id: 'castle-your-king',
    before: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'],
    title: () => t`Castle your king`,
    objective: () =>
      t`Move your king to the side and bring out a rook in one turn.`,
    suggest: canCastle,
    explanation: () =>
      t`The king usually takes one step. To castle, move it two squares toward either rook. The rook hops over and lands beside it. Neither piece can have moved before. The space between them must be empty. Your king can’t start in danger, cross an attacked square or land on one.`,
    prompt: () =>
      t`Move the king two squares from e1 to g1. Watch what happens to the rook in the corner.`,
    turns: [
      {
        action: 'e1g1',
        mistakes: {
          e1f1: () =>
            t`That’s an ordinary king step. Go two squares to g1 to bring the rook along.`,
        },
        retry: () =>
          t`Start with the king on e1. Move it two squares toward the corner and the rook will follow.`,
      },
    ],
    success: () =>
      t`The king is tucked away and the rook landed on f1. That’s castling.`,
  },
  {
    id: 'activate-a-rook',
    before: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1', 'f8c5'],
    title: () => t`Activate a rook`,
    objective: () => t`Protect a pawn from behind.`,
    explanation: () =>
      t`The tower is a rook. It slides up, down, left or right as far as the path is clear. If an opponent takes a pawn that your rook guards, you can often take that piece back.`,
    prompt: () =>
      t`Slide the rook from f1 to e1. Look straight up to find the pawn it now guards.`,
    turns: [
      {
        action: 'f1e1',
        retry: () =>
          t`Look below the pawn on e4. Its helper needs to be on the same straight line, at e1.`,
      },
    ],
    success: () =>
      t`The rook can reach e4 in one move if Black takes your pawn.`,
  },
  {
    id: 'use-the-queen',
    before: [],
    startPosition: '6k1/n4pp1/7p/8/7b/8/5PPP/3Q2K1 w - - 0 1',
    title: () => t`Use the queen`,
    objective: () => t`Try both ways a queen can travel.`,
    explanation: () =>
      t`A queen slides straight like a rook or diagonally like a bishop. She can go any distance but can’t turn a corner or jump over a piece.`,
    prompt: () =>
      t`Move the queen straight up from d1 to d4. From there she can take either the bishop or the knight.`,
    turns: [
      {
        action: 'd1d4',
        reply: 'h4f6',
        retry: () =>
          t`Find the square level with the bishop on h4 and straight above your queen. They meet on d4.`,
      },
      {
        action: 'd4a7',
        prompt: () =>
          t`Black saved the bishop. Slide your queen diagonally from d4 to take the knight on a7.`,
        retry: () =>
          t`The bishop moved away. The knight is still there, three squares up and left from d4.`,
      },
    ],
    success: () =>
      t`Straight like a rook, then diagonally like a bishop. You won a knight.`,
  },
  {
    id: 'move-the-king',
    before: [],
    startPosition: '8/2k5/8/3p4/4K3/8/P7/8 w - - 0 1',
    title: () => t`Move the king`,
    objective: () => t`Take a pawn with your king.`,
    explanation: () =>
      t`Your king steps one square in any direction, even diagonally. Choose a square the other side can’t attack. That’s why two kings can never stand next to each other.`,
    prompt: () =>
      t`The pawn on d5 attacks your king. Step from e4 to d5 to take it. Black’s king is too far away to help.`,
    turns: [
      {
        action: 'e4d5',
        retry: () =>
          t`You found a safe square. You can also take the pawn safely. Step up and left onto d5.`,
      },
    ],
    success: () => t`Safe and a pawn ahead. Your king can capture too.`,
  },
  {
    id: 'escape-check',
    before: ['e2e4', 'e7e5', 'f2f4', 'd8h4'],
    title: () => t`Escape check`,
    suggest: (position) => chessSideInCheck(position) !== null,
    objective: () => t`Put a pawn between your king and an attacker.`,
    explanation: () =>
      t`Check means your king is under attack. You must make it safe right away. Move the king, take the attacker or put a piece in the way. A knight jumps, so you can’t block its check.`,
    prompt: () =>
      t`Black’s queen is checking your king. Move the pawn from g2 to g3 to block her path.`,
    turns: [
      {
        action: 'g2g3',
        retry: () =>
          t`Moving the king works too. This time keep it home and put the g2 pawn in the queen’s way.`,
      },
    ],
    success: () =>
      t`Your pawn blocks the check and threatens the queen at the same time.`,
  },
  {
    id: 'mate-with-a-rook',
    before: [],
    startPosition: '5k2/8/5K2/8/8/8/8/1R6 w - - 0 1',
    title: () => t`Mate with a rook`,
    objective: () => t`Use the edge of the board to win.`,
    explanation: () =>
      t`Checkmate means a king is in check and there’s no way to make it safe. That wins the game. Here your king guards the three squares below Black’s king. Your rook can cover the whole top row.`,
    prompt: () =>
      t`Slide your rook from b1 to b8. Give check across the top row while your king guards the exits.`,
    turns: [
      {
        action: 'b1b8',
        mistakes: {
          b1b7: () =>
            t`That keeps the king on the top row. Now aim one row higher to attack it too.`,
        },
        retry: () =>
          t`Your king is already guarding every step down. Send the rook to the top row to give check.`,
      },
    ],
    success: () =>
      t`Checkmate! The rook attacks the entire row and your king stops Black stepping down.`,
  },
  {
    id: 'mate-with-a-queen',
    before: [],
    startPosition: '2k5/8/2K5/8/5Q2/8/8/8 w - - 0 1',
    title: () => t`Mate with a queen`,
    objective: () => t`Finish with a queen and a king.`,
    explanation: () =>
      t`A queen can check from right next to the king and cover both sides at once. Put her where your king can protect her. A check along the edge can also work.`,
    prompt: () =>
      t`Bring the queen from f4 to c7, right between the kings. Your king will keep her safe.`,
    turns: [
      {
        action: 'f4c7',
        alternatives: ['f4f8'],
        mistakes: { f4d6: drawByStalemate },
        retry: () =>
          t`Try putting the queen just below Black’s king. Your king can guard her there.`,
      },
    ],
    success: () =>
      t`Checkmate! The queen gives check and the two of you cover every way out.`,
  },
  {
    id: 'trap-the-king',
    before: ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6'],
    title: () => t`Trap the king`,
    objective: () => t`Give checkmate with two pieces working together.`,
    explanation: () =>
      t`Look for a square near the king that two of your pieces can reach. One gives check while the other keeps the king from taking it.`,
    challenge: () =>
      t`Your queen and bishop both see the pawn on f7. Which one can take it and give checkmate?`,
    prompt: () =>
      t`Capture f7 with the queen on h5. Your bishop on c4 protects the queen.`,
    turns: [
      {
        action: 'h5f7',
        mistakes: {
          c4f7: () =>
            t`That gives check! The king can still slip away to e7. Try the queen so she covers e7 too.`,
        },
        retry: () =>
          t`Look for a check right beside the king. Your bishop is already guarding f7.`,
      },
    ],
    success: () =>
      t`Checkmate. The bishop guards your queen and the queen covers the escape squares.`,
  },
  {
    id: 'avoid-stalemate',
    before: [],
    startPosition: 'k7/3Q4/1K6/8/8/8/8/8 w - - 0 1',
    title: () => t`Avoid stalemate`,
    objective: () => t`Win with a queen without leaving a draw.`,
    explanation: () =>
      t`If it’s your turn and you have no legal move, look at your king. In check means checkmate. Safe means stalemate, a draw where neither player wins.`,
    challenge: () =>
      t`Black’s king is trapped in the corner. Finish with checkmate, not a draw.`,
    prompt: () =>
      t`Move the queen from d7 to d8. Your king guards the way out.`,
    turns: [
      {
        action: 'd7d8',
        alternatives: ['d7c8', 'd7e8', 'd7b7', 'd7a7'],
        mistakes: { d7d6: drawByStalemate, d7c7: drawByStalemate },
        retry: () =>
          t`Black still has a move. Keep your king close and give check along the top row.`,
      },
    ],
    success: () =>
      t`Checkmate! Black has no move and the king is in check. That last part makes it a win.`,
  },
  {
    id: 'promote-a-pawn',
    before: [],
    startPosition: '8/1P3k2/8/8/8/8/5K2/8 w - - 0 1',
    title: () => t`Promote a pawn`,
    objective: () => t`Turn a pawn into a queen.`,
    suggest: canPromote,
    explanation: () =>
      t`When your pawn reaches the far edge, you immediately choose a queen, rook, bishop or knight to replace it. You can even have two queens.`,
    prompt: () => t`Move the pawn from b7 to b8, then choose the queen.`,
    turns: [
      {
        action: 'b7b8q',
        mistakes: {
          b7b8r: () =>
            t`A rook can win here too. A queen moves like a rook and a bishop together. Try choosing her this time.`,
          b7b8b: underpromotion,
          b7b8n: underpromotion,
        },
        retry: () =>
          t`Your pawn is only one step away. Move it to the far edge and choose a queen.`,
      },
    ],
    success: () =>
      t`Your pawn became a queen. Now you have enough to give checkmate.`,
  },
  {
    id: 'capture-en-passant',
    before: ['e2e4', 'a7a6', 'e4e5', 'd7d5'],
    title: () => t`Capture en passant`,
    objective: () => t`Catch a pawn that just rushed past.`,
    suggest: canPass,
    explanation: () =>
      t`When a pawn takes its first two steps and lands beside your pawn, you can take it as if it had only moved one square. You must do it right away. This is called en passant, or “in passing”.`,
    challenge: () =>
      t`Black’s pawn just went from d7 to d5. Can your pawn take it on the square it passed through?`,
    prompt: () =>
      t`Move from e5 diagonally to the empty square d6. Watch the pawn on d5.`,
    turns: [
      {
        action: 'e5d6',
        mistakes: {
          e5e6: () =>
            t`You can go straight, but then the chance is gone. Try the square Black skipped, d6.`,
        },
        retry: () =>
          t`There’s just one turn to do this. Take the pawn as if it had stopped on d6.`,
      },
    ],
    success: () =>
      t`You caught it in passing. Your pawn landed on d6 and Black’s pawn came off d5.`,
  },
  {
    id: 'fork-two-pieces',
    before: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'f3g5', 'd7d6'],
    title: () => t`Fork two pieces`,
    objective: () => t`Attack two pieces at once with a knight.`,
    explanation: () =>
      t`A fork is one piece attacking two targets at once. Look for two landing squares your knight could reach on its next turn. Black may have time to save only one.`,
    challenge: () =>
      t`Find a knight jump that attacks Black’s queen and rook at the same time.`,
    prompt: () =>
      t`Capture f7 with the knight on g5. Your bishop guards it there.`,
    turns: [
      {
        action: 'g5f7',
        reply: 'd8f6',
        retry: () =>
          t`Work backward from the rook on h8. Which jump from g5 puts it within reach?`,
      },
      {
        action: 'f7h8',
        prompt: () =>
          t`Black saved the queen. Capture the rook on h8 with your knight.`,
        retry: () =>
          t`The queen got away. The rook is still one knight jump from f7.`,
      },
    ],
    success: () =>
      t`You won the rook. Your fork gave Black two problems in one turn.`,
  },
  {
    id: 'pin-a-rook',
    before: [],
    startPosition: '6k1/8/4r3/8/8/8/1K6/5B2 w - - 0 1',
    title: () => t`Pin a rook`,
    objective: () => t`Stop a rook moving by aiming through it at the king.`,
    explanation: () =>
      t`Imagine the rook moving away. If your bishop would then give check, Black can’t move the rook off that line. That’s a pin.`,
    challenge: () =>
      t`Can your bishop line up the rook on e6 with the king behind it?`,
    prompt: () => t`Slide the bishop from f1 to c4. Look past the rook to g8.`,
    turns: [
      {
        action: 'f1c4',
        mistakes: {
          f1d3: () =>
            t`One more square along that path will put the rook and king on the same diagonal from your bishop.`,
        },
        retry: () =>
          t`Trace a diagonal down and left from the black king through the rook. Bring your bishop onto that line.`,
      },
    ],
    success: () =>
      t`You pinned the rook! If it moved, the bishop would attack the king.`,
  },
  {
    id: 'skewer-a-rook',
    before: [],
    startPosition: '4r3/8/4k3/8/8/K7/8/1R6 w - - 0 1',
    title: () => t`Skewer a rook`,
    objective: () => t`Give check and take the piece behind the king.`,
    explanation: () =>
      t`In a skewer the king is in front. Give check along the line. When the king steps aside, the piece behind it is yours to take.`,
    challenge: () =>
      t`Black’s rook is hiding behind the king. Can you make the king step aside?`,
    prompt: () => t`Move the rook from b1 to e1 to give check up the board.`,
    turns: [
      {
        action: 'b1e1',
        reply: 'e6f5',
        retry: () =>
          t`Look straight down from Black’s rook. Give check from the bottom of that column.`,
      },
      {
        action: 'e1e8',
        prompt: () => t`The king moved. Take the rook on e8 with yours on e1.`,
        retry: () =>
          t`The path is clear now. Ride all the way up to the black rook.`,
      },
    ],
    success: () =>
      t`You gave check first, then took the rook. That’s a skewer.`,
  },
  {
    id: 'save-a-draw',
    before: [],
    startPosition: '6k1/6p1/8/7Q/8/8/1rq3PP/7K w - - 0 1',
    title: () => t`Save a draw`,
    objective: () => t`Save a game by repeating the position.`,
    explanation: () =>
      t`Here the game ends in a draw when the same position comes up three times with the same player to move and the same moves available. A draw also happens after fifty turns each without a pawn move or capture, or if neither side has enough pieces to give mate.`,
    challenge: () =>
      t`Black can give mate on g2 next turn. Can you keep giving check until the game is a draw?`,
    prompt: () =>
      t`Give check with your queen from h5 to e8. Black has just one move.`,
    turns: [
      { action: 'h5e8', reply: 'g8h7' },
      {
        action: 'e8h5',
        reply: 'h7g8',
        prompt: () =>
          t`The king stepped to h7. Check again from h5 to send it back.`,
      },
      {
        action: 'h5e8',
        reply: 'g8h7',
        prompt: () => t`We’ve seen this position twice. Check again from e8.`,
      },
      {
        action: 'e8h5',
        reply: 'h7g8',
        prompt: () =>
          t`One more check from h5 brings the position back a third time.`,
      },
    ],
    mistakePrompt: () =>
      t`Black is close to giving mate on g2. Keep checking from e8 and h5 to bring the same position back.`,
    success: () =>
      t`A draw! You reached the same position three times before Black could give mate.`,
  },
];

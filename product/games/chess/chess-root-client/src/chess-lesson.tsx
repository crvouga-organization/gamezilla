import { t } from '@lingui/core/macro';
import { actionSquares } from '@product/chess-board-core-shared/match-action';
import { chessGameShared } from '@product/chess-game-shared/chess-game';
import {
  type GameLesson,
  practiceBoard,
  turnLessonSequence,
  turnLessonStep,
} from '@product/how-to-play-client/lesson';
import { ChessGameBoard } from './chess-game-presentation';

const rules = chessGameShared.turnGame.rules;

function squareFocusPrompt(
  action: string,
  fallback: () => string
): (square: string) => string {
  const guide = actionSquares(action);
  return (square: string) => {
    if (!guide) return fallback();
    return square === guide.from
      ? t`Now select ${guide.to} to finish the move.`
      : t`Start with the piece on ${guide.from}. Then move it to ${guide.to}.`;
  };
}

function guidedMove(step: Parameters<typeof turnLessonStep>[2]) {
  const guide = actionSquares(step.action);
  const board = practiceBoard((props) => (
    <ChessGameBoard
      onBrowse={props.onBrowse}
      position={props.position}
      lastAction={props.lastAction}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      onAction={props.onAction}
      testId={props.testId}
      arrival={props.arrival}
      suggested={props.suggested}
      guide={props.showGuide ? guide : null}
      classroom
      onSelectionChange={props.onGuide}
    />
  ));
  return turnLessonStep(rules, board, {
    ...step,
    focusPrompt: squareFocusPrompt(step.action, step.prompt),
  });
}

function guidedSequence(step: Parameters<typeof turnLessonSequence>[2]) {
  const guides = step.turns.map((turn) => actionSquares(turn.action));
  const board = practiceBoard((props) => (
    <ChessGameBoard
      onBrowse={props.onBrowse}
      position={props.position}
      lastAction={props.lastAction}
      orientation={props.orientation}
      interactive={props.interactive}
      sound={props.sound}
      syncKey={props.syncKey}
      onAction={props.onAction}
      testId={props.testId}
      arrival={props.arrival}
      suggested={props.suggested}
      guide={props.showGuide ? (guides[props.moveCount] ?? null) : null}
      classroom
      onSelectionChange={props.onGuide}
    />
  ));
  return turnLessonSequence(rules, board, {
    ...step,
    focusPrompt: (square, _position, moveCount) => {
      const turn = step.turns[moveCount];
      if (!turn) return step.prompt();
      return squareFocusPrompt(turn.action, turn.prompt ?? step.prompt)(square);
    },
  });
}

const queenStart = '6k1/n4pp1/7p/8/7b/8/5PPP/3Q2K1 w - - 0 1';
const promotionStart = '8/1P3k2/8/8/8/8/5K2/8 w - - 0 1';
const corneredKing = 'k7/3Q4/1K6/8/8/8/8/8 w - - 0 1';
const hangingDraw = '6k1/6p1/8/7Q/8/8/1rq3PP/7K w - - 0 1';

function endingAfter(position: string, action: string): string | null {
  return rules.play(position, action, '', [])?.reason ?? null;
}

export const chessLesson: GameLesson = [
  guidedMove({
    before: [],
    action: 'e2e4',
    id: 'advance-a-pawn',
    objective: () => t`Take the center with a pawn’s opening move.`,
    title: () => t`Advance a pawn`,
    explanation: () =>
      t`Pawns move straight forward one square at a time, except on their first move when they may advance one or two squares if both are empty. Claiming central squares early opens lines for your other pieces.`,
    prompt: () =>
      t`Open the center. Select the white pawn on e2, then select e4.`,
    success: () =>
      t`A pawn can advance two squares on its first move when both are clear.`,
  }),
  guidedMove({
    before: ['e2e4', 'd7d5'],
    action: 'e4d5',
    id: 'capture-diagonally',
    objective: () => t`Capture an opposing pawn on the diagonal.`,
    title: () => t`Capture diagonally`,
    explanation: () =>
      t`Unlike every other chess piece, pawns capture differently from how they move: they advance straight forward but capture one square diagonally ahead.`,
    prompt: () =>
      t`Black has moved beside your path. Capture the pawn on d5 with your pawn on e4.`,
    success: () => t`Pawns move straight ahead and capture diagonally.`,
  }),
  guidedMove({
    id: 'develop-a-knight',
    before: ['e2e4', 'e7e5'],
    action: 'g1f3',
    objective: () => t`Jump over pieces to attack the center.`,
    title: () => t`Develop a knight`,
    explanation: () =>
      t`Knights move in an L shape—two squares in one direction and one square sideways—and are the only pieces that can leap over other pieces in their path.`,
    prompt: () =>
      t`Knights jump in an L shape. Move the knight on g1 to f3 to attack the pawn on e5.`,
    success: () =>
      t`Your knight jumped over its own pawns and now attacks the center.`,
  }),
  guidedMove({
    id: 'open-a-diagonal',
    before: ['e2e4', 'e7e5'],
    action: 'f1c4',
    objective: () => t`Bring a bishop into play along a clear diagonal.`,
    title: () => t`Open a diagonal`,
    explanation: () =>
      t`Bishops glide any number of empty squares diagonally and stay on the same square colour for the entire game.`,
    prompt: () =>
      t`Your e-pawn cleared a path for the bishop. Slide the bishop from f1 to c4.`,
    success: () =>
      t`The bishop followed a diagonal. From c4 it looks all the way to f7.`,
  }),
  guidedMove({
    id: 'castle-your-king',
    before: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'],
    action: 'e1g1',
    objective: () => t`Move your king to safety with its rook.`,
    title: () => t`Castle your king`,
    explanation: () =>
      t`A king steps one square in any direction, and castling is its one longer move. When neither your king nor rook has moved and the squares between them are clear and not under attack, castling tucks your king safely to the side and brings your rook into the center in one turn.`,
    prompt: () =>
      t`Your king and rook have a clear path. Move the king two squares from e1 to g1 to castle.`,
    mistakePrompt: (action) =>
      action === 'e1f1'
        ? t`Try again. Move the king two squares to g1 so the rook jumps over to f1 too.`
        : null,
    success: () =>
      t`The rook moved to f1 beside the king. Castling moves both pieces in one turn.`,
  }),
  guidedMove({
    id: 'activate-a-rook',
    before: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1', 'f8c5'],
    action: 'f1e1',
    objective: () => t`Place a rook behind a pawn to defend it.`,
    title: () => t`Activate a rook`,
    explanation: () =>
      t`Rooks move any distance horizontally or vertically along unobstructed ranks and files, making them strongest on open or central files.`,
    prompt: () =>
      t`Rooks travel in straight lines. Slide the rook from f1 to e1 to support your e-pawn.`,
    success: () =>
      t`Your rook defends the pawn along the e-file. Rooks can travel any distance along a clear rank or file.`,
  }),
  guidedSequence({
    id: 'use-the-queen',
    before: [],
    startPosition: queenStart,
    objective: () => t`Move the queen along a file and then a diagonal.`,
    title: () => t`Use the queen`,
    explanation: () =>
      t`The queen combines the rook and the bishop: any number of clear squares in a straight line or on a diagonal. That makes it your strongest piece, so keep it where weaker pieces cannot capture it.`,
    prompt: () =>
      t`Move the queen straight up from d1 to d4. It will attack the bishop on h4 and the knight on a7 at once.`,
    turns: [
      { action: 'd1d4', reply: 'h4f6' },
      {
        action: 'd4a7',
        prompt: () =>
          t`Black saved the bishop, and it now attacks your queen. Take the knight on a7 along the diagonal.`,
      },
    ],
    success: () =>
      t`Straight up like a rook, then away like a bishop. You won a knight and left the bishop’s attack.`,
  }),
  guidedMove({
    id: 'escape-check',
    before: ['e2e4', 'e7e5', 'f2f4', 'd8h4'],
    action: 'g2g3',
    objective: () => t`Block a check when your king is attacked.`,
    title: () => t`Escape check`,
    explanation: () =>
      t`Whenever your king is in check, your very next move must remove the threat—by moving the king to a safe square, capturing the checking piece, or blocking the line of attack.`,
    prompt: () =>
      t`Black’s queen is checking your king on e1. Push your pawn from g2 to g3 to block the check and attack the queen.`,
    mistakePrompt: (action) =>
      action === 'e1e2'
        ? t`Try again. Moving the king leaves it exposed—block the diagonal with the g2 pawn instead.`
        : null,
    success: () =>
      t`Check answered. Whenever your king is in check, you must block the attack, capture the attacker, or move the king to safety.`,
  }),
  guidedMove({
    before: ['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6'],
    action: 'h5f7',
    id: 'trap-the-king',
    objective: () => t`Deliver checkmate with two pieces working together.`,
    title: () => t`Trap the king`,
    explanation: () =>
      t`Checkmate ends the game immediately when the opposing king is in check and cannot move away, block the attack, or capture the attacker because another piece protects it.`,
    challenge: () =>
      t`Black’s king is vulnerable on f7. Find checkmate in one move.`,
    prompt: () =>
      t`Capture f7 with the queen on h5. Your bishop on c4 protects the queen.`,
    success: () => t`Checkmate. Black's king cannot escape the queen's attack.`,
  }),
  guidedSequence({
    id: 'avoid-stalemate',
    before: [],
    startPosition: corneredKing,
    objective: () => t`Win with a queen without leaving a draw.`,
    title: () => t`Avoid stalemate`,
    explanation: () =>
      t`A player who is not in check but has no legal move is in stalemate, and the game is a draw however far ahead the other side is. With a big lead, check that your opponent can still move before you play a quiet move.`,
    challenge: () =>
      t`Black’s king is trapped in the corner. Finish with checkmate, not a draw.`,
    prompt: () =>
      t`Give check while your king guards the way out. Move the queen from d7 to d8.`,
    turns: [
      {
        action: 'd7d8',
        accepts: (action) => endingAfter(corneredKing, action) === 'checkmate',
        mistakePrompt: (action) =>
          endingAfter(corneredKing, action) === 'stalemate'
            ? t`That is stalemate: Black is not in check and has no legal move, so the game is a draw. Try again with a check.`
            : t`Black can still move after that. Look for a check the king cannot escape.`,
      },
    ],
    success: () =>
      t`Checkmate. Black was in check with nowhere to go. Without the check, the same trap is only a draw.`,
  }),
  guidedSequence({
    id: 'promote-a-pawn',
    before: [],
    startPosition: promotionStart,
    objective: () => t`Turn a pawn into a queen on the last rank.`,
    title: () => t`Promote a pawn`,
    explanation: () =>
      t`A pawn that reaches the far end of the board becomes a queen, rook, bishop or knight of your choice. You can have more than one queen, so a pawn close to the end is worth protecting.`,
    prompt: () => t`Move the pawn from b7 to b8, then choose the queen.`,
    turns: [
      {
        action: 'b7b8q',
        mistakePrompt: (action) =>
          action === 'b7b8r'
            ? t`A rook can win here too, but a queen moves like a rook and a bishop together. Try again and choose the queen.`
            : action === 'b7b8b' || action === 'b7b8n'
              ? t`A lone bishop or knight can never give checkmate, so the game would be a draw. Try again and choose the queen.`
              : null,
      },
    ],
    success: () =>
      t`Your pawn is a queen. Now you have enough to give checkmate.`,
  }),
  guidedSequence({
    id: 'fork-two-pieces',
    before: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'f3g5', 'd7d6'],
    objective: () => t`Attack two valuable pieces at once with a knight fork.`,
    title: () => t`Fork two pieces`,
    explanation: () =>
      t`A fork uses a single move to threaten two opposing targets at the same time. Because the opponent can only rescue one piece on their turn, you win the other.`,
    challenge: () =>
      t`Spot the knight capture that attacks Black’s queen and rook at the same time.`,
    prompt: () =>
      t`Capture f7 with the knight on g5. Your bishop on c4 protects the knight while it forks the queen and rook.`,
    turns: [
      {
        action: 'g5f7',
        reply: 'd8f6',
      },
      {
        action: 'f7h8',
        prompt: () =>
          t`Black rescued the queen and left the rook behind. Capture the rook on h8 with your knight.`,
      },
    ],
    success: () =>
      t`You won the rook. A fork attacks two targets at once so the opponent can only save one.`,
  }),
  guidedMove({
    id: 'capture-en-passant',
    before: ['e2e4', 'a7a6', 'e4e5', 'd7d5'],
    action: 'e5d6',
    objective: () => t`Capture a pawn that just jumped two squares past yours.`,
    title: () => t`Capture en passant`,
    explanation: () =>
      t`When an opposing pawn advances two squares from its starting rank and lands beside your pawn, you may capture it on the very next turn as if it had only stepped one square.`,
    challenge: () =>
      t`Black just pushed the d-pawn two squares past your pawn on e5. Capture it en passant.`,
    prompt: () =>
      t`Move your pawn from e5 diagonally to the empty square d6 to capture the d5 pawn en passant.`,
    mistakePrompt: (action) =>
      action === 'e5e6'
        ? t`Try again. To capture en passant, move diagonally to d6 right behind the pawn that just jumped past you.`
        : null,
    success: () =>
      t`En passant captured! You can only make this special pawn capture on the very next turn.`,
  }),
  guidedSequence({
    id: 'save-a-draw',
    before: [],
    startPosition: hangingDraw,
    objective: () => t`Save a lost game by repeating the position.`,
    title: () => t`Save a draw`,
    explanation: () =>
      t`A game is drawn when the same position comes up three times, when fifty moves pass with no capture or pawn move, or when neither side has enough pieces for checkmate. You can also offer your opponent a draw during a game.`,
    challenge: () =>
      t`Black threatens checkmate on g2 and is far ahead. Find the check that starts to save you.`,
    prompt: () =>
      t`Check the king with your queen from h5 to e8. Black then has only one move.`,
    turns: [
      { action: 'h5e8', reply: 'g8h7' },
      {
        action: 'e8h5',
        reply: 'h7g8',
        prompt: () =>
          t`The king had to step to h7. Check it again from h5 and it has to go back.`,
      },
      {
        action: 'h5e8',
        reply: 'g8h7',
        prompt: () =>
          t`The same position is on the board for the second time. Check from e8 again.`,
      },
      {
        action: 'e8h5',
        reply: 'h7g8',
        prompt: () =>
          t`One more check from h5 brings the position up a third time.`,
      },
    ],
    mistakePrompt: () =>
      t`Try again. If the checks stop, Black plays the queen to g2 and it is checkmate.`,
    success: () =>
      t`A draw. The same position came up three times, so Black never got to use the extra rook.`,
  }),
];

import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { TextInput } from '@platform/ui-client/text-input';
import { isWaitingForTurn } from '@product/chess-board-core-shared/position';
import type { ChessBoardProps } from '@product/chess-board-shared/chess-board-types';
import { useBoardReader } from '@product/game-ui-client/game-clock';
import { createSignal, createUniqueId, untrack } from 'solid-js';
import type { BoardController } from '../chess-board-controller';
import styles from './chess-board.module.css';
import { useChessSpeech } from './chess-speech';
import { readNotation } from './notation';

type CommandProps = {
  ctrl: BoardController;
  canMove: boolean;
  fen: ChessBoardProps['fen'];
  lastMove: ChessBoardProps['lastMove'];
  announce: (text: string) => void;
};

function useCommands(props: CommandProps) {
  const { t } = useLingui();
  const reader = useBoardReader();
  const speech = useChessSpeech();
  const help = () =>
    t`Enter a move like e4 or Nf3, or type board, rank 2, file e, last or clocks. Escape goes to the board.`;
  const model = untrack(() => props.ctrl.model);
  createSteadyEffect(
    () => {
      const game = model.game();
      const move = game.lastMove ?? (game.isGameOver ? props.lastMove : null);
      if (!move) return '';
      const words = speech.move(game, move);
      return reader.hasGameStatus
        ? words
        : [words, speech.outcome(game)].join(' ').trim();
    },
    (text) => {
      props.announce(text);
    }
  );
  function run(text: string) {
    const game = model.game();
    const command = text.toLowerCase();
    if (!text || command === 'help') return help();
    if (command === 'clocks') return reader.clocks();
    if (command === 'last') {
      const last = game.lastMove ?? props.lastMove;
      return last ? speech.move(game, last) : t`No moves yet.`;
    }
    if (command === 'board') return speech.position(game);
    if (/^(rank [1-8]|file [a-h])$/.test(command))
      return speech.position(game, command.slice(-1));
    return play(text);
  }
  function waiting() {
    const fen = props.fen;
    return (
      fen &&
      isWaitingForTurn(fen, model.game().turn === 'w' ? 'white' : 'black')
    );
  }
  function play(text: string) {
    const game = model.game();
    const ix = model.interaction();
    if (game.isGameOver) return speech.outcome(game);
    if (!props.canMove || !ix.interactive || ix.pendingPromotion || waiting())
      return t`You cannot move now.`;
    const move = readNotation(game.fen, text);
    if (typeof move === 'string') return t`Ambiguous move. Try ${move}.`;
    if (!move) return t`Illegal move. Type help for examples.`;
    model.actions.cancelAll();
    const result = model.actions.drop(move.from, move.to, move.promotion);
    return result.kind === 'applied' ? null : t`You cannot move now.`;
  }
  return { help, run };
}

/** Accepts chess notation and position queries. Only legal moves on the player’s turn reach the board controller. */
export function MatchCommands(props: CommandProps) {
  const { t } = useLingui();
  const { help, run } = useCommands(props);
  const [draft, setDraft] = createSignal('');
  const hint = createUniqueId();
  return (
    <div class={styles['command']}>
      <span hidden id={hint}>
        {help()}
      </span>
      <TextInput
        aria-label={t`Chess move or command`}
        aria-describedby={hint}
        placeholder={t`Move or command`}
        autocomplete="off"
        autocapitalize="off"
        spellcheck={false}
        maxlength={24}
        value={draft()}
        onChangeText={(next) => {
          setDraft(next);
          props.announce('');
        }}
        onKeyDown={(event) => {
          if (
            event.isComposing ||
            (event.key !== 'Escape' && event.key !== 'Enter')
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat) return;
          if (event.key === 'Escape') {
            props.ctrl.focusSquare(props.ctrl.cursor());
          } else {
            const answer = run(draft().trim());
            if (answer) props.announce(answer);
          }
          setDraft('');
        }}
      />
    </div>
  );
}

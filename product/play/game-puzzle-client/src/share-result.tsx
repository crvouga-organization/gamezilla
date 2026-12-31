import { t } from '@lingui/core/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { puzzleLinkPath } from '@product/game-puzzle-shared/puzzle-link';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import type { ResultVerdict } from '@product/game-ui-client/game-result/completion';
import { Show } from 'solid-js';
import { publicBoard, readBoard } from './result-board';
import { useGameTitle } from './use-game-title';
import { useShareOut } from './use-share-out';

function message(path: string, text: string) {
  return {
    path,
    text,
    copied: t`Result copied`,
    notShared: t`Couldn't share the result`,
    notCopied: t`Couldn't copy the result`,
  };
}

function verdictLabel(verdict: ResultVerdict) {
  if (verdict === 'won') return t`I won`;
  return verdict === 'lost' ? t`I lost` : t`Draw`;
}

export function gameMessage(
  title: string,
  verdict: ResultVerdict,
  position: string
) {
  const token = publicBoard(position);
  if (!token) return null;
  const result = verdictLabel(verdict);
  return message(
    `/result/${token}`,
    [t`${title} · ${result}`, t`See the final board and play a game.`].join(
      '\n'
    )
  );
}

export function ShareResult(props: {
  position: string;
  verdict: ResultVerdict;
}) {
  const title = useGameTitle();
  const share = useShareOut();
  const content = () => {
    const token = publicBoard(props.position);
    const board = token && readBoard(token);
    return board
      ? gameMessage(title(board.gameId), props.verdict, props.position)
      : null;
  };
  return (
    <Show when={content()}>
      {(result) => (
        <Action
          purpose="alternative"
          label={t`Share result`}
          task="share"
          scope="command"
          run={() => share(result())}
          dataSet={{ testid: 'share-result' }}
        />
      )}
    </Show>
  );
}

export type PuzzleClaim = {
  status: SolveStatus;
  helped: boolean;
  failed: boolean;
};

function puzzleLabel(attempt: PuzzleClaim) {
  if (attempt.status === 'skipped') return t`Puzzle skipped`;
  if (attempt.status === 'revealed') return t`Solution shown`;
  if (attempt.status !== 'solved') return null;
  if (attempt.failed) return t`Solved on another try`;
  return attempt.helped ? t`Solved with a hint` : t`Puzzle solved`;
}

export function puzzleMessage(
  title: string,
  attempt: PuzzleClaim & { id: string }
) {
  const result = puzzleLabel(attempt);
  if (!result) return null;
  return message(
    puzzleLinkPath(attempt.id),
    [t`${title} · ${result}`, t`Can you solve it too?`].join('\n')
  );
}

import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { PuzzleEditorProps } from '@product/game-puzzle-client/puzzle-packs-client';
import { WarehouseBuilder } from '@product/sokoban-board-client/warehouse';
import { sokobanCorrections } from '@product/sokoban-shared/sokoban-definition';
import { requestSokobanSolvability } from '@product/sokoban-shared/sokoban-game';
import { squareName } from '@product/sokoban-shared/sokoban-notation';
import type { SokobanBoardSolvability } from '@product/sokoban-shared/sokoban-puzzle-packs';
import type { SokobanBoard } from '@product/sokoban-shared/sokoban-types';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';

import { SokobanSizeControls } from './sokoban-size-controls';
import { SOKOBAN_TOOLS, useSokobanEditor } from './use-sokoban-editor';
import { useSokobanWords } from './use-sokoban-words';

type Editor = ReturnType<typeof useSokobanEditor>;

function SolvabilityNotice(props: {
  solvability: SokobanBoardSolvability;
}): JSX.Element {
  const { t } = useLingui();
  const movesText = (moves: number) =>
    moves === 1 ? t`1 move` : t`${moves} moves`;
  const pushesText = (pushes: number) =>
    pushes === 1 ? t`1 push` : t`${pushes} pushes`;
  const detail = (): { severity: 'neutral' | 'warning'; text: string } => {
    const result = props.solvability;
    if (result.status === 'solvable') {
      return {
        severity: 'neutral',
        text:
          result.optimalMoves !== null
            ? t`Solvable! Optimal: ${movesText(result.optimalMoves)} (${pushesText(result.pushes)}). Playtest the board to prove it.`
            : t`Solvable in ${movesText(result.moves)} (${pushesText(result.pushes)}). Playtest the board to prove it.`,
      };
    }
    if (result.status === 'unsolvable') {
      const trapped =
        result.deadlock?.crates.map((c) => squareName(c.cell)).join(', ') ?? '';
      if (result.deadlock?.kind === 'goal-conflict')
        return {
          severity: 'warning',
          text: t`Unsolvable. Too few open goals within reach of ${trapped}. Move a crate or a goal to open another route.`,
        };
      return {
        severity: 'warning',
        text:
          trapped !== ''
            ? t`Unsolvable: crate trapped at ${trapped}. Move it or add a goal.`
            : t`Unsolvable: crates cannot reach every goal from this layout.`,
      };
    }
    return {
      severity: 'neutral',
      text: t`Nothing to correct. Playtest the board to prove it.`,
    };
  };
  return (
    <Alert
      severity={detail().severity}
      dataSet={{
        testid: 'sokoban-ready',
        state: props.solvability.status,
      }}
    >
      {detail().text}
    </Alert>
  );
}

const UNPROVEN: SokobanBoardSolvability = { status: 'inconclusive' };

function useBoardSolvability(
  board: () => SokobanBoard,
  issueCount: () => number
) {
  const [solvability, setSolvability] =
    createSignal<SokobanBoardSolvability>(UNPROVEN);
  createSteadyEffect(
    () => [board(), issueCount()] as const,
    ([currentBoard, count]) => {
      setSolvability(UNPROVEN);
      if (count > 0) return;
      return requestSokobanSolvability(currentBoard, 2_000, (result) =>
        setSolvability(result ?? UNPROVEN)
      );
    }
  );
  return solvability;
}

function Feedback(props: { editor: Editor; board: SokobanBoard }) {
  const { t } = useLingui();
  const words = useSokobanWords();
  const corrections = createMemo(() => sokobanCorrections(props.board));
  const solvability = useBoardSolvability(
    () => props.board,
    () => corrections().length
  );
  const removed = () =>
    props.editor
      .removed()
      .map((entry) => `${entry.kind} ${squareName(entry.cell)}`);
  return (
    <>
      <Show when={props.editor.refusal()}>
        {(refused) => (
          <Alert
            severity="warning"
            dataSet={{ testid: 'sokoban-edit-refusal', code: refused().code }}
          >
            {words.refusal(refused().code, refused().message)}
          </Alert>
        )}
      </Show>
      <Show when={removed().length > 0}>
        <Alert
          severity="neutral"
          dataSet={{ testid: 'sokoban-removed', removed: removed().join(',') }}
        >
          {t`The smaller board removed: ${removed().join(', ')}.`}
        </Alert>
      </Show>
      <Show
        when={corrections().length > 0}
        fallback={<SolvabilityNotice solvability={solvability()} />}
      >
        <Alert severity="warning" dataSet={{ testid: 'sokoban-corrections' }}>
          <Section purpose="sequence">
            <For each={corrections()}>
              {(issue) => (
                <Narrative
                  purpose="body"
                  dataSet={{ testid: `sokoban-correction-${issue.code}` }}
                >
                  {words.refusal(issue.code, issue.message)}
                </Narrative>
              )}
            </For>
          </Section>
        </Alert>
      </Show>
    </>
  );
}

function UnreadableDraft(props: {
  onChooseCopy: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="validation">
      <Alert severity="error">
        <Trans>
          This draft cannot be opened. Choose an earlier saved copy to keep
          editing.
        </Trans>
      </Alert>
      <Show when={props.onChooseCopy}>
        {(choose) => (
          <Action
            purpose="alternative"
            label={t`Choose a saved copy`}
            run={() => choose()()}
            dataSet={{ testid: 'sokoban-editor-choose-copy' }}
          />
        )}
      </Show>
    </Section>
  );
}

/** The shared builder owns saving, undo, validation, playtesting and publication. */
export function SokobanEditor(props: PuzzleEditorProps): JSX.Element {
  const editor = useSokobanEditor(props);
  const words = useSokobanWords();
  return (
    <Show
      when={editor.board()}
      fallback={<UnreadableDraft onChooseCopy={props.onChooseCopy} />}
    >
      {(board) => (
        <WarehouseBuilder
          words={words}
          tools={SOKOBAN_TOOLS}
          chosen={editor.tool()}
          choose={editor.setTool}
          edit={editor.edit}
          disabled={props.disabled}
          board={board()}
        >
          <SokobanSizeControls
            board={board()}
            disabled={props.disabled}
            onResize={editor.resize}
          />
          <Feedback editor={editor} board={board()} />
          <Supplement purpose="instruction">
            <Trans>
              Choose a tool, then a square. Walls and outside squares remove any
              piece on them; erasing makes plain floor.
            </Trans>
          </Supplement>
        </WarehouseBuilder>
      )}
    </Show>
  );
}

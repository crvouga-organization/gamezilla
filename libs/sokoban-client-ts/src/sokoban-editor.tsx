import type { PuzzleEditorProps } from '@libs/game-puzzle-client-ts/puzzle-content-client';
import { sokobanCorrections } from '@libs/sokoban-shared-ts/sokoban-definition';
import {
  type SokobanBoard,
  squareName,
} from '@libs/sokoban-shared-ts/sokoban-types';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { WarehouseBuilder } from '@pkgs/sokoban-board-client-ts/warehouse';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Supplement } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

import { SokobanSizeControls } from './sokoban-size-controls';
import { SOKOBAN_TOOLS, useSokobanEditor } from './use-sokoban-editor';
import { useSokobanWords } from './use-sokoban-words';

type Editor = ReturnType<typeof useSokobanEditor>;

function Feedback(props: { editor: Editor; board: SokobanBoard }) {
  const { t } = useLingui();
  const words = useSokobanWords();
  const corrections = createMemo(() => sokobanCorrections(props.board));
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
        fallback={
          <Alert severity="neutral" dataSet={{ testid: 'sokoban-ready' }}>
            <Trans>Nothing to correct. Playtest the board to prove it.</Trans>
          </Alert>
        }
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

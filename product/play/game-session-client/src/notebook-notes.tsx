import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ResponseField } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { createMemo, createSignal, Show } from 'solid-js';
import { NOTE_LIMIT, type SavedVariation } from './analysis-notebook';
import type { AnalysisLine } from './companion-analysis';
import type { Notebook } from './notebook-progress';

type Selection = {
  entry: SavedVariation;
  ply: number;
  positionLabel: string;
};

function EditNote(props: {
  selection: Selection;
  book: Notebook;
  close: () => void;
}) {
  const { entry, ply, positionLabel } = props.selection;
  const original = entry.notes?.[ply] ?? '';
  const [draft, edit] = createSignal(original);
  async function save() {
    if (!(await props.book.annotate(entry, ply, draft())))
      throw new Error('Unable to update this position');
  }
  return (
    <Change
      visible
      consequence="change"
      title={<Trans>Private note · {positionLabel}</Trans>}
      submitDataSet={{ testid: 'companion-note-save' }}
      cancelDataSet={{ testid: 'companion-note-cancel' }}
      submitLabel={
        draft().trim() || !original ? (
          <Trans>Save note</Trans>
        ) : (
          <Trans>Remove note</Trans>
        )
      }
      submitDisabled={draft().trim() === original || props.book.pending()}
      operation={save}
      loadingLabel={<Trans>Saving note…</Trans>}
      successTitle={<Trans>Note updated</Trans>}
      errorTitle={<Trans>Couldn't save the note on this device</Trans>}
      errorBody={
        <Trans>
          Your earlier note is unchanged. Go back to keep what you wrote, then
          try again.
        </Trans>
      }
      dismissDataSet={{ testid: 'companion-note-done' }}
      onClose={props.close}
    >
      <ResponseField
        meaning="description"
        label={t`What do you want to remember?`}
        value={draft()}
        onEdit={edit}
        help={t`Only on this device. Shared lines omit your notes. Clear the text to remove a note.`}
        limit={NOTE_LIMIT}
        testId="companion-note-input"
      />
    </Change>
  );
}

function positionLabel(line: AnalysisLine, ply: number) {
  const label = line.variation()[ply - 1]?.played.label;
  return ply === 0 ? t`Starting position` : t`Move ${ply} · ${label}`;
}

type NotePosition = { entry: SavedVariation; line: AnalysisLine };

export function CurrentNote(props: NotePosition) {
  const ply = () => props.line.path().length;
  return (
    <Show when={props.entry.notes?.[ply()]}>
      {(note) => (
        <Narrative
          purpose="reference"
          update="event"
          testId="companion-note-text"
        >
          {positionLabel(props.line, ply())} · {note()}
        </Narrative>
      )}
    </Show>
  );
}

function NextNote(props: NotePosition & { close: () => void }) {
  const ply = () => props.line.path().length;
  const next = createMemo(() => {
    const steps = Object.keys(props.entry.notes ?? {}).map(Number);
    return (
      steps.find((step) => step > ply()) ?? steps.find((step) => step < ply())
    );
  });
  return (
    <Show when={next() !== undefined}>
      <Action
        scope="command"
        purpose="alternative"
        label={
          <Trans>Next note · {positionLabel(props.line, next() ?? 0)}</Trans>
        }
        run={() => {
          props.line.seek(next() ?? ply());
          props.close();
        }}
        dataSet={{ testid: 'companion-note-next' }}
      />
    </Show>
  );
}

export function NotebookNotes(
  props: NotePosition & {
    book: Notebook;
    close: () => void;
  }
) {
  const [selection, select] = createSignal<Selection>();
  const ply = () => props.line.path().length;
  const note = () => props.entry.notes?.[ply()];
  const label = () => positionLabel(props.line, ply());
  return (
    <>
      <CurrentNote line={props.line} entry={props.entry} />
      <Section purpose="commands">
        <Action
          scope="command"
          purpose="alternative"
          label={
            note() ? (
              <Trans>Edit private note</Trans>
            ) : (
              <Trans>Add private note</Trans>
            )
          }
          disabled={props.book.pending()}
          run={() =>
            select({ entry: props.entry, ply: ply(), positionLabel: label() })
          }
          dataSet={{ testid: 'companion-note-edit' }}
        />
        <NextNote entry={props.entry} line={props.line} close={props.close} />
      </Section>
      <Show when={selection()} keyed>
        {(target) => (
          <EditNote
            book={props.book}
            selection={target}
            close={() => select(undefined)}
          />
        )}
      </Show>
    </>
  );
}

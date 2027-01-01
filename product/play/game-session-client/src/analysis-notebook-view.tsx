import { plural, t } from '@lingui/core/macro';
import { createDisplayTimedValue } from '@platform/clock-client/display-refresh';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Continuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, createUniqueId, Show } from 'solid-js';
import type { SavedVariation } from './analysis-notebook';
import {
  type AnalysisLine,
  PREVIEW_MOVES,
  type VariationEntry,
  variationPreview,
} from './companion-analysis';

import { CurrentNote, NotebookNotes } from './notebook-notes';
import {
  type Notebook,
  NotebookProgress,
  type PracticeBook,
} from './notebook-progress';
import { NotebookSearch } from './notebook-search';

import { VariationTransfer } from './variation-transfer-view';

type Props = {
  book: PracticeBook;
  line: AnalysisLine;
  restore: (entry: VariationEntry) => boolean;
  launcher?: Continuation | undefined;
};

function SavedMoves(props: { line: AnalysisLine; entry: SavedVariation }) {
  const id = createUniqueId();
  const [expanded, setExpanded] = createSignal(false);
  const moves = () => {
    const { index, actions } = props.entry;
    return variationPreview(props.line.source, index, actions, true);
  };
  return (
    <>
      <Action
        scope="command"
        purpose="alternative"
        label={
          expanded() ? <Trans>Hide moves</Trans> : <Trans>Show all moves</Trans>
        }
        expanded={expanded()}
        controls={expanded() ? id : undefined}
        run={() => setExpanded((open) => !open)}
        dataSet={{ testid: 'companion-line-expand' }}
      />
      <Show when={expanded()}>
        <Narrative purpose="reference" id={id} testId="companion-line-moves">
          {moves() ?? <Trans>The rest of this line is unavailable.</Trans>}
        </Narrative>
      </Show>
    </>
  );
}

function SavedRow(props: {
  book: Notebook;
  line: AnalysisLine;
  entry: SavedVariation;
  restore: Props['restore'];
}) {
  const [confirm, setConfirm] = createSignal(false);
  const [invalid, setInvalid] = createSignal(false);
  const label = createMemo(() => {
    const { index, before, actions } = props.entry;
    const source = props.line.source;
    if (source.moves[index]?.before !== before) return null;
    return variationPreview(source, index, actions);
  });
  return (
    <Section purpose="sequence">
      <Narrative purpose="metadata">
        <Trans>
          Before move {props.entry.index + 1} ·{' '}
          {plural(props.entry.actions.length, {
            one: '# move',
            other: '# moves',
          })}
        </Trans>
      </Narrative>
      <Show when={label()} keyed>
        {(text) => (
          <Action
            label={text}
            purpose="alternative"
            disabled={props.book.pending() || confirm()}
            run={() => setInvalid(!props.restore(props.entry))}
            dataSet={{ testid: 'companion-line-restore' }}
          />
        )}
      </Show>
      <Show when={label() && props.entry.actions.length > PREVIEW_MOVES}>
        <SavedMoves line={props.line} entry={props.entry} />
      </Show>
      <Show when={invalid() || !label()}>
        <Narrative purpose="metadata" update="event">
          <Trans>
            This line no longer matches the game. Your current line has not
            changed.
          </Trans>
        </Narrative>
      </Show>
      <NotebookProgress entry={props.entry} line={props.line} preview />
      <RemoveLine
        book={props.book}
        entry={props.entry}
        confirming={confirm()}
        change={setConfirm}
      />
    </Section>
  );
}

function RemoveLine(props: {
  book: Notebook;
  entry: SavedVariation;
  confirming: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <Show
      when={props.confirming}
      fallback={
        <Action
          scope="command"
          purpose="alternative"
          label={<Trans>Remove saved line</Trans>}
          run={() => props.change(true)}
          disabled={props.book.pending()}
          dataSet={{ testid: 'companion-line-remove' }}
        />
      }
    >
      <Action
        purpose="request-removal"
        label={<Trans>Remove from this device</Trans>}
        run={() => props.book.remove(props.entry)}
        disabled={props.book.pending()}
        dataSet={{ testid: 'companion-line-confirm' }}
      />
      <Action
        label={<Trans>Cancel</Trans>}
        purpose="alternative"
        disabled={props.book.pending()}
        run={() => props.change(false)}
      />
    </Show>
  );
}

export function NotebookError(props: { book: Notebook }) {
  const error = () => props.book.error();
  return (
    <Show when={error()}>
      <Narrative purpose="metadata" update="event">
        <Show
          when={error() === 'full'}
          fallback={
            error() === 'practice' ? (
              <Trans>
                Couldn’t save this practice result. Try again to update the
                review date.
              </Trans>
            ) : error() === 'read' ? (
              <Trans>Couldn’t read saved lines on this device.</Trans>
            ) : (
              <Trans>
                Couldn’t update saved lines on this device. Check your storage
                and repeat the action.
              </Trans>
            )
          }
        >
          <Trans>Save up to 24 lines per game and 128 moves per line.</Trans>
        </Show>
      </Narrative>
      <Show when={error() === 'read' || error() === 'practice'}>
        <Action
          purpose="primary"
          label={<Trans>Try again</Trans>}
          disabled={props.book.pending()}
          run={props.book.retry}
        />
      </Show>
    </Show>
  );
}

function SaveLine(props: { book: PracticeBook }) {
  return (
    <Show
      when={
        props.book.ready() &&
        props.book.current().actions.length &&
        !props.book.saved()
      }
    >
      <Action
        purpose="alternative"
        disabled={props.book.pending()}
        label={<Trans>Save line on this device</Trans>}
        run={() => props.book.save(props.book.current())}
        dataSet={{ testid: 'companion-line-save' }}
      />
    </Show>
  );
}

function dueLines(entries: readonly SavedVariation[], now: number) {
  const due: SavedVariation[] = [];
  let next = Infinity;
  for (const entry of entries) {
    if (!entry.practice) continue;
    const at = Math.min(
      ...Object.values(entry.practice).map((seat) => seat.due)
    );
    if (at <= now) due.push(entry);
    else next = Math.min(next, at);
  }
  return { due, next };
}

function useSavedFilters(book: Notebook) {
  const [due, showDue] = createSignal(false);
  const [query, edit] = createSignal('');
  const reviews = createDisplayTimedValue(
    (now) => dueLines(book.entries(), now),
    ({ next }, now) =>
      Number.isFinite(next) ? Math.min(next, now + 86_400_000) : null
  );
  const count = () => reviews().due.length;
  createSteadyEffect(count, (remaining) => {
    if (!remaining) showDue(false);
  });
  const entries = () => (due() ? reviews().due : book.entries());
  return { query, edit, due, showDue, count, entries };
}

type NotebookProps = Props & {
  filters: ReturnType<typeof useSavedFilters>;
  close: () => void;
};

function NotebookContents(props: NotebookProps) {
  const restore = (entry: VariationEntry) => {
    if (!props.restore(entry)) return false;
    props.close();
    return true;
  };
  const filters = props.filters;
  return (
    <Section purpose="workflow">
      <Show when={props.book.saved()}>
        {(entry) => (
          <NotebookNotes
            book={props.book}
            entry={entry()}
            line={props.line}
            close={props.close}
          />
        )}
      </Show>
      <NotebookError book={props.book} />
      <Section purpose="commands">
        <Action
          purpose="alternative"
          scope="command"
          selected={!filters.due()}
          label={<Trans>All lines ({props.book.entries().length})</Trans>}
          run={() => filters.showDue(false)}
        />
        <Action
          purpose="alternative"
          scope="command"
          selected={filters.due()}
          disabled={filters.count() === 0}
          label={<Trans>Due now ({filters.count()})</Trans>}
          run={() => filters.showDue(!filters.due())}
          dataSet={{ testid: 'companion-line-due' }}
        />
      </Section>
      <NotebookSearch
        entries={filters.entries()}
        line={props.line}
        query={filters.query()}
        edit={filters.edit}
      >
        {(entry) => (
          <SavedRow
            line={props.line}
            entry={entry}
            book={props.book}
            restore={restore}
          />
        )}
      </NotebookSearch>
    </Section>
  );
}

function SavedLines(props: Props) {
  const [visible, show] = createSignal(false);
  const close = () => show(false);
  const filters = useSavedFilters(props.book);
  const count = () => props.book.entries().length;
  return (
    <>
      <Action
        purpose="alternative"
        label={<Trans>Saved lines ({count()})</Trans>}
        name={t`Saved lines (${count()}) · Notebook`}
        continuation={props.launcher}
        opens="dialog"
        run={() => show(true)}
        dataSet={{ testid: 'companion-line-saved' }}
      />
      <Show when={!visible()}>
        <Show when={props.book.saved()}>
          {(entry) => (
            <>
              <Narrative purpose="metadata" update="event">
                <Trans>Line saved on this device.</Trans>
              </Narrative>
              <CurrentNote line={props.line} entry={entry()} />
              <NotebookProgress entry={entry()} line={props.line} />
            </>
          )}
        </Show>
        <NotebookError book={props.book} />
      </Show>
      <Surface
        purpose="review"
        visible={visible()}
        title={<Trans>Notebook</Trans>}
        onClose={close}
        closeDataSet={{ testid: 'companion-line-saved-close' }}
      >
        <NotebookContents
          book={props.book}
          line={props.line}
          filters={filters}
          restore={props.restore}
          close={close}
        />
      </Surface>
    </>
  );
}

export function AnalysisNotebook(props: Props): JSX.Element {
  return (
    <>
      <SaveLine book={props.book} />
      <Show
        when={props.book.entries().length}
        fallback={<NotebookError book={props.book} />}
      >
        <SavedLines
          book={props.book}
          line={props.line}
          restore={props.restore}
          launcher={props.launcher}
        />
      </Show>
      <VariationTransfer line={props.line} restore={props.restore} />
    </>
  );
}

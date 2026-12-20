import { plural } from '@lingui/core/macro';
import { createTimedValue } from '@pkgs/clock-client-ts/solid';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  Show,
  untrack,
} from 'solid-js';
import {
  type SavedVariation,
  sameVariation,
  useAnalysisNotebook,
} from './analysis-notebook';
import {
  type AnalysisLine,
  PREVIEW_MOVES,
  variationPreview,
} from './companion-analysis';

import { NotebookNotes } from './notebook-notes';
import { type Notebook, NotebookProgress } from './notebook-progress';
import { NotebookSearch } from './notebook-search';

import { VariationTransfer } from './variation-transfer-view';

type Props = {
  book?: Notebook | undefined;
  line: AnalysisLine;
  index: number;
  restore: (entry: SavedVariation) => boolean;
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
          label={<Trans>Try again</Trans>}
          disabled={props.book.pending()}
          run={props.book.retry}
        />
      </Show>
    </Show>
  );
}

function SaveLine(props: {
  book: Notebook;
  line: AnalysisLine;
  index: number;
}) {
  const current = createMemo(
    (): SavedVariation => ({
      before: props.line.recorded.before,
      index: props.index,
      actions: props.line.variation().map((move) => move.action),
    })
  );
  const saved = createMemo(() =>
    props.book.entries().find((entry) => sameVariation(entry, current()))
  );
  return (
    <Show when={current().actions.length > 0 && props.book.ready()}>
      <Show
        when={saved()}
        fallback={
          <Action
            purpose="alternative"
            disabled={props.book.pending()}
            label={<Trans>Save line on this device</Trans>}
            run={() => props.book.save(current())}
            dataSet={{ testid: 'companion-line-save' }}
          />
        }
      >
        {(entry) => (
          <>
            <Narrative purpose="metadata" update="event">
              <Trans>
                Line saved on this device. Rehearse a side to schedule reviews.
              </Trans>
            </Narrative>
            <NotebookNotes
              book={props.book}
              entry={entry()}
              line={props.line}
            />
            <NotebookProgress entry={entry()} line={props.line} />
          </>
        )}
      </Show>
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

function SavedLines(props: {
  book: Notebook;
  line: AnalysisLine;
  restore: Props['restore'];
}) {
  const [mode, change] = createSignal<'closed' | 'all' | 'due'>('closed');
  const reviews = createTimedValue(
    (now) => dueLines(props.book.entries(), now),
    ({ next }, now) =>
      Number.isFinite(next) ? Math.min(next, now + 86_400_000) : null
  );
  const count = () => reviews().due.length;
  createEffect(count, (remaining) => {
    if (!remaining) change((current) => (current === 'due' ? 'all' : current));
  });
  const entries = () =>
    mode() === 'due' ? reviews().due : props.book.entries();
  return (
    <>
      <Section purpose="commands">
        <Action
          purpose="alternative"
          scope="command"
          expanded={mode() !== 'closed'}
          label={<Trans>Saved lines ({props.book.entries().length})</Trans>}
          run={() => change(mode() === 'closed' ? 'all' : 'closed')}
          dataSet={{ testid: 'companion-line-saved' }}
        />
        <Action
          purpose="alternative"
          scope="command"
          selected={mode() === 'due'}
          disabled={count() === 0}
          label={<Trans>Due now ({count()})</Trans>}
          run={() => change(mode() === 'due' ? 'all' : 'due')}
          dataSet={{ testid: 'companion-line-due' }}
        />
      </Section>
      <Show when={mode() !== 'closed'}>
        <NotebookSearch entries={entries()} line={props.line}>
          {(entry) => (
            <SavedRow
              line={props.line}
              entry={entry}
              book={props.book}
              restore={props.restore}
            />
          )}
        </NotebookSearch>
      </Show>
    </>
  );
}

export function AnalysisNotebook(props: Props): JSX.Element {
  return (
    <>
      <DeviceLines
        book={props.book}
        line={props.line}
        index={props.index}
        restore={props.restore}
      />
      <VariationTransfer
        line={props.line}
        index={props.index}
        restore={props.restore}
      />
    </>
  );
}

function DeviceLines(props: Props): JSX.Element {
  const scope = untrack(() => props.line.source.notebook);
  if (!useKvOptional() || !scope?.owner) return null;
  const book =
    untrack(() => props.book) ?? useAnalysisNotebook(scope.owner, scope.record);
  return (
    <>
      <SaveLine book={book} line={props.line} index={props.index} />
      <NotebookError book={book} />
      <Show when={book.entries().length}>
        <SavedLines book={book} line={props.line} restore={props.restore} />
      </Show>
    </>
  );
}

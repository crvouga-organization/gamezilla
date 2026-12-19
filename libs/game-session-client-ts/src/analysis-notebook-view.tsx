import { plural } from '@lingui/core/macro';
import { useKvOptional } from '@pkgs/kv-root-client-ts/solid';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  For,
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

type Notebook = ReturnType<typeof useAnalysisNotebook>;
type Props = {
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

function NotebookError(props: { book: Notebook }) {
  const error = () => props.book.error();
  return (
    <Show when={error()}>
      <Narrative purpose="metadata" update="event">
        <Show
          when={error() === 'full'}
          fallback={
            error() === 'read' ? (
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
      <Show when={error() === 'read'}>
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
    props.book.entries().some((entry) => sameVariation(entry, current()))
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
        <Narrative purpose="metadata" update="event">
          <Trans>Line saved on this device.</Trans>
        </Narrative>
      </Show>
    </Show>
  );
}

export function AnalysisNotebook(props: Props): JSX.Element {
  const scope = untrack(() => props.line.source.notebook);
  if (!useKvOptional() || !scope?.owner) return null;
  const book = useAnalysisNotebook(scope.owner, scope.record);
  const [show, toggle] = createSignal(false);
  return (
    <>
      <SaveLine book={book} line={props.line} index={props.index} />
      <NotebookError book={book} />
      <Show when={book.entries().length}>
        <Action
          purpose="alternative"
          scope="command"
          expanded={show()}
          label={<Trans>Saved lines ({book.entries().length})</Trans>}
          run={() => toggle((open) => !open)}
          dataSet={{ testid: 'companion-line-saved' }}
        />
        <Show when={show()}>
          <For each={book.entries()}>
            {(entry) => (
              <SavedRow
                line={props.line}
                entry={entry}
                book={book}
                restore={props.restore}
              />
            )}
          </For>
        </Show>
      </Show>
    </>
  );
}

import {
  type Entry,
  LINE_NAME_LIMIT,
  type StudyBook,
  type TrainingSide,
  validLineName,
} from '@product/chess-study-client/study-book';
import {
  COMMENT_LIMIT,
  EMPTY_NOTE,
  GLYPHS,
  type MoveNote,
  NAG_LIMIT,
  validComment,
} from '@product/chess-study-client/study-notes';
import {
  lineNotation,
  type Session,
  type StudyState,
} from '@product/chess-study-client/study-session';
import { t } from '@lingui/core/macro';
import { useClipboard } from '@platform/device-client/solid';
import { GameActivity } from '@platform/game-ui-client/game-activity';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Field,
  ResponseField,
} from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import type { LibraryState } from './study-library';
import { LineResults, type Progress } from './study-lines';
import { StudyMarkEditor } from './study-mark-editor';

export function moveLabel(
  position: string,
  index: number,
  san: string,
  note?: MoveNote
) {
  const fields = position.trim().split(/\s+/);
  const ply = Number(fields[1] === 'b') + index;
  const number =
    Number(fields[5]) + Math.floor(ply / 2) + (ply % 2 ? '...' : '.');
  const glyphs =
    note?.nags
      .map((nag, i) => {
        const glyph = GLYPHS[nag - 1];
        return glyph ? (i ? ' ' : '') + glyph : ' $' + nag;
      })
      .join('') ?? '';
  const move = number + ' ' + san + glyphs;
  if (note?.marks?.length) return t`${move} · Marked board`;
  return note?.comment ? t`${move} · Note` : move;
}

function glyphNames() {
  return [
    t`Good move`,
    t`Mistake`,
    t`Brilliant move`,
    t`Blunder`,
    t`Interesting move`,
    t`Dubious move`,
  ];
}

type EditorProps = { state: StudyState; move: string };

function useComment(s: StudyState) {
  const note = () => s.branch()?.notes?.[s.moves().length] ?? EMPTY_NOTE;
  const [draft, setDraft] = createSignal<string>();
  const text = () => draft() ?? note().comment;
  const edit = (comment: string) => {
    setDraft(comment);
    if (validComment(comment))
      s.annotate({ ...note(), comment: comment.trim() });
  };
  return { note, edit, text };
}

export function StudyAnnotation(props: EditorProps): JSX.Element {
  const s = props.state;
  const { note, edit, text } = useComment(s);
  const other = () => note().nags.filter((n) => n < 1 || n > GLYPHS.length);
  const toggle = (nag: number) => {
    const current = note().nags;
    const nags = current.includes(nag)
      ? current.filter((value) => value !== nag)
      : [nag, ...other()];
    s.annotate({ ...note(), nags });
  };
  return (
    <Section purpose="form">
      <ResponseField
        meaning="comment"
        label={t`Comment on ${props.move}`}
        value={text()}
        onEdit={edit}
        limit={COMMENT_LIMIT}
        placeholder={t`What is the idea behind this move?`}
        help={t`Changes save automatically on all lines that share this move.`}
        invalid={!validComment(text())}
        error={
          !validComment(text())
            ? t`Remove curly braces to save this comment.`
            : undefined
        }
      />
      <Section purpose="tools">
        <For each={GLYPHS}>
          {(glyph, i) => (
            <Action
              scope="item"
              purpose="alternative"
              label={glyph}
              name={glyph + ' ' + glyphNames()[i()]}
              disabled={other().length >= NAG_LIMIT}
              selected={note().nags.includes(i() + 1)}
              run={() => toggle(i() + 1)}
            />
          )}
        </For>
        <Show when={note().nags.length}>
          <Action
            scope="item"
            purpose="support"
            label={t`Clear symbols`}
            run={() => s.annotate({ ...note(), nags: [] })}
          />
        </Show>
      </Section>
      <StudyMarkEditor
        marks={note().marks ?? []}
        onChange={(marks) => s.annotate({ ...note(), marks })}
      />
    </Section>
  );
}

function LineName(props: {
  entry: Entry;
  book: StudyBook;
  cancel: () => void;
}) {
  const [draft, setDraft] = createSignal(props.entry.lineName ?? '');
  const valid = () => validLineName(draft().trim());
  const save = () => {
    if (valid()) props.book.rename(props.entry, draft());
  };
  return (
    <Section purpose="form">
      <Field
        meaning="text"
        label={t`Line name`}
        value={draft()}
        limit={LINE_NAME_LIMIT}
        initial
        onEdit={setDraft}
        onSubmit={save}
        help={t`Names stay private unless you export the entire study with line names.`}
      />
      <Section purpose="tools">
        <Action
          purpose="primary"
          scope="item"
          label={t`Save name`}
          disabled={!valid()}
          run={save}
        />
        <Action
          scope="item"
          purpose="alternative"
          label={t`Cancel`}
          run={props.cancel}
        />
      </Section>
    </Section>
  );
}

function RemoveLine(props: {
  entry: Entry;
  cancel: () => void;
  remove: () => void;
}) {
  return (
    <Section purpose="form">
      <Narrative purpose="instruction" update="event">
        {props.entry.result === 'branch'
          ? t`Remove this line and its notes? Other lines keep their shared notes.`
          : t`Remove this practice result?`}
      </Narrative>
      <Section purpose="tools">
        <Action
          scope="item"
          purpose="alternative"
          label={t`Cancel`}
          run={props.cancel}
        />
        <Action
          scope="item"
          purpose="request-removal"
          label={t`Confirm removal`}
          run={props.remove}
        />
      </Section>
    </Section>
  );
}

function LineActions(props: {
  entry: Entry;
  name: string;
  available: boolean;
  resume: () => void;
  edit: () => void;
  remove: () => void;
}) {
  const { entry, name } = props;
  const branch = entry.result === 'branch';
  return (
    <Section purpose="tools">
      <Action
        purpose="alternative"
        scope="item"
        disabled={!props.available}
        label={
          branch
            ? t`Resume`
            : entry.result === 'retry'
              ? t`Retry`
              : t`Practice again`
        }
        name={
          branch
            ? t`Resume ${name}`
            : entry.result === 'retry'
              ? t`Retry ${name}`
              : t`Practice again ${name}`
        }
        run={props.resume}
      />
      <Show when={branch}>
        <Action
          scope="item"
          purpose="alternative"
          label={entry.lineName ? t`Rename` : t`Name line`}
          name={entry.lineName ? t`Rename ${name}` : t`Name line ${name}`}
          run={props.edit}
        />
      </Show>
      <Action
        scope="item"
        purpose="support"
        label={t`Remove`}
        name={
          branch ? t`Remove line ${name}` : t`Remove practice result ${name}`
        }
        run={props.remove}
      />
    </Section>
  );
}

export function StudyLoadFailure(props: {
  book: StudyBook;
  onExit: () => void;
}): JSX.Element {
  return (
    <Show when={props.book.loadFailed()}>
      <GameActivity activity="study" name={t`Study`} finish={props.onExit}>
        <Section purpose="actions">
          <Narrative purpose="instruction" update="event">
            <Trans>
              Couldn’t load your saved lines. Retry to open this study without
              replacing them.
            </Trans>
          </Narrative>
          <Action
            purpose="primary"
            label={t`Retry loading`}
            run={props.book.retryLoad}
          />
        </Section>
      </GameActivity>
    </Show>
  );
}

export function StudySaveWarning(props: {
  book: StudyBook;
  retry?: boolean;
  leave?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Show when={props.book.saveFailed()}>
      <Narrative purpose="instruction" update="event">
        {props.retry
          ? t`Changes couldn’t be saved on this device. Retry before leaving. You can also copy moves and notes as PGN from the analysis board.`
          : t`Changes not saved. Open My lines to retry.`}
      </Narrative>
      <Show when={props.retry}>
        <Action
          purpose="alternative"
          label={t`Retry save`}
          run={props.book.retrySave}
        />
      </Show>
      <Show when={props.leave} keyed>
        {(leave) => (
          <Action
            purpose="alternative"
            label={t`Leave without saving`}
            run={leave}
          />
        )}
      </Show>
    </Show>
  );
}

export function UndoRemoval(props: { book: StudyBook }): JSX.Element {
  return (
    <Show when={props.book.lastRemoved()} keyed>
      {(entry) => {
        const name = entry.lineName ?? lineNotation(entry).notation;
        return (
          <Section purpose="sequence">
            <Narrative purpose="instruction" update="event">
              {entry.result === 'branch'
                ? t`Removed line ${name}.`
                : t`Removed practice result for ${name}.`}
            </Narrative>
            <Narrative purpose="metadata">
              <Trans>
                You can undo removals until you edit or leave this study.
              </Trans>
            </Narrative>
            <Action
              purpose="alternative"
              label={t`Undo removal`}
              run={props.book.undoRemoval}
            />
          </Section>
        );
      }}
    </Show>
  );
}

export function SavedRow(props: {
  readonly puzzle: {
    readonly state: StudyState;
    readonly book: StudyBook;
    readonly open: (session: Session) => void;
  };
  readonly entry: Entry;
}): JSX.Element {
  const entry = props.entry;
  const { notation, available } = lineNotation(entry);
  const name = entry.lineName ?? notation;
  const branch = entry.result === 'branch';
  const [mode, setMode] = createSignal<'open' | 'name' | 'remove'>('open');
  const cancel = () => setMode('open');
  const remove = () => {
    if (props.puzzle.state.branch() === entry) props.puzzle.state.jump(0);
    props.puzzle.book.remove(entry);
  };
  const resume = () =>
    props.puzzle.open({
      line: {
        ...entry,
        title: t`Saved line`,
        explanation: t`You found the saved continuation.`,
      },
      practice: !branch,
      resume: branch,
    });
  return (
    <Section purpose="exercise">
      <Show when={entry.lineName}>
        <Narrative purpose="label">{entry.lineName}</Narrative>
      </Show>
      <Narrative purpose="instruction">{notation}</Narrative>
      <LineResults entry={entry} />
      <Switch>
        <Match when={mode() === 'name'}>
          <LineName entry={entry} book={props.puzzle.book} cancel={cancel} />
        </Match>
        <Match when={mode() === 'remove'}>
          <RemoveLine entry={entry} remove={remove} cancel={cancel} />
        </Match>
        <Match when={mode() === 'open'}>
          <LineActions
            entry={entry}
            name={name}
            available={available}
            resume={resume}
            edit={() => setMode('name')}
            remove={() => setMode('remove')}
          />
        </Match>
      </Switch>
    </Section>
  );
}

export function StudyCopy(props: {
  readonly format: 'PGN' | 'FEN';
  readonly text: string;
}): JSX.Element {
  const clipboard = useClipboard();
  const [status, setStatus] = createSignal<
    'ready' | 'pending' | 'copied' | 'failed'
  >('ready');
  async function copy() {
    if (status() === 'pending') return;
    setStatus('pending');
    try {
      await clipboard.writeText(props.text);
      setStatus('copied');
    } catch {
      setStatus('failed');
    }
  }
  return (
    <>
      <Action
        purpose="alternative"
        label={
          status() === 'pending'
            ? t`Copying ${props.format}…`
            : t`Copy ${props.format}`
        }
        disabled={status() === 'pending'}
        run={() => void copy()}
      />
      <Narrative purpose="metadata" update="event">
        <Switch>
          <Match when={status() === 'copied'}>
            {t`${props.format} copied.`}
          </Match>
          <Match when={status() === 'failed'}>
            {t`Couldn’t copy ${props.format}. Try again or select the text above and copy it manually.`}
          </Match>
        </Switch>
      </Narrative>
    </>
  );
}

export function SavedFilters(props: { library: LibraryState }): JSX.Element {
  const library = props.library;
  return (
    <Section purpose="form">
      <Field
        meaning="search"
        accessibleName={t`Search saved lines`}
        placeholder={t`Line name or moves`}
        value={library.query()}
        onEdit={library.search}
        dataSet={{ sensitive: 'true' }}
      />
      <Choice<Progress>
        purpose="classification"
        accessibleName={t`Filter saved lines by progress`}
        options={[
          { key: 'all', label: t`All` },
          { key: 'unfinished', label: t`Unfinished` },
          { key: 'due', label: t`Due for review` },
        ]}
        value={library.progress()}
        change={library.select}
      />
      <Show when={library.progress() !== 'all'}>
        <Choice<TrainingSide>
          purpose="classification"
          accessibleName={t`Practice side`}
          options={[
            { key: 'white', label: t`White` },
            { key: 'black', label: t`Black` },
          ]}
          value={library.side()}
          change={library.changeSide}
        />
      </Show>
      <Show when={library.filtering()}>
        <Narrative purpose="metadata" update="event">
          <Trans>
            {library.results().length} of {library.saved().length} saved lines
          </Trans>
        </Narrative>
        <Action
          scope="item"
          purpose="support"
          label={t`Reset filters`}
          run={library.reset}
        />
        <Show when={!library.results().length}>
          <Narrative purpose="instruction">
            <Trans>No saved lines match these filters.</Trans>
          </Narrative>
        </Show>
      </Show>
    </Section>
  );
}

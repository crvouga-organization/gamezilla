import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { ResponseField } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { readNotation } from '@product/chess-rules-shared/notation';
import type { variantLine } from '@product/chess-rules-shared/variant';
import {
  type Entry,
  LIMIT,
  LINE_NAME_LIMIT,
  type StudyBook,
} from '@product/chess-study-client/study-book';
import {
  COMMENT_LIMIT,
  MARK_LIMIT,
  NAG_LIMIT,
} from '@product/chess-study-client/study-notes';
import {
  canonicalPosition,
  MAX_MOVES,
  PGN_LIMIT,
  type PgnGame,
  pgnHeader,
} from '@product/chess-study-client/study-pgn';
import {
  lineEntry,
  variationLines,
} from '@product/chess-study-client/study-pgn-export';
import {
  createPgnRunner,
  type PgnJob,
} from '@product/chess-study-client/study-pgn-jobs';
import { FEN_LIMIT } from '@product/chess-study-client/study-position';
import {
  analysis,
  type Session,
  type StudyState,
  savedBranches,
} from '@product/chess-study-client/study-session';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import { StudyCopy } from './study-annotation';

function FenCopy(props: {
  readonly fen: string;
  readonly edited: boolean;
  readonly restore: () => void;
}) {
  return (
    <Show
      when={!props.edited}
      fallback={
        <Action
          purpose="alternative"
          label={t`Restore current FEN`}
          run={props.restore}
        />
      }
    >
      <StudyCopy format="FEN" text={props.fen} />
    </Show>
  );
}

type FenProps = {
  readonly fen: string;
  readonly outcome: ReturnType<typeof variantLine>;
  readonly analyze: (fen: string, variant?: 'Chess960') => void;
};

function currentFen(props: FenProps) {
  return props.outcome?.variant === 'Chess960'
    ? props.outcome.fen
    : canonicalPosition(props.fen);
}

function readFen(fen: string) {
  if (fen.length <= FEN_LIMIT && /^\S+ [wb] [A-Ha-h]{1,4} /.test(fen.trim())) {
    const line = readNotation(fen, 0);
    if (line?.variant === 'Chess960')
      return { position: line.position, variant: line.variant };
  }
  const position = canonicalPosition(fen);
  return position ? { position, variant: undefined } : null;
}

export function StudyFen(props: FenProps): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const [draft, setDraft] = createSignal<string>();
  const [invalid, setInvalid] = createSignal(false);
  const current = createMemo(() => (expanded() ? currentFen(props) : null));
  const value = () => draft() ?? current() ?? '';
  const edit = (text: string) => {
    setDraft(text === current() ? undefined : text);
    setInvalid(false);
  };
  const analyze = () => {
    const line = readFen(value());
    if (line) props.analyze(line.position, line.variant);
    else setInvalid(true);
  };
  return (
    <Section purpose="form">
      <Action
        purpose="support"
        expanded={expanded()}
        label={expanded() ? t`Hide FEN` : t`Share or import FEN`}
        run={() => setExpanded((v) => !v)}
      />
      <Show when={expanded()}>
        <ResponseField
          meaning="description"
          accessibleName={t`Position FEN`}
          placeholder={t`Paste FEN`}
          value={value()}
          limit={FEN_LIMIT + 1}
          onEdit={edit}
          help={t`Copy the current position or paste a FEN to start a new analysis. Your saved lines stay in the library.`}
          invalid={invalid()}
          error={
            invalid()
              ? t`Invalid FEN. Check the pieces, side to move, castling rights, en passant square and move counters.`
              : undefined
          }
        />
        <Show when={current()} keyed>
          {(fen) => (
            <FenCopy
              fen={fen}
              edited={value() !== fen}
              restore={() => edit(fen)}
            />
          )}
        </Show>
        <Action
          purpose="alternative"
          label={t`Analyze FEN`}
          disabled={!value().trim()}
          run={analyze}
        />
      </Show>
    </Section>
  );
}

function gameLabel(game: PgnGame, number: number) {
  const title = game.event?.slice(0, LINE_NAME_LIMIT);
  const moves = game.opening;
  return title && title !== '?'
    ? t`Game ${number} · ${title} · ${moves}`
    : t`Game ${number} · ${moves}`;
}

function GamePicker(props: {
  games: readonly PgnGame[];
  selected: readonly PgnGame[];
  select: (games: readonly PgnGame[]) => void;
}): JSX.Element {
  const toggle = (game: PgnGame) => {
    const next = new Set(props.selected);
    if (!next.delete(game)) next.add(game);
    props.select(props.games.filter((item) => next.has(item)));
  };
  return (
    <Section purpose="actions">
      <Narrative purpose="instruction">
        <Trans>
          Choose games to import with all their variations. The first selected
          game opens for analysis.
        </Trans>
      </Narrative>
      <Action
        purpose="support"
        label={props.selected.length ? t`Clear selection` : t`Select all`}
        run={() => props.select(props.selected.length ? [] : props.games)}
      />
      <For each={props.games}>
        {(game, index) => (
          <Action
            purpose="alternative"
            label={gameLabel(game, index() + 1)}
            selected={props.selected.includes(game)}
            run={() => toggle(game)}
          />
        )}
      </For>
      <Narrative purpose="metadata" update="event">
        {t`Selected games · ${props.selected.length} of ${props.games.length}`}
      </Narrative>
    </Section>
  );
}

function useGamePicker(
  report: (problem?: 'invalid') => void,
  run: ReturnType<typeof createPgnRunner>['run']
) {
  const [games, setGames] = createSignal<readonly PgnGame[]>();
  const [selected, setSelected] = createSignal<readonly PgnGame[]>([]);
  const select = (items: readonly PgnGame[]) => {
    setSelected(items);
    report();
  };
  const reset = () => {
    setGames(undefined);
    select([]);
  };
  const preview = (source: string) =>
    run({ kind: 'parse', source }, (items) => {
      if (!Array.isArray(items)) return report('invalid');
      setGames(items);
      select(items);
    });
  const lines = (source: string, load: (entries: Entry[] | null) => void) => {
    if (games()) return load(selected().flatMap((game) => game.entries));
    run({ kind: 'parse', source }, (items) =>
      load(Array.isArray(items) ? items.flatMap((game) => game.entries) : null)
    );
  };
  return { games, selected, select, preview, reset, lines };
}

function StudyImport(props: {
  picker: ReturnType<typeof useGamePicker>;
  source: string;
  load: (entries: Entry[] | null) => void;
}): JSX.Element {
  const picker = props.picker;
  return (
    <>
      <Show
        when={picker.games()}
        keyed
        fallback={
          <Action
            purpose="alternative"
            label={t`Preview games`}
            disabled={!props.source.trim()}
            run={() => picker.preview(props.source)}
          />
        }
      >
        {(games) => (
          <GamePicker
            games={games}
            selected={picker.selected()}
            select={picker.select}
          />
        )}
      </Show>
      <Action
        purpose="primary"
        label={
          picker.games() ? t`Import selected games` : t`Import and analyze`
        }
        disabled={
          picker.games() ? !picker.selected().length : !props.source.trim()
        }
        run={() => picker.lines(props.source, props.load)}
      />
    </>
  );
}

function loadStudy(
  props: Pick<PgnProps, 'book' | 'open'>,
  lines: Entry[] | null
) {
  const main = lines?.[0];
  if (!lines || !main) return 'invalid';
  const problem = props.book.importStudy(lines);
  if (problem) return problem;
  props.open(analysis(main.position, main.actions));
  return undefined;
}

type PgnProblem = ReturnType<typeof loadStudy> | 'export' | 'line';

function problemText(problem: PgnProblem) {
  if (problem === 'line')
    return t`This line could not be exported. Check the starting position and moves.`;
  if (problem === 'export')
    return t`The saved variations exceed ${MAX_MOVES} half-moves in total or contain an invalid move. Export a starting position or individual lines. Nothing was changed.`;
  if (problem === 'name')
    return t`A line name conflicts with another name or belongs to a shorter version of a saved line. Check the line names in the PGN or choose other games. Nothing was saved.`;
  if (problem === 'full')
    return t`Import fewer lines or remove saved lines to make room. Nothing was saved.`;
  if (problem === 'conflict')
    return t`A move has conflicting comments, symbols or board markings. Edit the PGN or the saved note and try again. Nothing was saved.`;
  return problem
    ? t`Check each game’s starting position, move numbers, SAN moves, variations, line names, comments, markings and result. Import up to ${MAX_MOVES} half-moves across all games and variations. Nothing was saved.`
    : undefined;
}

function currentPgn(state: StudyState): PgnJob {
  if (state.variant)
    return {
      kind: 'writeVariant',
      line: { ...state.path(), variant: state.variant },
    };
  return {
    kind: 'export',
    book: [lineEntry(state.path(), state.branch()?.notes)],
    names: 'private',
  };
}

type PgnProps = {
  book: StudyBook;
  open: (session: Session) => void;
  state: StudyState;
};

type ExportProps = {
  study: PgnProps;
  disabled: boolean;
  write: (job: PgnJob, failure?: PgnProblem) => void;
};

function StudyExports(props: ExportProps): JSX.Element {
  const { book, state } = props.study;
  const branches = () => savedBranches(book.entries(), state.line.position);
  return (
    <>
      <Show when={state.variant || state.moves().length}>
        <Action
          purpose="alternative"
          label={t`Export current line to PGN field`}
          disabled={props.disabled}
          run={() => props.write(currentPgn(state), 'line')}
        />
      </Show>
      <Show when={branches().length}>
        <Action
          purpose="alternative"
          label={t`Export all saved variations from this starting position`}
          disabled={props.disabled}
          run={() =>
            props.write({
              kind: 'export',
              book: variationLines(book.entries(), state.path()),
              names: 'private',
            })
          }
        />
      </Show>
      <BookExports
        study={props.study}
        disabled={props.disabled}
        write={props.write}
      />
    </>
  );
}

function BookExports(props: ExportProps): JSX.Element {
  const { book } = props.study;
  const write = (names: 'private' | 'include') =>
    props.write({ kind: 'export', book: book.entries(), names });
  return (
    <Show when={book.entries().some((line) => line.result === 'branch')}>
      <Action
        purpose="alternative"
        label={t`Export entire study`}
        disabled={props.disabled}
        run={() => write('private')}
      />
      <Show when={book.entries().some((line) => line.lineName)}>
        <Action
          purpose="alternative"
          label={t`Export entire study with line names`}
          disabled={props.disabled}
          run={() => write('include')}
        />
        <Narrative purpose="metadata">
          <Trans>
            Only the export with line names includes them. Anyone with that PGN
            can read the names. Other chess apps may ignore these tags.
          </Trans>
        </Narrative>
      </Show>
      <Narrative purpose="metadata">
        <Trans>
          One game per starting position, including variations, comments,
          symbols and board markings. Practice results and review dates stay
          private.
        </Trans>
      </Narrative>
    </Show>
  );
}

function variantGame(source: string) {
  const tag = pgnHeader(source.trim())?.tags.get('Variant');
  return (
    tag === 'Chess960' || tag === 'Three-check' || tag === 'King of the Hill'
  );
}

function usePgnExchange(props: PgnProps) {
  const [source, setSource] = createSignal('');
  const [problem, setProblem] = createSignal<PgnProblem>();
  const runner = createPgnRunner();
  onCleanup(runner.cancel);
  const run: typeof runner.run = (job, done) => {
    const path = props.state.path();
    const book = props.book.entries();
    runner.run(job, (result) => {
      if (path === props.state.path() && book === props.book.entries())
        done(result);
    });
  };
  const write = (job: PgnJob, failure: PgnProblem = 'export') =>
    run(job, (text) => {
      if (typeof text !== 'string') {
        setProblem(failure);
        return;
      }
      setProblem(undefined);
      setSource(text);
    });
  const picker = useGamePicker(setProblem, run);
  const loadVariant = () =>
    run({ kind: 'variant', source: source() }, (line) => {
      if (!line || typeof line === 'string' || Array.isArray(line)) {
        setProblem('invalid');
        return;
      }
      setProblem(undefined);
      props.open(analysis(line.position, line.actions, line.variant));
    });
  const edit = (value: string) => {
    runner.cancel();
    picker.reset();
    setSource(value);
  };
  const load = (lines: Entry[] | null) => setProblem(loadStudy(props, lines));
  return {
    source,
    problem,
    cancel: runner.cancel,
    write,
    picker,
    loadVariant,
    edit,
    load,
  };
}

export function StudyPgn(props: PgnProps): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const exchange = usePgnExchange(props);
  const { source, problem, write, picker, loadVariant } = exchange;
  return (
    <Section purpose="form">
      <Action
        purpose="support"
        expanded={expanded()}
        label={expanded() ? t`Hide PGN` : t`Import or export PGN`}
        run={() => {
          exchange.cancel();
          setExpanded((v) => !v);
        }}
      />
      <Show when={expanded()}>
        <Show when={!props.state.practice}>
          <StudyExports study={props} disabled={!!source()} write={write} />
        </Show>
        <ResponseField
          meaning="description"
          accessibleName={t`Study PGN`}
          placeholder={t`Paste PGN`}
          value={source()}
          limit={PGN_LIMIT + 1}
          onEdit={exchange.edit}
          help={t`Paste one or more games. For multiple games, end each with a result or * and start the next on a new line. Preview to choose games or import them all. Up to ${LIMIT} lines and ${MAX_MOVES} half-moves in total, including variations. Each move can have up to ${MARK_LIMIT} board markings, ${NAG_LIMIT} symbols and a ${COMMENT_LIMIT}-character comment. Clear the field before exporting another line.`}
          invalid={!!problem()}
          error={problemText(problem())}
        />
        <Show when={source().trim() && source()} keyed>
          {(text) => <StudyCopy format="PGN" text={text} />}
        </Show>
        <Show
          when={variantGame(source())}
          fallback={
            <StudyImport
              picker={picker}
              source={source()}
              load={exchange.load}
            />
          }
        >
          <Action
            purpose="primary"
            label={t`Import and analyze`}
            run={loadVariant}
          />
        </Show>
      </Show>
    </Section>
  );
}

import { t } from '@lingui/core/macro';
import { ChessPosition } from '@pkgs/chess-board-root-client-ts/position';
import { formatUci } from '@pkgs/chess-rules-shared-ts/uci';
import {
  GameActivity,
  GuidedPlay,
} from '@pkgs/game-ui-client-ts/game-activity';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type {
  GameStudyProps,
  PracticeLine,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { useChessBoardLook } from './chess-board-preferences';
import {
  type Entry,
  MAX_PLIES,
  type StudyBook,
  sameLine,
  useStudyBook,
} from './study-book';
import { Challenge, Challenges } from './study-challenge';
import { START, squares, tactics, trace } from './study-lines';
import {
  analysis,
  type Session,
  type StudyState,
  useStudySession,
} from './study-session';
import {
  StudyTools,
  VariantControls,
  VariantStatus,
  variantName,
} from './study-tools';

type StudyProps = {
  readonly open: (session: Session) => void;
  readonly book: StudyBook;
  readonly deck: readonly PracticeLine[];
  readonly root: string;
};

function StudyBoard(props: {
  state: StudyState;
  locked?: () => boolean;
}): JSX.Element {
  const s = props.state;
  const look = useChessBoardLook();
  const candidates = createMemo(() => {
    const arrow = s.arrow();
    return arrow
      ? [arrow]
      : s.choices().flatMap((move) => squares(move.uci) ?? []);
  });
  return (
    <ChessPosition
      activity={s.practice ? 'practice' : 'study'}
      preferences={look}
      variantStudy={!!s.variant}
      fen={s.fen()}
      fenSyncKey={s.revision()}
      orientation={s.flipped() ? 'black' : 'white'}
      interactive={!props.locked?.() && s.interactive()}
      onBrowse={props.locked || s.waiting() ? undefined : s.browse}
      candidates={candidates()}
      lastMove={squares(s.moves().at(-1)?.uci ?? '')}
      onMove={(move) => {
        if (!props.locked?.()) s.attempt(formatUci(move));
      }}
      testId={'chess-study-board'}
    />
  );
}

function StudyStatus(props: { state: StudyState }): JSX.Element {
  const s = props.state;
  const turn = () =>
    s.fen().split(' ')[1] === 'w' ? t`White to move` : t`Black to move`;
  const message = () => {
    if (s.feedback()) return s.feedback();
    if (s.waiting()) return t`Opponent replying…`;
    if (s.moves().length === MAX_PLIES)
      return t`Line limit reached. Step back to branch.`;
    if (s.status()) return s.status();
    return turn();
  };
  return (
    <Section purpose="announcement">
      <Narrative purpose="instruction">{message()}</Narrative>
      <Show when={s.bot}>
        <Narrative purpose="label">{t`Local bot · Take back turn undoes both moves.`}</Narrative>
      </Show>
      <VariantStatus state={s} />
      <Narrative purpose="metadata">
        {s.practice
          ? s.done()
            ? s.line.explanation
            : t`Find the continuation. Swipe right from empty space to retry.`
          : t`Tap the last move’s empty origin to undo. Swipe right to rewind or left to follow a line.`}
      </Narrative>
      <Narrative purpose="metadata">
        {s.done()
          ? t`Tap the left half to retry.`
          : t`Swipe vertically from an empty square to flip.`}
      </Narrative>
    </Section>
  );
}

type ActiveProps = StudyProps & { readonly state: StudyState };

function DrillControls(props: ActiveProps): JSX.Element {
  const s = props.state;
  const next = () => {
    const index = props.deck.findIndex((line) => sameLine(line, s.line));
    const line = props.deck[(index + 1) % props.deck.length];
    if (line) props.open({ line, practice: true });
  };
  return (
    <>
      <Show
        when={s.done()}
        fallback={
          <Action
            label={t`Hint`}
            disabled={s.waiting() || !!s.arrow()}
            run={s.reveal}
          />
        }
      >
        <Action label={t`Next tactic`} run={next} />
      </Show>
      <Action
        purpose="alternative"
        label={t`Analyze`}
        run={() => {
          const path = s.path();
          if (path.actions.length)
            props.book.save({ ...path, result: 'branch' });
          props.open(analysis(path.position, path.actions));
        }}
      />
    </>
  );
}

function BranchControls(props: ActiveProps): JSX.Element {
  const s = props.state;
  if (s.variant || s.bot)
    return (
      <VariantControls
        state={s}
        leave={() =>
          props.open(
            s.variant
              ? analysis(s.fen())
              : analysis(s.line.position, s.path().actions)
          )
        }
      />
    );
  const train = (reply: boolean) => {
    const path = s.path();
    const line = {
      position: reply ? (s.moves()[0]?.fen ?? path.position) : path.position,
      actions: reply ? path.actions.slice(1) : path.actions,
      title: t`My line`,
      explanation: t`You reproduced your variation.`,
    };
    props.book.save({ ...line, result: 'retry' });
    props.open({ line, practice: true });
  };
  return (
    <>
      <Action
        scope="item"
        label={t`Practice line`}
        disabled={!s.moves().length}
        run={() => train(false)}
      />
      <Show when={s.moves().length >= 2}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Practice replies`}
          run={() => train(true)}
        />
      </Show>
    </>
  );
}
function BranchHistory(props: { state: StudyState }): JSX.Element {
  const s = props.state;
  return (
    <Section purpose="sequence">
      <Show when={s.moves().length}>
        <Narrative purpose="identifier">
          {s
            .moves()
            .map((move) => move.san)
            .join('  ')}
        </Narrative>
      </Show>
      <Show when={s.choices().length}>
        <Narrative purpose="label">
          <Trans>Saved continuations</Trans>
        </Narrative>
        <Narrative purpose="identifier">
          {s
            .choices()
            .map((move) => move.san)
            .join('  ·  ')}
        </Narrative>
      </Show>
    </Section>
  );
}

function SavedRow(
  props: { readonly puzzle: StudyProps } & { entry: Entry }
): JSX.Element {
  const entry = props.entry;
  const moves = trace(entry.position, entry.actions);
  const name = moves.map((m) => m.san).join(' ');
  const line = {
    ...entry,
    title: t`Saved line`,
    explanation: t`You found the saved continuation.`,
  };
  return (
    <Section purpose="exercise">
      <Narrative purpose="instruction">{name || t`Unavailable line`}</Narrative>
      <Section purpose="tools">
        <Action
          scope="item"
          disabled={!moves.length}
          label={
            entry.result === 'branch'
              ? t`Resume`
              : entry.result === 'retry'
                ? t`Retry`
                : t`Practice again`
          }
          run={() =>
            props.puzzle.open({
              line,
              practice: entry.result !== 'branch',
              resume: entry.result === 'branch',
            })
          }
        />
        <Action
          scope="item"
          purpose="support"
          label={t`Remove`}
          run={() => props.puzzle.book.remove(entry)}
        />
      </Section>
    </Section>
  );
}
function PracticeSet(props: { readonly puzzle: StudyProps }): JSX.Element {
  const completed = () =>
    props.puzzle.deck.filter(
      (line) => props.puzzle.book.result(line) === 'solved'
    ).length;
  return (
    <Section purpose="actions">
      <Section purpose="pair">
        <Narrative purpose="label">
          <Trans>Practice set</Trans>
        </Narrative>
        <Narrative purpose="annotation">
          <Trans>
            {completed()} of {props.puzzle.deck.length} mastered
          </Trans>
        </Narrative>
      </Section>
      <Section purpose="tools">
        <For each={[...props.puzzle.deck]}>
          {(line) => (
            <Action
              scope="item"
              purpose="alternative"
              label={
                props.puzzle.book.result(line) === 'solved'
                  ? t`✓ ${line.title}`
                  : props.puzzle.book.result(line) === 'retry'
                    ? t`Retry · ${line.title}`
                    : line.title
              }
              run={() => props.puzzle.open({ line, practice: true })}
            />
          )}
        </For>
      </Section>
      <Action
        purpose="alternative"
        label={
          props.puzzle.root === START
            ? t`Analyze from the start`
            : t`Analyze replay position`
        }
        run={() => props.puzzle.open(analysis(props.puzzle.root))}
      />
    </Section>
  );
}
function Library(props: { readonly puzzle: StudyProps }): JSX.Element {
  const [expanded, setExpanded] = createSignal(false);
  const saved = () =>
    props.puzzle.book
      .entries()
      .filter(
        (entry) =>
          entry.result === 'branch' ||
          !props.puzzle.deck.some((line) => sameLine(line, entry))
      );
  const [count, setCount] = createSignal(4);
  return (
    <Section purpose="actions">
      <Challenges options={props.puzzle} />
      <PracticeSet puzzle={props.puzzle} />{' '}
      <Show when={saved().length}>
        <Action
          purpose="support"
          label={
            expanded()
              ? t`Hide saved lines`
              : t`Saved lines (${saved().length})`
          }
          run={() => setExpanded((v) => !v)}
        />
        <Show when={expanded()}>
          <For each={saved().slice(0, count())}>
            {(entry) => <SavedRow puzzle={props.puzzle} entry={entry} />}
          </For>
          <Show when={count() < saved().length}>
            <Action
              scope="item"
              purpose="support"
              label={t`Show more`}
              run={() => setCount((n) => n + 4)}
            />
          </Show>
        </Show>
      </Show>
      <Narrative purpose="metadata">
        {props.puzzle.book.persistent
          ? t`The latest 48 lines and results are saved on this device. Practice is unrated.`
          : t`Session only. Practice is unrated.`}
      </Narrative>
    </Section>
  );
}

function StudyAside(props: ActiveProps): JSX.Element {
  const s = props.state;
  return (
    <Section purpose="workflow">
      <Show when={!s.practice}>
        <BranchHistory state={s} />
        <StudyTools
          state={s}
          load={(line, bot) => {
            if (!line.variant && line.actions.length)
              props.book.save({ ...line, result: 'branch' });
            props.open({
              ...analysis(line.position, line.actions),
              variant: line.variant,
              bot,
            });
          }}
        />
      </Show>
      <Show when={s.practice && s.moves().length > 0}>
        <Narrative purpose="identifier">
          {s
            .moves()
            .map((m) => m.san)
            .join('  ')}
        </Narrative>
      </Show>
      <Library puzzle={props} />
    </Section>
  );
}

function Workspace(
  props: StudyProps & { session: Session; onExit: () => void }
): JSX.Element {
  if (props.session.run)
    return (
      <Challenge
        options={props}
        session={props.session}
        run={props.session.run}
        exit={props.onExit}
        board={(state, locked) => <StudyBoard state={state} locked={locked} />}
      />
    );
  const s = useStudySession(props.session, props.book);
  return (
    <GameActivity
      activity="study"
      name={s.variant ? variantName(s.variant) : s.line.title}
      finish={props.onExit}
    >
      <GuidedPlay
        task="study"
        objective={<StudyStatus state={s} />}
        commands={
          <Show
            when={s.practice}
            fallback={
              <BranchControls
                open={props.open}
                book={props.book}
                deck={props.deck}
                root={props.root}
                state={s}
              />
            }
          >
            <DrillControls
              open={props.open}
              book={props.book}
              deck={props.deck}
              root={props.root}
              state={s}
            />
          </Show>
        }
        explanation={
          <StudyAside
            open={props.open}
            book={props.book}
            deck={props.deck}
            root={props.root}
            state={s}
          />
        }
      >
        <StudyBoard state={s} />
      </GuidedPlay>
    </GameActivity>
  );
}

export function ChessStudy(props: GameStudyProps): JSX.Element {
  const book = useStudyBook();
  const builtIn = tactics();
  const deck = createMemo(() => [
    ...(props.exercises ?? []).filter(
      (line) =>
        line.actions.length <= MAX_PLIES &&
        trace(line.position, line.actions).length > 0
    ),
    ...builtIn,
  ]);
  const [session, setSession] = createSignal<Session>();
  const initial = (): Session => {
    const first = deck().find((line) => !builtIn.includes(line));
    if (first) return { line: first, practice: true };
    const root = props.position ?? props.exercises?.[0]?.position;
    if (root) return analysis(root);
    const line =
      deck().find((item) => book.result(item) === 'retry') ??
      deck().find((item) => !book.result(item)) ??
      deck()[0];
    return line ? { line, practice: true } : analysis(START);
  };
  return (
    <Show when={book.ready()}>
      {(_ready) => {
        const start = untrack(initial);
        return (
          <Show when={session() ?? start} keyed>
            {(current) => (
              <Workspace
                session={current}
                open={setSession}
                book={book}
                deck={deck()}
                root={props.position ?? props.exercises?.[0]?.position ?? START}
                onExit={props.onExit}
              />
            )}
          </Show>
        );
      }}
    </Show>
  );
}

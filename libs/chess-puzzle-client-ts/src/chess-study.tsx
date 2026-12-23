import {
  MAX_PLIES,
  sameLine,
  useStudyBook,
} from '@libs/chess-study-client-ts/study-book';
import type { ComputerGame } from '@libs/chess-study-client-ts/study-computer';
import { START, tactics, trace } from '@libs/chess-study-client-ts/study-lines';
import {
  analysis,
  type Session,
  type StudyState,
  savedBranches,
  useStudySession,
} from '@libs/chess-study-client-ts/study-session';
import { t } from '@lingui/core/macro';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import {
  GameActivity,
  GuidedPlay,
} from '@pkgs/game-ui-client-ts/game-activity';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import {
  moveLabel,
  StudyAnnotation,
  StudyLoadFailure,
  StudySaveWarning,
} from './study-annotation';
import {
  ComputerPractice,
  ComputerStart,
  StudyBoard,
  StudyStatus,
} from './study-board';
import { Challenge } from './study-challenge';
import { StudyEditor } from './study-editor';
import { StudyFen, StudyPgn } from './study-exchange';
import { Library, type StudyProps, useLibrary } from './study-library';
import { RehearsalResult, RehearsalStart } from './study-lines';
import { CastleControls, StudyTools, variantName } from './study-tools';

type ActiveProps = StudyProps & { readonly state: StudyState };

function DrillControls(props: ActiveProps): JSX.Element {
  const next = () => {
    if (props.deck.length === 0) return;
    assert.positiveInteger(
      props.deck.length,
      'study drill deck must be non-empty'
    );
    const index = props.deck.findIndex((line) =>
      sameLine(line, props.state.line)
    );
    const line = props.deck[(index + 1) % props.deck.length];
    if (line) props.open({ line, practice: true });
  };
  return (
    <>
      <Show
        when={props.state.done()}
        fallback={
          <Action
            label={t`Hint`}
            disabled={props.state.waiting() || !!props.state.arrow()}
            run={props.state.reveal}
          />
        }
      >
        <Show
          when={props.state.rehearsal}
          keyed
          fallback={<Action label={t`Next tactic`} run={next} />}
        >
          {(run) => (
            <RehearsalResult run={run} state={props.state} open={props.open} />
          )}
        </Show>
      </Show>
      <Action
        purpose="alternative"
        label={t`Analyze`}
        run={() => {
          const path = props.state.path();
          if (!props.state.rehearsal && path.actions.length)
            props.book.save({ ...path, result: 'branch' });
          props.open(analysis(path.position, path.actions));
        }}
      />
    </>
  );
}

function BranchControls(
  props: ActiveProps & { start: (config: ComputerGame) => void }
): JSX.Element {
  const train = (replies: boolean) =>
    props.open(props.state.practiceLine(replies));
  return (
    <Show
      when={props.state.variant}
      fallback={
        <>
          <Action
            scope="item"
            label={t`Practice line`}
            disabled={!props.state.playable()}
            run={() => train(false)}
          />
          <ComputerStart state={props.state} start={props.start} />
          <StudyEditor
            fen={props.state.fen()}
            analyze={(fen) => props.open(analysis(fen))}
          />
          <Show when={props.state.moves().length >= 2}>
            <Action
              scope="item"
              purpose="alternative"
              label={t`Practice replies`}
              disabled={!props.state.playable()}
              run={() => train(true)}
            />
          </Show>
        </>
      }
    >
      <CastleControls state={props.state} />
      <Action
        label={t`Undo move`}
        disabled={!props.state.moves().length}
        run={() => props.state.browse('back')}
      />
      <ComputerStart state={props.state} start={props.start} />
      <Action
        label={t`Standard study`}
        purpose="alternative"
        run={() => props.open(analysis(props.state.fen()))}
      />
    </Show>
  );
}
function BranchHistory(props: { state: StudyState }): JSX.Element {
  return (
    <Section purpose="sequence">
      <Show when={props.state.variation().length}>
        <Narrative purpose="label">
          <Show
            when={props.state.branch()?.lineName}
            fallback={<Trans>Jump to a move</Trans>}
          >
            {(name) => <Trans>Jump to a move in {name()}</Trans>}
          </Show>
        </Narrative>
        <Section purpose="tools">
          <Action
            scope="item"
            purpose="alternative"
            label={t`Start`}
            selected={!props.state.moves().length}
            run={() => props.state.jump(0)}
          />
          <For each={props.state.variation()}>
            {(move, index) => (
              <Action
                scope="item"
                purpose="alternative"
                label={moveLabel(
                  props.state.line.position,
                  index(),
                  move.san,
                  props.state.branch()?.notes?.[index() + 1]
                )}
                selected={props.state.moves().length === index() + 1}
                run={() => props.state.jump(index() + 1)}
              />
            )}
          </For>
        </Section>
      </Show>
      <Show when={props.state.choices().length > 1}>
        <Narrative purpose="label">
          <Trans>Saved continuations</Trans>
        </Narrative>
        <Section purpose="tools">
          <For each={props.state.choices()}>
            {(move) => (
              <Action
                scope="item"
                purpose="alternative"
                label={move.san}
                run={() => props.state.attempt(move.uci)}
              />
            )}
          </For>
        </Section>
      </Show>
    </Section>
  );
}

function StudyAside(props: ActiveProps): JSX.Element {
  const library = useLibrary(props);
  const branches = createMemo(() =>
    savedBranches(props.book.entries(), props.state.line.position)
  );
  return (
    <Section purpose="workflow">
      <StudySaveWarning book={props.book} retry />
      <Show when={!props.state.practice}>
        <Show when={!props.state.variant}>
          <StudyTools
            state={props.state}
            load={(line) =>
              props.open(analysis(line.position, line.actions, line.variant))
            }
          />
          <Show when={!library.filtering()}>
            <RehearsalStart entries={branches()} open={props.open} />
          </Show>
        </Show>
        <BranchHistory state={props.state} />
        <Show when={props.state.branch() && props.state.moves().at(-1)} keyed>
          {(move) => (
            <StudyAnnotation
              state={props.state}
              move={moveLabel(
                props.state.line.position,
                props.state.moves().length - 1,
                move.san
              )}
            />
          )}
        </Show>
      </Show>
      <Show when={props.state.practice && props.state.moves().length > 0}>
        <Narrative purpose="identifier">
          {props.state
            .moves()
            .map((m) => m.san)
            .join('  ')}
        </Narrative>
      </Show>
      <StudyFen
        fen={props.state.fen()}
        outcome={props.state.outcome()}
        analyze={(fen, variant) => props.open(analysis(fen, [], variant))}
      />
      <StudyPgn book={props.book} open={props.open} state={props.state} />
      <Show when={!props.state.rehearsal}>
        <Library puzzle={props} library={library} />
      </Show>
    </Section>
  );
}

function StudySessionWorkspace(
  props: StudyProps & { session: Session; onExit: () => void }
): JSX.Element {
  const s = useStudySession(
    untrack(() => props.session),
    untrack(() => props.book)
  );
  const [computer, start] = createSignal<ComputerGame>();
  return (
    <Show
      when={computer()}
      keyed
      fallback={
        <StudyWorkspace
          open={props.open}
          book={props.book}
          deck={props.deck}
          root={props.root}
          onExit={props.onExit}
          state={s}
          start={start}
        />
      }
    >
      {(config) => (
        <ComputerPractice
          config={config}
          back={() => start(undefined)}
          analyze={(actions) =>
            props.open({
              ...analysis(config.position, actions, config.variant),
              temporary: true,
            })
          }
        />
      )}
    </Show>
  );
}

function Workspace(
  props: StudyProps & { session: Session; onExit: () => void }
): JSX.Element {
  return (
    <Show
      when={props.session.run}
      keyed
      fallback={
        <StudySessionWorkspace
          session={props.session}
          open={props.open}
          book={props.book}
          deck={props.deck}
          root={props.root}
          onExit={props.onExit}
        />
      }
    >
      {(run) => (
        <Challenge
          options={props}
          session={props.session}
          run={run}
          exit={props.onExit}
          board={(state, locked) => (
            <StudyBoard state={state} locked={locked} />
          )}
        />
      )}
    </Show>
  );
}

type WorkspaceProps = ActiveProps & {
  onExit: () => void;
  start: (config: ComputerGame) => void;
};
function StudyWorkspace(props: WorkspaceProps) {
  const [leaving, setLeaving] = createSignal(false);
  return (
    <GameActivity
      activity="study"
      name={
        props.state.variant
          ? variantName(props.state.variant)
          : (props.state.branch()?.lineName ?? props.state.line.title)
      }
      finish={() => props.book.finish(props.onExit, () => setLeaving(true))}
    >
      <GuidedPlay
        task="study"
        objective={
          <StudyStatus
            state={props.state}
            book={props.book}
            leave={leaving() ? props.onExit : undefined}
          />
        }
        commands={
          <Show
            when={props.state.practice}
            fallback={
              <BranchControls
                start={props.start}
                open={props.open}
                book={props.book}
                deck={props.deck}
                root={props.root}
                state={props.state}
              />
            }
          >
            <DrillControls
              open={props.open}
              book={props.book}
              deck={props.deck}
              root={props.root}
              state={props.state}
            />
          </Show>
        }
        explanation={
          <StudyAside
            open={props.open}
            book={props.book}
            deck={props.deck}
            root={props.root}
            state={props.state}
          />
        }
      >
        <StudyBoard state={props.state} />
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
    <Show
      when={book.ready()}
      fallback={<StudyLoadFailure book={book} onExit={props.onExit} />}
    >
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

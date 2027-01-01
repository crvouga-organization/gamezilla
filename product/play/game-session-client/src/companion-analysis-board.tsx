import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  Action,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  MoveRecord,
  type RecordedMove,
} from '@product/game-ui-client/game-command';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { AnalysisNotebook, NotebookError } from './analysis-notebook-view';
import {
  type AnalysisLine,
  PREVIEW_MOVES,
  type VariationEntry,
} from './companion-analysis';
import { LineMoves } from './companion-line-moves';
import {
  ComputerPractice,
  ComputerReplies,
  usePracticeLine,
} from './companion-opponent';
import { type Rehearsal, variationSide } from './companion-rehearsal';
import { RehearsalBoard, RehearsalChoices } from './companion-rehearsal-view';
import { type PracticeBook, usePracticeBook } from './notebook-progress';
import { DuePractice } from './notebook-recall';

type LineProps = { readonly line: AnalysisLine };

function LineBoard(
  props: LineProps & { readonly facing: GameSide }
): JSX.Element {
  const { source, lastAction, position, canPlay, play, path, suggestion } =
    untrack(() => props.line);
  const Board = source.game.AnalysisBoard ?? source.game.Board;
  return (
    <Board
      position={position()}
      suggested={suggestion()?.action}
      lastAction={lastAction()}
      orientation={props.facing}
      interactive={canPlay()}
      sound={false}
      syncKey={path().length}
      onAction={play}
      testId="companion-analysis-board"
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
      replay
    />
  );
}

function LineAdvice(props: LineProps): JSX.Element {
  return (
    <Show when={props.line.canPlay()}>
      <Show
        when={props.line.suggestion() !== undefined}
        fallback={
          <Action
            purpose="alternative"
            task="hint"
            label={<Trans>Suggest a move</Trans>}
            run={props.line.suggest}
            dataSet={{ testid: 'companion-analysis-suggest' }}
          />
        }
      >
        <Show
          when={props.line.suggestion()}
          fallback={
            <Narrative purpose="metadata">
              <Trans>No suggestion available.</Trans>
            </Narrative>
          }
        >
          {(move) => (
            <Section purpose="sequence">
              <Narrative purpose="metadata" testId="companion-analysis-reason">
                {move().steps.at(-1)?.message}
              </Narrative>
              <Action
                purpose="primary"
                label={<Trans>Play {move().label}</Trans>}
                run={() => props.line.play(move().action)}
                dataSet={{ testid: 'companion-analysis-play' }}
              />
            </Section>
          )}
        </Show>
      </Show>
    </Show>
  );
}

function nextMove(line: AnalysisLine) {
  return line.variation()[line.path().length];
}

function LineForward(props: LineProps): JSX.Element {
  const current = () => props.line.path().length;
  const end = () => props.line.variation().length;
  const label = () => nextMove(props.line)?.played.label;
  return (
    <Show when={end() > 0}>
      <Action
        scope="command"
        purpose="alternative"
        task="forward"
        label={label() ? t`Next in line · ${label()}` : t`Next in line`}
        disabled={current() >= end()}
        run={() => props.line.seek(current() + 1)}
        dataSet={{ testid: 'companion-analysis-next' }}
      />
      <Action
        scope="command"
        purpose="alternative"
        task="end"
        label={<Trans>End of line</Trans>}
        disabled={current() >= end()}
        run={() => props.line.seek(end())}
        dataSet={{ testid: 'companion-analysis-end' }}
      />
    </Show>
  );
}

type NavigationProps = LineProps & {
  readonly flipped: boolean;
  readonly facing: GameSide;
  readonly onFlip: () => void;
};

function LineNavigation(props: NavigationProps): JSX.Element {
  const viewer = () => props.line.source.game.sideLabel(props.facing);
  return (
    <Section purpose="commands">
      <Action
        scope="command"
        purpose="alternative"
        task="back"
        label={<Trans>Undo</Trans>}
        disabled={!props.line.path().length}
        run={props.line.back}
        dataSet={{ testid: 'companion-analysis-undo' }}
      />
      <Action
        scope="command"
        purpose="alternative"
        task="restart"
        label={<Trans>Reset</Trans>}
        disabled={!props.line.path().length}
        run={props.line.reset}
        dataSet={{ testid: 'companion-analysis-reset' }}
      />
      <LineForward line={props.line} />
      <Show when={props.line.source.game.canFlip}>
        <Action
          scope="command"
          purpose="alternative"
          task="flip-board"
          label={props.flipped ? t`Restore view` : t`Flip board`}
          name={
            props.flipped
              ? t`Restore view · ${viewer()} facing you`
              : t`Flip board · ${viewer()} facing you`
          }
          run={props.onFlip}
          dataSet={{ testid: 'companion-analysis-flip' }}
        />
      </Show>
      <Show when={props.line.continuation()?.action}>
        {(action) => (
          <Action
            scope="command"
            purpose="alternative"
            label={
              <Trans>
                Play recorded move {props.line.continuation()?.label}
              </Trans>
            }
            run={() => props.line.play(action())}
            dataSet={{ testid: 'companion-analysis-recorded' }}
          />
        )}
      </Show>
    </Section>
  );
}

type HistoryProps = LineProps & { readonly rootSide: GameSide | undefined };

function VariationMoves(props: HistoryProps): JSX.Element {
  const { game } = untrack(() => props.line.source);
  const heading = createMemo(() => game.moveHeading?.());
  const moves = {
    get length() {
      return props.line.variation().length;
    },
    at(index: number): RecordedMove | undefined {
      const line = props.line.variation();
      const played = line[index]?.played;
      if (!played) return undefined;
      const ply = index + 1;
      const side = variationSide(line, index, props.rootSide);
      const word = heading();
      const label = word ? `${word} ${played.label}` : played.label;
      return {
        ply,
        label: played.label,
        participant: side && game.id ? { gameId: game.id, side } : undefined,
        accessibleName: side
          ? t`Line move ${ply} · ${label}, ${game.sideLabel(side)}`
          : t`Line move ${ply} · ${label}`,
        testId: `companion-analysis-step-${ply}`,
      };
    },
  };
  return (
    <Show when={moves.length > 0}>
      <MoveRecord
        source="analysis"
        moves={moves}
        current={props.line.path().length}
        heading={heading()}
        onSelect={props.line.seek}
      />
    </Show>
  );
}

function activePath(line: AnalysisLine): string {
  const path = line.path();
  const current = path.at(-1);
  if (!current) return t`Try a move on the board.`;
  if (path.length > PREVIEW_MOVES)
    return t`Move ${path.length} · ${current.played.label}`;
  return path.map((branch) => branch.played.label).join(' · ');
}

function LineHeading(props: HistoryProps): JSX.Element {
  const { line } = untrack(() => props);
  return (
    <Section purpose="sequence">
      <Show when={line.canPlay() && (line.played()?.turn ?? props.rootSide)}>
        {(side) => (
          <Narrative purpose="label" testId="companion-analysis-turn">
            <Trans>{line.source.game.sideLabel(side())} to move</Trans>
          </Narrative>
        )}
      </Show>
      <Narrative purpose="metadata">
        <Trans>
          Recorded move {line.index + 1} · {line.recorded.label}
        </Trans>
      </Narrative>
    </Section>
  );
}

function LineHistory(props: HistoryProps): JSX.Element {
  const reason = () => props.line.played()?.reason;
  const replies = createMemo(() => {
    const options = props.line.replies();
    return options.length === 1 && options[0] === nextMove(props.line)
      ? []
      : options;
  });
  const { game } = untrack(() => props.line.source);
  return (
    <Section purpose="sequence">
      <Narrative purpose="label" testId="companion-analysis-path">
        {activePath(props.line)}
      </Narrative>
      <VariationMoves line={props.line} rootSide={props.rootSide} />
      <Show when={reason()}>
        {(text) => (
          <Narrative purpose="metadata" testId="companion-analysis-ending">
            {game.endingDescription(text()) ?? text()}
          </Narrative>
        )}
      </Show>
      <Show when={replies().length > 0}>
        <Section purpose="commands">
          <Narrative purpose="metadata">
            <Trans>Tried here</Trans>
          </Narrative>
          <For each={replies()}>
            {(reply) => (
              <Action
                scope="command"
                purpose="alternative"
                label={reply.played.label}
                selected={reply === nextMove(props.line)}
                run={() => props.line.play(reply.action)}
                dataSet={{ testid: 'companion-analysis-reply' }}
              />
            )}
          </For>
        </Section>
      </Show>
    </Section>
  );
}

type PracticeProps = {
  restore: (entry: VariationEntry) => boolean;
  original: AnalysisLine;
  rootSide: GameSide | undefined;
  flipped: boolean;
  onFlip: () => void;
};

export function PracticeBoard(props: PracticeProps): JSX.Element {
  const notebook = usePracticeBook(untrack(() => props.original));
  const [rehearsing, start] = createSignal<Rehearsal>();
  const launcher = useContinuation();
  const exit = () => {
    start(undefined);
    launcher.resume();
  };
  return (
    <Show
      when={rehearsing()}
      keyed
      fallback={
        <ExploreBoard
          notebook={notebook}
          restore={props.restore}
          original={props.original}
          rootSide={props.rootSide}
          flipped={props.flipped}
          onFlip={props.onFlip}
          rehearse={start}
          launcher={launcher}
        />
      }
    >
      {(round) => (
        <>
          <RehearsalBoard
            source={props.original.source}
            round={round}
            exit={exit}
          />
          <Show when={notebook.error() === 'practice'}>
            <NotebookError book={notebook} />
          </Show>
          <Show when={round.complete() && !round.assisted()}>
            <DuePractice
              book={notebook}
              source={props.original.source}
              start={start}
              continuing
            />
          </Show>
        </>
      )}
    </Show>
  );
}

type ExploreProps = PracticeProps & {
  notebook: PracticeBook;
  rehearse: (round: Rehearsal) => void;
  launcher: Continuation;
};

type PracticeChoiceProps = {
  practice: ReturnType<typeof usePracticeLine>;
  rootSide: GameSide | undefined;
  book: PracticeBook;
  launcher: Continuation;
  start: (round: Rehearsal) => void;
};

function PracticeChoices(props: PracticeChoiceProps) {
  const [open, show] = createSignal(false);
  const close = () => show(false);
  const start = (round: Rehearsal) => {
    close();
    props.start(round);
  };
  const otherChoices = () => (
    <>
      <DuePractice
        book={props.book}
        source={props.practice.line.source}
        start={start}
      />
      <ComputerPractice practice={props.practice} close={close} />
    </>
  );
  return (
    <Show when={props.rootSide} fallback={otherChoices()} keyed>
      {(root) => (
        <>
          <Action
            purpose="alternative"
            label={<Trans>Practice</Trans>}
            opens="dialog"
            continuation={props.launcher}
            run={() => show(true)}
            dataSet={{ testid: 'companion-practice-open' }}
          />
          <Surface
            purpose="review"
            visible={open()}
            title={<Trans>Practice</Trans>}
            onClose={close}
            closeDataSet={{ testid: 'companion-practice-close' }}
          >
            <Section purpose="workflow">
              <Narrative purpose="instruction">
                <Trans>
                  Choose a side to recall this line from the start. Replies play
                  automatically.
                </Trans>
              </Narrative>
              <RehearsalChoices
                line={props.practice.line}
                root={root}
                record={props.book.recordResult()}
                pending={props.book.pending()}
                start={start}
              />
              {otherChoices()}
            </Section>
          </Surface>
        </>
      )}
    </Show>
  );
}

function ExploreBoard(props: ExploreProps) {
  const original = untrack(() => props.original);
  const practice = usePracticeLine(original, () => props.rootSide);
  const line = practice.line;
  const facing = () => {
    const seat = practice.side() ?? line.source.viewer ?? 'white';
    return props.flipped ? (seat === 'black' ? 'white' : 'black') : seat;
  };
  const practiceRoot = () =>
    line.variation().length ? props.rootSide : undefined;
  const rehearse = (round: Rehearsal) => {
    practice.stop();
    props.rehearse(round);
  };
  return (
    <>
      <LineHeading line={line} rootSide={props.rootSide} />
      <LineBoard line={line} facing={facing()} />
      <LineHistory line={line} rootSide={props.rootSide} />
      <LineNavigation
        line={line}
        flipped={props.flipped}
        facing={facing()}
        onFlip={props.onFlip}
      />
      <Show when={original.source.bots} keyed>
        {(bots) => (
          <Show when={bots.choose && original.canPlay()}>
            <ComputerReplies
              practice={practice}
              bots={bots}
              returnTo={practiceRoot() ? props.launcher : undefined}
            />
          </Show>
        )}
      </Show>
      <LineAdvice line={line} />
      <PracticeChoices
        practice={practice}
        rootSide={practiceRoot()}
        launcher={props.launcher}
        book={props.notebook}
        start={rehearse}
      />
      <AnalysisNotebook
        book={props.notebook}
        line={line}
        restore={props.restore}
        launcher={practiceRoot() ? undefined : props.launcher}
      />
      <Show when={line.position()} keyed>
        {(_position) => <LineMoves line={line} />}
      </Show>
    </>
  );
}

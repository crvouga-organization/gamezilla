import { t } from '@lingui/core/macro';
import {
  MoveRecord,
  type RecordedMove,
} from '@pkgs/game-ui-client-ts/game-command';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Surface } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import {
  type AnalysisLine,
  type AnalysisSource,
  createAnalysisLine,
} from './companion-analysis';
import { ComputerReplies, usePracticeLine } from './companion-opponent';
import type { CompanionReview } from './companion-review-view';

type LineProps = { readonly line: AnalysisLine };

function LineBoard(
  props: LineProps & { readonly flipped: boolean }
): JSX.Element {
  const { source, lastAction, position, canPlay, play, path, suggestion } =
    untrack(() => props.line);
  return (
    <source.game.Board
      position={position()}
      suggested={suggestion()?.action}
      lastAction={lastAction()}
      orientation={
        props.flipped
          ? source.viewer === 'black'
            ? 'white'
            : 'black'
          : (source.viewer ?? 'white')
      }
      interactive={canPlay()}
      sound={false}
      syncKey={path().length}
      onAction={play}
      testId="companion-analysis-board"
      setup={null}
      hand={null}
      committed={[]}
      commitment={null}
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
                {move().steps.at(-1)}
              </Narrative>
              <Action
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

function LineForward(props: LineProps): JSX.Element {
  const current = () => props.line.path().length;
  const end = () => props.line.variation().length;
  return (
    <Show when={end() > 0}>
      <Action
        scope="command"
        purpose="alternative"
        task="forward"
        label={<Trans>Next in line</Trans>}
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

function LineNavigation(
  props: LineProps & { readonly flipped: boolean; readonly onFlip: () => void }
): JSX.Element {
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
          label={<Trans>Flip board</Trans>}
          selected={props.flipped}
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

const MOVES_PER_BATCH = 12;

function LineMoves(props: LineProps): JSX.Element {
  const [choices, setChoices] = createSignal<readonly string[] | null>(null);
  const [limit, setLimit] = createSignal(MOVES_PER_BATCH);
  const rules = untrack(() => props.line.source.rules);
  const toggle = () => {
    setLimit(MOVES_PER_BATCH);
    setChoices(choices() ? null : rules.legal(props.line.position()));
  };
  const label = (action: string) =>
    rules.play(props.line.position(), action, '', [])?.label ?? action;
  return (
    <Show when={props.line.canPlay()}>
      <Action
        scope="command"
        purpose="alternative"
        label={<Trans>Legal moves</Trans>}
        expanded={choices() !== null}
        run={toggle}
        dataSet={{ testid: 'companion-analysis-legal' }}
      />
      <Show when={choices()}>
        <Section purpose="commands">
          <For each={choices()?.slice(0, limit())}>
            {(action) => (
              <Action
                scope="command"
                purpose="alternative"
                label={label(action)}
                run={() => {
                  props.line.play(action);
                }}
                dataSet={{ testid: 'companion-analysis-choice' }}
              />
            )}
          </For>
          <Show when={(choices()?.length ?? 0) > limit()}>
            <Action
              scope="command"
              purpose="alternative"
              label={<Trans>More moves</Trans>}
              run={() => setLimit((count) => count + MOVES_PER_BATCH)}
            />
          </Show>
        </Section>
      </Show>
    </Show>
  );
}

type HistoryProps = LineProps & { readonly rootSide: GameSide | undefined };

function VariationMoves(props: HistoryProps): JSX.Element {
  const { game } = untrack(() => props.line.source);
  const moves = createMemo((): readonly RecordedMove[] =>
    props.line.variation().map(({ played }, index, line) => {
      const ply = index + 1;
      const side = line[index - 1]?.played.turn ?? props.rootSide;
      const word = game.moveHeading?.();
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
    })
  );
  return (
    <Show when={moves().length > 0}>
      <MoveRecord
        source="replay"
        moves={moves()}
        current={props.line.path().length}
        heading={game.moveHeading?.()}
        onSelect={props.line.seek}
      />
    </Show>
  );
}

function LineHistory(props: HistoryProps): JSX.Element {
  const reason = () => props.line.played()?.reason;
  const { game } = untrack(() => props.line.source);
  return (
    <Section purpose="sequence">
      <Narrative purpose="label" testId="companion-analysis-path">
        <Show
          when={props.line.path().length > 0}
          fallback={<Trans>Try a move on the board.</Trans>}
        >
          {props.line
            .path()
            .map((branch) => branch.played.label)
            .join(' · ')}
        </Show>
      </Narrative>
      <VariationMoves line={props.line} rootSide={props.rootSide} />
      <Show
        when={
          props.line.canPlay() && (props.line.played()?.turn ?? props.rootSide)
        }
      >
        {(side) => (
          <Narrative purpose="metadata" testId="companion-analysis-turn">
            <Trans>{game.sideLabel(side())} to move</Trans>
          </Narrative>
        )}
      </Show>
      <Show when={reason()}>
        {(text) => (
          <Narrative purpose="metadata" testId="companion-analysis-ending">
            {game.endingDescription(text()) ?? text()}
          </Narrative>
        )}
      </Show>
      <Show when={props.line.replies().length > 0}>
        <Section purpose="commands">
          <Narrative purpose="metadata">
            <Trans>Tried here</Trans>
          </Narrative>
          <For each={props.line.replies()}>
            {(reply) => (
              <Action
                scope="command"
                purpose="alternative"
                label={reply.played.label}
                selected={
                  reply === props.line.variation()[props.line.path().length]
                }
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

type AnalysisProps = {
  readonly review: CompanionReview;
  readonly source: AnalysisSource;
  readonly ply: number;
};

function useAnalysisLines(props: AnalysisProps) {
  const lines = new Map<number, AnalysisLine>();
  const [flipped, setFlipped] = createSignal(false);
  const [opened, setOpened] = createSignal<{
    index: number;
    line: AnalysisLine;
  } | null>(null);
  const open = () => {
    const index = Math.min(props.ply, props.source.moves.length - 1);
    const line =
      lines.get(index) ??
      createAnalysisLine(
        props.source,
        index,
        () => props.review.verdicts[index]?.better ?? null
      );
    if (!line) return;
    lines.set(index, line);
    setOpened({ index, line });
  };
  return { open, opened, setOpened, flipped, setFlipped };
}

function PracticeBoard(props: {
  original: AnalysisLine;
  rootSide: GameSide | undefined;
  flipped: boolean;
  onFlip: () => void;
}) {
  const original = untrack(() => props.original);
  const practice = usePracticeLine(original, () => props.rootSide);
  const line = practice.line;
  return (
    <>
      <LineBoard line={line} flipped={props.flipped} />
      <LineHistory line={line} rootSide={props.rootSide} />
      <LineNavigation
        line={line}
        flipped={props.flipped}
        onFlip={props.onFlip}
      />
      <Show when={original.source.bots} keyed>
        {(bots) => (
          <Show when={bots.choose && original.canPlay()}>
            <ComputerReplies practice={practice} bots={bots} />
          </Show>
        )}
      </Show>
      <LineAdvice line={line} />
      <Show when={line.position()} keyed>
        {(_position) => <LineMoves line={line} />}
      </Show>
    </>
  );
}

export function CompanionAnalysis(props: AnalysisProps): JSX.Element {
  const { open, opened, setOpened, flipped, setFlipped } =
    useAnalysisLines(props);
  return (
    <>
      <Action
        purpose="alternative"
        label={<Trans>Analyze line</Trans>}
        opens="dialog"
        run={open}
        dataSet={{ testid: 'companion-analysis-open' }}
      />
      <Show when={opened()} keyed>
        {({ index, line }) => {
          return (
            <Surface
              purpose="review"
              title={<Trans>Analyze line</Trans>}
              visible
              onClose={() => setOpened(null)}
              closeDataSet={{ testid: 'companion-analysis-close' }}
            >
              <Section purpose="workflow">
                <Narrative purpose="metadata">
                  <Trans>
                    Before move {index + 1} · Recorded {line.recorded.label}
                  </Trans>
                </Narrative>
                <PracticeBoard
                  original={line}
                  rootSide={
                    props.review.verdicts[index]?.side ?? line.initialSide
                  }
                  flipped={flipped()}
                  onFlip={() => setFlipped((value) => !value)}
                />
              </Section>
            </Surface>
          );
        }}
      </Show>
    </>
  );
}

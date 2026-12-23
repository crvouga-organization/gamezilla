import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import type { AnalysisLine, AnalysisSource } from './companion-analysis';
import { LineMoves } from './companion-line-moves';
import {
  createRehearsal,
  type Rehearsal,
  type RehearsalResult,
  rehearsalSides,
} from './companion-rehearsal';

export function RehearsalChoices(props: {
  line: AnalysisLine;
  root: GameSide;
  start: (round: Rehearsal) => void;
  pending?: boolean;
  record?: ((player: GameSide, kind: RehearsalResult) => void) | undefined;
}): JSX.Element {
  const sides = createMemo(() =>
    rehearsalSides(props.line.variation(), props.root)
  );
  const { game } = untrack(() => props.line.source);
  function start(player: GameSide) {
    const record = props.record;
    props.start(
      createRehearsal(props.line, props.root, player, (kind) =>
        record?.(player, kind)
      )
    );
  }
  return (
    <Show when={sides().length > 0}>
      <Section purpose="commands">
        <For each={sides()}>
          {(player) => (
            <Action
              scope="command"
              purpose="alternative"
              label={<Trans>Rehearse line as {game.sideLabel(player)}</Trans>}
              disabled={props.pending ?? false}
              run={() => start(player)}
              dataSet={{
                testid:
                  player === props.root
                    ? 'companion-rehearse-start'
                    : 'companion-rehearse-start-' + player,
              }}
            />
          )}
        </For>
      </Section>
    </Show>
  );
}

function RecallPrompt(props: {
  round: Rehearsal;
  player: string;
}): JSX.Element {
  const r = untrack(() => props.round);
  return (
    <Narrative
      purpose="metadata"
      update="event"
      testId="companion-rehearse-prompt"
    >
      <Show
        when={!r.complete()}
        fallback={
          r.assisted() ? (
            <Trans>Line complete with help. Try again from memory.</Trans>
          ) : (
            <Trans>You recalled the whole line.</Trans>
          )
        }
      >
        <Trans>
          Play as {props.player}. Move {r.step() + 1} of {r.total}. Replies play
          automatically.
        </Trans>
        <Show when={r.wrong()}>
          {' '}
          <Trans>That move differs from your line. Try again.</Trans>
        </Show>
        <Show when={r.revealed()}>
          {' '}
          <Trans>Your line continues with {r.expected()?.played.label}.</Trans>
        </Show>
      </Show>
    </Narrative>
  );
}

function RecallExit(props: {
  exit: () => void;
  archive?: boolean | undefined;
  saving?: boolean | undefined;
}) {
  return (
    <Action
      purpose="alternative"
      task="back"
      label={
        props.archive ? (
          <Trans>Back to practice list</Trans>
        ) : (
          <Trans>Back to analysis</Trans>
        )
      }
      disabled={props.saving ?? false}
      run={props.exit}
      dataSet={{
        testid: props.archive
          ? 'history-practice-return'
          : 'companion-rehearse-exit',
      }}
    />
  );
}

type ActionProps = {
  round: Rehearsal;
  retry: () => void;
  exit: () => void;
  archive?: boolean | undefined;
  saving?: boolean | undefined;
  play: (action: string) => void;
};

function RecallActions(props: ActionProps): JSX.Element {
  const r = untrack(() => props.round);
  return (
    <Section purpose="commands">
      <Show when={r.expected()} keyed>
        {(move) => (
          <Show
            when={r.revealed()}
            fallback={
              <Action
                purpose="alternative"
                task="hint"
                label={<Trans>Show move</Trans>}
                run={r.reveal}
                dataSet={{ testid: 'companion-rehearse-reveal' }}
              />
            }
          >
            <Action
              purpose="primary"
              label={<Trans>Play {move.played.label}</Trans>}
              run={() => props.play(move.action)}
              dataSet={{ testid: 'companion-rehearse-play' }}
            />
          </Show>
        )}
      </Show>
      <Show when={r.complete() || r.step() > r.first || r.assisted()}>
        <Action
          purpose="alternative"
          task="restart"
          label={<Trans>Try again</Trans>}
          run={props.retry}
          dataSet={{ testid: 'companion-rehearse-again' }}
        />
      </Show>
      <RecallExit
        exit={props.exit}
        archive={props.archive}
        saving={props.saving}
      />
    </Section>
  );
}

function CompletedLine(props: { round: Rehearsal }) {
  const [shown, reveal] = createSignal(false);
  return (
    <Show
      when={!props.round.queued || shown()}
      fallback={
        <Action
          purpose="alternative"
          label={<Trans>Show solution</Trans>}
          dataSet={{ testid: 'companion-rehearse-solution' }}
          run={() => reveal(true)}
        />
      }
    >
      <Narrative purpose="label" testId="companion-rehearse-complete">
        {props.round.summary()}
      </Narrative>
    </Show>
  );
}

type RehearsalBoardProps = {
  source: AnalysisSource;
  round: Rehearsal;
  exit: () => void;
  archive?: boolean | undefined;
  saving?: boolean | undefined;
};

export function RehearsalBoard(props: RehearsalBoardProps): JSX.Element {
  const { source, round } = untrack(() => props);
  const game = source.game;
  const Board = game.AnalysisBoard ?? game.Board;
  const [attempt, setAttempt] = createSignal(0);
  const retry = () => {
    round.retry();
    setAttempt((n) => n + 1);
  };
  const play = (action: string) => {
    const accepted = round.play(action);
    setAttempt((n) => n + 1);
    return accepted;
  };
  const line = {
    source,
    position: round.position,
    canPlay: () => !round.complete(),
    play,
  };
  return (
    <>
      <RecallPrompt round={round} player={game.sideLabel(round.player)} />
      <Board
        position={round.position()}
        suggested={round.revealed() ? round.expected()?.action : undefined}
        lastAction={round.lastAction()}
        orientation={round.player}
        interactive={!round.complete()}
        sound={false}
        syncKey={attempt()}
        onAction={play}
        testId="companion-analysis-board"
        setup={null}
        hand={null}
        committed={[]}
        commitment={null}
      />
      <Show when={round.complete()}>
        <CompletedLine round={round} />
      </Show>
      <RecallActions
        round={round}
        exit={props.exit}
        archive={props.archive}
        saving={props.saving}
        play={play}
        retry={retry}
      />
      <Show when={line.position()} keyed>
        {(_position) => <LineMoves line={line} />}
      </Show>
    </>
  );
}

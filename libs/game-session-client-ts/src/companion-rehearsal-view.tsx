import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createSignal, Show, untrack } from 'solid-js';
import type { AnalysisLine } from './companion-analysis';
import { LineMoves } from './companion-line-moves';
import { createRehearsal } from './companion-rehearsal';

type Round = ReturnType<typeof createRehearsal>;

function RecallPrompt(props: { round: Round; player: string }): JSX.Element {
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

function RecallActions(props: {
  round: Round;
  exit: () => void;
  play: (action: string) => void;
}): JSX.Element {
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
              label={<Trans>Play {move.played.label}</Trans>}
              run={() => props.play(move.action)}
              dataSet={{ testid: 'companion-rehearse-play' }}
            />
          </Show>
        )}
      </Show>
      <Show when={r.complete() || r.step() > 0 || r.assisted()}>
        <Action
          purpose="alternative"
          task="restart"
          label={<Trans>Try again</Trans>}
          run={r.retry}
          dataSet={{ testid: 'companion-rehearse-again' }}
        />
      </Show>
      <Action
        purpose="alternative"
        task="back"
        label={<Trans>Back to analysis</Trans>}
        run={props.exit}
        dataSet={{ testid: 'companion-rehearse-exit' }}
      />
    </Section>
  );
}

export function RehearsalBoard(props: {
  original: AnalysisLine;
  root: GameSide;
  exit: () => void;
}): JSX.Element {
  const original = untrack(() => props.original);
  const root = untrack(() => props.root);
  const { source } = original;
  const game = source.game;
  const round = createRehearsal(original, root);
  const [attempt, setAttempt] = createSignal(0);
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
      <RecallPrompt round={round} player={game.sideLabel(root)} />
      <game.Board
        position={round.position()}
        suggested={round.revealed() ? round.expected()?.action : undefined}
        lastAction={round.lastAction()}
        orientation={root}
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
        <Narrative purpose="label" testId="companion-rehearse-complete">
          {original
            .variation()
            .map((move) => move.played.label)
            .join(' · ')}
        </Narrative>
      </Show>
      <RecallActions round={round} exit={props.exit} play={play} />
      <Show when={line.position()} keyed>
        {(_position) => <LineMoves line={line} />}
      </Show>
    </>
  );
}

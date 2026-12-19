import {
  CONNECT_FOUR_ID,
  type ConnectFour,
  decodeConnectFour,
  encodeConnectFour,
  newConnectFour,
  playStep,
  winningDrops,
} from '@libs/connect-four-shared-ts/connect-four';
import { chooseConnectFourStep } from '@libs/connect-four-shared-ts/connect-four-bot';
import { isDefaultConfig } from '@libs/connect-four-shared-ts/connect-four-config';
import { connectFourCues } from '@libs/connect-four-shared-ts/connect-four-cues';
import { analyzeThreats } from '@libs/connect-four-shared-ts/connect-four-parity';
import { practiceStart } from '@libs/connect-four-shared-ts/connect-four-practice';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@libs/connect-four-shared-ts/connect-four-steps';
import {
  poppableColumns,
  replaySteps,
} from '@libs/connect-four-shared-ts/connect-four-variants';
import { t } from '@lingui/core/macro';
import { useTimers } from '@pkgs/clock-client-ts/solid';
import { ColumnRatings } from '@pkgs/game-board-ui-client-ts/four-in-line';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@pkgs/game-ui-client-ts/game-activity';
import { TurnActions } from '@pkgs/game-ui-client-ts/game-command';
import { Side } from '@pkgs/game-ui-client-ts/participants';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameStudyProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal } from 'solid-js';
import { ConnectFourBoard } from './connect-four-board';
import { columnRatings } from './connect-four-review';

function useBotReply(
  pending: () => ConnectFour | null,
  place: (before: ConnectFour, step: ConnectFourStep) => void
) {
  const timers = useTimers();
  createEffect(pending, (current) => {
    if (!current) return;
    const timer = timers.setTimeout(() => {
      const column = chooseConnectFourStep(current, 'medium', () => 0);
      if (column !== null) place(current, column);
    }, 420);
    return () => timers.clearTimeout(timer);
  });
}

function playCues(
  port: ReturnType<typeof useGameCuePort>,
  before: ConnectFour,
  next: ConnectFour,
  viewer: number
) {
  const step = next.steps.at(-1);
  if (!step) return;
  for (const cue of connectFourCues({
    before: encodeConnectFour(before),
    after: encodeConnectFour(next),
    action: formatRulesAction(before.config, step),
    mover: before.turn === viewer ? 'viewer' : 'opponent',
  }))
    port.play(cue);
  if (next.result !== 0)
    port.play(
      next.result === 3 ? 'draw' : next.result === viewer ? 'win' : 'lose'
    );
}
function usePractice(position: () => string) {
  const port = useGameCuePort();

  const start = createMemo(() => practiceStart(decodeConnectFour(position())));
  const [game, setGame] = createSignal<ConnectFour>(() => start());
  const [hint, setHint] = createSignal<ConnectFourStep | null>(null);
  const [pop, setPop] = createSignal(false);
  const pending = () => game().result === 0 && game().turn !== start().turn;
  const canPlay = () => game().result === 0 && !pending();
  const changed = () => game().moves.length > start().moves.length;
  function place(before: ConnectFour, step: ConnectFourStep) {
    if (before !== game()) return;
    const next = playStep(before, step);
    if (!next) return;
    setHint(null);
    setPop(false);
    setGame(next);
    playCues(port, before, next, start().turn);
  }
  useBotReply(() => (pending() ? game() : null), place);
  function reset(undo: boolean) {
    const moves = game().steps;
    const length = Math.max(
      start().moves.length,
      moves.length - (game().turn === start().turn ? 2 : 1)
    );
    setHint(null);
    setPop(false);
    setGame(
      undo ? replaySteps(game().config, moves.slice(0, length)) : start()
    );
  }
  function suggest() {
    if (!canPlay()) return;
    const step = chooseConnectFourStep(game(), 'medium', () => 0);
    setPop(step?.kind === 'pop');
    setHint(step);
    port.play('puzzle-hint');
  }
  return {
    start,
    game,
    canPlay,
    changed,
    hint,
    suggest,
    reset,
    pop,
    toggle: () => {
      setHint(null);
      setPop(!pop());
    },
    drop: (column: number) => {
      if (canPlay()) place(game(), { kind: pop() ? 'pop' : 'drop', column });
    },
  };
}

function status(model: ReturnType<typeof usePractice>): string {
  const game = model.game();
  if (game.result === 3)
    return game.config.mode === 'pop-out'
      ? t`Draw. Move limit reached.`
      : t`Draw. The rack is full.`;
  if (game.result !== 0)
    return game.result === model.start().turn
      ? t`You won this line!`
      : t`The bot won. Undo to try a different defense.`;
  if (!model.canPlay()) return t`Bot is thinking…`;
  return hintText(game, model.hint());
}
function parityHint(game: ConnectFour, hint: number) {
  if (!isDefaultConfig(game.config)) return null;
  const threat = analyzeThreats(game).ownParityThreats.find(
    (square) => square.column === hint
  );
  if (!threat) return null;
  const row = threat.row + 1;
  const column = hint + 1;
  return row % 2 === 1
    ? t`Try column ${column}. Count from the bottom. Odd row ${row} could complete your line.`
    : t`Try column ${column}. Count from the bottom. Even row ${row} could complete your line.`;
}
function hintText(game: ConnectFour, step: ConnectFourStep | null): string {
  if (step?.kind === 'pop')
    return t`Pop the bottom disc in column ${step.column + 1}.`;
  const hint = step?.column ?? null;
  if (hint !== null) {
    if (winningDrops(game).includes(hint))
      return game.connect === 5
        ? t`Connect five in column ${hint + 1}.`
        : t`Connect four in column ${hint + 1}.`;
    if (winningDrops(game, game.turn === 1 ? 2 : 1).includes(hint))
      return t`Block the threat in column ${hint + 1}.`;
    return parityHint(game, hint) ?? t`Try column ${hint + 1}.`;
  }
  return game.turn === 1
    ? t`Your turn · Red circle`
    : t`Your turn · Yellow diamond`;
}

export function ConnectFourRematch(props: GameStudyProps): JSX.Element {
  const model = usePractice(
    () => props.position ?? encodeConnectFour(newConnectFour())
  );

  const startMove = () => model.start().moves.length + 1;
  return (
    <GameActivity
      activity="practice"
      startMove={startMove()}
      review={props.onExit}
    >
      <PlaySession
        task="practice"
        status={<PracticeStatus model={model} />}
        commands={<PracticeActions model={model} />}
      >
        <Playfield source="practice">
          <ConnectFourBoard
            position={encodeConnectFour(model.game())}
            interactive={model.canPlay()}
            testId="rematch-board"
            onDrop={model.drop}
            popMode={model.pop()}
            suggested={model.hint()?.column.toString()}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}

function PracticeActions(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <TurnActions
      scope="practice"
      name={t`Practice controls`}
      operations={[
        ...(props.model.game().config.mode === 'pop-out'
          ? [
              {
                id: 'pop',
                intent: 'move' as const,
                label: props.model.pop() ? t`Drop disc` : t`Pop bottom`,
                testId: 'rematch-pop',
                run: props.model.toggle,
                enabled:
                  props.model.canPlay() &&
                  poppableColumns(props.model.game()).length > 0,
              },
            ]
          : []),
        {
          id: 'hint',
          intent: 'suggest-move',
          label: t`Hint`,
          testId: 'rematch-hint',
          run: props.model.suggest,
          enabled: props.model.canPlay(),
        },
        {
          id: 'undo',
          intent: 'undo',
          label: t`Undo`,
          testId: 'rematch-undo',
          run: () => props.model.reset(true),
          enabled: props.model.changed(),
        },
        {
          id: 'restart',
          intent: 'restart',
          label: t`Restart`,
          testId: 'rematch-restart',
          run: () => props.model.reset(false),
          enabled: props.model.changed(),
        },
      ]}
    />
  );
}

function PracticeStatus(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <ColumnRatings
      choices={props.model.hint() ? columnRatings(props.model.game()) : []}
    >
      <Section purpose="turn">
        <Side
          player={{
            gameId: CONNECT_FOUR_ID,
            side: props.model.start().turn === 1 ? 'white' : 'black',
          }}
        />
        <Narrative purpose="instruction">{status(props.model)}</Narrative>
      </Section>
    </ColumnRatings>
  );
}

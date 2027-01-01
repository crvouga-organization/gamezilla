import { t } from '@lingui/core/macro';
import { useTimers } from '@platform/clock-client/solid';
import {
  createSteadyEffect,
  createSteadyMemo,
  createSteadySignal,
} from '@platform/clock-client/steady';
import type { GameStudyProps } from '@platform/turn-game-shared/game-presentation';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type ConnectFour,
  decodeConnectFour,
  encodeConnectFour,
  newConnectFour,
  playStep,
} from '@product/connect-four-shared/connect-four';
import { chooseConnectFourStep } from '@product/connect-four-shared/connect-four-bot';
import {
  CONNECT_FOUR_ID,
  isDefaultConfig,
} from '@product/connect-four-shared/connect-four-config';
import { connectFourCues } from '@product/connect-four-shared/connect-four-cues';
import { exactEndgame } from '@product/connect-four-shared/connect-four-endgame';
import { analyzeThreats } from '@product/connect-four-shared/connect-four-parity';
import {
  directDefense,
  practiceStart,
} from '@product/connect-four-shared/connect-four-practice';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@product/connect-four-shared/connect-four-steps';
import {
  poppableColumns,
  replaySteps,
  winningSetups,
  winningSteps,
} from '@product/connect-four-shared/connect-four-variants';
import type { DiscFocusRequest } from '@product/game-board-ui-client/disc-drop-board';
import { ColumnRatings } from '@product/game-board-ui-client/four-in-line';
import {
  GameActivity,
  Playfield,
  PlaySession,
} from '@product/game-ui-client/game-activity';
import { TurnActions } from '@product/game-ui-client/game-command';
import { Side } from '@product/game-ui-client/participants';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ConnectFourBoard } from './connect-four-board';
import { practiceArea, winningClue } from './connect-four-hints';
import {
  alternateWin,
  columnRatings,
  practiceEndgame,
} from './connect-four-review';

function useBotReply(
  pending: () => ConnectFour | null,
  place: (before: ConnectFour, step: ConnectFourStep) => void
) {
  const timers = useTimers();
  createSteadyEffect(pending, (current) => {
    if (!current) return;
    const timer = timers.setTimeout(() => {
      const best = exactEndgame(current)?.[0];
      const step = best
        ? { kind: best.kind, column: best.column }
        : chooseConnectFourStep(current, 'medium', () => 0);
      if (step !== null) place(current, step);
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
type HelpMode = 'clue' | 'move';
type Help = { mode: HelpMode; advice: ReturnType<typeof practiceHint> };

function createPracticeHelp(game: () => ConnectFour, canPlay: () => boolean) {
  const port = useGameCuePort();
  const [shown, show] = createSteadySignal(game, (): Help | null => null);
  const [manual, setManual] = createSteadySignal(game, () => false);
  const hint = () => (shown()?.mode === 'move' ? shown()?.advice : null);
  const pop = () => {
    const step = hint()?.step;
    return step ? step.kind === 'pop' : manual();
  };
  return {
    hint,
    pop,
    clue: () => (shown()?.mode === 'clue' ? shown()?.advice.clue : null),
    suggest(mode: HelpMode) {
      if (!canPlay()) return;
      const current = shown();
      if (current?.mode === mode) {
        show(null);
        return;
      }
      show({ mode, advice: current?.advice ?? practiceHint(game()) });
      port.play('puzzle-hint');
    },
    toggle: () => {
      setManual(!pop());
      show(null);
    },
  };
}

function usePractice(position: () => string) {
  const port = useGameCuePort();
  const start = createSteadyMemo(() =>
    practiceStart(decodeConnectFour(position()))
  );
  const [game, setGame] = createSteadySignal<ConnectFour>(start);
  const [focusRequest, requestFocus] = createSteadySignal(
    start,
    (): DiscFocusRequest | undefined => undefined
  );
  const canPlay = () => game().result === 0 && game().turn === start().turn;
  const changed = () => game().moves.length > start().moves.length;
  function place(before: ConnectFour, step: ConnectFourStep) {
    if (before !== game()) return;
    const next = playStep(before, step);
    if (!next) return;
    setGame(next);
    playCues(port, before, next, start().turn);
  }
  useBotReply(() => (game().result || canPlay() ? null : game()), place);
  function reset(undo: boolean) {
    const moves = game().steps;
    const length = Math.max(
      start().moves.length,
      moves.length - (game().turn === start().turn ? 2 : 1)
    );
    const restored = undo
      ? replaySteps(game().config, moves.slice(0, length))
      : start();
    const firstRemoved = moves[restored.steps.length];
    setGame(restored);
    if (firstRemoved)
      requestFocus((previous) => ({
        column: firstRemoved.column,
        sequence: (previous?.sequence ?? 0) + 1,
      }));
  }
  return {
    ...createPracticeHelp(game, canPlay),
    start,
    game,
    focusRequest,
    canPlay,
    changed,
    reset,
    drop: (column: number, remove: boolean) => {
      if (canPlay()) place(game(), { kind: remove ? 'pop' : 'drop', column });
    },
  };
}

function drawReason(game: ConnectFour) {
  if (game.config.targetWins > 1) return t`Series drawn. Round limit reached.`;
  return game.config.mode === 'pop-out'
    ? t`Draw. Move limit reached.`
    : t`Draw. The rack is full.`;
}

function winReason(game: ConnectFour, won: boolean) {
  if (game.lastPopAlignment === 'both')
    return won
      ? t`Both made a line. You win because you popped.`
      : t`Both made a line. The bot wins because it popped.`;
  if (game.lastPopAlignment === 'opponent')
    return won
      ? t`You win. The bot’s pop completed your line.`
      : t`The bot wins. Your pop completed its line.`;
  return won
    ? t`You won this line!`
    : t`The bot won. Undo to try a different defense.`;
}

function status(model: ReturnType<typeof usePractice>): string {
  const game = model.game();
  if (game.result === 3) return drawReason(game);
  if (game.result !== 0)
    return winReason(game, game.result === model.start().turn);
  if (!model.canPlay()) return t`Bot is thinking…`;
  return (
    model.clue() ??
    model.hint()?.text ??
    (game.turn === 1
      ? t`Your turn · Red circle`
      : t`Your turn · Yellow diamond`)
  );
}

function setupHint(first: ConnectFourStep, other: ConnectFourStep | undefined) {
  const column = first.column + 1;
  const setup =
    first.kind === 'pop'
      ? t`Pop column ${column}. Every reply lets you win the round by your next turn.`
      : t`Drop in column ${column}. Every reply lets you win the round by your next turn.`;
  if (!other) return setup;
  const alternative = other.column + 1;
  return [
    setup,
    other.kind === 'pop'
      ? t`Popping column ${alternative} also works.`
      : t`Dropping in column ${alternative} also works.`,
  ].join(' ');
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
function winningHint(game: ConnectFour, step: ConnectFourStep) {
  const column = step.column + 1;
  const win =
    step.kind === 'pop'
      ? t`Pop the bottom disc in column ${column} to win.`
      : game.connect === 5
        ? t`Connect five in column ${column}.`
        : t`Connect four in column ${column}.`;
  return [win, alternateWin(game, step)].filter(Boolean).join(' ');
}

function explainBlock(threat: ConnectFourStep, step: ConnectFourStep) {
  const target = threat.column + 1;
  const column = step.column + 1;
  if (threat.kind === 'drop' && step.kind === 'drop' && column === target)
    return t`Block the threat in column ${column} with a drop.`;
  const danger =
    threat.kind === 'pop'
      ? t`They can win by popping column ${target}.`
      : t`They can win by dropping in column ${target}.`;
  const defense =
    step.kind === 'pop'
      ? t`Pop column ${column} to defend.`
      : t`Drop in column ${column} to defend.`;
  return [danger, defense].join(' ');
}

function defenseHint(
  danger: NonNullable<ReturnType<typeof directDefense>>,
  preferred: ConnectFourStep | null
) {
  const { first, second, defenses } = danger;
  const step =
    defenses.find(
      (move) =>
        move.kind === preferred?.kind && move.column === preferred.column
    ) ?? defenses[0];
  const target = first.column + 1;
  if (!step) {
    const text =
      first.kind === 'drop' && second?.kind === 'drop'
        ? t`Winning drops in columns ${target} and ${second.column + 1}. No move stops every immediate win.`
        : t`Every move loses the round by the opponent’s next turn.`;
    return { step: null, text };
  }

  const other = defenses.find((move) => move !== step);
  const detail = !other
    ? t`Only this move stops every immediate win.`
    : other.kind === 'pop'
      ? t`Popping column ${other.column + 1} also stops every immediate win.`
      : t`Dropping in column ${other.column + 1} also stops every immediate win.`;
  return { step, text: [explainBlock(first, step), detail].join(' ') };
}

function practiceHint(game: ConnectFour): {
  step: ConnectFourStep | null;
  text: string | null;
  clue: string;
  summary?: string;
} {
  const solved = practiceEndgame(game);
  if (solved) return solved;
  const wins = winningSteps(game);
  const [attack, other] = wins.length ? [] : winningSetups(game);
  if (attack)
    return {
      step: attack,
      text: setupHint(attack, other),
      clue: t`Look for a setup that wins on your next turn against every reply.`,
    };
  const step = chooseConnectFourStep(game, 'medium', () => 0);
  if (step && wins.length)
    return {
      step,
      text: winningHint(game, step),
      clue: winningClue(game, step),
    };
  const danger = directDefense(game);
  if (danger)
    return {
      ...defenseHint(danger, step),
      clue:
        danger.first.kind === 'pop'
          ? t`Your opponent can win with a pop. Which discs would fall?`
          : t`Your opponent can win next turn. Look for every open end of their lines.`,
    };
  if (!step)
    return { step, text: null, clue: t`Check which moves are still possible.` };
  return quietHint(game, step);
}

function quietHint(game: ConnectFour, step: ConnectFourStep) {
  const column = step.column + 1;
  return {
    step,
    clue: practiceArea(game, step.column),
    text:
      step.kind === 'pop'
        ? t`Pop the bottom disc in column ${column}.`
        : (parityHint(game, step.column) ?? t`Try column ${column}.`),
  };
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
            focusRequest={model.focusRequest()}
            testId="rematch-board"
            onDrop={model.drop}
            popMode={model.pop()}
            suggested={model.hint()?.step?.column.toString()}
          />
        </Playfield>
      </PlaySession>
    </GameActivity>
  );
}

function moveActions(model: ReturnType<typeof usePractice>) {
  const game = model.game();
  if (game.result !== 0) return [];
  return [
    ...(game.config.mode === 'pop-out'
      ? [
          {
            id: 'pop',
            intent: 'move' as const,
            label: model.pop() ? t`Drop disc` : t`Pop bottom`,
            testId: 'rematch-pop',
            run: model.toggle,
            enabled: model.canPlay() && poppableColumns(game).length > 0,
          },
        ]
      : []),
    {
      id: 'clue',
      intent: 'companion-hint' as const,
      label: t`Hint`,
      testId: 'rematch-clue',
      run: () => model.suggest('clue'),
      selected: Boolean(model.clue()),
      enabled: model.canPlay(),
    },
    {
      id: 'hint',
      intent: 'suggest-move' as const,
      label: t`Show move`,
      testId: 'rematch-hint',
      run: () => model.suggest('move'),
      selected: Boolean(model.hint()),
      enabled: model.canPlay(),
    },
  ];
}

function PracticeActions(props: { model: ReturnType<typeof usePractice> }) {
  return (
    <TurnActions
      scope="practice"
      name={t`Practice controls`}
      operations={[
        ...moveActions(props.model),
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
  const summary = () => props.model.hint()?.summary;
  return (
    <ColumnRatings
      choices={
        props.model.hint() && !summary()
          ? columnRatings(props.model.game())
          : []
      }
    >
      <Section purpose="turn">
        <Side
          player={{
            gameId: CONNECT_FOUR_ID,
            side: props.model.start().turn === 1 ? 'white' : 'black',
          }}
        />
        <Narrative purpose="instruction" update="event">
          {status(props.model)}
        </Narrative>
        <Show when={summary()}>
          <Narrative purpose="metadata" update="event">
            {summary()}
          </Narrative>
        </Show>
      </Section>
    </ColumnRatings>
  );
}

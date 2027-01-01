import { t } from '@lingui/core/macro';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import {
  type CompanionRemark,
  type GameCompanion,
  isRegretted,
  type MoveGrade,
  type MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import {
  Action,
  useStepNavigation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { quoridorPlayerName } from '@product/quoridor-board-client/position';
import {
  decodeQuoridor,
  encodeQuoridor,
} from '@product/quoridor-shared/quoridor';
import { quoridorSearch } from '@product/quoridor-shared/quoridor-analysis';
import {
  evaluateQuoridor,
  type QuoridorEvaluation,
} from '@product/quoridor-shared/quoridor-bot';
import { quoridorCenter } from '@product/quoridor-shared/quoridor-config';
import {
  type Quoridor,
  quoridorCell,
  quoridorCellName,
  quoridorConnected,
  quoridorDistance,
  quoridorGoal,
  quoridorWall,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';
import { QUORIDOR_SIDES } from '@product/quoridor-shared/quoridor-rules';
import {
  type QuoridorTactic,
  tryTactic,
} from '@product/quoridor-shared/quoridor-tactics';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { quoridorBoundary } from './quoridor-board-cells';
import { quoridorCompanionTip, quoridorHint } from './quoridor-companion';
import type { BoardViewProps } from './quoridor-selection';

function label(action: string): string {
  if (action === 'pass') return t`Pass`;
  const wall = quoridorWall(action);
  if (!wall) return action;
  const start = action.slice(0, 2);
  return wall.direction === 'h'
    ? t`Horizontal wall at ${start}`
    : t`Vertical wall at ${start}`;
}

function firstSeatShare(game: Quoridor, played: QuoridorEvaluation): number {
  if (played.win) return game.turn === 0 ? 1 : 0;
  const pawnCount = game.pawns.length;
  assert.positiveInteger(
    pawnCount,
    'quoridor game must have at least one pawn'
  );
  const next = (game.turn + 1) % pawnCount;
  if (played.winningReply) return next === 0 ? 1 : 0;
  const weights: number[] = [];
  for (let player = 0; player < played.routes.length; player += 1) {
    const distance = present(played.routes[player], 'player route distance');
    const order = (player - next + pawnCount) % pawnCount;
    weights.push(Math.exp(-(distance + order / pawnCount) / 2));
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  assert.positive(totalWeight, 'route evaluation weight sum must be positive');
  return present(weights[0], 'first weight') / totalWeight;
}

function classify(
  best: QuoridorEvaluation,
  played: QuoridorEvaluation,
  loss: number
): MoveGrade {
  if (best.win) return played.win ? 'great' : 'miss';
  if (played.winningReply && !best.winningReply) return 'blunder';
  if (loss === 0) return 'best';
  if (loss >= 2) return 'mistake';
  if (loss >= 1) return 'inaccuracy';
  return loss <= 0.5 ? 'excellent' : 'good';
}

function describeWall(game: Quoridor, choice: QuoridorEvaluation): string {
  const delays = choice.routes.map((distance, seat) =>
    seat === game.turn ? 0 : distance - quoridorDistance(game, seat)
  );
  const delay = Math.max(...delays);
  if (delay === 0)
    return t`This wall spent a reserve without lengthening any rival’s shortest path.`;
  const pawn = quoridorCellName(
    present(game.pawns[delays.indexOf(delay)], 'slowed pawn'),
    game.size
  );
  const own =
    present(choice.routes[game.turn], 'own route') -
    quoridorDistance(game, game.turn);
  if (own > 0)
    return t`The wall slows the pawn on ${pawn}, but it lengthens your route too.`;
  return t`The pawn on ${pawn} has to detour. Your shortest path stays open.`;
}

function explain(game: Quoridor, choice: QuoridorEvaluation): string {
  if (choice.action === 'pass')
    return t`No pawn move or wall is legal. Passing is the only option.`;
  if (choice.win) {
    const hillCell = quoridorCellName(quoridorCenter(game.size), game.size);
    return game.mode === 'hill'
      ? t`That takes the hill on ${hillCell}.`
      : game.mode === 'four'
        ? t`That reaches the opposite edge and wins the race.`
        : t`That reaches the far row and wins the race.`;
  }
  const reply = choice.winningReply;
  if (reply) return t`The next player can win immediately on ${reply}.`;
  const pawnCount = game.pawns.length;
  assert.positiveInteger(
    pawnCount,
    'quoridor game must have at least one pawn'
  );
  const next = (game.turn + 1) % pawnCount;
  const danger = pawnMoves(game, next).find((cell) =>
    quoridorGoal(game, next, cell)
  );
  if (danger !== undefined) {
    const cell = quoridorCellName(danger, game.size);
    return t`That blocks the immediate win on ${cell}.`;
  }
  const cell = quoridorCell(choice.action, game.size);
  if (cell === null) return describeWall(game, choice);
  const start = present(game.pawns[game.turn], 'starting pawn');
  const remaining = present(choice.routes[game.turn], 'own route');
  if (!quoridorConnected(game.walls, start, cell, game.size))
    return t`The jump gets past the neighboring pawn. Count the steps left before spending a wall.`;
  if (remaining === 1)
    return t`Only one step remains if the route stays clear.`;
  return t`The shortest route from here takes ${remaining} steps before jumps.`;
}

function routeScore(choice: QuoridorEvaluation) {
  const [south, ...rivals] = choice.routes;
  const margin = Math.min(...rivals) - present(south, 'South route');
  const delta = margin > 0 ? '+' + String(margin) : String(margin);
  return Math.abs(margin) === 1
    ? t`South ${delta} step`
    : t`South ${delta} steps`;
}

function reviewMood(regret: boolean, played: QuoridorEvaluation) {
  return regret ? 'concerned' : played.win ? 'delighted' : 'pleased';
}

export function quoridorVerdict(
  game: Quoridor,
  action: string,
  ply: number,
  choices = evaluateQuoridor(game)
): MoveVerdict | null {
  const best = choices[0];
  const played = choices.find((entry) => entry.action === action);
  if (!best || !played) return null;
  const loss = best.score - played.score;
  const grade = choices.length === 1 ? 'forced' : classify(best, played, loss);
  const regret = isRegretted(grade);
  const message =
    grade === 'miss'
      ? t`Missed win on ${best.action}. ${explain(game, played)}`
      : explain(game, played);
  const mood = reviewMood(regret, played);
  return {
    ply,
    side: present(QUORIDOR_SIDES[game.turn], 'side'),
    label: label(action),
    grade,
    firstSeatShare: firstSeatShare(game, played),
    score: routeScore(played),
    accuracy: Math.round(100 * Math.exp(-loss / 5)),
    better: regret
      ? {
          action: best.action,
          label: label(best.action),
          reason: explain(game, best),
        }
      : null,
    message,
    mood,
    remarks:
      regret || played.win
        ? [
            {
              topic: `route-${grade}`,
              minimumTurns: 1,
              mood,
              lines: [message],
              tone: regret ? 'critique' : 'praise',
            },
          ]
        : [],
  };
}

function guide(tip?: GameCompanionTip | null): CompanionRemark {
  return {
    topic: tip?.topic ?? 'routePlan',
    ...(tip?.cells ? { cells: tip.cells } : {}),
    mood: tip?.mood ?? 'curious',
    lines: [
      tip?.message ??
        t`Compare the shortest routes before placing a wall. A jump can change the race.`,
    ],
    minimumTurns: 0,
    tone: 'guide',
  };
}

export function quoridorGuide(
  game: Quoridor,
  choices: readonly QuoridorEvaluation[],
  action: string | undefined
) {
  const target = choices.find((move) => move.action === action);
  if (!target) return null;
  const ordered =
    target === choices[0]
      ? choices
      : [target, ...choices.filter((move) => move !== target)];
  return quoridorHint(game, ordered, {
    label: label(target.action),
    reason: explain(game, target),
  });
}

function suggest(position: string, choices: readonly QuoridorEvaluation[]) {
  return quoridorGuide(decodeQuoridor(position), choices, choices[0]?.action);
}

export const quoridorCompanion: GameCompanion = {
  tasks: quoridorSearch.tasks({
    verdict: (move, ply, choices) =>
      quoridorVerdict(
        decodeQuoridor(move.before),
        move.action ?? move.label,
        ply,
        choices
      ),
    hint: suggest,
  }),
  review: ({ moves, from = 0 }) => {
    let ply = from;
    return {
      total: moves.length,
      think: () => true,
      next: () => {
        const move = moves[ply];
        if (!move) return null;
        ply++;
        return quoridorVerdict(
          decodeQuoridor(move.before),
          move.action ?? move.label,
          ply
        );
      },
    };
  },
  suggest: (position) =>
    suggest(position, evaluateQuoridor(decodeQuoridor(position))),
  greet: () => guide(),
  watch: (position) => {
    const side = present(QUORIDOR_SIDES[decodeQuoridor(position).turn], 'side');
    const tip = quoridorCompanionTip(position, side);
    return tip?.urgent ? [guide(tip)] : [];
  },
  outlook: (position, viewer) => guide(quoridorCompanionTip(position, viewer)),
  reading: () => ({
    mood: 'thinking',
    message: t`Checking pawn routes, jumps and legal walls…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const turning = verdicts.find(
      (move) => move.better && (!viewer || viewer === move.side)
    );
    if (turning) {
      const ply = turning.ply;
      return {
        mood: 'curious',
        message: t`Revisit move ${ply} and compare the two routes.`,
      };
    }
    return {
      mood: 'pleased',
      message: t`Follow the race move by move to see where the lead changed.`,
    };
  },
};

type Practice = {
  testId: string;
  Board: (
    props: Pick<
      BoardViewProps,
      'position' | 'interactive' | 'onAction' | 'testId'
    >
  ) => JSX.Element;
};

function moveName(action: string) {
  return action.length === 3 ? quoridorBoundary(action) : action;
}

function threat(game: Quoridor, opponent: number, reply: string) {
  const player = quoridorPlayerName(game, opponent);
  const from = quoridorCellName(
    present(game.pawns[opponent], 'next pawn'),
    game.size
  );
  return game.mode === 'hill'
    ? t`${player} can take the hill from ${from} to ${reply} on the next turn.`
    : game.mode === 'four'
      ? t`${player} can reach the opposite edge from ${from} to ${reply} on the next turn.`
      : t`${player} can reach the opposite row from ${from} to ${reply} on the next turn.`;
}

function challenge(tactic: QuoridorTactic) {
  const { before } = tactic;
  if (tactic.kind === 'defend') {
    const danger = threat(before, tactic.opponent, tactic.reply);
    return t`After the recorded move, ${danger} Stop every immediate win for that player.`;
  }
  if (before.mode === 'four') return t`Reach the opposite edge in one move.`;
  const row = before.turn === 0 ? before.size : 1;
  return before.mode === 'hill'
    ? t`Take the hill on ${tactic.example} in one move.`
    : t`Reach row ${row} in one move.`;
}

function feedback(
  tactic: QuoridorTactic,
  action: string,
  reply: string | null,
  solved: boolean
) {
  const { before } = tactic;
  const move = moveName(action);
  if (tactic.kind === 'win') {
    if (!solved) return t`${move} misses the win. Try again.`;
    return before.mode === 'hill'
      ? t`You took the hill on ${move}.`
      : before.mode === 'four'
        ? t`You reached the opposite edge on ${move}.`
        : t`You reached the opposite row on ${move}.`;
  }
  if (reply) {
    const danger = threat(before, tactic.opponent, reply);
    return t`${move}. ${danger} Try again.`;
  }
  const player = quoridorPlayerName(before, tactic.opponent);
  return t`${move}. ${player} can no longer win on ${tactic.reply}. No winning reply remains.`;
}

function Attempt(props: Practice & { tactic: QuoridorTactic }) {
  const description = () => {
    const { before, played } = props.tactic;
    const player = quoridorPlayerName(before, before.turn);
    return t`Move ${before.actions.length + 1} · ${player} · Played: ${moveName(played)}`;
  };
  const [answer, setAnswer] = createSignal<Quoridor | null>(null);
  const [message, setMessage] = createSignal('');
  const play = (action: string) => {
    if (answer()) return;
    const result = tryTactic(props.tactic, action);
    if (!result) return;
    setMessage(feedback(props.tactic, action, result.reply, result.solved));
    if (result.solved) setAnswer(result.after);
  };
  return (
    <>
      <Narrative purpose="metadata">{description()}</Narrative>
      <Narrative purpose="instruction" update="event">
        {message() || challenge(props.tactic)}
      </Narrative>
      <props.Board
        testId={props.testId}
        position={encodeQuoridor(answer() ?? props.tactic.before)}
        interactive={!answer()}
        onAction={play}
      />
      <Show
        when={answer()}
        fallback={
          <Action
            scope="item"
            purpose="support"
            label={t`Show one solution`}
            run={() => play(props.tactic.example)}
          />
        }
      >
        <Action
          scope="item"
          purpose="alternative"
          label={t`Try again`}
          run={() => {
            setAnswer(null);
            setMessage('');
          }}
        />
      </Show>
    </>
  );
}

function PracticeDialog(
  props: Practice & { tactics: readonly QuoridorTactic[] }
) {
  const [index, setIndex] = createSignal(0);
  const steps = useStepNavigation(() => props.tactics.length);
  return (
    <Section purpose="description">
      <Show when={props.tactics.length > 1}>
        <Section purpose="navigation">
          <Action
            task="previous"
            purpose="alternative"
            label={t`Previous`}
            name={t`Previous position`}
            disabled={index() === 0}
            continuation={steps.previous}
            run={() => steps.goTo(index() - 1, setIndex)}
          />
          <Narrative purpose="metadata">{t`${index() + 1} of ${props.tactics.length}`}</Narrative>
          <Action
            task="next"
            purpose="alternative"
            label={t`Next`}
            name={t`Next position`}
            disabled={index() === props.tactics.length - 1}
            continuation={steps.next}
            run={() => steps.goTo(index() + 1, setIndex)}
          />
        </Section>
      </Show>
      <Show when={props.tactics[index()]} keyed>
        {(tactic) => (
          <Attempt tactic={tactic} Board={props.Board} testId={props.testId} />
        )}
      </Show>
    </Section>
  );
}

export function TacticReview(
  props: Practice & { tactics: readonly QuoridorTactic[] }
) {
  return (
    <Show when={props.tactics.length ? props.tactics : null} keyed>
      {(positions) => {
        const [open, setOpen] = createSignal(false);
        return (
          <>
            <Action
              task="review"
              purpose="alternative"
              opens="dialog"
              label={t`Retry missed moves`}
              run={() => setOpen(true)}
              dataSet={{ testid: `${props.testId}-tactics` }}
            />
            <Surface
              purpose="review"
              visible={open()}
              onClose={() => setOpen(false)}
              title={t`Retry missed moves`}
            >
              <PracticeDialog
                tactics={positions}
                Board={props.Board}
                testId={`${props.testId}-retry`}
              />
            </Surface>
          </>
        );
      }}
    </Show>
  );
}

import {
  type ConnectFour,
  decodeConnectFour,
  encodeConnectFour,
} from '@product/connect-four-shared/connect-four';
import { defenseTrial } from '@product/connect-four-shared/connect-four-practice';
import {
  type ConnectFourStep,
  formatRulesAction,
} from '@product/connect-four-shared/connect-four-steps';
import { legalSteps } from '@product/connect-four-shared/connect-four-variants';
import {
  type LessonStep,
  practiceBoard,
} from '@product/how-to-play-client/lesson';
import { t } from '@lingui/core/macro';
import { TurnActions } from '@platform/game-ui-client/game-command';
import { merge, Show } from 'solid-js';
import { extraDefenses } from './connect-four-defense-bank';
import { connectFourFrame } from './connect-four-frame';
import { withSeriesPractice } from './connect-four-series-practice';

function defenseBoard(hint: string | null, needsPop: boolean, testId: string) {
  return practiceBoard((props) => {
    const session = connectFourFrame.createBoard(
      merge(props, {
        viewer: 'white' as const,
        seats: [],
        testId,
        get suggested(): string | null {
          if (!hint || !props.showGuide || !props.interactive) return null;
          const pop = session
            .actions()
            .some((action) => action.id === 'pop' && action.selected);
          return pop === needsPop ? hint : null;
        },
      })
    );
    return (
      <>
        <Show when={session.actions().length}>
          <TurnActions
            scope="practice"
            name={t`Choose a move`}
            operations={session.actions().map((action) => ({
              ...action,
              testId: testId + '-' + action.id,
            }))}
          />
        </Show>
        <session.Board />
      </>
    );
  });
}

function refutation(game: ConnectFour, replies: readonly ConnectFourStep[]) {
  const clinches = game.scores[1] + 1 === game.config.targetWins;
  if (!replies.length)
    return clinches
      ? t`That pop completes Yellow’s line immediately and loses the match.`
      : t`That pop completes Yellow’s line immediately and loses the round.`;
  return replies
    .map((step) => {
      const column = step.column + 1;
      if (step.kind === 'pop')
        return clinches
          ? t`Yellow can pop column ${column} to win the match.`
          : t`Yellow can pop column ${column} to win the round.`;
      return clinches
        ? t`Yellow can drop in column ${column} to win the match.`
        : t`Yellow can drop in column ${column} to win the round.`;
    })
    .join(' ');
}

function solve(start: string, testId: string) {
  const game = decodeConnectFour(start);
  const safe = new Map<string, string>();
  const mistakes = new Map<string, readonly ConnectFourStep[]>();
  let hint: ConnectFourStep | undefined;
  for (const step of legalSteps(game)) {
    const trial = defenseTrial(game, step);
    if (!trial) continue;
    const action = formatRulesAction(game.config, step);
    if (trial.safe) {
      hint ??= step;
      safe.set(action, encodeConnectFour(trial.next));
    } else mistakes.set(action, trial.replies);
  }
  return {
    safe,
    mistakes,
    game,
    Board: defenseBoard(
      hint ? formatRulesAction(game.config, hint) : null,
      hint?.kind === 'pop',
      testId
    ),
  };
}

function defense(
  start: string,
  copy: Pick<
    LessonStep,
    | 'id'
    | 'title'
    | 'objective'
    | 'explanation'
    | 'challenge'
    | 'prompt'
    | 'mistakePrompt'
    | 'success'
  >,
  testId = 'practice-board'
): LessonStep {
  let solution: ReturnType<typeof solve> | undefined;
  const answers = () => (solution ??= solve(start, testId));
  return {
    ...copy,
    initial: () => start,
    play: (position, action, count) =>
      count === 0 && position === start
        ? (answers().safe.get(action) ?? null)
        : null,
    reachedGoal: (position, count) =>
      count === 1 && [...answers().safe.values()].includes(position),
    mistakePrompt(action, position, count) {
      if (position !== start || count !== 0) return null;
      const { game, mistakes } = answers();
      const replies = mistakes.get(action);
      if (!replies) return null;
      return (
        copy.mistakePrompt?.(action, position, count) ??
        refutation(game, replies)
      );
    },
    Board: (props) => answers().Board(props),
  };
}

export const seriesDefense = defense(
  'c4:2:p82:' + '0,1,0,1,0,1,0,'.repeat(2) + '3,4,5,6,7,4,0,6,0,5',
  {
    id: 'series-double-threat',
    title: () => t`Pop Out · 8×7 decider`,
    objective: () => t`Best of three · Round 3 · Tied 1–1`,
    challenge: () =>
      t`Red to play. Yellow can extend the three discs on row two at either end. Stop both threats in one move.`,
    prompt: () =>
      t`Choose Pop bottom, then column 6. Pull the middle yellow disc down a row.`,
    success: () =>
      t`The middle yellow disc fell to the bottom. You stopped both winning drops and kept the match alive.`,
  },
  'series-board'
);

export const defenseBank = [
  seriesDefense,
  ...extraDefenses.map(({ start, ...copy }) =>
    defense(start, copy, 'series-board')
  ),
] as const;

export const variantDefenses = [
  defense('c4:2:c91:8,0,8,1,8,2,7,4', {
    id: 'connect-five-gap',
    title: () => t`Connect Five · Find the gap`,
    objective: () => t`Block a line of five on the nine-column board.`,
    challenge: () =>
      t`Red to play. Stop Yellow from connecting five on the next drop.`,
    explanation: () =>
      t`Count five spaces at a time on this board. A single gap can split four yellow discs into two groups and hide the threat.`,
    prompt: () =>
      t`Look at the first five spaces along the bottom. Drop in column 4 to fill the gap.`,
    mistakePrompt: (action) =>
      action === 'c91:8'
        ? t`That makes four red discs, but you need five. Yellow can win along the bottom in column 4.`
        : t`Yellow can still join the three discs on the left to the disc in column 5. Block the gap.`,
    success: () =>
      t`Your disc in column 4 split Yellow’s line. Now you have time to build toward five.`,
  }),
  defense('c4:2:p71:6,2,0,0,1,1,4,3,3,3,5,2', {
    id: 'pop-out-defense',
    title: () => t`Pop Out · Remove the support`,
    objective: () => t`Break a threat by pulling out a bottom disc.`,
    challenge: () =>
      t`Red to play. Yellow can pop column 4 to connect four on the second row. Stop that win.`,
    explanation: () =>
      t`Pop Out lets you remove your own bottom disc instead of dropping one. Every disc above it falls one row. Look for red supports under Yellow’s line.`,
    prompt: () =>
      t`Choose Pop bottom, then select column 1 or 2. Either pop pulls a yellow disc out of the second row.`,
    mistakePrompt: (action) =>
      action.startsWith('p71:p')
        ? t`That pop leaves all three yellow discs on the second row. Pull out a red disc directly beneath one of them.`
        : t`A drop leaves Yellow’s three discs in place. Yellow can pop column 4 and bring the fourth yellow disc down from row three.`,
    success: () =>
      t`You pulled a yellow disc down to the bottom. Popping column 4 can no longer complete Yellow’s line.`,
  }),
].map((lesson) => withSeriesPractice(lesson, defenseBank));

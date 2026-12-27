import { present } from '@platform/assert-shared/present';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import type {
  PuzzleChange,
  PuzzlePacks,
  PuzzleRules,
} from '@platform/turn-game-shared/game-puzzle-packs';
import type { AttemptHistory } from '@product/game-puzzle-shared/attempt-types';
import type { AttemptDesk, PuzzleGame } from '../src/attempt';
import { attemptTarget } from '../src/attempt-target';
import { PUZZLE_GAMES } from '../src/targets';

type Fault = (game: PuzzleGame) => Partial<PuzzleGame>;
type Mistake = readonly [name: string, breaks: string, fault: Fault];

function gameNamed(id: string): PuzzleGame {
  return present(
    PUZZLE_GAMES.find((game) => game.id === id),
    `${id} is a registered puzzle game`
  );
}

function desk(change: (correct: AttemptDesk) => Partial<AttemptDesk>): Fault {
  return (game) => ({ desk: { ...game.desk, ...change(game.desk) } });
}

function content(
  change: (correct: PuzzlePacks) => Partial<PuzzlePacks>
): Fault {
  return (game) => ({ content: { ...game.content, ...change(game.content) } });
}

function rules(change: (correct: PuzzleRules) => Partial<PuzzleRules>): Fault {
  return content((correct) => ({
    rules: { ...correct.rules, ...change(correct.rules) },
  }));
}

function changed(
  answer: PuzzleChange,
  change: (state: string) => string
): PuzzleChange {
  return answer.accepted
    ? { accepted: true, state: change(answer.state) }
    : answer;
}

const jumpsToTheLastKeyframe = desk(({ advance }) => ({
  advance: (args) => {
    const next = advance(args);
    const { cursor, entries } = next;
    if (args.command.kind !== 'undo' || cursor % 32 === 0) return next;
    const state = entries[cursor - (cursor % 32)]?.state;
    return {
      ...next,
      entries: entries.map((entry, at) =>
        at === cursor && state !== undefined ? { ...entry, state } : entry
      ),
    };
  },
}));

const keepsTheReplacedChoice = desk(({ advance }) => ({
  advance: (args) => {
    const next = advance(args);
    const { entries } = args.history;
    return args.command.kind === 'play'
      ? {
          ...next,
          entries: [...next.entries, ...entries.slice(next.entries.length)],
        }
      : next;
  },
}));

const ignoresAnUndoAtTheStart = desk(({ advance }) => ({
  advance: (args) =>
    args.command.kind === 'undo' && args.history.cursor === 0
      ? args.history
      : advance(args),
}));

const forgetsThePlace = desk(({ reopen }) => ({
  reopen: (text) => {
    const history = reopen(text);
    if (history === null) return null;
    const [first] = history.entries;
    const start: AttemptHistory = {
      ...history,
      entries: first === undefined ? [] : [first],
      cursor: 0,
    };
    return start;
  },
}));

const forgetsHints = desk(({ advance }) => ({
  advance: (args) => {
    const { hintsUsed: _forgotten, ...next } = advance(args);
    return next;
  },
}));

const changesSavedMove = desk(({ reopen }) => ({
  reopen: (text) => {
    const history = reopen(text);
    if (history === null) return null;
    return {
      ...history,
      entries: history.entries.map((entry, at) =>
        at === history.cursor && at > 0
          ? { ...entry, action: 'another move' }
          : entry
      ),
    };
  },
}));

const replaysAllButTheLast = desk(({ replay }) => ({
  replay: (rules, definition, actions) =>
    replay(rules, definition, actions.slice(0, -1)),
}));

const bundlesHalfASolution: Fault = ({ puzzles }) => ({
  puzzles: puzzles.map((puzzle) => ({
    ...puzzle,
    witness: puzzle.witness.slice(0, -1),
  })),
});

function countsItsMoves(correct: PuzzleRules): Partial<PuzzleRules> {
  let calls = 0;
  return {
    apply: (definition, state, action) => {
      calls += 1;
      const answer = correct.apply(definition, state, action);
      return changed(answer, (text) =>
        text.replace('{"worker"', `{"call":${String(calls)},"worker"`)
      );
    },
  };
}

const rejectsLongPlay = rules(({ validateState }) => ({
  validateState: (definition, state) =>
    state.includes('"moves":7')
      ? { valid: false, issues: [{ code: 'long', message: 'Too long.' }] }
      : validateState(definition, state),
}));

const neverFinishes = rules(() => ({ complete: () => false }));

const finishesEarly = rules(({ complete }) => ({
  complete: (definition, state) =>
    complete(definition, state) || state.includes('"pushes":2'),
}));

const pullsCrates = rules(({ apply }) => ({
  apply: (definition, state, action) =>
    changed(apply(definition, state, action), (text) =>
      action === 'l' ? text.replace(/"pushes":\d+/, '"pushes":0') : text
    ),
}));

const saysTheWrongReason = rules(({ apply }) => ({
  apply: (definition, state, action) => {
    const answer = apply(definition, state, action);
    return answer.accepted
      ? answer
      : {
          accepted: false,
          issues: answer.issues.map((issue) => ({ ...issue, code: 'blocked' })),
        };
  },
}));

const cutsNothing = rules(({ apply }) => ({
  apply: (definition, state, action) => {
    const answer = apply(definition, state, action);
    if (!answer.accepted) return answer;
    const drawn = (text: string): number => text.split('"pairId"').length;
    return drawn(answer.state) < drawn(state)
      ? { accepted: false, issues: [{ code: 'cut', message: 'No cutting.' }] }
      : answer;
  },
}));

const acceptsUnknownWords = rules(({ apply }) => ({
  apply: (definition, state, action) => {
    const answer = apply(definition, state, action);
    return !answer.accepted && answer.issues[0]?.code === 'words'
      ? { accepted: true, state }
      : answer;
  },
}));

const givesNoHints = content(() => ({ hint: () => null }));

const asksTooMuch = content(({ moveTarget }) => ({
  moveTarget: (definition, state) => {
    const target = moveTarget?.(definition, state) ?? null;
    return target === null
      ? null
      : { ...target, optimalMoves: target.optimalMoves + 400 };
  },
}));

const SOKOBAN: readonly Mistake[] = [
  [
    'jumps back to the last full copy on undo',
    'puzzle.undo-and-redo-return-the-kept-positions',
    jumpsToTheLastKeyframe,
  ],
  [
    'keeps the redo choice after a new action',
    'puzzle.a-new-action-replaces-the-redo-choice',
    keepsTheReplacedChoice,
  ],
  [
    'says nothing about an undo at the start',
    'puzzle.refused-commands-change-nothing',
    ignoresAnUndoAtTheStart,
  ],
  [
    'opens a saved attempt at the start',
    'puzzle.reopening-keeps-the-attempt',
    forgetsThePlace,
  ],
  [
    'silently starts over on an incomplete save',
    'puzzle.incomplete-history-is-refused',
    desk(({ reopen }) => ({
      reopen: (text) =>
        reopen(text) ?? { cursor: 0, entries: [{ action: null, state: '' }] },
    })),
  ],
  [
    'forgets hints when reopening an attempt',
    'puzzle.counts-moves-and-hints-truly',
    desk(({ reopen }) => ({
      reopen: (text) => {
        const history = reopen(text);
        return history === null ? null : { ...history, hintsUsed: 0 };
      },
    })),
  ],
  [
    'forgets the last action when it is checked again',
    'puzzle.same-actions-give-the-same-position',
    replaysAllButTheLast,
  ],
  [
    'comes with an unfinished solution',
    'puzzle.the-known-solution-completes-the-puzzle',
    bundlesHalfASolution,
  ],
  [
    'gives another position each time',
    'puzzle.undo-and-redo-return-the-kept-positions',
    rules(countsItsMoves),
  ],
  [
    'calls a reached position invalid',
    'puzzle.every-reached-position-is-valid',
    rejectsLongPlay,
  ],
  [
    'never counts a puzzle as complete',
    'sokoban.is-complete-exactly-when-the-rules-say',
    neverFinishes,
  ],
  [
    'completes a puzzle after two pushes',
    'sokoban.is-complete-exactly-when-the-rules-say',
    finishesEarly,
  ],
  [
    'forgets the pushes',
    'sokoban.actions-follow-the-rules-of-the-puzzle',
    pullsCrates,
  ],
  [
    'gives the same reason for every refusal',
    'sokoban.actions-follow-the-rules-of-the-puzzle',
    saysTheWrongReason,
  ],
  ['gives no hints', 'puzzle.hints-lead-to-the-solution', givesNoHints],
  [
    'suggests an impossible action',
    'puzzle.hints-lead-to-the-solution',
    content(() => ({ hint: () => 'invalid' })),
  ],
  [
    'counts every move twice',
    'puzzle.counts-moves-and-hints-truly',
    content(({ moveTarget }) => ({
      moveTarget: (definition, state) => {
        const target = moveTarget?.(definition, state) ?? null;
        return target === null ? null : { ...target, moves: target.moves * 2 };
      },
    })),
  ],
  [
    'forgets the hints it gave',
    'puzzle.counts-moves-and-hints-truly',
    forgetsHints,
  ],
  [
    'asks for more moves than are needed',
    'puzzle.counts-moves-and-hints-truly',
    asksTooMuch,
  ],
];

const NUMBERLINK: readonly Mistake[] = [
  [
    'refuses to cut another path',
    'numberlink.actions-follow-the-rules-of-the-puzzle',
    cutsNothing,
  ],
  [
    'never counts a drawing as complete',
    'numberlink.is-complete-exactly-when-the-rules-say',
    neverFinishes,
  ],
];

const WORD_TILES: readonly Mistake[] = [
  [
    'accepts words it does not know',
    'word-tiles.actions-follow-the-rules-of-the-puzzle',
    acceptsUnknownWords,
  ],
  [
    'never counts a challenge as solved',
    'word-tiles.is-complete-exactly-when-the-rules-say',
    neverFinishes,
  ],
];

function mistakesIn(
  id: string,
  mistakes: readonly Mistake[]
): readonly KnownDefect[] {
  const game = gameNamed(id);
  const correct = attemptTarget(game);
  return mistakes.map(([name, breaks, fault]) => ({
    name: `a ${id} puzzle that ${name}`,
    breaks,
    faulty: attemptTarget({ ...game, ...fault(game) }, '@defect'),
    correct,
  }));
}

export const ATTEMPT_DEFECTS: readonly KnownDefect[] = [
  ...['numberlink', 'sokoban', 'word-tiles'].flatMap((id) =>
    mistakesIn(id, [
      [
        'recovers the same board with a different last move after a partial read',
        'puzzle.complete-history-recovers-after-partial-read',
        changesSavedMove,
      ],
    ])
  ),
  ...mistakesIn('sokoban', SOKOBAN),
  ...mistakesIn('numberlink', NUMBERLINK),
  ...mistakesIn('word-tiles', WORD_TILES),
];

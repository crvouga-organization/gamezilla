import {
  orthogonalNeighbours,
  SHIPS,
} from '@libs/battleship-shared-ts/battleship-board';
import { allPlacements } from '@libs/battleship-shared-ts/battleship-fleet';
import {
  availableRound,
  decodeBattleshipPosition,
  encodeBattleshipPosition,
  type Shot,
} from '@libs/battleship-shared-ts/battleship-position';
import {
  type BattleMode,
  parseProposal,
  roundCells,
} from '@libs/battleship-shared-ts/battleship-rounds';
import {
  battleshipRules,
  resolveBattleshipShot,
} from '@libs/battleship-shared-ts/battleship-rules';

import {
  type GameLesson,
  practiceBoard,
} from '@libs/how-to-play-client-ts/lesson';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

const practiceFleet =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

const BattleshipBoard = deferredComponent(
  () => import('./battleship-board'),
  'BattleshipBoard'
);

const Board = practiceBoard(BattleshipBoard, { setup: practiceFleet });

function forcedBeforeFirstSinking(
  shots: readonly Shot[],
  fired: ReadonlySet<string>
) {
  const misses = new Set(
    shots.filter((s) => s.outcome === 'miss').map((s) => s.cell)
  );
  const placements = [...new Set(SHIPS.map((s) => s.length))]
    .flatMap((length) => allPlacements(length))
    .filter(
      ({ cells }) =>
        !cells.some((c) => misses.has(c)) && cells.some((c) => !fired.has(c))
    );
  const forced = new Set<string>();
  for (const hit of shots) {
    if (hit.outcome !== 'hit') continue;
    const possible = placements.filter(({ cells }) => cells.includes(hit.cell));
    for (const cell of possible[0]?.cells ?? []) {
      if (!fired.has(cell) && possible.every((p) => p.cells.includes(cell)))
        forced.add(cell);
    }
  }
  return [...forced];
}

function uncovered(position: string, proposal: string) {
  const battle = decodeBattleshipPosition(position);
  const aim = parseProposal(proposal);
  if (!aim || aim.round === 'salvo' || !availableRound(battle, aim.round))
    return null;
  const shots = battle.shots.white;
  const fired = new Set(shots.map((s) => s.cell));
  const targets = roundCells(aim.round, aim.cell, fired);
  if (!targets.length || shots.some((s) => s.outcome === 'sunk')) return null;
  const forced = forcedBeforeFirstSinking(shots, fired);
  return forced.length
    ? forced.filter((cell) => !targets.includes(cell))
    : null;
}

function drill(
  mode: BattleMode,
  opening: readonly string[],
  goal: 'first' | 'probe' | 'cover' = 'cover'
) {
  const fleets = {
    white: practiceFleet,
    black:
      mode === 'combo'
        ? 'fleet:carrier@d1v;battleship@f1v;cruiser@a6h;submarine@a8h;destroyer@a10h'
        : 'fleet:carrier@f2h;battleship@f4h;cruiser@f6h;submarine@f8h;destroyer@f10h',
  };
  function fire(position: string, action: string) {
    const shot = resolveBattleshipShot(position, action, fleets);
    const result = shot && battleshipRules.play(position, shot, '', []);
    if (!result) throw new Error('Invalid practice shot');
    return result.position;
  }
  function playRound(position: string, action: string) {
    const next = fire(position, action);
    const battle = decodeBattleshipPosition(next);
    if (battle.turn === 'white') return next;
    const column = 'abcdefghij'.charAt(battle.shots.black.length);
    return fire(next, column + '2');
  }
  return {
    initial: () =>
      opening.reduce(playRound, encodeBattleshipPosition([], mode)),
    play(position: string, action: string) {
      const accepted =
        goal === 'first'
          ? action === 'f10'
          : goal === 'probe'
            ? orthogonalNeighbours('f6').includes(action) &&
              battleshipRules.legal(position).includes(action)
            : uncovered(position, action)?.length === 0;
      return accepted ? playRound(position, action) : null;
    },
  };
}

function powerMistake(action: string, position: string) {
  const missed = uncovered(position, action);
  if (!missed)
    return t`Pick an unused power and a square you haven’t fired at.`;
  if (missed.length === 1)
    return t`That covers one sure hit. Center the pattern halfway between the two sure hits to reach both.`;
  return t`That pattern misses both sure hits. Look for the one open neighbor of each hit.`;
}

export const battleshipLesson: GameLesson = [
  {
    Board,
    ...drill('classic', [], 'first'),
    id: 'find-a-ship',
    objective: () => t`Recognize a hit in opposing waters.`,
    title: () => t`Find a ship`,
    explanation: () =>
      t`Your opponent’s fleet is hidden on their grid. Each turn you pick a coordinate to fire on and see whether your shot hits a ship or misses in open water.`,
    prompt: () =>
      t`Tap F10 or use the arrow keys to reach F10 on the target grid and press Enter. Press Escape during lock-on to cancel.`,
    success: () =>
      t`A hit! Part of a ship is at F10. The rest is still hidden.`,
  },
  {
    Board,
    ...drill('classic', ['e10', 'f9', 'f10']),
    id: 'sink-the-destroyer',
    objective: () => t`Use the edge of the board to narrow your search.`,
    title: () => t`Use the edge`,
    explanation: () =>
      t`Every ship covers at least two squares in a straight line. At the edge, a hit has fewer possible neighbors.`,
    prompt: () =>
      t`E10 and F9 missed. Only G10 can extend the hit at F10. Fire there.`,
    success: () =>
      t`Destroyer sunk! The edge and two misses left just one way for that ship to go.`,
  },
  {
    Board,
    ...drill('classic', ['e6', 'f5', 'f6'], 'probe'),
    reachedGoal: (position) =>
      decodeBattleshipPosition(position).shots.white.at(-1)?.outcome === 'hit',
    id: 'reverse-after-a-miss',
    objective: () =>
      t`Test an open neighbor and use the result to find another hit.`,
    title: () => t`Reverse after a miss`,
    explanation: () =>
      t`The misses at E6 and F5 rule out two directions. Either remaining neighbor is a useful test, even if it misses.`,
    challenge: () =>
      t`Find another hit beside F6. If you miss, use that clue on your next turn.`,
    prompt: () => t`Try G6 or F7. At least one must be part of the ship at F6.`,
    nextPrompt: (_position, count, hint) =>
      count === 0
        ? t`Try G6 or F7. At least one must be part of the ship at F6.`
        : hint
          ? t`F7 missed too. Only G6 remains beside F6.`
          : t`F7 missed too. Which neighbor of F6 is still open?`,
    mistakePrompt: () =>
      t`A ship can’t skip a square or run diagonally. Try an untested square directly beside F6.`,
    success: () =>
      t`You found another hit. Ships can touch, so check the other clues before assuming two hits belong together.`,
  },
  {
    Board,
    ...drill('streak', ['e6', 'f5', 'f7', 'f6']),
    reachedGoal: (_position, count) => count === 2,
    id: 'sink-the-cruiser',
    objective: () => t`Chain two guaranteed hits without giving up your turn.`,
    title: () => t`Keep the streak`,
    explanation: () =>
      t`In this mode, every hit earns another shot. When only one direction is open, follow it until the ship sinks.`,
    challenge: () =>
      t`You hit F6 and kept the turn. Find two sure hits in a row.`,
    prompt: () =>
      t`Three misses surround F6. Fire at its only open neighbor, G6.`,
    nextPrompt: (_position, count, hint) =>
      count === 0
        ? t`Fire at G6, the only open neighbor of F6.`
        : hint
          ? t`No sinking at G6. Continue straight to H6.`
          : t`Another turn! The ship at F6 is still afloat. Where must it continue?`,
    mistakePrompt: (_action, _position, count) =>
      count
        ? t`The ship through F6 has to cross G6 and hasn’t sunk. It can’t turn.`
        : t`Look for the only direction from F6 that a miss hasn’t blocked.`,
    success: () =>
      t`Cruiser sunk! Both shots hit, so you kept the turn each time.`,
  },
  {
    Board,
    ...drill('classic', ['e4', 'f3', 'f5', 'f4', 'g4', 'h4']),
    id: 'finish-the-battleship',
    objective: () =>
      t`Use three misses and a line of hits to prove the next shot.`,
    title: () => t`Extend a line`,
    explanation: () =>
      t`Ships can touch. Here the misses around F4 force its ship to run right, and no ship has sunk yet.`,
    challenge: () =>
      t`Three hits on row 4 and no sinking. Which shot is certain to hit?`,
    prompt: () => t`The ship at F4 must extend past H4. Fire at I4.`,
    mistakePrompt: () =>
      t`E4, F3 and F5 missed. Trace the only possible line from F4 past the hits.`,
    success: () =>
      t`Battleship sunk! A shorter ship starting at F4 would already have sunk.`,
  },
  {
    Board,
    ...drill('arcade', ['e4', 'e6', 'f3', 'f5', 'f7', 'f4', 'f6']),
    id: 'cover-two-hits',
    title: () => t`One round, two hits`,
    objective: () => t`Cover two guaranteed hits with one Arcade power.`,
    explanation: () =>
      t`Each power works once. Pick a center, then a horizontal neighbor for Row, a vertical neighbor for Column or a diagonal for Pulse. Only fresh squares count.`,
    challenge: () =>
      t`Arcade gives you one round per turn. Cover both forced continuations of F4 and F6 in one shot.`,
    prompt: () =>
      t`Only G4 and G6 can extend the hits. Tap G5, then G4 for Column or H4 for Pulse.`,
    mistakePrompt: powerMistake,
    success: () =>
      t`Both hit! Column and Pulse at G5 both reach G4 and G6. Column saves Pulse for a wider search.`,
  },
  {
    Board,
    ...drill('combo', ['pulse/b1', 'e1', 'g1', 'd1', 'f1']),
    id: 'save-the-streak',
    title: () => t`Play with the powers left`,
    objective: () => t`Keep the turn and score two hits after spending Pulse.`,
    explanation: () =>
      t`In Arcade with repeat turns, one hit anywhere in a round keeps your turn, even if the center misses. Spent powers stay spent.`,
    challenge: () =>
      t`Pulse is spent. Use a remaining power to extend both hits along the top edge in one round.`,
    prompt: () =>
      t`D1 and F1 can only extend down. Tap E2, then F2 for Row to cover D2 and F2.`,
    mistakePrompt: powerMistake,
    success: () =>
      t`E2 missed, but Row caught D2 and F2. You keep the turn with Column still available.`,
  },
];

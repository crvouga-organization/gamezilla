import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { CLASSIC } from '@product/battleship-shared/battleship-board';
import {
  allPlacements,
  type PlacedShip,
} from '@product/battleship-shared/battleship-fleet';
import { orthogonalNeighbours } from '@product/battleship-shared/battleship-grid';
import {
  availableRound,
  decodeBattleshipPosition,
  encodeBattleshipPosition,
  type Shot,
} from '@product/battleship-shared/battleship-position';
import {
  type BattleMode,
  parseProposal,
  roundCells,
} from '@product/battleship-shared/battleship-rounds';
import {
  battleshipRules,
  resolveBattleshipShot,
} from '@product/battleship-shared/battleship-rules';
import {
  type GameLesson,
  type LessonStep,
  practiceBoard,
} from '@product/how-to-play-client/lesson';
import {
  encodeDraft,
  parseDraft,
  placeInDraft,
  unplacedShips,
} from './battleship-draft';

const practiceFleet =
  'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h;destroyer@a9h';

async function lessonBoards() {
  const [{ BattleshipBoard }, { BattleshipSetupBoard }] = await Promise.all([
    import('./battleship-board'),
    import('./battleship-setup-board'),
  ]);
  return { BattleshipBoard, BattleshipSetupBoard };
}

const BattleshipBoard = deferredComponent(lessonBoards, 'BattleshipBoard');

const Board = practiceBoard(BattleshipBoard, { setup: practiceFleet });

const BattleshipSetupBoard = deferredComponent(
  lessonBoards,
  'BattleshipSetupBoard'
);

function validArrangement(setup: string, rules: string) {
  const ships = [...parseDraft(setup, rules).values()];
  let draft = parseDraft('', rules);
  for (const { ship, bow, orientation } of ships) {
    const placed = placeInDraft(draft, ship, { bow, orientation });
    if (!placed.ok) return null;
    draft = placed.draft;
  }
  return setup !== '' && encodeDraft(draft) === setup ? draft : null;
}

function arrangement(
  mode: BattleMode,
  start: string,
  arranged: (ships: readonly PlacedShip[]) => boolean = () => true
): Pick<LessonStep, 'Board' | 'initial' | 'play' | 'reachedGoal'> {
  const rules = encodeBattleshipPosition([], mode);
  return {
    Board: (props) => (
      <BattleshipSetupBoard
        setup={props.position}
        position={rules}
        side="white"
        locked={props.complete || props.readOnly}
        onChange={props.onAction}
        testId="practice-board"
      />
    ),
    initial: () => start,
    play: (_setup, next) => (validArrangement(next, rules) ? next : null),
    reachedGoal: (setup) => {
      const draft = validArrangement(setup, rules);
      return (
        draft !== null &&
        unplacedShips(draft).length === 0 &&
        arranged([...draft.values()])
      );
    },
  };
}

function placementPrompt(setup: string) {
  if (!setup.includes('destroyer@'))
    return t`Four ships are hidden. Tap open water to place the last one, the destroyer.`;
  return unplacedShips(parseDraft(setup)).length > 0
    ? t`Put the ship you picked up back on open water.`
    : t`All five are placed. Now turn one: tap a ship with open water below it.`;
}

function forcedBeforeFirstSinking(
  shots: readonly Shot[],
  fired: ReadonlySet<string>
) {
  const misses = new Set(
    shots.filter((s) => s.outcome === 'miss').map((s) => s.cell)
  );
  const placements = [...new Set(CLASSIC.ships.map((s) => s.length))]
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
  if (!aim || !availableRound(battle, aim.round)) return null;
  const shots = battle.shots.white;
  const fired = new Set(shots.map((s) => s.cell));
  const targets =
    aim.round === 'salvo' ? aim.cells : roundCells(aim.round, aim.cell, fired);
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
    fire,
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

const lastTwoShips = [
  'salvo/f10+e10+f9+b2+c5',
  'salvo/a1+b1+c1+d1+e1',
  'salvo/f8+e8+f7+d7',
  'salvo/a3+b3+c3+d3+a5',
  'salvo/a9+c3+b6',
  'salvo/b5+c5+j10+h9+f2',
];

function salvoDrill(): Pick<LessonStep, 'initial' | 'play'> {
  const { fire } = drill('salvo', []);
  return {
    initial: () =>
      lastTwoShips.reduce(fire, encodeBattleshipPosition([], 'salvo')),
    play: (position, action) =>
      uncovered(position, action)?.length === 0 ? fire(position, action) : null,
  };
}

function salvoMistake(action: string, position: string) {
  return uncovered(position, action)?.length === 1
    ? t`That salvo has one sure hit. Both F8 and F10 have a single open neighbor, so aim one shot at each.`
    : t`That salvo misses both sure hits. Look for the one open neighbor of F8 and of F10.`;
}

export const battleshipLesson: GameLesson = [
  {
    ...arrangement(
      'classic',
      'fleet:carrier@a1h;battleship@a3h;cruiser@a5h;submarine@a7h',
      (ships) => ships.some((ship) => ship.orientation === 'v')
    ),
    id: 'place-your-fleet',
    objective: () => t`Place a ship and turn it before the battle starts.`,
    title: () => t`Place your fleet`,
    explanation: () =>
      t`Before the first shot, both players hide five ships in their own waters. Ships lie straight across or straight down, never on a diagonal, and may not overlap. Drag a ship to move it, or open More tools for ready-made fleets.`,
    prompt: () => placementPrompt(''),
    nextPrompt: placementPrompt,
    mistakePrompt: () =>
      t`Keep at least one ship on the board. Place the destroyer next to finish.`,
    success: () =>
      t`Your fleet is ready. Mix directions and spread out so one hit gives less away.`,
  },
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
  {
    Board,
    ...salvoDrill(),
    id: 'fire-a-salvo',
    title: () => t`Fire a salvo`,
    objective: () => t`Use one shot for each ship you have left.`,
    explanation: () =>
      t`In Salvo you fire several shots in one turn: one for each of your ships still afloat. Losing a ship costs you a shot. The results come together, so pick every target before you fire.`,
    challenge: () =>
      t`Three of your ships are sunk, so you have two shots. Make both of them hit.`,
    prompt: () =>
      t`F8 and F10 can only extend to the right. Tap G8 and G10, then fire the salvo.`,
    mistakePrompt: salvoMistake,
    success: () =>
      t`Two shots, two hits, and the destroyer is sunk. Your opponent’s next salvo is one shot smaller.`,
  },
  {
    ...arrangement(
      'notouch',
      'fleet:carrier@b2h;battleship@h2v;cruiser@b5h;submarine@b8h'
    ),
    id: 'keep-ships-apart',
    title: () => t`Keep ships apart`,
    objective: () => t`Leave clear water around every ship.`,
    explanation: () =>
      t`With No touching on, ships may not sit beside each other, not even corner to corner. It also helps the attacker: once a ship sinks, every square around it is known to be empty.`,
    prompt: () =>
      t`In this game ships may not touch. Place the destroyer with at least one empty square on every side.`,
    mistakePrompt: () =>
      t`Keep at least one ship on the board, with an empty square between ships.`,
    success: () =>
      t`Every ship has clear water around it. When you sink one, skip the squares beside it.`,
  },
];

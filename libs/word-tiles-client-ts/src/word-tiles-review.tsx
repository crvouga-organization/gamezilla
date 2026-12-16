import {
  formatAction,
  type PlacedLetter,
  parseAction,
} from '@libs/word-tiles-shared-ts/word-tiles-action';
import {
  bonusSquareAt,
  cellName,
  cellRow,
  neighbours,
} from '@libs/word-tiles-shared-ts/word-tiles-board';
import { leavePenalty } from '@libs/word-tiles-shared-ts/word-tiles-bot';
import { parseHand } from '@libs/word-tiles-shared-ts/word-tiles-hidden';
import { loadedLexicon } from '@libs/word-tiles-shared-ts/word-tiles-lexicon';
import {
  type GeneratedMove,
  generateMoves,
} from '@libs/word-tiles-shared-ts/word-tiles-moves';
import {
  evaluatePlacement,
  type PlacementScore,
} from '@libs/word-tiles-shared-ts/word-tiles-placement';
import {
  decodePosition,
  EMPTY_BOARD,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  RULESET,
  seatOf,
  seatSides,
} from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
import { BLANK, TILES } from '@libs/word-tiles-shared-ts/word-tiles-tiles';
import { t } from '@lingui/core/macro';
import { present } from '@pkgs/assert-root-shared-ts/present';
import {
  type BetterMove,
  type CompanionMood,
  type CompanionRemark,
  type CompanionSuggestion,
  type GameCompanion,
  isRegretted,
  type MoveGrade,
  type MoveVerdict,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type {
  GameSide,
  RecordedMove,
} from '@pkgs/turn-game-shared-ts/game-rules';
import { wordTilesCompanionTip } from './word-tiles-companion';

function directionOf(placed: readonly PlacedLetter[]): 'across' | 'down' {
  if (placed.length < 2) return 'across';
  const first = present(placed[0], 'placed[0]').cell;
  const second = present(placed[1], 'placed[1]').cell;
  return cellRow(first) === cellRow(second) ? 'across' : 'down';
}

function idsForPlaced(placed: readonly PlacedLetter[]): number[] {
  const used = new Set<number>();
  const ids: number[] = [];
  for (const item of placed) {
    const symbol = item.blank ? BLANK : item.letter;
    const match = TILES.find(
      (tile) => tile.symbol === symbol && !used.has(tile.id)
    );
    if (match !== undefined) {
      used.add(match.id);
      ids.push(match.id);
    }
  }
  return ids;
}

function hitBonuses(placed: readonly PlacedLetter[]): readonly string[] {
  const bonuses: string[] = [];
  for (const item of placed) {
    const bonus = bonusSquareAt(item.cell);
    if (bonus !== null) bonuses.push(bonus);
  }
  return bonuses;
}

function exposesTripleWord(
  board: string,
  placed: readonly PlacedLetter[]
): boolean {
  const placedSet = new Set(placed.map((p) => p.cell));
  for (const item of placed) {
    for (const next of neighbours(item.cell)) {
      if (
        board[next] === '.' &&
        !placedSet.has(next) &&
        bonusSquareAt(next) === 'TW'
      )
        return true;
    }
  }
  return false;
}

function firstSeatShare(position: WordTilesPosition): number {
  const own = position.scores[0] ?? 0;
  const others = position.scores.slice(1);
  const rival = others.length > 0 ? Math.max(...others) : own;
  return 0.5 + 0.4 * Math.tanh((own - rival) / 80);
}

function selectSuggestedMove(
  position: WordTilesPosition,
  rack: readonly number[],
  moves: readonly GeneratedMove[]
): GeneratedMove | null {
  let best: GeneratedMove | null = null;
  let bestEquity = Number.NEGATIVE_INFINITY;
  for (const move of moves) {
    const used = new Set(move.tiles.map((t) => t.tile));
    const remaining = rack.filter((id) => !used.has(id));
    const endgame = position.bag === 0 && remaining.length === 0 ? 25 : 0;
    const leave = position.bag === 0 ? 0 : leavePenalty(remaining) * 0.65;
    const equity = move.score - leave + endgame;
    if (equity > bestEquity) {
      best = move;
      bestEquity = equity;
    }
  }
  return best;
}

function suggestionSteps(
  position: WordTilesPosition,
  move: GeneratedMove,
  word: string
): readonly string[] {
  const anchor = cellName(present(move.placed[0], 'placed[0]').cell);
  const dir = directionOf(move.placed);
  const bonuses = hitBonuses(move.placed);
  const cue =
    move.placed.length === 7
      ? t`All seven tiles fit cleanly starting near ${anchor} for a 50-point bonus.`
      : bonuses.includes('TW') || bonuses.includes('DW')
        ? t`Look for a play through ${anchor} that reaches a word bonus square.`
        : position.board === EMPTY_BOARD
          ? t`Start across the center star to double your opening score.`
          : dir === 'across'
            ? t`Look across the lane at ${anchor} to score multiple words or keep strong letters.`
            : t`Look down the column at ${anchor} to connect with existing tiles.`;
  const answer =
    word === ''
      ? t`Play at ${anchor} for ${move.score} points.`
      : t`Play ${word} at ${anchor} for ${move.score} points.`;
  return [cue, answer];
}

function suggestMove(
  positionStr: string,
  hand?: string | null
): CompanionSuggestion | null {
  const position = decodePosition(positionStr);
  if (position?.ended !== null || !hand) return null;
  const lexicon = loadedLexicon(position.lexicon);
  const rack = lexicon ? parseHand(hand) : null;
  if (!lexicon || !rack?.length) return null;
  const search = generateMoves({
    board: position.board,
    rack,
    trie: lexicon.trie,
    budget: 150_000,
  });
  const best = selectSuggestedMove(position, rack, search.moves);
  if (!best) return null;
  const evaluation = evaluatePlacement(position.board, best.placed);
  const word = evaluation.ok ? (evaluation.score.words[0]?.word ?? '') : '';
  return {
    action: formatAction({ kind: 'place', placed: best.placed, end: null }),
    label: word === '' ? t`${best.score} points` : `${word} (${best.score})`,
    steps: suggestionSteps(position, best, word),
  };
}

type PlaceAnalysis = {
  readonly grade: MoveGrade;
  readonly accuracy: number;
  readonly message: string;
  readonly topic: string;
  readonly better: (BetterMove & { readonly reason: string }) | null;
  readonly points: number;
};

function placeGrade(input: {
  readonly bingo: boolean;
  readonly points: number;
  readonly gap: number;
  readonly cheapBlank: boolean;
  readonly bestScore: number;
}): MoveGrade {
  if (input.bingo) return input.points >= 70 ? 'brilliant' : 'great';
  if (input.gap >= 25) return input.bestScore >= 50 ? 'miss' : 'mistake';
  if (input.gap >= 12 || input.cheapBlank) return 'inaccuracy';
  if (input.gap > 5) return 'good';
  if (input.gap > 0) return 'excellent';
  return input.points >= 30 ? 'great' : 'best';
}

function placeTopic(
  before: WordTilesPosition,
  score: PlacementScore,
  placed: readonly PlacedLetter[]
): string {
  if (before.board === EMPTY_BOARD) return 'wordStart';
  const bonuses = hitBonuses(placed);
  if (placed.length === 7 || bonuses.includes('TW') || bonuses.includes('DW'))
    return 'wordBonus';
  if (score.words.length > 1) return 'wordCross';
  if (before.bag === 0) return 'wordEndgame';
  if (before.bag < RULESET.exchangeMinimumBag) return 'wordBag';
  return 'wordParallel';
}

function placeMessage(input: {
  readonly grade: MoveGrade;
  readonly score: PlacementScore;
  readonly cheapBlank: boolean;
  readonly exposedTw: boolean;
  readonly bonuses: readonly string[];
}): string {
  if (input.score.bonus > 0)
    return t`Seven-tile bonus! Playing the full rack adds 50 points.`;
  if (input.cheapBlank)
    return t`Spending a blank for under 18 points gives up strong bingo potential.`;
  if (input.exposedTw)
    return t`That opens a triple-word lane without claiming the bonus.`;
  if (input.bonuses.includes('TW') || input.bonuses.includes('DW'))
    return t`Nice bonus placement multiplying the whole word.`;
  if (input.score.words.length > 1)
    return t`Crossing words scored ${input.score.total} points across ${input.score.words.length} words.`;
  return isRegretted(input.grade)
    ? t`A stronger layout was available with those tiles.`
    : t`Clean scoring word.`;
}

function buildBetter(
  before: WordTilesPosition,
  best: GeneratedMove,
  gap: number
): BetterMove & { readonly reason: string } {
  const ev = evaluatePlacement(before.board, best.placed);
  const word = ev.ok ? (ev.score.words[0]?.word ?? '') : '';
  const anchor = cellName(present(best.placed[0], 'placed[0]').cell);
  const label = word === '' ? `${best.score}` : `${word} (${best.score})`;
  return {
    action: formatAction({ kind: 'place', placed: best.placed, end: null }),
    label,
    reason: t`${word} at ${anchor} scores ${best.score} (+${gap}) with the same tiles.`,
  };
}

function bestAlternative(
  before: WordTilesPosition,
  placed: readonly PlacedLetter[],
  quick: boolean
): GeneratedMove | null {
  const lexicon = loadedLexicon(before.lexicon);
  if (lexicon === null) return null;
  const search = generateMoves({
    board: before.board,
    rack: idsForPlaced(placed),
    trie: lexicon.trie,
    budget: quick ? 15_000 : 60_000,
  });
  return [...search.moves].sort((a, b) => b.score - a.score)[0] ?? null;
}

function placementRisks(
  before: WordTilesPosition,
  placed: readonly PlacedLetter[],
  score: PlacementScore,
  bonuses: readonly string[]
) {
  return {
    cheapBlank:
      before.bag >= RULESET.exchangeMinimumBag &&
      placed.some((p) => p.blank) &&
      score.total < 18 &&
      placed.length < 7,
    exposedTw:
      before.bag > 0 &&
      exposesTripleWord(before.board, placed) &&
      !bonuses.includes('TW'),
  };
}

function analyzePlacement(
  before: WordTilesPosition,
  placed: readonly PlacedLetter[],
  quick: boolean
): PlaceAnalysis {
  const ev = evaluatePlacement(before.board, placed);
  const score: PlacementScore = ev.ok
    ? ev.score
    : { words: [], bonus: 0, total: 0 };
  const best = bestAlternative(before, placed, quick);
  const gap = Math.max(0, (best?.score ?? score.total) - score.total);
  const bonuses = hitBonuses(placed);
  const { cheapBlank, exposedTw } = placementRisks(
    before,
    placed,
    score,
    bonuses
  );
  const grade = placeGrade({
    bingo: score.bonus > 0,
    points: score.total,
    gap,
    cheapBlank,
    bestScore: best?.score ?? score.total,
  });
  const penalty = gap * 2 + (cheapBlank ? 12 : 0) + (exposedTw ? 6 : 0);
  return {
    grade,
    accuracy: Math.max(20, Math.min(100, Math.round(100 - penalty))),
    points: score.total,
    topic: placeTopic(before, score, placed),
    message: placeMessage({ grade, score, cheapBlank, exposedTw, bonuses }),
    better:
      isRegretted(grade) && best !== null && gap > 0
        ? buildBetter(before, best, gap)
        : null,
  };
}

function moodFor(grade: MoveGrade): CompanionMood {
  if (isRegretted(grade)) return 'concerned';
  if (grade === 'brilliant' || grade === 'great') return 'delighted';
  return 'pleased';
}

function verdictRemark(
  topic: string,
  grade: MoveGrade,
  message: string
): readonly CompanionRemark[] {
  if (!isRegretted(grade) && grade !== 'brilliant' && grade !== 'great')
    return [];
  return [
    {
      topic,
      minimumTurns: 1,
      mood: moodFor(grade),
      lines: [message],
      tone: isRegretted(grade) ? 'critique' : 'praise',
    },
  ];
}

function nonPlacementVerdict(input: {
  readonly ply: number;
  readonly side: GameSide;
  readonly move: RecordedMove;
  readonly before: WordTilesPosition;
  readonly after: WordTilesPosition;
}): MoveVerdict {
  const isPass = input.move.action === 'pass';
  const grade: MoveGrade =
    isPass && input.before.bag >= RULESET.exchangeMinimumBag
      ? 'inaccuracy'
      : isPass && input.before.scoreless >= 4
        ? 'mistake'
        : 'good';
  const message = isPass
    ? input.before.bag >= RULESET.exchangeMinimumBag
      ? t`Passing leaves the same awkward tiles. Exchanging refreshes the rack.`
      : t`Scoreless passes move the table closer to ending early.`
    : t`Swapping tiles traded a turn for stronger scoring balance.`;
  return {
    ply: input.ply,
    side: input.side,
    label: input.move.label,
    grade,
    firstSeatShare: firstSeatShare(input.after),
    score: '0',
    accuracy: grade === 'good' ? 88 : 68,
    better: null,
    mood: moodFor(grade),
    message,
    remarks: verdictRemark(isPass ? 'wordStall' : 'wordBag', grade, message),
  };
}

function verdictFor(
  move: RecordedMove,
  ply: number,
  quick: boolean
): MoveVerdict | null {
  const before = decodePosition(move.before);
  const after = decodePosition(move.after);
  if (before === null || after === null) return null;
  const side = present(seatSides(before.seats)[before.turn], 'turn side');
  const parsed = parseAction(move.action ?? '');
  if (parsed?.kind !== 'place')
    return nonPlacementVerdict({ ply, side, move, before, after });
  const analysis = analyzePlacement(before, parsed.placed, quick);
  const mood = moodFor(analysis.grade);
  return {
    ply,
    side,
    label: move.label,
    grade: analysis.grade,
    firstSeatShare: firstSeatShare(after),
    score: String(analysis.points),
    accuracy: analysis.accuracy,
    better: analysis.better,
    mood,
    message: analysis.message,
    remarks: verdictRemark(analysis.topic, analysis.grade, analysis.message),
  };
}

function guide(tip: GameCompanionTip): CompanionRemark {
  return {
    topic: tip.topic,
    ...(tip.cells ? { cells: tip.cells } : {}),
    mood: tip.mood,
    lines: [tip.message],
    minimumTurns: 0,
    tone: 'guide',
  };
}

function generalTip(): CompanionRemark {
  return guide({
    topic: 'wordStart',
    mood: 'curious',
    message: t`Build words across open lanes, hit bonus squares, and keep balanced letters.`,
  });
}

function turnSide(position: WordTilesPosition): GameSide {
  const side = seatSides(position.seats)[position.turn];
  if (side !== undefined) return side;
  return present(seatSides(position.seats)[0], 'seatSides[0]');
}

export const wordTilesCompanion: GameCompanion = {
  review: ({ moves, from = 0, quick = false }) => {
    let ply = from;
    return {
      total: moves.length,
      think: () => true,
      next: () => {
        const move = moves[ply];
        if (!move) return null;
        ply++;
        return verdictFor(move, ply, quick);
      },
    };
  },
  suggest: suggestMove,
  greet: generalTip,
  watch: (position) => {
    const decoded = decodePosition(position);
    if (decoded?.ended !== null) return [];
    const tip = wordTilesCompanionTip(position, turnSide(decoded));
    return tip?.urgent ? [guide(tip)] : [];
  },
  outlook: (position, viewer) => {
    const decoded = decodePosition(position);
    if (decoded === null) return generalTip();
    const validViewer =
      seatOf(viewer, decoded.seats) === null ? turnSide(decoded) : viewer;
    return guide(
      wordTilesCompanionTip(position, validViewer) ?? {
        topic: decoded.bag === 0 ? 'wordEndgame' : 'wordStart',
        mood: 'curious',
        message: t`Look for a crossing play or a high-value bonus square.`,
      }
    );
  },
  reading: () => ({
    mood: 'thinking',
    message: t`Checking anchor words, bonus squares, and rack balance…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const turning = verdicts.find(
      (move) =>
        move.better !== null && (viewer === null || viewer === move.side)
    );
    if (turning) {
      const ply = turning.ply;
      return {
        mood: 'curious',
        message: t`Revisit turn ${ply}. Stronger bonus or rack plays were open there.`,
      };
    }
    return {
      mood: 'pleased',
      message: t`Step through the words to see how bonuses and crossings added up.`,
    };
  },
};

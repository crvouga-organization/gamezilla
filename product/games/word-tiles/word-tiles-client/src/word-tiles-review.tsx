import { t } from '@lingui/core/macro';
import {
  type CompanionRemark,
  type GameCompanion,
  isRegretted,
  type MoveGrade,
  type MoveVerdict,
} from '@platform/turn-game-shared/game-companion';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type { RecordedMove } from '@platform/turn-game-shared/game-rules';
import {
  type PlacedLetter,
  parseAction,
} from '@product/word-tiles-shared/word-tiles-action';
import {
  type TurnAnalysis,
  wordTilesActor,
} from '@product/word-tiles-shared/word-tiles-analysis';
import { analyzeTurn } from '@product/word-tiles-shared/word-tiles-analysis-worker';
import { bonusSquareAt } from '@product/word-tiles-shared/word-tiles-board';
import { openTripleWordRisk } from '@product/word-tiles-shared/word-tiles-equity';
import {
  DEFAULT_LEXICON_KEY,
  loadedLexicon,
  loadLexicon,
  SHORT_LEXICON,
} from '@product/word-tiles-shared/word-tiles-lexicon';
import type { GeneratedMove } from '@product/word-tiles-shared/word-tiles-moves';
import {
  evaluatePlacement,
  type PlacementScore,
} from '@product/word-tiles-shared/word-tiles-placement';
import {
  decodePosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import { RULESET, sideOf } from '@product/word-tiles-shared/word-tiles-ruleset';
import { reviewDecision, reviewOffer } from './word-tiles-challenge-review';
import { wordTilesCompanionTip } from './word-tiles-companion';
import { pointsText } from './word-tiles-counts';
import { searchWordTilesHint } from './word-tiles-hints';
import { reviewRacks } from './word-tiles-rack-review';
import { wordTilesSuggestion } from './word-tiles-suggestion';

function firstSeatShare(position: WordTilesPosition): number {
  const first = position.scores[0] ?? 0;
  const bestOther = Math.max(0, ...position.scores.slice(1));
  return 0.5 + 0.45 * Math.tanh((first - bestOther) / 80);
}

function describeBetter(
  before: WordTilesPosition,
  move: GeneratedMove,
  summary?: string
): MoveVerdict['better'] {
  const suggestion = wordTilesSuggestion(before, move);
  if (!suggestion) return null;
  const { action, line, points, crossing, blanks } = suggestion;
  const score = summary ?? crossing ?? t`The same tiles score ${points}.`;
  return { action, label: line, reason: [score, ...blanks].join(' ') };
}

function classifyPlacement(
  score: PlacementScore,
  placedCount: number,
  loss: number,
  twRisk: number
): MoveGrade {
  if (placedCount === RULESET.rackSize && score.bonus > 0)
    return score.total >= 75 ? 'brilliant' : 'great';
  return gradeLoss(loss, twRisk, score.total);
}
function gradeLoss(loss: number, twRisk: number, total: number): MoveGrade {
  if (loss >= 18) return 'blunder';
  if (loss >= 10) return 'mistake';
  if (loss >= 5) return 'inaccuracy';
  if (twRisk > 0 && total < 18) return 'inaccuracy';
  if (loss === 0 && total >= 28) return 'great';
  if (loss === 0) return 'best';
  return loss <= 2 ? 'excellent' : 'good';
}

function placementMessage(
  score: PlacementScore,
  placed: readonly PlacedLetter[],
  loss: number,
  twRisk: number
): string {
  const words = score.words.map((w) => w.word).join(' + ');
  const points = score.total;
  if (placed.length === RULESET.rackSize && score.bonus > 0)
    return t`Full-rack seven-tile bonus! ${words} scored ${pointsText(points)}.`;
  if (loss >= 10)
    return t`${words} scored ${pointsText(points)}, but those same tiles had a much stronger square.`;
  if (twRisk > 0 && points < 18)
    return t`${words} scored ${pointsText(points)}, but opened an unguarded triple-word lane.`;
  if (score.words.length > 1)
    return t`Multi-word play: ${words} combined for ${pointsText(points)}.`;
  const usedWordBonus = placed.some((tile) => {
    const bonus = bonusSquareAt(tile.cell);
    return bonus === 'TW' || bonus === 'DW';
  });
  if (usedWordBonus)
    return t`${words} claimed a word multiplier for ${pointsText(points)}.`;
  return t`${words} scored ${pointsText(points)}.`;
}

function scoreBandText(position: WordTilesPosition): string {
  const first = position.scores[0] ?? 0;
  const second = Math.max(...position.scores.slice(1));
  const diff = first - second;
  if (diff === 0) return '0';
  return diff > 0 ? `+${diff}` : String(diff);
}

type ReviewedTurn = {
  readonly before: WordTilesPosition;
  readonly after: WordTilesPosition;
  readonly label: string;
  readonly ply: number;
};

function placementVerdict(
  args: ReviewedTurn & {
    readonly placed: readonly PlacedLetter[];
    readonly best: GeneratedMove | null;
  }
): MoveVerdict | null {
  const { before, after, placed, label, ply, best } = args;
  const evaluated = evaluatePlacement(before.board, placed, before.ruleset);
  if (!evaluated.ok) return null;

  const loss = Math.max(0, (best?.score ?? 0) - evaluated.score.total);
  const twRisk = openTripleWordRisk(before.board, after.board, before.ruleset);
  const grade = classifyPlacement(evaluated.score, placed.length, loss, twRisk);
  const regret = isRegretted(grade);
  const message = placementMessage(evaluated.score, placed, loss, twRisk);
  const praise = ['brilliant', 'great'].includes(grade);
  const mood = regret ? 'concerned' : praise ? 'delighted' : 'pleased';
  const better =
    best !== null && loss >= 5 ? describeBetter(before, best) : null;
  const accuracy = Math.max(
    15,
    Math.round(100 * Math.exp(-(loss + twRisk * 3) / 18))
  );
  return {
    ply,
    side: sideOf(before.turn),
    label,
    grade,
    firstSeatShare: firstSeatShare(after),
    score: scoreBandText(after),
    accuracy,
    better,
    message,
    mood,
    remarks:
      regret || praise
        ? [
            {
              topic: `word-${grade}`,
              minimumTurns: 1,
              mood,
              lines: [message],
              tone: regret ? 'critique' : 'praise',
            },
          ]
        : [],
  };
}

function nonPlacementVerdict(
  args: ReviewedTurn & {
    readonly kind: 'pass' | 'exchange';
  }
): MoveVerdict {
  const { before, after, kind, label, ply } = args;
  const isExchange = kind === 'exchange';
  const nearStall = after.scoreless >= RULESET.scorelessTurnLimit - 1;
  const grade: MoveGrade = isExchange ? 'good' : nearStall ? 'mistake' : 'good';
  const message = isExchange
    ? t`Exchanging refreshes awkward tiles to set up a higher-scoring next turn.`
    : nearStall
      ? t`Passing brought the game to the brink of a six-scoreless-turn finish.`
      : t`Passed the turn without scoring.`;
  return {
    ply,
    side: sideOf(before.turn),
    label,
    grade,
    firstSeatShare: firstSeatShare(after),
    score: scoreBandText(after),
    accuracy: isExchange ? 85 : nearStall ? 60 : 75,
    better: null,
    message,
    mood: nearStall ? 'concerned' : 'calm',
    remarks: [],
  };
}

function privateSummary(
  analysis: NonNullable<TurnAnalysis['comparison']>,
  points: number,
  loss: number
) {
  const {
    best: { score: target },
    delta,
    complete,
    bingo,
  } = analysis;
  const strength = complete
    ? t`Best score: ${target}.`
    : t`Best score found: ${target}.`;
  const change = delta > 0 ? `+${delta}` : String(delta);
  const lead = bingo ? t`Missed seven-tile bonus.` : t`You scored ${points}.`;
  return `${lead} ${strength} ${t`Points missed: ${loss}. Estimated equity change: ${change}.`}`;
}

function comparePrivateTurn(
  verdict: MoveVerdict,
  before: WordTilesPosition,
  analysis: NonNullable<TurnAnalysis['comparison']>,
  placed: readonly PlacedLetter[]
): MoveVerdict {
  const scored = placed.length
    ? evaluatePlacement(before.board, placed, before.ruleset)
    : null;
  const points = scored?.ok ? scored.score.total : 0;

  const { best } = analysis;
  const loss = Math.max(0, best.score - points);
  const message = privateSummary(analysis, points, loss);
  const better = loss > 0 ? describeBetter(before, best, message) : null;
  const grade = loss > 0 ? gradeLoss(loss, 0, points) : verdict.grade;
  return {
    ...verdict,
    grade,
    message,
    better,
    remarks: [],
    mood: isRegretted(grade) ? 'concerned' : 'pleased',
    accuracy: Math.round(100 * Math.exp(-loss / 18)),
  };
}

function reviewRackPlay(
  turn: ReviewedTurn,
  action: ReturnType<typeof parseAction>,
  { best, comparison }: TurnAnalysis
) {
  if (!action || action.kind === 'exchange')
    return nonPlacementVerdict({ ...turn, kind: action?.kind ?? 'pass' });
  const placed = action.kind === 'place' ? action.placed : [];
  const verdict = placed.length
    ? placementVerdict({ ...turn, placed, best })
    : nonPlacementVerdict({ ...turn, kind: 'pass' });
  return verdict && comparison
    ? comparePrivateTurn(verdict, turn.before, comparison, placed)
    : verdict;
}

function verdictForMove(
  move: RecordedMove,
  ply: number,
  analysis: TurnAnalysis,
  next: RecordedMove | undefined
): MoveVerdict | null {
  const before = decodePosition(move.before);
  const after = decodePosition(move.after);
  if (!before || !after) return null;
  const parsed = parseAction(move.action);
  const response = parsed?.kind === 'decision';
  const assessment = response
    ? reviewDecision(before, after, parsed.decision)
    : after.pending && next?.before === move.after
      ? reviewOffer(after, next.action)
      : null;
  if (assessment)
    return {
      ...assessment,
      ply,
      side: sideOf(before.turn),
      label: move.label,
      firstSeatShare: firstSeatShare(after),
      score: scoreBandText(after),
      better: null,
      remarks: [],
    };
  if (response) return null;
  const turn = { before, after, label: move.label, ply };
  return reviewRackPlay(turn, parsed, analysis);
}

function guide(tip?: GameCompanionTip | null): CompanionRemark {
  return {
    topic: tip?.topic ?? 'wordPlan',
    ...(tip?.cells ? { cells: tip.cells } : {}),
    mood: tip?.mood ?? 'curious',
    lines: [
      tip?.message ??
        t`Look for bonus squares and parallel hooks where one play scores two words at once.`,
    ],
    minimumTurns: 0,
    tone: 'guide',
  };
}

export const wordTilesCompanion: GameCompanion = {
  review: (request) => {
    const { moves, from = 0, quick = false } = request;
    const racks = reviewRacks(request);
    let ply = from;
    const actor = wordTilesActor();
    let ready: TurnAnalysis | undefined;
    let pending = false;
    let failure: Error | undefined;
    return {
      total: moves.length,
      think: () => {
        if (failure) throw failure;
        const move = moves[ply];
        if (!actor.remote || !move || ready) return true;
        if (!pending) {
          pending = true;
          void actor
            .ask({
              kind: 'review',
              position: move.before,
              action: move.action ?? '',
              quick,
              rack: racks.get(ply + 1) ?? null,
            })
            .then(
              (result) => {
                if (result.kind === 'review') ready = result.analysis;
                else failure = new Error('Unexpected Word Tiles review');
              },
              (error: unknown) => {
                failure =
                  error instanceof Error ? error : new Error(String(error));
              }
            );
        }
        return false;
      },
      next: () => {
        const move = moves[ply];
        if (!move || (actor.remote && !ready)) return null;
        const before = decodePosition(move.before);
        if (!before) return null;
        const analysis =
          ready ??
          analyzeTurn(
            before,
            {
              action: move.action ?? '',
              quick,
              rack: racks.get(ply + 1) ?? null,
            },
            loadedLexicon(before.lexicon)
          );
        ready = undefined;
        pending = false;
        ply += 1;
        return verdictForMove(move, ply, analysis, moves[ply]);
      },
    };
  },
  suggest: () => null,
  searchHint: searchWordTilesHint,
  greet: () => guide(),
  watch: (position) => {
    const decoded = decodePosition(position);
    if (decoded === null) return [];
    const tip = wordTilesCompanionTip(position, sideOf(decoded.turn));
    return tip?.urgent ? [guide(tip)] : [];
  },
  outlook: (position, viewer) => guide(wordTilesCompanionTip(position, viewer)),
  reading: () => ({
    mood: 'thinking',
    message: t`Reviewing every word, bonus square, and missed opportunity…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const bingos = verdicts.filter(
      (v) => v.grade === 'brilliant' && (viewer === null || viewer === v.side)
    ).length;
    const missed = verdicts.find(
      (v) => v.better !== null && (viewer === null || viewer === v.side)
    );
    if (missed !== undefined) {
      const turn = missed.ply;
      return {
        mood: 'curious',
        message: t`Revisit turn ${turn}: explore another placement and compare its score.`,
      };
    }
    if (bingos > 0) {
      return {
        mood: 'delighted',
        message: t`Sharp word play! Step through the game to relive your top bonus turns.`,
      };
    }
    return {
      mood: 'pleased',
      message: t`Step through turn by turn to see how bonus squares and cross-words shaped the score.`,
    };
  },
};

export async function loadWordTilesCompanion(): Promise<GameCompanion> {
  await Promise.all([
    loadLexicon(DEFAULT_LEXICON_KEY),
    loadLexicon(SHORT_LEXICON.key),
  ]);
  return wordTilesCompanion;
}

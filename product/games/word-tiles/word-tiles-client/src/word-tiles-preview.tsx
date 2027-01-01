import { t } from '@lingui/core/macro';
import type { RackBenchmark } from '@product/word-tiles-shared/word-tiles-equity';
import {
  evaluatePlacement,
  type PlacementRefusal,
  type PlacementScore,
  type ScoredWord,
  unknownWords,
} from '@product/word-tiles-shared/word-tiles-placement';
import type { WordTilesPosition } from '@product/word-tiles-shared/word-tiles-position';
import { challengeMode } from '@product/word-tiles-shared/word-tiles-settings';
import { tileSymbol } from '@product/word-tiles-shared/word-tiles-tiles';
import type { LexiconState } from './use-word-tiles-lexicon';
import type { Candidate } from './word-tiles-candidate';
import { pointsText, tilesText } from './word-tiles-counts';

export type WordTilesPreview =
  | {
      readonly kind: 'score';
      readonly board: string;
      readonly words: readonly ScoredWord[];
      readonly bonus: number;
      readonly total: number;
      readonly checked: boolean;
      readonly playable: boolean;
      readonly message: string;
    }
  | {
      readonly kind: 'none';
      readonly prompt?: boolean;
      readonly playable: boolean;
      readonly message: string;
    };

function refusalText(refusal: PlacementRefusal): string {
  return {
    'no tiles': t`Place tiles from your rack on the board.`,
    'cell taken': t`That square already holds a tile.`,
    'not in one line': t`Place every tile in one row or one column.`,
    'gap in the word': t`Leave no gap between your tiles.`,
    'not connected': t`Join your word to the tiles on the board.`,
    'must cover the centre': t`The first word must cover the centre star.`,
    'too short': t`Words have at least two letters.`,
  }[refusal];
}

function exchangePreview(
  position: WordTilesPosition,
  count: number
): WordTilesPreview {
  if (position.bag < 7)
    return {
      kind: 'none',
      playable: false,
      message: t`Exchanging needs at least seven tiles in the bag.`,
    };
  return count === 0
    ? {
        kind: 'none',
        playable: false,
        message: t`Choose the tiles to exchange.`,
      }
    : {
        kind: 'none',
        playable: true,
        message: t`Exchange ${tilesText(count)}, scoring nothing.`,
      };
}

function strengthSuffix(
  total: number,
  placedCount: number,
  benchmark: RackBenchmark | null | undefined
): string {
  if (!benchmark || benchmark.bestScore <= 0) return '';
  if (total >= benchmark.bestScore) return ` · ${t`★ Best found`}`;
  const pct = Math.min(99, Math.round((total / benchmark.bestScore) * 100));
  return benchmark.hasSevenTilePlay && placedCount < 7
    ? ` · ${t`${pct}% of best found · 7-tile bonus available`}`
    : ` · ${t`${pct}% of best found`}`;
}

function placedLetters(candidate: Candidate) {
  return candidate.placed.map((p) => ({
    cell: p.cell,
    letter: p.assigned ?? tileSymbol(p.tile),
    blank: p.assigned !== null,
  }));
}

export function previewCandidate(
  position: WordTilesPosition,
  candidate: Candidate,
  lexicon: LexiconState,
  benchmark?: RackBenchmark | null
): WordTilesPreview {
  if (candidate.exchange !== null)
    return exchangePreview(position, candidate.exchange.length);
  if (candidate.placed.length === 0)
    return {
      kind: 'none',
      playable: false,
      prompt: true,
      message:
        candidate.selected === null
          ? t`Choose a tile, then a square.`
          : t`Choose an empty square.`,
    };
  if (candidate.blankAt !== null)
    return {
      kind: 'none',
      playable: false,
      message: t`Choose the letter your blank plays.`,
    };
  const placed = placedLetters(candidate);
  const { board, ruleset } = position;
  const evaluation = evaluatePlacement(board, placed, ruleset);
  if (!evaluation.ok)
    return {
      kind: 'none',
      playable: false,
      message: refusalText(evaluation.refusal),
    };
  return scoredPreview(
    evaluation,
    lexicon,
    challengeMode(ruleset) !== 'strict',
    strengthSuffix(evaluation.score.total, placed.length, benchmark)
  );
}

function scoredPreview(
  { score, board }: { score: PlacementScore; board: string },
  lexicon: LexiconState,
  canChallenge: boolean,
  strength: string
): WordTilesPreview {
  const base = { kind: 'score', board, ...score } as const;
  const points = scoreLine(score);
  if (canChallenge)
    return {
      ...base,
      checked: false,
      playable: true,
      message: t`${points} · subject to challenge`,
    };
  if (lexicon.status !== 'ready')
    return {
      ...base,
      checked: false,
      playable: true,
      message:
        lexicon.status === 'loading'
          ? t`${points} · checking words…`
          : t`${points} · checked when you play`,
    };
  const unknown = unknownWords(score, lexicon.lexicon.has);
  const missing = unknown.join(', ');
  return unknown.length > 0
    ? {
        ...base,
        checked: true,
        playable: false,
        message: t`Not in the word list: ${missing}`,
      }
    : {
        ...base,
        checked: true,
        playable: true,
        message: `${points}${strength}`,
      };
}

export function scoreLine(score: {
  readonly words: readonly ScoredWord[];
  readonly bonus: number;
  readonly total: number;
}): string {
  const [only] = score.words;
  const sum =
    score.words.length === 1 && only !== undefined && score.bonus === 0
      ? `${only.word} ${only.letters}${only.multiplier > 1 ? ` × ${only.multiplier}` : ''}`
      : [
          ...score.words.map((word) => `${word.word} ${word.points}`),
          ...(score.bonus > 0 ? [t`bonus ${score.bonus}`] : []),
        ].join(' + ');
  const total = score.total;
  return t`${sum} = ${pointsText(total)}`;
}

import { defineGame } from '@libs/game-session-shared-ts/game-definition';
import type {
  PuzzleQualityFinding,
  PuzzleQualityRule,
  QualityPack,
  QualityPackEntry,
} from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import type { GameNoticeText } from '@pkgs/turn-game-shared-ts/game-rules';
import { wordTilesAutomation } from './word-tiles-automation';
import { bonusSquareAt } from './word-tiles-board';
import { loadedLexicon } from './word-tiles-lexicon';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import { evaluatePlacement } from './word-tiles-placement';
import {
  decodePuzzle,
  rackTileIds,
  type WordTilesPuzzle,
  wordTilesPuzzleContent,
} from './word-tiles-puzzle';
import { THREE_RACK_RELAY_PACK } from './word-tiles-relay-starter';
import {
  WORD_TILES_REASONS,
  WORD_TILES_RULES,
  wordTilesBots,
  wordTilesRecord,
  wordTilesSideLabel,
} from './word-tiles-rules';
import { WORD_TILES_STARTER } from './word-tiles-starter';
import { isBlankTile, tileOf } from './word-tiles-tiles';

const WORD_TILES_QUALITY_RULES: readonly PuzzleQualityRule[] = [
  {
    id: 'WT-TARGET-TIGHT',
    pillar: 'authenticity',
    scope: 'game',
    title: 'Tight achievable score targets',
    requirement:
      'Single-rack puzzles must be winnable, with non-starter targets >= floor(bestScore * 0.65).',
    remedy: 'Raise low targets or fix unsolvable single-rack puzzles.',
  },
  {
    id: 'WT-WITHIN-PACK-PROGRESSION',
    pillar: 'progression',
    scope: 'game',
    title: 'Monotonic target score progression',
    requirement:
      'Target scores inside catalog packs must be non-decreasing across puzzles.',
    remedy: 'Sort puzzles inside each pack by ascending target score.',
  },
  {
    id: 'WT-THEME-FIDELITY',
    pillar: 'authenticity',
    scope: 'game',
    title: 'Theme-faithful winning plays',
    requirement:
      'Every winning move in a themed pack must use that pack mechanic.',
    remedy:
      'Set targets above the highest off-theme score so only on-theme moves win.',
  },
  {
    id: 'WT-COPY-VARIETY',
    pillar: 'clarity',
    scope: 'game',
    title: 'Varied tactical descriptions',
    requirement:
      'Packs of 6 or more puzzles must use at least 4 distinct descriptions.',
    remedy: 'Provide distinct tactic-specific prompts across the pack.',
  },
];

function addWtFinding(
  findings: PuzzleQualityFinding[],
  rule: string,
  target: string,
  message: string
): void {
  const match = WORD_TILES_QUALITY_RULES.find((item) => item.id === rule);
  findings.push({
    rule,
    target,
    message,
    remedy: match?.remedy ?? 'Fix the Word Tiles puzzle quality violation.',
  });
}

function wordCountOf(board: string, move: GeneratedMove): number {
  const ev = evaluatePlacement(board, move.placed);
  return ev.ok ? ev.score.words.length : 0;
}

type ThemeCheck = (board: string, move: GeneratedMove) => boolean;

const CORE_THEME_CHECKS: readonly ThemeCheck[] = [
  (_b, m) => m.tiles.some((t) => bonusSquareAt(t.cell) !== null),
  (b, m) => wordCountOf(b, m) >= 2,
  (_b, m) =>
    m.tiles.some((t) => t.assigned !== undefined || isBlankTile(t.tile)),
  (_b, m) => m.tiles.some((t) => (tileOf(t.tile)?.points ?? 0) >= 5),
  (_b, m) => m.placed.length === 7,
];

const THEME_CHECKS: Readonly<Record<string, ThemeCheck>> = {
  'bonus-squares': (_b, m) =>
    m.tiles.some((t) => bonusSquareAt(t.cell) !== null),
  'parallel-plays': (b, m) => wordCountOf(b, m) >= 2,
  'blank-craft': (_b, m) =>
    m.tiles.some((t) => t.assigned !== undefined || isBlankTile(t.tile)),
  'high-value-letters': (_b, m) =>
    m.tiles.some((t) => (tileOf(t.tile)?.points ?? 0) >= 5),
  'triple-word-reach': (_b, m) =>
    m.tiles.some((t) => bonusSquareAt(t.cell) === 'TW'),
  'seven-tile-bingos': (_b, m) => m.placed.length === 7,
  'master-endgames': (b, m) => CORE_THEME_CHECKS.some((fn) => fn(b, m)),
};

function checkThemeFidelity(
  context: { readonly packId: string; readonly target: string },
  decoded: WordTilesPuzzle,
  winners: readonly GeneratedMove[],
  findings: PuzzleQualityFinding[]
): void {
  if (context.packId === 'master-endgames' && decoded.target < 35) {
    addWtFinding(
      findings,
      'WT-THEME-FIDELITY',
      context.target,
      `Master endgame target ${decoded.target} is below 35`
    );
  }
  const check = THEME_CHECKS[context.packId];
  if (!check) return;
  const offTheme = winners.filter((move) => !check(decoded.board, move)).length;
  if (offTheme > 0) {
    addWtFinding(
      findings,
      'WT-THEME-FIDELITY',
      context.target,
      `${offTheme} winning move(s) bypass pack theme ${context.packId}`
    );
  }
}

function assessSingleRackPuzzle(
  context: {
    readonly packId: string;
    readonly puzzleId: string;
    readonly tier: 'starter' | 'catalog';
  },
  decoded: WordTilesPuzzle,
  findings: PuzzleQualityFinding[]
): void {
  const lex = loadedLexicon(decoded.lexicon);
  if (lex === null) return;
  const search = generateMoves({
    board: decoded.board,
    rack: rackTileIds(decoded.rack),
    trie: lex.trie,
    budget: 1_000_000,
  });
  if (!search.complete || search.moves.length === 0) return;
  const bestScore = search.moves.reduce(
    (best, move) => (move.score > best ? move.score : best),
    0
  );
  const winners = search.moves.filter((move) => move.score >= decoded.target);
  const target = `${context.packId}/${context.puzzleId}`;
  const minTarget =
    context.tier === 'starter' ? 1 : Math.floor(bestScore * 0.65);
  if (winners.length === 0 || decoded.target < minTarget) {
    addWtFinding(
      findings,
      'WT-TARGET-TIGHT',
      target,
      `Target ${decoded.target} fails tightness (best=${bestScore}, winners=${winners.length})`
    );
  }
  checkThemeFidelity(
    { packId: context.packId, target },
    decoded,
    winners,
    findings
  );
}

function assessWordTilesPuzzle(
  context: { readonly packId: string; readonly tier: 'starter' | 'catalog' },
  puzzle: QualityPackEntry,
  prevTarget: number,
  findings: PuzzleQualityFinding[]
): number {
  const decoded = decodePuzzle(puzzle.definition);
  if (!decoded.valid) return prevTarget;
  if (context.tier === 'catalog' && decoded.value.target < prevTarget) {
    addWtFinding(
      findings,
      'WT-WITHIN-PACK-PROGRESSION',
      `${context.packId}/${puzzle.id}`,
      `Target ${decoded.value.target} regressed below ${prevTarget}`
    );
  }
  if (decoded.value.nextRacks === undefined) {
    assessSingleRackPuzzle(
      { packId: context.packId, puzzleId: puzzle.id, tier: context.tier },
      decoded.value,
      findings
    );
  }
  return decoded.value.target;
}

function assessWordTilesCatalog(
  packs: readonly QualityPack[]
): readonly PuzzleQualityFinding[] {
  const findings: PuzzleQualityFinding[] = [];
  for (const pack of packs) {
    const tier = pack.id === WORD_TILES_STARTER.id ? 'starter' : 'catalog';
    if (pack.puzzles.length >= 6) {
      const uniqueDesc = new Set(pack.puzzles.map((p) => p.description.trim()));
      if (uniqueDesc.size < 4) {
        addWtFinding(
          findings,
          'WT-COPY-VARIETY',
          pack.id,
          `Pack uses only ${uniqueDesc.size} distinct description(s)`
        );
      }
    }
    let prevTarget = 0;
    for (const puzzle of pack.puzzles) {
      prevTarget = assessWordTilesPuzzle(
        { packId: pack.id, tier },
        puzzle,
        prevTarget,
        findings
      );
    }
  }
  return findings;
}

function definition(rules: (typeof WORD_TILES_RULES)[2]) {
  return defineGame({
    rules,
    capabilities: {
      'vs-human': {},
      'vs-bot': { bots: wordTilesBots },
      history: { record: wordTilesRecord },
    },
    turnAutomation: wordTilesAutomation,
  });
}

const NOTICE = {
  side: wordTilesSideLabel,
  timeoutDraw: (side) =>
    `${wordTilesSideLabel(side)} ran out of time. The game is a draw.`,
  ending: (reason) =>
    reason === WORD_TILES_REASONS.out
      ? 'A player used their last tile with the bag empty.'
      : reason === WORD_TILES_REASONS.scoreless
        ? 'Six turns in a row scored nothing.'
        : undefined,
} satisfies GameNoticeText & {
  readonly timeoutDraw: NonNullable<GameNoticeText['timeoutDraw']>;
};

export const wordTilesGameShared = defineGame({
  rules: WORD_TILES_RULES[2],
  puzzleContent: {
    ...wordTilesPuzzleContent,
    quality: {
      rules: WORD_TILES_QUALITY_RULES,
      assessCatalog: assessWordTilesCatalog,
    },
    starter: WORD_TILES_STARTER,
    starterPacks: [THREE_RACK_RELAY_PACK],
  },
  capabilities: {
    'vs-human': {},
    'vs-bot': { bots: wordTilesBots },
    matchmaking: {
      namespace: 'word-tiles/',
      clockChoices: true as const,
      notice: NOTICE,
    },
    history: { record: wordTilesRecord },
  },
  turnAutomation: wordTilesAutomation,
});
export const wordTiles3GameShared = definition(WORD_TILES_RULES[3]);
export const wordTiles4GameShared = definition(WORD_TILES_RULES[4]);

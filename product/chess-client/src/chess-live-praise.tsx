import {
  firstTold,
  forkedNames,
  pieceName,
} from '@product/chess-study-client/chess-move-words';
import { t } from '@lingui/core/macro';
import type { ChessVerdict } from '@platform/chess-companion-shared/game-review';
import type { MoveFact } from '@platform/chess-companion-shared/move-facts';
import type { CompanionRemark } from '@platform/turn-game-shared/game-companion';
import type { Lines } from './chess-companion-names';
import { openingIdea } from './chess-opening-lines';

type PieceFact = Extract<
  MoveFact,
  { readonly kind: 'loses piece' | 'missed capture' | 'wins piece' }
>;

function praise(
  topic: string,
  lines: Lines,
  over: Partial<CompanionRemark> = {}
): CompanionRemark {
  return {
    topic,
    tone: 'praise',
    mood: 'pleased',
    minimumTurns: 1,
    lines,
    ...over,
  };
}

function brilliant(verdict: ChessVerdict): CompanionRemark {
  const given = firstTold(verdict.merits, (fact) =>
    fact.kind === 'sacrifices' ? pieceName(fact.piece) : null
  );
  return praise(
    'brilliant',
    given === null
      ? [
          t`Brilliant sacrifice. And it completely works.`,
          t`Bold sacrifice. That opens everything up.`,
        ]
      : [
          t`Brilliant ${given} sacrifice. And it completely works.`,
          t`Bold ${given} sacrifice — everything opens up from here.`,
        ],
    { mood: 'delighted', minimumTurns: 0 }
  );
}

function great(): CompanionRemark {
  return praise('great', [
    t`Great find. That was the best move here.`,
    t`Spot on. Really sharp choice.`,
    t`You found the strongest idea on the board.`,
  ]);
}

function winsPiece(fact: PieceFact): CompanionRemark | null {
  const piece = pieceName(fact.piece);
  if (fact.piece === 'p') return null;
  return praise(
    'wins piece',
    fact.unguarded
      ? [
          t`That ${piece} was loose, and you spotted it.`,
          t`A free ${piece}. Good tactical eye.`,
        ]
      : [
          t`Their ${piece} for something smaller. Clean gain.`,
          t`That trade works cleanly in your favor.`,
        ]
  );
}

function gainRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'mates':
      return praise('mates', [t`Checkmate. What a clean finish.`], {
        mood: 'delighted',
        minimumTurns: 0,
      });
    case 'promotes':
      return praise(
        'promotes',
        [
          t`Promoted. A brand new queen joins the board.`,
          t`That pawn marched all the way across.`,
        ],
        { mood: 'delighted', minimumTurns: 1 }
      );
    case 'forks': {
      const targets = forkedNames(fact);
      return praise('forks', [
        t`Nice fork — hitting ${targets} at once.`,
        t`One move, attacking ${targets} together.`,
      ]);
    }
    case 'wins piece':
      return winsPiece(fact);
    default:
      return lineRemark(fact);
  }
}

function lineRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'pins': {
      const piece = pieceName(fact.piece);
      const behind = pieceName(fact.behind);
      if (fact.behind === 'k')
        return praise('pins', [
          t`Strong pin. Their ${piece} is stuck shielding the king.`,
          t`Pinned down nicely — that ${piece} can't move away.`,
        ]);
      return praise('pins', [
        t`Nice pin. If that ${piece} moves, the ${behind} falls.`,
        t`Pinned their ${piece} to the ${behind}. Now pile pressure on it.`,
      ]);
    }
    case 'skewers': {
      const behind = pieceName(fact.behind);
      return praise('skewers', [
        t`Clean skewer. When the front piece moves, the ${behind} falls.`,
      ]);
    }
    case 'double check':
      return praise('double check', [t`Double check. Their king has to move.`]);
    case 'discovers check':
      return praise('discovers check', [
        t`Great discovered check. The line opened right up.`,
      ]);
    default:
      return null;
  }
}

function once(topic: string, lines: Lines): CompanionRemark {
  return praise(topic, lines, { minimumTurns: 2, once: true });
}

function ideaRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'castles':
      return once('castles', [
        t`Nice castling. King safe and rook active.`,
        t`Good timing. Your king has a safe shelter now.`,
      ]);
    case 'passed pawn':
      return once('passed pawn', [
        t`Passed pawn on ${fact.square}. Support it down the board.`,
        t`That creates a passed pawn on ${fact.square}. Look after it.`,
      ]);
    case 'seventh rank':
      return once('seventh rank', [
        t`Rook on the seventh rank. Real pressure there.`,
      ]);
    case 'outpost':
      return once('outpost', [
        t`Great knight outpost on ${fact.square}. No pawn can chase it.`,
      ]);
    case 'open file':
      return once('open file', [
        t`Strong choice. Your rook owns the open ${fact.file}-file now.`,
      ]);
    default:
      return null;
  }
}

function bestMoveRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'checks':
      return praise(
        'strong',
        [t`Strong check. Keeps them under real pressure.`],
        {
          minimumTurns: 2,
        }
      );
    case 'develops': {
      const piece = pieceName(fact.piece);
      return praise(
        'strong',
        [t`Clean development — that brings your ${piece} right into the game.`],
        { minimumTurns: 2 }
      );
    }
    case 'centre':
      return praise('strong', [t`Best move. You take control of the center.`], {
        minimumTurns: 2,
      });
    default:
      return null;
  }
}

const WELL_PLAYED: ReadonlySet<ChessVerdict['grade']> = new Set<
  ChessVerdict['grade']
>(['great', 'best', 'excellent', 'good', 'book']);

export function praiseRemarks(
  verdict: ChessVerdict
): readonly CompanionRemark[] {
  if (verdict.grade === 'brilliant') return [brilliant(verdict)];
  if (!WELL_PLAYED.has(verdict.grade)) return [];
  const merits = verdict.retakes
    ? verdict.merits.filter(({ kind }) => kind !== 'wins piece')
    : verdict.merits;
  const gain = firstTold(merits, gainRemark);
  if (gain !== null) return [gain];
  if (verdict.grade === 'great') return [great()];
  const idea = firstTold(verdict.merits, ideaRemark);
  if (idea !== null) return [idea];
  if (verdict.grade === 'best' && !verdict.retakes) {
    const bestIdea = firstTold(verdict.merits, bestMoveRemark);
    if (bestIdea !== null) return [bestIdea];
  }
  return [];
}

export function openingRemarks(
  verdict: ChessVerdict
): readonly CompanionRemark[] {
  if (verdict.opening === null) return [];
  const idea = openingIdea(verdict.opening);
  return idea === null
    ? []
    : [
        {
          topic: `opening ${verdict.opening}`,
          tone: 'guide',
          mood: 'calm',
          minimumTurns: 2,
          once: true,
          lines: [idea],
        },
      ];
}

import {
  firstTold,
  pieceName,
} from '@product/chess-study-client/chess-move-words';
import { t } from '@lingui/core/macro';
import type { ChessVerdict } from '@platform/chess-companion-shared/game-review';
import type { MoveFact } from '@platform/chess-companion-shared/move-facts';
import type { CompanionRemark } from '@platform/turn-game-shared/game-companion';
import type { Lines } from './chess-companion-names';

export const SLIP = {
  loose: 'slip loose piece',
  unclaimed: 'slip free piece',
  missedMate: 'slip missed mate',
  mated: 'slip allowed mate',
  fork: 'slip missed fork',
  opening: 'slip opening',
  king: 'slip king',
  sacrifice: 'slip sacrifice',
  swing: 'slip swing',
} as const;

type Fact<Kind extends MoveFact['kind']> = Extract<
  MoveFact,
  { readonly kind: Kind }
>;
type PieceFact = Fact<'loses piece' | 'missed capture' | 'wins piece'>;

const CRITIQUE = { tone: 'critique', mood: 'concerned' } as const;

function missedMate(): CompanionRemark {
  return {
    ...CRITIQUE,
    topic: SLIP.missedMate,
    minimumTurns: 0,
    lines: [
      t`There was checkmate there. Check every forcing move first.`,
      t`Checkmate slipped by. When their king looks stuck, try your checks.`,
      t`You had checkmate there — keep watching their king for another chance.`,
    ],
  };
}

function allowedMate(moves: number): CompanionRemark {
  return {
    ...CRITIQUE,
    topic: SLIP.mated,
    mood: 'alarmed',
    minimumTurns: 0,
    lines:
      moves === 1
        ? [
            t`Careful. Their next move can be checkmate — your king needed help.`,
            t`They can give mate in one. Look for a way to give your king room.`,
          ]
        : [
            t`Your king is in trouble now. Look to add defenders nearby.`,
            t`That opens lines toward your king. Watch for a string of checks.`,
          ],
  };
}

function looseLines(
  fact: PieceFact
): Pick<CompanionRemark, 'lines' | 'repeatLines'> {
  const piece = pieceName(fact.piece);
  const { square } = fact;
  return {
    lines: fact.unguarded
      ? [
          t`That leaves your ${piece} on ${square} without defense.`,
          t`Your ${piece} on ${square} just lost its defender.`,
          t`Careful — your ${piece} on ${square} is unprotected now.`,
        ]
      : [
          t`Your ${piece} on ${square} can be taken by something smaller.`,
          t`Your ${piece} on ${square} is worth more than its attacker.`,
        ],
    repeatLines: [
      t`The ${piece} on ${square} is loose. Check what a move stops guarding.`,
      t`Your ${piece} on ${square} needs backup from a friendly piece.`,
    ],
  };
}

function minimumTurnsFor({
  piece,
}: PieceFact): CompanionRemark['minimumTurns'] {
  if (piece === 'p') return 4;
  return piece === 'q' || piece === 'r' ? 0 : 2;
}

function losesPiece(fact: PieceFact): CompanionRemark {
  return {
    ...CRITIQUE,
    ...looseLines(fact),
    topic: SLIP.loose,
    minimumTurns: minimumTurnsFor(fact),
  };
}

function missedCapture(fact: PieceFact): CompanionRemark {
  const piece = pieceName(fact.piece);
  const { square } = fact;
  return {
    ...CRITIQUE,
    topic: SLIP.unclaimed,
    mood: 'curious',
    minimumTurns: fact.piece === 'p' ? 4 : 2,
    lines: fact.unguarded
      ? [
          t`Their ${piece} on ${square} was free to take.`,
          t`Nothing was guarding their ${piece} on ${square}.`,
        ]
      : [
          t`You could have won their ${piece} on ${square} for something smaller.`,
          t`Their ${piece} on ${square} was worth more than the piece eyeing it.`,
        ],
    repeatLines: [
      t`Their ${piece} on ${square} was loose. Scan captures before you move.`,
    ],
  };
}

function missedFork(): CompanionRemark {
  return {
    ...CRITIQUE,
    topic: SLIP.fork,
    mood: 'curious',
    minimumTurns: 2,
    lines: [
      t`There was a fork there — one move hitting two targets.`,
      t`A fork went by. Look for squares attacking two pieces at once.`,
    ],
  };
}

function openingSlip(lines: Lines): CompanionRemark {
  return {
    ...CRITIQUE,
    topic: SLIP.opening,
    mood: 'kind',
    minimumTurns: 2,
    lines,
  };
}

function kingSlip(lines: Lines): CompanionRemark {
  return { ...CRITIQUE, topic: SLIP.king, minimumTurns: 2, lines };
}

function lapseRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'early queen':
      return openingSlip([
        t`An early queen can get chased around. Develop knights and bishops first.`,
        t`They can gain time attacking your queen. Bring minor pieces out too.`,
      ]);
    case 'moves again':
      return openingSlip([
        t`That piece moved twice while others are still waiting at home.`,
        t`Bring a fresh piece into the game when you can.`,
      ]);
    case 'slow pawn':
      return openingSlip([
        t`Edge pawns can wait. Focus on controlling the center first.`,
        t`The action is in the center right now rather than on the flank.`,
      ]);
    case 'gives up castling':
      return kingSlip([
        t`That gives up castling. Find another safe spot for your king.`,
        t`No castling after that — keep your king sheltered.`,
      ]);
    case 'loosens king':
      return kingSlip([
        t`Pushing pawns in front of your king weakens its shelter.`,
        t`That opens a gap near your king. Stay alert there.`,
      ]);
    default:
      return null;
  }
}

function slipRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'missed mate':
      return missedMate();
    case 'allowed mate':
      return allowedMate(fact.moves);
    case 'loses piece':
      return losesPiece(fact);
    case 'missed capture':
      return missedCapture(fact);
    case 'missed fork':
      return missedFork();
    default:
      return lapseRemark(fact);
  }
}

function swing(verdict: ChessVerdict): CompanionRemark | null {
  if (verdict.grade === 'inaccuracy') return null;
  const { shareBefore, shareAfter } = verdict;
  const remark = { ...CRITIQUE, topic: SLIP.swing, minimumTurns: 2 } as const;
  if (shareBefore >= 0.7 && shareAfter < 0.55)
    return {
      ...remark,
      lines: [
        t`You were well ahead — that lets them back into the game.`,
        t`The game just got closer. Keep an eye on their counterplay.`,
      ],
    };
  if (shareBefore >= 0.45 && shareAfter < 0.35)
    return {
      ...remark,
      lines: [
        t`They have the edge now. Shore up your weakest spots first.`,
        t`The balance shifted there. Stay patient and watch their threats.`,
      ],
    };
  return null;
}

function offered(fact: MoveFact): CompanionRemark | null {
  if (fact.kind !== 'sacrifices') return null;
  const piece = pieceName(fact.piece);
  return {
    ...CRITIQUE,
    topic: SLIP.sacrifice,
    mood: 'curious',
    minimumTurns: 2,
    lines: [
      t`Giving up the ${piece} is bold — make every follow-up count now.`,
      t`A ${piece} is a lot to give. Double check their best defense first.`,
    ],
  };
}

function criticalInaccuracy(fact: MoveFact): boolean {
  return (
    fact.kind === 'allowed mate' ||
    fact.kind === 'missed mate' ||
    (fact.kind === 'loses piece' && fact.piece !== 'p')
  );
}

const LOST_ANYWAY = 0.08;
const WON_ANYWAY = 0.92;

export function slipRemarks(verdict: ChessVerdict): readonly CompanionRemark[] {
  if (verdict.shareBefore <= LOST_ANYWAY) return [];
  if (
    verdict.grade === 'inaccuracy' &&
    !verdict.faults.some(criticalInaccuracy)
  ) {
    return [];
  }
  const bold = firstTold(verdict.merits, offered);
  if (bold !== null) return [bold];
  const told = firstTold(verdict.faults, slipRemark);
  if (verdict.shareAfter >= WON_ANYWAY)
    return told?.topic === SLIP.missedMate ? [told] : [];
  if (told !== null) return [told];
  const turned = swing(verdict);
  return turned === null ? [] : [turned];
}

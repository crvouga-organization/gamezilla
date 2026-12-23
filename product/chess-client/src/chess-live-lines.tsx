import {
  firstTold,
  pieceName,
} from '@product/chess-study-client/chess-move-words';
import { t } from '@lingui/core/macro';
import {
  type GamePlan,
  planFor,
} from '@platform/chess-companion-shared/game-plan';
import type { ChessVerdict } from '@platform/chess-companion-shared/game-review';
import type { MoveFact } from '@platform/chess-companion-shared/move-facts';
import { type Threat, threatTo } from '@platform/chess-companion-shared/threats';
import {
  type CompanionHabits,
  type CompanionRemark,
  isRegretted,
} from '@platform/turn-game-shared/game-companion';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { Lines } from './chess-companion-names';
import { openingRemarks, praiseRemarks } from './chess-live-praise';
import { SLIP, slipRemarks } from './chess-live-slips';

function chance(
  topic: string,
  lines: Lines,
  over: Partial<CompanionRemark> = {}
): CompanionRemark {
  return {
    topic,
    tone: 'guide',
    mood: 'surprised',
    minimumTurns: 1,
    lines,
    ...over,
  };
}

function giftRemark(fact: MoveFact): CompanionRemark | null {
  switch (fact.kind) {
    case 'allowed mate':
      return chance(
        'gift mate',
        [
          t`There's a checkmate hiding right here.`,
          t`Their king is exposed. Look at your checks.`,
        ],
        { minimumTurns: 0 }
      );
    case 'loses piece':
      return chance(
        'gift piece',
        [
          t`They left a piece undefended. Take a look.`,
          t`One of their pieces is loose — see if it's free.`,
          t`Check every capture. Something's free to win.`,
        ],
        {
          minimumTurns: fact.piece === 'p' ? 2 : 0,
          repeatLines: [
            t`Look closely — one of their pieces has no backup.`,
            t`Count the defenders. Something looks unprotected.`,
          ],
        }
      );
    case 'missed mate':
      return chance(
        'gift escape',
        [
          t`They missed their chance. Give your king room.`,
          t`Close escape. Time to shore up your king.`,
        ],
        { minimumTurns: 0, mood: 'alarmed' }
      );
    default:
      return null;
  }
}

function giftRemarks(verdict: ChessVerdict): readonly CompanionRemark[] {
  if (verdict.shareBefore <= 0.08) return [];
  const told = firstTold(verdict.faults, giftRemark);
  if (told !== null) return [told];
  return verdict.grade === 'blunder'
    ? [
        chance('gift', [
          t`They just slipped — take your time and find the opening.`,
          t`That gives you a real chance. Look closely at the board.`,
        ]),
      ]
    : [];
}

export function ownRemarks(verdict: ChessVerdict): readonly CompanionRemark[] {
  return isRegretted(verdict.grade)
    ? slipRemarks(verdict)
    : [...openingRemarks(verdict), ...praiseRemarks(verdict)];
}

export function theirRemarks(
  verdict: ChessVerdict
): readonly CompanionRemark[] {
  return isRegretted(verdict.grade)
    ? giftRemarks(verdict)
    : openingRemarks(verdict);
}

function threatRemark(threat: Threat): CompanionRemark {
  const warning = { tone: 'guide', mood: 'concerned', once: true } as const;
  if (threat.kind === 'mate')
    return {
      ...warning,
      topic: 'threat mate',
      mood: 'alarmed',
      minimumTurns: 0,
      once: false,
      lines: [
        t`Watch out. They're threatening checkmate on your king.`,
        t`Checkmate threat here. Defend that key square first.`,
      ],
    };
  const piece = pieceName(threat.piece);
  const by = pieceName(threat.by);
  const { square } = threat;
  return {
    ...warning,
    topic: 'threat',
    subject: `${threat.piece}${square}`,
    cells: [square],
    minimumTurns: threat.piece === 'q' || threat.piece === 'r' ? 0 : 1,
    lines:
      threat.kind === 'loose'
        ? [
            t`Your ${piece} on ${square} is attacked and undefended.`,
            t`Mind your ${piece} on ${square} — nothing guards it right now.`,
          ]
        : [
            t`Their ${by} is attacking your ${piece} on ${square}.`,
            t`Your ${piece} on ${square} is worth more than their ${by}.`,
          ],
  };
}

export function watchChess(position: string): readonly CompanionRemark[] {
  const threat = threatTo(position);
  return threat === null ? [] : [threatRemark(threat)];
}

function openingPlanLines(kind: GamePlan['kind']): Lines | null {
  switch (kind) {
    case 'develop':
      return [
        t`Develop your knights and bishops toward the center.`,
        t`Bring your minor pieces into play early.`,
      ];
    case 'finish developing':
      return [
        t`Bring your remaining piece into the game.`,
        t`Finish developing before launching an attack.`,
      ];
    case 'castle':
      return [
        t`Good moment to castle and shelter your king.`,
        t`Tuck the king away and connect your rooks.`,
      ];
    case 'support queen':
      return [
        t`Your queen is out early — back it up with minor pieces.`,
        t`Bring knights and bishops out to support your queen.`,
      ];
    default:
      return null;
  }
}

function balancePlanLines(kind: GamePlan['kind']): Lines | null {
  switch (kind) {
    case 'simplify':
      return [
        t`You're ahead. Clean trades keep things simple.`,
        t`You hold the extra material. Fair trades favor you.`,
      ];
    case 'resist':
      return [
        t`Look for active piece coordination to create counterplay.`,
        t`Keep your pieces active and watch for tactical counter-chances.`,
      ];
    case 'mate lone king':
      return [
        t`Drive their king cleanly toward the edge without stalemate.`,
        t`Bring your king up to help deliver checkmate.`,
      ];
    case 'king walk':
      return [
        t`Endgame time. Bring your king toward the center.`,
        t`Use your king actively to support your pawns.`,
      ];
    default:
      return null;
  }
}

function planLines(goal: GamePlan): Lines {
  switch (goal.kind) {
    case 'push passed pawn':
      return [
        t`Your passed pawn on ${goal.square} has an open path. Support and push.`,
        t`That passed pawn on ${goal.square} is strong — keep advancing it.`,
      ];
    case 'stop passed pawn':
      return [
        t`Blockade their passed pawn on ${goal.square} before it advances.`,
      ];
    case 'weak pawn':
      return [
        t`Target their weak pawn on ${goal.square} with steady pressure.`,
        t`Put pressure on ${goal.square} — that pawn lacks pawn defense.`,
      ];
    case 'open file':
      return [
        t`The ${goal.file}-file is open. A rook belongs right there.`,
        t`Claim the open ${goal.file}-file with a rook.`,
      ];
    case 'attack centre king':
      return [
        t`Their king is still central. Open lines toward it.`,
        t`Strike in the center while their king remains uncastled.`,
      ];
    default:
      return (
        openingPlanLines(goal.kind) ??
        balancePlanLines(goal.kind) ?? [
          t`Solid position. Improve your least active piece when you get a chance.`,
          t`Your pieces are active — look for a target in their camp.`,
          t`Steady rhythm. Check what their last move just changed.`,
        ]
      );
  }
}

export function planChess(position: string, viewer: GameSide): CompanionRemark {
  const goal = planFor(position, viewer === 'white' ? 'w' : 'b');
  return {
    topic: `plan ${goal.kind}`,
    tone: 'guide',
    mood: 'calm',
    minimumTurns: 0,
    lines: planLines(goal),
  };
}

function habitLines(habit: string): Lines | null {
  switch (habit) {
    case SLIP.sacrifice:
      return [
        t`Good to see you. Double check replies before any sacrifice today.`,
      ];
    case SLIP.loose:
      return [t`Fresh game — let's keep every piece well guarded today.`];
    case SLIP.unclaimed:
      return [t`Good to see you. Keep an eye out for loose enemy pieces.`];
    case SLIP.missedMate:
      return [t`Fresh board — remember to scan forcing checks first.`];
    case SLIP.mated:
      return [t`Fresh game. Keep your king well sheltered today.`];
    case SLIP.fork:
      return [t`Good to see you. Watch for double-attacking knight forks.`];
    case SLIP.opening:
      return [t`Fresh board. Bring your pieces out smoothly early on.`];
    case SLIP.king:
      return [t`Good to see you. Keep the pawns shielding your king solid.`];
    default:
      return null;
  }
}

export function greetChess(habits: CompanionHabits): CompanionRemark {
  const [habit] = Object.keys(habits).sort(
    (a, b) => (habits[b] ?? 0) - (habits[a] ?? 0)
  );
  const reminder =
    habit !== undefined && (habits[habit] ?? 0) >= 2 ? habitLines(habit) : null;
  return {
    topic: reminder === null ? 'greeting' : `greeting ${habit}`,
    tone: 'guide',
    mood: 'pleased',
    minimumTurns: 0,
    lines: reminder ?? [
      t`Good to see you. Take your time with this one.`,
      t`Fresh board. Let's build a steady opening.`,
      t`Bring your pieces out early and watch the center.`,
      t`Claim the center and tuck your king away safely.`,
      t`Look for checks, captures, and threats each turn.`,
      t`Develop your knights and bishops toward the middle.`,
    ],
  };
}

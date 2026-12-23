import { t } from '@lingui/core/macro';
import type { MoveFact } from '@platform/chess-companion-shared/move-facts';

export type PieceSymbol = Extract<MoveFact, { kind: 'sacrifices' }>['piece'];
export type Fork = Extract<MoveFact, { kind: 'forks' | 'missed fork' }>;

export function pieceName(piece: PieceSymbol): string {
  const names: Readonly<Record<PieceSymbol, string>> = {
    p: t`pawn`,
    n: t`knight`,
    b: t`bishop`,
    r: t`rook`,
    q: t`queen`,
    k: t`king`,
  };
  return names[piece];
}

export function forkedNames(fork: Pick<Fork, 'targets'>): string {
  const [first, second] = fork.targets.map((target) => pieceName(target.piece));
  if (first === undefined || second === undefined) return t`two pieces`;
  return first === second
    ? t`two ${first}s`
    : t`the ${first} and the ${second}`;
}

export function firstTold<Told>(
  facts: readonly MoveFact[],
  tell: (fact: MoveFact) => Told | null
): Told | null {
  for (const fact of facts) {
    const told = tell(fact);
    if (told !== null) return told;
  }
  return null;
}

function winLine(fact: MoveFact): string | null {
  switch (fact.kind) {
    case 'mates':
      return t`It's checkmate.`;
    case 'forks':
      return t`It attacks ${forkedNames(fact)} at once.`;
    case 'wins piece':
      return t`It wins the ${pieceName(fact.piece)} on ${fact.square}.`;
    case 'pins':
      return t`It pins the ${pieceName(fact.piece)} to the ${pieceName(fact.behind)}.`;
    case 'skewers':
      return t`It hits the ${pieceName(fact.piece)}, with the ${pieceName(fact.behind)} next in line.`;
    case 'double check':
      return t`It's a double check, so the king must move.`;
    case 'discovers check':
      return t`It uncovers a check.`;
    case 'promotes':
      return t`The pawn becomes a new piece.`;
    default:
      return null;
  }
}

function aimLine(fact: MoveFact): string | null {
  switch (fact.kind) {
    case 'castles':
      return t`It gets the king to safety.`;
    case 'checks':
      return t`It comes with check.`;
    case 'passed pawn':
      return t`It makes a passed pawn.`;
    case 'open file':
      return t`It puts the rook on the open ${fact.file}-file.`;
    case 'outpost':
      return t`No pawn can chase the knight from there.`;
    case 'trades':
      return t`It takes the ${pieceName(fact.piece)} off the board.`;
    case 'develops':
      return t`It brings the ${pieceName(fact.piece)} into the game.`;
    case 'centre':
      return t`It takes space in the center.`;
    default:
      return null;
  }
}

export function purposeOf(merits: readonly MoveFact[]): string {
  return firstTold(merits, winLine) ?? firstTold(merits, aimLine) ?? '';
}

export function tacticIdea(fact: MoveFact): string | null {
  switch (fact.kind) {
    case 'sacrifices':
      return t`Something bold works here. What would you give up for more?`;
    case 'forks':
      return t`One move here attacks two things at once.`;
    case 'wins piece':
      return t`Something of theirs is there to be won.`;
    case 'pins':
    case 'skewers':
      return t`Two of their pieces are lined up. Can you use that?`;
    case 'double check':
    case 'discovers check':
      return t`One of your pieces is hiding an attack. Move it out of the way.`;
    case 'promotes':
      return t`One of your pawns is nearly there.`;
    default:
      return null;
  }
}

export function quietIdea(fact: MoveFact): string | null {
  switch (fact.kind) {
    case 'castles':
      return t`Think about your king's safety.`;
    case 'checks':
      return t`Look at your checks.`;
    case 'trades':
      return t`There's a capture worth making.`;
    case 'develops':
      return t`One of your pieces hasn't joined the game yet.`;
    case 'centre':
      return t`The center is worth fighting for.`;
    case 'passed pawn':
      return t`One of your pawns wants to run.`;
    case 'open file':
    case 'seventh rank':
      return t`One of your rooks could be doing more.`;
    default:
      return null;
  }
}

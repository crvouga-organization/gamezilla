import {
  forkedNames,
  pieceName,
} from '@product/chess-study-client/chess-move-words';
import { t } from '@lingui/core/macro';
import type { MoveFact } from '@platform/chess-companion-shared/move-facts';
import type { Lines } from './chess-companion-names';

type Told = { readonly topic: string; readonly lines: Lines };

function told(topic: string, lines: Lines): Told {
  return { topic, lines };
}

function pieceLossLines(
  fact: Extract<
    MoveFact,
    { kind: 'loses piece' | 'missed capture' | 'wins piece' }
  >
): Lines {
  const piece = pieceName(fact.piece);
  return fact.unguarded
    ? [
        t`This leaves the ${piece} on ${fact.square} with no defender.`,
        t`The ${piece} on ${fact.square} is loose after this.`,
        t`Now nothing guards the ${piece} on ${fact.square}.`,
      ]
    : [
        t`Now the ${piece} on ${fact.square} can be won by a smaller piece.`,
        t`The ${piece} on ${fact.square} is worth more than its attacker.`,
      ];
}

function missedCaptureLines(
  fact: Extract<
    MoveFact,
    { kind: 'loses piece' | 'missed capture' | 'wins piece' }
  >
): Lines {
  const piece = pieceName(fact.piece);
  return fact.unguarded
    ? [
        t`The ${piece} on ${fact.square} was free to take.`,
        t`This passes up a free ${piece} on ${fact.square}.`,
      ]
    : [t`The ${piece} on ${fact.square} could be won for a smaller piece.`];
}

function missedMateLines(moves: number): Lines {
  return moves === 1
    ? [t`There was checkmate in one here.`, t`This misses checkmate.`]
    : [t`There was a forced checkmate in ${moves} here.`];
}

function allowedMateLines(moves: number): Lines {
  return moves === 1
    ? [t`This walks into checkmate next move.`]
    : [t`This allows a forced checkmate in ${moves}.`];
}

function lapseTold(fact: MoveFact): Told | null {
  switch (fact.kind) {
    case 'early queen':
      return told('early queen', [
        t`The queen comes out early and gets chased around.`,
        t`Too soon for the queen. The other pieces are still at home.`,
      ]);
    case 'moves again':
      return told('moves again', [
        t`The same piece moves again while others wait.`,
        t`Better to bring out a new piece.`,
      ]);
    case 'slow pawn':
      return told('slow pawn', [
        t`A pawn on the edge is slow here. The center matters more.`,
      ]);
    case 'gives up castling':
      return told('castling', [t`This gives up the right to castle.`]);
    case 'loosens king':
      return told('loosens', [
        t`This loosens the pawns in front of the king.`,
        t`Another gap opens by the king.`,
      ]);
    default:
      return null;
  }
}

export function faultTold(fact: MoveFact): Told | null {
  switch (fact.kind) {
    case 'missed mate':
      return told('missed mate', missedMateLines(fact.moves));
    case 'allowed mate':
      return told('allowed mate', allowedMateLines(fact.moves));
    case 'loses piece':
      return told('loses piece', pieceLossLines(fact));
    case 'missed capture':
      return told('missed capture', missedCaptureLines(fact));
    case 'missed fork':
      return told('missed fork', [
        t`There was a fork on ${fact.square}, hitting ${forkedNames(fact)}.`,
      ]);
    default:
      return lapseTold(fact);
  }
}

function tacticTold(fact: MoveFact): Told | null {
  switch (fact.kind) {
    case 'pins': {
      const piece = pieceName(fact.piece);
      const behind = pieceName(fact.behind);
      return told('pins', [
        t`A pin: the ${piece} can't move without exposing the ${behind}.`,
        t`The ${piece} is pinned in front of its ${behind}.`,
      ]);
    }
    case 'skewers':
      return told('skewers', [
        t`A skewer: when the ${pieceName(fact.piece)} moves, the ${pieceName(fact.behind)} is next.`,
      ]);
    case 'double check':
      return told('double check', [
        t`Double check. Two pieces attack the king, so it has to move.`,
      ]);
    case 'discovers check':
      return told('discovers check', [
        t`A discovered check: one piece steps aside and another attacks.`,
      ]);
    default:
      return null;
  }
}

export function gainTold(fact: MoveFact): Told | null {
  switch (fact.kind) {
    case 'mates':
      return told('mates', [t`Checkmate. A clean finish.`]);
    case 'promotes':
      return told('promotes', [
        t`The pawn makes it all the way.`,
        t`A pawn becomes something much stronger.`,
      ]);
    case 'forks':
      return told('forks', [
        t`A fork: ${forkedNames(fact)} are both attacked.`,
        t`One move, two targets: ${forkedNames(fact)}.`,
      ]);
    case 'wins piece': {
      const piece = pieceName(fact.piece);
      return told(
        'wins piece',
        fact.unguarded
          ? [
              t`The ${piece} on ${fact.square} was loose, and it falls.`,
              t`That wins the ${piece} for nothing.`,
            ]
          : [
              t`That wins the ${piece} for something smaller.`,
              t`A good trade: the ${piece} is worth more.`,
            ]
      );
    }
    default:
      return tacticTold(fact);
  }
}

function placeTold(fact: MoveFact): Told | null {
  switch (fact.kind) {
    case 'passed pawn':
      return told('passed pawn', [
        t`That pawn is past every pawn that could stop it.`,
      ]);
    case 'seventh rank':
      return told('seventh rank', [
        t`A rook on the seventh rank, right among their pawns.`,
      ]);
    case 'outpost':
      return told('outpost', [
        t`The knight lands where no pawn can ever chase it.`,
      ]);
    case 'open file':
      return told('open file', [t`The rook takes the open ${fact.file}-file.`]);
    default:
      return null;
  }
}

export function ideaTold(fact: MoveFact): Told | null {
  switch (fact.kind) {
    case 'castles':
      return told('castles', [
        t`Castled. The king is safe and the rook joins the game.`,
        t`The king tucks itself away.`,
      ]);
    case 'checks':
      return told('checks', [
        t`Check. The king has to be dealt with first.`,
        t`Another check, to keep the king busy.`,
        t`Check again.`,
      ]);
    case 'trades': {
      const piece = pieceName(fact.piece);
      return told('trades', [
        t`That takes the ${piece} off the board.`,
        t`The ${piece} comes off.`,
        t`One ${piece} fewer to worry about.`,
      ]);
    }
    case 'develops': {
      const piece = pieceName(fact.piece);
      return told('develops', [
        t`The ${piece} comes into the game.`,
        t`Another piece out: the ${piece} joins in.`,
        t`Good to see the ${piece} off the back row.`,
        t`The ${piece} gets to work.`,
      ]);
    }
    case 'centre':
      return told('centre', [
        t`That stakes a claim in the center.`,
        t`More space in the middle.`,
        t`Another pawn joins the fight for the center.`,
        t`The middle of the board is where games are won.`,
      ]);
    default:
      return placeTold(fact);
  }
}

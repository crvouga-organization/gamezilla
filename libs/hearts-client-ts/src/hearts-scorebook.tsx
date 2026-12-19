import {
  type Card,
  cardPenaltyPoints,
  parseCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import {
  decodeHearts,
  HEARTS_SIDES,
  type HeartsPosition,
  positionRules,
  seatOfSide,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  legalCards,
  moonShot,
  playedBy,
  tricksOf,
  trickWinner,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import type { GameBoardProps } from '@pkgs/turn-game-shared-ts/game-presentation';
import { cardName, heartsSeatName } from './hearts-copy';

function finalCards(before: HeartsPosition, action: string) {
  if (before.phase === 'moon') return before.plays;
  const value = action.replace(/^claim:/, '').split('+')[0] ?? '';
  return [...before.plays, ...(parseCards(value) ?? [])];
}
function dodge(
  game: HeartsPosition,
  seat: ReturnType<typeof seatOfSide>,
  hand: readonly Card[]
) {
  const tricks = tricksOf(game);
  const index = tricks.findIndex((trick) => trick.cards.includes('QS'));
  const trick = tricks[index];
  if (!trick || trickWinner(trick) !== seat) return null;
  const offset = (seat - trick.leader + 4) % 4;
  if (offset === 0 || !trick.cards.slice(0, offset).includes('QS')) return null;
  const state = {
    ...game,
    phase: 'play' as const,
    plays: game.plays.slice(0, index * 4 + offset),
  };
  const safe = legalCards(state, seat, hand.slice(index)).find((card) => {
    const cards = [...trick.cards.slice(0, offset), card];
    return trickWinner({ ...trick, cards }) !== seat;
  });
  if (!safe) return null;
  const name = cardName(safe);
  const number = index + 1;
  return t`Trick ${number} · Playing ${name} would have avoided Q♠.`;
}
function missedSweep(
  game: HeartsPosition,
  seat: ReturnType<typeof seatOfSide>
) {
  const rules = positionRules(game);
  const points = tricksOf(game)
    .map((trick, index) => ({ trick, index }))
    .filter(({ trick }) =>
      trick.cards.some((card) => cardPenaltyPoints(card, rules) > 0)
    );
  const missed = points.filter(({ trick }) => trickWinner(trick) !== seat);
  const only = missed[0];
  if (!only || missed.length !== 1) return null;
  const { index, trick } = only;
  if ((trick.leader + 3) % 4 !== seat) return null;
  const plays = game.plays.slice(0, index * 4 + 3);
  const hand = playedBy(game, seat).slice(index);
  const options = legalCards({ ...game, phase: 'play', plays }, seat, hand);
  const win = options.find(
    (card) =>
      trickWinner({ ...trick, cards: [...trick.cards.slice(0, 3), card] }) ===
      seat
  );
  if (!win) return null;
  const name = cardName(win);
  const number = index + 1;
  return t`Trick ${number} · You missed points on just this trick. ${name} could have won it.`;
}

function critique(game: HeartsPosition, seat: ReturnType<typeof seatOfSide>) {
  if (game.plays.length !== 52) return '';
  const shot = moonShot(game);
  if (shot)
    return shot.shooter === seat
      ? t`You swept the points.`
      : t`Moon defense failed. Look for an earlier heart you could win.`;
  return (
    missedSweep(game, seat) ?? dodge(game, seat, playedBy(game, seat)) ?? ''
  );
}
export function scorebook(
  moves: GameBoardProps['replayMoves'],
  side: GameBoardProps['orientation']
) {
  if (!moves) return undefined;
  const rows = moves.flatMap((move) => {
    const after = decodeHearts(move.after);
    const before = decodeHearts(move.before);
    if (!after || !before || !after.last) return [];
    if (after.deal === before.deal && after.phase !== 'done') return [];
    const complete = {
      ...before,
      plays: finalCards(before, move.action ?? ''),
    };
    const number = before.deal;
    return [
      {
        label: t`Deal ${number}`,
        scores: after.scores,
        note: critique(complete, seatOfSide(side)),
      },
    ];
  });
  if (!rows.length) return undefined;
  return {
    label: t`Score progression`,
    names: HEARTS_SIDES.map(heartsSeatName),
    rows,
  };
}

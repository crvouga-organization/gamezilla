import {
  parseCards,
  QUEEN_OF_SPADES,
  suitOf,
} from '@libs/hearts-shared-ts/hearts-cards';
import { suggestHardMove } from '@libs/hearts-shared-ts/hearts-hard-bot';
import {
  decodeHearts,
  encodeHearts,
  type HeartsPosition,
  passDirection,
  seatAfter,
  seatOfSide,
  sideOfSeat,
} from '@libs/hearts-shared-ts/hearts-position';
import {
  currentTrick,
  seatToPlay,
  tricksOf,
  trickWinner,
} from '@libs/hearts-shared-ts/hearts-tricks';
import { t } from '@lingui/core/macro';
import type {
  CompanionRemark,
  CompanionSuggestion,
  GameCompanion,
} from '@pkgs/turn-game-shared-ts/game-companion';
import type { GamePlayerName } from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { createMemo, createSignal } from 'solid-js';
import { heartsCompanionTip } from './hearts-companion';
import { cardName, heartsSeatName, suitName } from './hearts-copy';
import {
  collectDeals,
  explainHardReason,
  verdictForPass,
  verdictForPlay,
} from './hearts-grading';
import { tableCard } from './hearts-table-view';

export function useTrickReview(read: () => string, nameOf: GamePlayerName) {
  const position = createMemo(() => decodeHearts(read()));
  const count = () => Math.floor((position()?.plays.length ?? 0) / 4);
  const [cursor, setCursor] = createSignal(() => {
    position();
    return 0;
  });
  const reviewing = () => cursor() > 0;
  const trickVisible = () =>
    reviewing() || position()?.phase === 'play' || count() > 0;
  const index = () => Math.ceil(cursor() / 4);
  const shown = createMemo(() => {
    const live = position();
    if (!live || !reviewing() || cursor() === live.plays.length) return read();
    return encodeHearts({
      ...live,
      phase: 'play',
      plays: live.plays.slice(0, cursor()),
      ...(live.phase === 'done' ? { scores: [0, 0, 0, 0], last: null } : {}),
    });
  });
  const winners = createMemo(() =>
    reviewing() ? winningCards(read(), index(), stepLabel()) : []
  );
  function stepLabel() {
    return cursor() % 4 === 0 ? t`Replay trick` : t`Next card`;
  }
  function step() {
    setCursor(cursor() % 4 === 0 ? cursor() - 3 : cursor() + 1);
  }
  function inspect(id: string) {
    const number = winners().findIndex((card) => card.id === id) + 1;
    if (number === index()) step();
    else if (number) setCursor(number * 4);
  }
  const pile = () =>
    count()
      ? {
          count: count(),
          open: reviewing(),
          label: reviewing() ? t`Back to table` : t`Review tricks`,
          toggle: () => setCursor(reviewing() ? 0 : count() * 4),
          step,
          stepLabel: stepLabel(),
          summary: reviewing()
            ? t`Trick ${index()} of ${count()} · ${summary(shown, nameOf)}`
            : '',
          hint: reviewing()
            ? t`Tap the winning card again to replay, then tap to reveal each card.`
            : '',
        }
      : undefined;
  return { reviewing, shown, winners, inspect, pile, trickVisible };
}

function summary(shown: () => string, nameOf: GamePlayerName) {
  const deal = decodeHearts(shown());
  const trick = deal && currentTrick(deal);
  const card = trick?.cards.at(-1);
  if (!trick || !card) return '';
  const who = (side: ReturnType<typeof sideOfSeat>) =>
    nameOf(side) ?? heartsSeatName(side);
  const player = who(
    sideOfSeat(seatAfter(trick.leader, trick.cards.length - 1))
  );
  const winner = who(sideOfSeat(trickWinner(trick)));
  const played = cardName(card);
  return trick.cards.length === 4
    ? t`${player} played ${played}. ${winner} won.`
    : t`${player} played ${played}. ${winner} is ahead.`;
}

function winningCards(text: string, index: number, stepLabel: string) {
  const live = decodeHearts(text);
  if (!live) return [];
  const count = Math.floor(live.plays.length / 4);
  return tricksOf(live)
    .slice(0, count)
    .flatMap((trick, i) => {
      const card = trick.cards[(trickWinner(trick) - trick.leader + 4) % 4];
      if (!card) return [];
      const number = i + 1;
      const label = t`Trick ${number} of ${count}`;
      return [
        {
          ...tableCard(card),
          enabled: true,
          selected: number === index,
          result: {
            kind: 'trick' as const,
            value: number,
            label: number === index ? label + ', ' + stepLabel : label,
          },
        },
      ];
    });
}

function guideRemark(tip: GameCompanionTip): CompanionRemark {
  return {
    topic: tip.topic,
    mood: tip.mood,
    lines: [tip.message],
    minimumTurns: 0,
    tone: 'guide',
  };
}

function generalRemark(): CompanionRemark {
  return {
    topic: 'heartsPass',
    mood: 'curious',
    lines: [
      t`Watch where the queen of spades falls and note who runs out of a suit.`,
    ],
    minimumTurns: 0,
    tone: 'guide',
  };
}

function passSuggestion(
  before: HeartsPosition,
  action: string
): CompanionSuggestion {
  const cards = parseCards(action) ?? [];
  const label = cards.map(cardName).join(', ');
  const direction = passDirection(before.deal);
  const prompt =
    direction === 'right'
      ? t`Before passing right, shed unguarded high cards and void a short suit.`
      : direction === 'across'
        ? t`Before passing across, clear dangerous spades or short minor honors.`
        : t`Before passing left, can you void a short suit and drop high honors?`;
  return { action, label, steps: [prompt, t`Pass ${label}.`] };
}

function watchRemark(
  pos: HeartsPosition,
  viewer: GameSide
): CompanionRemark | null {
  const lead = currentTrick(pos)?.cards[0];
  const trick = currentTrick(pos);
  if (lead && trick?.cards.some((card) => suitOf(card) !== suitOf(lead))) {
    const suit = suitName(suitOf(lead));
    return {
      topic: 'heartsVoid',
      mood: 'curious',
      lines: [t`Someone just showed a void in ${suit}.`],
      minimumTurns: 0,
      tone: 'guide',
    };
  }
  const heartsLeft = 13 - pos.plays.filter((c) => suitOf(c) === 'H').length;
  if (heartsLeft < 13 && seatToPlay(pos) !== seatOfSide(viewer)) {
    return {
      topic: 'heartsBroken',
      mood: 'thinking',
      lines: [t`Hearts are in play with ${heartsLeft} left.`],
      minimumTurns: 0,
      tone: 'guide',
    };
  }
  return null;
}

export const heartsCompanion: GameCompanion = {
  review: ({ moves, from = 0 }) => {
    const deals = collectDeals(moves);
    let ply = from;
    return {
      total: moves.length,
      think: () => true,
      next: () => {
        const move = moves[ply];
        if (!move) return null;
        ply += 1;
        const before = decodeHearts(move.before);
        if (!before) return null;
        return before.phase === 'pass'
          ? verdictForPass(move, ply)
          : verdictForPlay(move, ply, before, deals);
      },
    };
  },
  suggest: (position, hand) => {
    const pos = decodeHearts(position);
    const held = hand ? parseCards(hand) : null;
    if (!pos || !held || held.length === 0 || pos.phase === 'done') return null;
    const suggestion = suggestHardMove(pos, held);
    if (!suggestion) return null;
    if (pos.phase === 'pass') return passSuggestion(pos, suggestion.action);
    const card = parseCards(suggestion.action)?.[0];
    if (!card) return null;
    return {
      action: card,
      label: cardName(card),
      steps: [
        t`Check the suit led, any points on the trick, and who is out of this suit.`,
        explainHardReason(suggestion.reason, card),
      ],
    };
  },
  greet: generalRemark,
  watch: (position) => {
    const pos = decodeHearts(position);
    if (!pos || pos.phase === 'done') return [];
    const trick = currentTrick(pos);
    if (trick?.cards.includes(QUEEN_OF_SPADES)) {
      return [
        {
          topic: 'heartsRisk',
          mood: 'concerned',
          lines: [t`The queen of spades is on the table—watch who takes her.`],
          minimumTurns: 0,
          tone: 'guide',
        },
      ];
    }
    const tip = heartsCompanionTip(position, sideOfSeat(seatToPlay(pos) ?? 0));
    return tip?.urgent ? [guideRemark(tip)] : [];
  },
  outlook: (position, viewer) => {
    const pos = decodeHearts(position);
    if (pos?.phase === 'play') {
      const sideNote = watchRemark(pos, viewer);
      if (sideNote) return sideNote;
    }
    const tip = heartsCompanionTip(position, viewer);
    return tip ? guideRemark(tip) : generalRemark();
  },
  reading: () => ({
    mood: 'thinking',
    message: t`Scanning every trick, void, and danger card…`,
  }),
  recap: ({ verdicts, viewer }) => {
    const turning = verdicts.find(
      (move) => move.better && (viewer === null || viewer === move.side)
    );
    if (turning) {
      return {
        mood: 'curious',
        message: t`Revisit play ${turning.ply} (${turning.label}) to compare a safer card.`,
      };
    }
    return {
      mood: 'pleased',
      message: t`Step through the tricks to track broken hearts and where the queen fell.`,
    };
  },
};

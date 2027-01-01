import { plural, t } from '@lingui/core/macro';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GamePlayerName } from '@platform/turn-game-shared/game-frame';
import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import type { MoonChoicePrompt } from '@product/hearts-board-client/deal';
import { dealPoints } from '@product/hearts-shared/card-values';
import { DECK } from '@product/hearts-shared/hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  positionRules,
} from '@product/hearts-shared/hearts-position';
import {
  moonShot,
  penaltyPointsTaken,
  tricksOf,
  trickWinner,
} from '@product/hearts-shared/hearts-tricks';
import { JACK_OF_DIAMONDS_BONUS } from '@product/hearts-shared/hearts-variants';
import { trickPoints } from '@product/hearts-shared/scoring';
import {
  HEARTS_SIDES,
  type Seat,
  seatOfSide,
} from '@product/hearts-shared/seating';
import { onCleanup } from 'solid-js';
import { heartsSeatName } from './hearts-copy';

export function useDeferredHeartsAction(args: {
  readonly reset: () => readonly unknown[];
  readonly onSending: () => void;
  readonly deliver: (action: string) => void;
}): (action: string) => void {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  let generation = 0;
  let stopCommit = (): void => undefined;
  const cancel = (): void => {
    generation += 1;
    stopCommit();
    stopCommit = () => undefined;
  };
  onCleanup(cancel);
  createSteadyEffect(args.reset, cancel);
  return (action: string): void => {
    if (!frame?.synchronizedWithPaint || timers === undefined) {
      args.deliver(action);
      return;
    }
    args.onSending();
    cancel();
    const expected = generation;
    stopCommit = afterPaint(frame, timers, () => {
      stopCommit = () => undefined;
      if (generation === expected) args.deliver(action);
    });
  };
}

export function claimStatus(game: HeartsPosition, seat: Seat): string {
  const rules = positionRules(game);
  if (
    rules.shootTheSun &&
    tricksOf(game).every((trick) => trickWinner(trick) === seat)
  )
    return t`You’ll win every trick and shoot the sun.`;
  if (
    penaltyPointsTaken(game).every(
      (points, owner) => owner === seat || points === 0
    )
  )
    return t`You’ll take every penalty card and shoot the moon.`;
  const played = new Set(game.plays);
  const remaining = DECK.filter((card) => !played.has(card));
  return plural(trickPoints(remaining, rules), {
    one: 'You’ll win the rest for # point.',
    other: 'You’ll win the rest for # points.',
  });
}

export function moonPrompt(
  board: GameBoardProps
): MoonChoicePrompt | undefined {
  const decoded = decodeHearts(board.position);
  if (decoded?.phase !== 'moon' || !board.interactive) return undefined;
  const shot = moonShot(decoded);
  if (shot === null || shot.shooter !== seatOfSide(board.orientation))
    return undefined;
  const rules = positionRules(decoded);
  const swing = dealPoints(rules) * (shot.kind === 'sun' ? 2 : 1);
  return {
    title: shot.kind === 'sun' ? t`You shot the sun!` : t`You shot the moon!`,
    subtitle:
      shot.kind === 'sun'
        ? t`You took every trick this deal. Choose how it counts.`
        : t`You took every point this deal. Choose how it counts.`,
    addLabel: t`Add ${swing} to each opponent`,
    subLabel: t`Subtract ${swing} from my score`,
    onAdd: () => board.onAction('moon:add'),
    onSub: () => board.onAction('moon:sub'),
    addTestId: `${board.testId}-moon-add`,
    subTestId: `${board.testId}-moon-sub`,
  };
}

function sweepKind(total: number, points: number, sun: boolean) {
  if (sun && [6 * points, -2 * points].includes(total)) return 'sun';
  if ([3 * points, -points].includes(total)) return 'moon';
  return null;
}

export function sweepResult(
  text: string,
  nameOf: GamePlayerName,
  reviewing = false
) {
  if (reviewing) return undefined;
  const game = decodeHearts(text);
  if (!game?.last || (game.phase !== 'done' && game.plays.length))
    return undefined;
  const rules = positionRules(game);
  const total =
    game.last.reduce((sum, n) => sum + n, 0) -
    (rules.jackOfDiamonds ? JACK_OF_DIAMONDS_BONUS : 0);
  const kind = sweepKind(total, dealPoints(rules), rules.shootTheSun);
  if (!kind) return undefined;
  const shooter = HEARTS_SIDES[game.last.indexOf(Math.min(...game.last))];
  if (!shooter) return undefined;
  const who = nameOf(shooter) ?? heartsSeatName(shooter);
  return kind === 'sun' ? t`${who} shot the sun!` : t`${who} shot the moon!`;
}

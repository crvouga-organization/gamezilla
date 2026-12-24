import type {
  GameCueTransition,
  TableCue,
} from '@platform/turn-game-shared/game-cue';
import { dealPoints, QUEEN_OF_SPADES } from './hearts-cards';
import {
  decodeHearts,
  type HeartsPosition,
  positionRules,
} from './hearts-position';
import { heartsBroken } from './hearts-tricks';

const CARDS_IN_DEAL = 52;

function passed(before: HeartsPosition, after: HeartsPosition): boolean {
  return (
    before.phase === 'pass' &&
    after.phase === 'play' &&
    after.deal === before.deal
  );
}

function playedCard(before: HeartsPosition, after: HeartsPosition): boolean {
  return (
    before.phase === 'play' &&
    (after.phase === 'play' || after.phase === 'moon') &&
    after.deal === before.deal &&
    after.plays.length === before.plays.length + 1
  );
}

function resolvedMoonChoice(
  before: HeartsPosition,
  after: HeartsPosition
): boolean {
  return (
    before.phase === 'moon' &&
    (after.deal > before.deal || after.phase === 'done')
  );
}

function endedDeal(before: HeartsPosition, after: HeartsPosition): boolean {
  return (
    before.phase === 'play' &&
    before.plays.length === CARDS_IN_DEAL - 1 &&
    (after.deal > before.deal || after.phase === 'done')
  );
}

function shotMoonOrSun(after: HeartsPosition): boolean {
  if (after.last === null) return false;
  const total = dealPoints(positionRules(after));
  return after.last.some((score) => Math.abs(score) >= total);
}

function cardCues(
  before: HeartsPosition,
  after: HeartsPosition
): readonly TableCue[] {
  const cues: TableCue[] = ['card-play'];
  if (!heartsBroken(before) && heartsBroken(after)) cues.push('hearts-broken');
  if (
    !before.plays.includes(QUEEN_OF_SPADES) &&
    after.plays.includes(QUEEN_OF_SPADES)
  )
    cues.push('queen-of-spades');
  if (after.plays.length % 4 === 0) cues.push('trick-taken');
  if (after.phase === 'moon') cues.push('shoot-the-moon');
  return cues;
}

function dealEndCues(
  before: HeartsPosition,
  after: HeartsPosition
): readonly TableCue[] {
  const cues: TableCue[] = ['card-play'];
  if (!before.plays.includes(QUEEN_OF_SPADES)) cues.push('queen-of-spades');
  cues.push('trick-taken');
  if (shotMoonOrSun(after)) cues.push('shoot-the-moon');
  if (after.phase !== 'done') cues.push('card-deal');
  return cues;
}

export function heartsCues(transition: GameCueTransition): readonly TableCue[] {
  if (transition.before === null) return [];
  const before = decodeHearts(transition.before);
  const after = decodeHearts(transition.after);
  if (before === null || after === null) return [];
  if (passed(before, after)) return ['card-pass'];
  if (resolvedMoonChoice(before, after))
    return after.phase === 'done'
      ? ['shoot-the-moon']
      : ['shoot-the-moon', 'card-deal'];
  if (playedCard(before, after)) return cardCues(before, after);
  return endedDeal(before, after) ? dealEndCues(before, after) : [];
}

import { describe, expect, test } from 'bun:test';
import {
  type Card,
  DECK,
  parseCards,
  writeCards,
} from '@libs/hearts-shared-ts/hearts-cards';
import { heartsCues } from '@libs/hearts-shared-ts/hearts-cues';
import {
  decodeHearts,
  encodeHearts,
  type Seat,
} from '@libs/hearts-shared-ts/hearts-position';
import { heartsRules } from '@libs/hearts-shared-ts/hearts-rules';
import {
  currentTrick,
  legalCards,
  seatToPlay,
} from '@libs/hearts-shared-ts/hearts-tricks';

function playOutStandardToDone(): {
  readonly beforeLast: string;
  readonly finalAction: string;
  readonly afterLast: string;
  readonly actions: readonly string[];
} {
  let state = encodeHearts({
    deal: 4,
    phase: 'play',
    scores: [95, 95, 95, 95],
    lead: 0,
    plays: [],
    last: null,
  });
  const hands: Record<Seat, Card[]> = {
    0: DECK.filter((_, i) => i % 4 === 0),
    1: DECK.filter((_, i) => i % 4 === 1),
    2: DECK.filter((_, i) => i % 4 === 2),
    3: DECK.filter((_, i) => i % 4 === 3),
  };
  const actions: string[] = [];
  let history = '';
  let prevState = state;
  let lastAction = '';
  for (let turn = 0; turn < 52; turn += 1) {
    const pos = decodeHearts(state);
    if (pos === null) throw new Error('invalid state');
    const seat = seatToPlay(pos);
    if (seat === null) throw new Error('missing seat');
    const pick = legalCards(pos, seat, hands[seat])[0];
    if (pick === undefined) throw new Error('missing legal card');
    const step = heartsRules.play(state, pick, history, actions);
    if (step === null) throw new Error('illegal play');
    hands[seat] = hands[seat].filter((c) => c !== pick);
    prevState = state;
    lastAction = pick;
    actions.push(pick);
    history = step.history;
    state = step.position;
  }
  return {
    beforeLast: prevState,
    finalAction: lastAction,
    afterLast: state,
    actions,
  };
}

describe('final trick preservation on done', () => {
  test('52nd card preserves final trick on done while legacy empty done stays decodable', () => {
    const { beforeLast, finalAction, afterLast, actions } =
      playOutStandardToDone();
    const donePos = decodeHearts(afterLast);
    expect(donePos?.phase).toBe('done');
    expect(donePos?.plays.length).toBe(52);
    expect(donePos?.lead).not.toBeNull();
    if (donePos !== null) {
      expect(currentTrick(donePos)?.cards.length).toBe(4);
    }

    const legacyDone = encodeHearts({
      deal: 4,
      phase: 'done',
      scores: [100, 10, 20, 30],
      lead: null,
      plays: [],
      last: [26, 0, 0, 0],
    });
    expect(decodeHearts(legacyDone)?.phase).toBe('done');

    const cues = heartsCues({
      before: beforeLast,
      after: afterLast,
      action: finalAction,
      mover: 'viewer',
    });
    expect(cues).toContain('trick-taken');
    expect(cues).toContain('card-play');

    const singleStart = heartsRules.play(
      encodeHearts({
        deal: 1,
        format: 'single',
        phase: 'pass',
        scores: [0, 0, 0, 0],
        lead: null,
        plays: [],
        last: null,
      }),
      'pass:white:single',
      '',
      []
    );
    expect(singleStart).not.toBeNull();
    const replayActions = ['pass:white:single', ...actions];
    const moves = heartsRules.moves(
      singleStart?.position ?? '',
      '',
      replayActions
    );
    expect(moves.at(-1)?.action).toBe(replayActions.at(-1));
    expect(writeCards(parseCards('2C3C') ?? [])).toBe('2C3C');
  });
});

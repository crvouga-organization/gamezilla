import { expect, test } from 'bun:test';
import {
  actionSlots,
  matchPlan,
  sessionPlan,
} from '../src/game-action-bar/index';

test('the command bar reserves enough room for readable labels at phone widths', () => {
  expect(actionSlots(0)).toBe(0);
  expect(actionSlots(320)).toBe(4);
  expect(actionSlots(375)).toBe(5);
  expect(actionSlots(390)).toBe(5);
  expect(actionSlots(450)).toBe(6);
});

test.each([null, 'abort', 'resign'] as const)(
  'a match exposes each command including a pending draw and %s',
  (leave) => {
    for (let capacity = 0; capacity < 14; capacity++) {
      for (const draw of ['none', 'offer', 'offered', 'answer'] as const) {
        const facts = {
          canFlip: true,
          recorded: true,
          draw,
          leave,
          choosing: false,
        };
        const plan = matchPlan(facts, capacity);
        expect(plan.direct.length).toBeLessThanOrEqual(capacity);
        if (!plan.menu) expect(plan.direct).toEqual(['flip', 'moves']);
        if (draw === 'answer' && plan.menu) expect(plan.leave).toBeNull();
        else expect(plan.leave).toBe(leave);
        expect(matchPlan({ ...facts, choosing: true }, capacity).menu).toBe(
          true
        );
      }
    }
  }
);

test('session decisions reserve responses before optional actions and keep delayed offers discoverable', () => {
  const play = {
    sessionActions: [],
    canOfferDraw: false,
    canAnswerDraw: true,
    canResign: true,
    canClaimWin: false,
    heldResign: false,
    heldOfferDraw: false,
    offerAgainLater: false,
    canCancel: true,
  };
  const facts = {
    play,
    canFlip: false,
    observing: false,
    accompanied: false,
    stopped: false,
    otherGame: false,
    record: 'played' as const,
    history: true,
  };
  for (let n = 0; n < 14; n++) {
    const plan = sessionPlan(facts, n);
    expect(plan.menu).toBe(n < 5);
    expect(sessionPlan({ ...facts, record: 'empty' }, n)).toEqual(plan);
    expect(sessionPlan({ ...facts, record: 'none' }, n).direct).not.toContain(
      'moves'
    );
    expect(plan.direct).toEqual(
      ['moves', 'history', 'resign'].slice(
        0,
        Math.max(0, n - 2 - Number(plan.menu))
      )
    );
    expect(plan.direct).not.toContain('cancel');
    expect(
      sessionPlan({ ...facts, play: { ...play, offerAgainLater: true } }, n)
        .menu
    ).toBe(true);
  }
});

test('session decisions offer cancel only when resign is neither offered nor held', () => {
  const basePlay = {
    sessionActions: [],
    canOfferDraw: false,
    canAnswerDraw: false,
    canResign: false,
    canClaimWin: false,
    heldResign: false,
    heldOfferDraw: false,
    offerAgainLater: false,
    canCancel: true,
  };
  const baseFacts = {
    canFlip: false,
    observing: false,
    accompanied: false,
    stopped: false,
    otherGame: false,
    record: 'played' as const,
    history: true,
  };
  expect(sessionPlan({ ...baseFacts, play: basePlay }, 10).direct).toEqual([
    'moves',
    'history',
    'cancel',
  ]);
  expect(
    sessionPlan({ ...baseFacts, play: { ...basePlay, heldResign: true } }, 10)
      .direct
  ).not.toContain('cancel');
  expect(
    sessionPlan({ ...baseFacts, play: { ...basePlay, canResign: true } }, 10)
      .direct
  ).not.toContain('cancel');
});

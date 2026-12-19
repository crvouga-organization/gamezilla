import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import {
  playedRulesOf,
  publicPosition,
} from '@libs/game-session-harness-ts/played-rules';
import { actorUi } from '@libs/harness-ts/actor-ui';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@libs/harness-ts/auth-actions';
import { signedInAccountOf } from '@libs/harness-ts/identity';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import { actorUsername } from '@libs/harness-ts/run-scope';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';
import { finishedAt } from './steps/matched-game';

async function replayAndReturn(
  s: OpenHarness,
  final: string,
  source: 'ratings' | 'time-left' | 'players'
) {
  const alice = await s.read(actorUi, 'alice');
  const record = alice.get('game-history-record');
  await record.expect.visible();
  await s.apply(openGameHistoryRecord, 'alice');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
  if (await alice.get('companion-review-report').isVisible())
    await alice.key('escape');
  const speed = alice.get('game-history-review-speed');
  await speed.expect.visible();
  if (source === 'ratings') {
    expect(await speed.attribute('aria-label')).toContain('1×');
    await speed.tap();
  }
  expect(await speed.attribute('aria-label')).toContain('2×');
  const play = alice.get('game-history-review-play');
  expect(await play.attribute('aria-label')).toBe('Play replay');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
  if (source === 'time-left') {
    await alice.get('game-history-review-first').tap();
    const opening = await s.read(gameHistoryReviewPosition, 'alice');
    expect(opening).not.toBeNull();
    expect(opening).not.toBe(final);
    await s.advanceTime(1300);
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(opening);
    expect(await play.attribute('aria-label')).toBe('Play replay');
    await alice.get('game-history-review-last').tap();
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
  }
  await alice.get(Handles.navBack).tap();
  await alice.get('history-compare').expect.text('Close breakdown');
  await alice.get('performance-group').expect.hidden();
  await record.expect.visible();
}

async function playBlitz(
  s: OpenHarness,
  id: 'connect-four' | 'chess' = 'connect-four'
) {
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(claimActorUsername, 'bob');
  const game = turnConformanceGameOf({ id }, 'rating history');
  await finishedAt(
    {
      s,
      memo: new Map(),
      calls: [],
      ctx: {
        packageName: '@libs/games-harness-ts',
        featureUri: 'rating-history',
        featureName: 'Rating history',
        scenarioName: 'Review a completed Blitz match',
        scenarioLine: 0,
        tags: [],
        testId: 'rating-history',
        variant: { id: game.shared.id, label: game.label },
      },
    },
    'alice',
    'bob',
    '5+0'
  );

  const pliesBeforeResignation = 2;
  const final = playedRulesOf(game).replay(
    game.fixtures.firstSideVictory,
    pliesBeforeResignation
  );
  return publicPosition(final);
}

test('signed-in Chess history combines opponent rating at the start with numbered moves and opens the matched ply', async () => {
  await using s = await openConformanceHarness();
  const final = await playBlitz(s, 'chess');
  const game = turnConformanceGameOf({ id: 'chess' }, 'rating history');
  const first = publicPosition(
    playedRulesOf(game).replay(game.fixtures.firstSideVictory, 1)
  );
  const name = await s.read(actorUsername, 'bob');
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  const alice = await s.read(actorUi, 'alice');
  const search = alice.get('game-history-search');
  const record = alice.get('game-history-record');
  await record.expect.text(name, { exact: false });
  await record.expect.text('1500?', { exact: false });
  for (const query of [
    '1501..1600 1.e4 e5',
    '1450..1500 1.e4 c5',
    '1450..1500 2.e4 e5',
  ]) {
    await search.input(query);
    await record.expect.hidden();
    await search.clear();
    await record.expect.visible();
  }
  for (const [query, ply, position] of [
    ['1450..1500 1.e4 e5', 2, final],
    ['1500..1600 1.e4', 1, first],
  ] as const) {
    await search.input(query);
    await record.expect.text('Move ' + ply, { exact: false });
    await record.expect.text(name, { exact: false });
    await s.apply(openGameHistoryRecord, 'alice');
    expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
    if (await alice.get('companion-review-report').isVisible())
      await alice.key('escape');
    await alice.get(Handles.navBack).tap();
    await record.expect.text('Move ' + ply, { exact: false });
    await search.clear();
  }
}, 120_000);

async function reviewByPlayer(s: OpenHarness, final: string) {
  const bob = present(await s.read(signedInAccountOf, 'bob'), 'Bob’s account');
  const name = await s.read(actorUsername, 'bob');
  const alice = await s.read(actorUi, 'alice');
  const compare = alice.get('history-compare');
  await compare.tap();
  await compare.expect.text('Compare results');
  await compare.tap();
  const players = alice.get('history-players');
  await players.expect.text('Players');
  await players.tap();
  const group = alice.get('performance-group');
  await group.expect.text(name, { exact: false });
  await group.expect.text('1 game', { exact: false });
  expect(await group.text()).not.toContain(bob);
  expect((await group.attribute('aria-label')) ?? '').not.toContain(bob);
  await group.tap();
  const record = alice.get('game-history-record');
  await record.expect.text(name, { exact: false });
  await replayAndReturn(s, final, 'players');
  expect(await players.attribute('aria-selected')).toBe('true');
  await record.expect.text(name, { exact: false });
  expect(await record.text()).not.toContain(bob);
}

test('Blitz history remembers 2× speed and stays paused across Ratings, Time left and Players', async () => {
  await using s = await openConformanceHarness();
  const final = await playBlitz(s);
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  const alice = await s.read(actorUi, 'alice');
  const compare = alice.get('history-compare');
  await compare.tap();
  const ratings = alice.get('history-ratings');
  await ratings.expect.text('Ratings');
  await ratings.tap();
  const group = alice.get('performance-group');
  await group.expect.text('Blitz', { exact: false });
  await group.tap();
  const start = alice.get('history-rating-at-start');
  await start.expect.visible();
  await start.expect.text('1500?', { exact: false });

  await replayAndReturn(s, final, 'ratings');
  await start.expect.text('1500?', { exact: false });

  await compare.tap();
  await compare.expect.text('Compare results');
  await compare.tap();
  const time = alice.get('history-time-left');
  await time.expect.text('Time left');
  await time.tap();
  await group.expect.text('50% or more left', { exact: false });
  await group.tap();
  await replayAndReturn(s, final, 'time-left');
  await time.expect.visible();
  await start.expect.hidden();

  await reviewByPlayer(s, final);
}, 120_000);

function localDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return [date.getFullYear(), month, day].join('-');
}

test('Form filters the signed-in player’s latest games by local date and opponent and reopens the right replay', async () => {
  await using s = await openConformanceHarness();
  const final = await playBlitz(s);
  const when = await s.read((world) => new Date(world.harness.clock.now()));
  const today = localDate(when);
  when.setDate(when.getDate() - 1);
  const yesterday = localDate(when);
  const name = await s.read(actorUsername, 'bob');
  await s.read(bringToFront, 'alice');
  await s.apply(openGameHistory, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('history-compare').tap();
  const form = alice.get('history-form');
  await form.expect.text('Form');
  await form.tap();
  const latest = alice.get('performance-group');
  await latest.expect.text('Latest games', { exact: false });
  await latest.expect.text('1 win · 0 draws · 0 losses', { exact: false });
  await latest.expect.text('1 game', { exact: false });
  const search = alice.get('game-history-search');
  await search.input(yesterday);
  await latest.expect.hidden();
  await search.clear();
  await search.input(today + ' @' + name);
  await latest.expect.text('Latest games', { exact: false });
  await latest.tap();
  const record = alice.get('game-history-record');
  await record.expect.text(name, { exact: false });
  expect(
    await alice.get('game-history-outcome').attribute('data-outcome')
  ).toBe('won');
  await s.apply(openGameHistoryRecord, 'alice');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
  if (await alice.get('companion-review-report').isVisible())
    await alice.key('escape');
  await alice.get(Handles.navBack).tap();
  expect(await form.attribute('aria-selected')).toBe('true');
  await latest.expect.hidden();
  await record.expect.text(name, { exact: false });
  await search.clear();
  await search.input(today + ' @nobody-matches');
  await record.expect.hidden();
  await search.clear();
  await search.input(yesterday + '..' + today);
  await record.expect.text(name, { exact: false });
}, 120_000);

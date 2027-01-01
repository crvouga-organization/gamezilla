import { expect, test } from 'bun:test';
import {
  gameHistoryStatistics,
  openGameHistory,
} from '@product/game-session-harness/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@product/game-session-harness/game-session-history';
import { establishGameSession } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import type { SimulationHarnessGame } from '@product/game-session-harness/harness-game';
import {
  finishingSimulationExample,
  restoreSharedSimulationAt,
} from '@product/game-session-harness/simulation-fixtures';
import { FixedStepSimulation } from '@product/game-simulation-shared/simulation-engine';
import { LIGHT_CYCLES_DUEL_HARNESS_GAME } from '@product/light-cycles-harness/light-cycles-harness-game';
import { pongHistoryResult } from '@product/pong-harness/pong-controls-view';
import { PONG_HARNESS_GAME } from '@product/pong-harness/pong-harness-game';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { openConformanceHarness } from './conformance-world';
import {
  acceptAndStart,
  hostTournament,
  joinTournamentSpace,
  openTournamentMenu,
} from './tournament-ui';

async function finishSharedSession(
  s: OpenHarness,
  game: SimulationHarnessGame,
  initialPosition = finishingSimulationExample(game).initialPosition
) {
  await s.apply(establishGameSession, game.shared.id, {});
  return finishSimulation(s, initialPosition);
}

async function finishSimulation(s: OpenHarness, initialPosition: string) {
  await s.apply(restoreSharedSimulationAt, initialPosition);
  const finished = await s.until((world) => gameSessionView(world, 'alice'), {
    pred: (view) => view.current?.status === 'completed',
  });
  if (!finished.current) throw new Error('No completed session');
  expect(finished.current).toMatchObject({
    mode: 'vs-human',
    white: { kind: 'person' },
    black: { kind: 'person' },
    hadStandIn: false,
  });
  expect(finished.current.moves).toEqual([]);
  return finished.current.fen;
}

async function reopenSavedGame(
  s: OpenHarness,
  position: string,
  outcome: 'Won' | 'Team result' = 'Won'
) {
  await s.apply(openGameHistory, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('game-history-outcome').expect.text(outcome);
  expect(await s.read(gameHistoryStatistics, 'alice')).toMatchObject({
    record: expect.stringContaining('View result'),
    wins: outcome === 'Won' ? 1 : 0,
    losses: 0,
    draws: 0,
  });
  await alice.get('game-history-saved').tap();
  const empty = alice.get('game-history-saved-empty');
  await empty.expect.text('Save game', { exact: false });
  expect(await empty.text()).not.toContain('replay');
  await alice.get('game-history-saved').tap();
  await s.apply(openGameHistoryRecord, 'alice');
  const menu = alice.get('game-session-commands');
  expect(await menu.attribute('aria-label')).toBe('Result menu');
  await menu.tap();
  await alice.get('game-session-resume').expect.text('Back to result');
  const save = alice.get('game-history-bookmark');
  await save.expect.text('Save game');
  await save.tap();
  await save.expect.text('Remove from saved');
  await alice.get('game-history-review-back-to-list').tap();
  await alice.get('game-history-saved').tap();
  await alice.get('game-history-record').expect.text('Saved', { exact: false });
  await alice
    .get('game-history-record')
    .expect.text('View result', { exact: false });
  await alice.get('game-history-outcome').expect.text(outcome);
  await s.apply(openGameHistoryRecord, 'alice');
  await alice.get(Handles.spaceTitle).expect.text('Game result');
  await alice.get('game-history-review-play').expect.hidden();
  await alice.get('game-history-review-moves').expect.hidden();
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(position);
  await alice
    .get('game-history-review-move')
    .expect.text('Final position', { exact: false });
  return alice;
}

test('saved Light Cycles history explains the deciding round and last crash', async () => {
  await using s = await openConformanceHarness();
  const final = await finishSharedSession(s, LIGHT_CYCLES_DUEL_HARNESS_GAME);
  const alice = await reopenSavedGame(s, final);
  const report = alice.get('game-history-board-review');
  await report.expect.visible();
  const text = await report.text();
  expect(text).toContain('Comet won by reaching the target of 1.');
  expect(text).toContain('Comet · 1 win');
  expect(text).toContain('Ember · 0 wins');
  expect(text).toContain('Round 1 review');
  expect(text).toContain('Round wins increased from 0 to 1.');
  expect(text).toContain('Ember hit a wall.');
  expect(text).toContain('Last cell at column 40, row 16.');
}, 120_000);

test('saved Pong history shows the final score and rally stats without paddle controls', async () => {
  await using s = await openConformanceHarness();
  const final = await finishSharedSession(s, PONG_HARNESS_GAME);
  const live = await s.read(actorUi, 'alice');
  await live.get('game-session-result-headline').expect.text('You won');
  await live.get('game-session-result').expect.visible();
  const alice = await reopenSavedGame(s, final);
  expect(await alice.get('game-history-review-move').text()).toContain(
    'You won'
  );
  expect(await s.read(pongHistoryResult, 'alice')).toMatchObject({
    stage: 'finished',
    score: { left: 1, right: 0 },
    controls: [],
  });
  const status = await alice.get('game-history-board-status').text();
  expect(status).toContain('Final score 1–0');
  expect(status).toContain('Last rally · 0 returns');
  expect(status).toContain('Total returns 0 · Best rally 0');
  await alice.get(Handles.navBack).tap();
  await alice.get('history-menu').tap();
  await alice.get('game-history-weekly').tap();
  await alice.get('weekly-player').expect.text('3 points', { exact: false });
  await alice.get('weekly-player').tap();
  await alice.get('weekly-result').tap();
  await alice.get(Handles.spaceTitle).expect.text('Game result');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
}, 120_000);

test('a Pong tournament opens the scored result from the game menu', async () => {
  await using s = await openConformanceHarness();
  const { alice, link } = await hostTournament(s, PONG_HARNESS_GAME.shared.id);
  await alice.get('tournament-create').tap();
  await alice.get('tournament-registration').expect.visible();
  const bob = await joinTournamentSpace(s, 'bob', link);
  await bob.get('tournament-join').tap();
  await s.read(bringToFront, 'alice');
  await alice.get('tournament-start').wait('enabled');
  await alice.get('tournament-start').tap();
  await alice.get('tournament-pairing').tap();
  await acceptAndStart(s);
  const final = await finishSimulation(
    s,
    finishingSimulationExample(PONG_HARNESS_GAME).initialPosition
  );
  await s.apply(openGameHistory, 'alice');
  await alice.get(Handles.navBack).tap();
  await openTournamentMenu(s, 'alice');
  await alice.get('tournament-fixture').tap();
  await alice.get(Handles.spaceTitle).expect.text('Game result');
  expect(await s.read(gameHistoryReviewPosition, 'alice')).toBe(final);
  await alice.get('game-history-review-play').expect.hidden();
}, 120_000);

function beforeLastSharedLifeExpires() {
  const { rules, simulation } = PONG_HARNESS_GAME.shared.registration;
  const mode = rules.configuration?.apply(rules.initial(), 'scoring=survival');
  const start = mode && rules.configuration?.apply(mode, '2');
  if (!start || !simulation) throw new Error('No Endless rally setup');
  const engine = new FixedStepSimulation(
    simulation.codec.decode(start),
    simulation.step,
    {
      ...simulation.timing,
      seed: 'endless-rally-1',
    }
  );
  engine.enqueue({
    tick: 1,
    sequence: 1,
    playerId: 'white',
    value: { kind: 'direction', direction: -1 },
  });
  for (let tick = 0; tick < 30 * simulation.timing.tickRate; tick++) {
    const before = engine.current();
    engine.advanceTicks(1);
    if (simulation.result(engine.current()))
      return simulation.codec.encode(before);
  }
  throw new Error('The team still has lives after 30 seconds');
}

test('saved Endless rally history shows joint returns instead of competing scores', async () => {
  await using s = await openConformanceHarness();
  const final = await finishSharedSession(
    s,
    PONG_HARNESS_GAME,
    beforeLastSharedLifeExpires()
  );
  const live = await s.read(actorUi, 'alice');
  await live.get('game-session-result-headline').expect.text('Team result');
  const result = await live.get('game-session-outcome').text();
  expect(result).toContain('3 returns together · Best rally 3');
  expect(result).not.toMatch(/draw|tied|½/i);
  await live.get('game-session-result').expect.hidden();
  const alice = await reopenSavedGame(s, final, 'Team result');
  const summary = await alice.get('game-history-review-move').text();
  expect(summary).toContain('Team result');
  expect(summary).not.toContain('A draw');
  const board = alice.get('game-history-board');
  await board.expect.visible();
  expect(await board.text()).toContain('Endless rally');
  expect(await alice.get('game-history-board-status').text()).toContain(
    'Out of shared lives. 3 returns together · Best rally 3'
  );
  await alice.get('game-history-board-score-left').expect.hidden();
  await alice.get('game-history-board-score-right').expect.hidden();
  await alice.get(Handles.navBack).tap();
  await alice.get('history-menu').tap();
  await alice.get('game-history-weekly').tap();
  await alice.get('weekly-help').tap();
  await alice
    .get('weekly-rules')
    .expect.text('Cooperative games', { exact: false });
  await alice.get('weekly-player').expect.hidden();
}, 120_000);

import { expect, test } from 'bun:test';
import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@libs/game-session-harness-ts/game-history-review';
import { establishGameSession } from '@libs/game-session-harness-ts/game-session-lineup';
import { actorUi } from '@libs/harness-ts/actor-ui';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { present } from './present-value';

const cases = [
  ['chess', ['White', 'Black']],
  ['connect-four', ['Red circle', 'Yellow diamond']],
  ['quoridor', ['South red circle', 'North gold diamond']],
  [
    'quoridor-hill',
    [
      'South red circle',
      'West gold diamond',
      'North green triangle',
      'East black square',
    ],
  ],
] as const;

async function openPractice(s: OpenHarness, id: string) {
  const game = turnConformanceGameOf({ id }, 'choosing a practice seat');
  const history = game.fixtures.firstSideVictory;
  await s.apply(establishGameSession, id, { history });
  await s.apply(openGameHistory, 'alice');
  await s.apply(openGameHistoryRecord, 'alice');
  const ui = await s.read(actorUi, 'alice');
  if (await ui.get('companion-review-report').isVisible())
    await ui.key('escape');
  await ui.get('game-history-review-first').tap();
  const position = () => s.read(gameHistoryReviewPosition, 'alice');
  const original = present(await position(), 'original replay position');
  await ui.get('companion-analysis-open').tap();
  const path = ui.get('companion-analysis-path');
  const root = present(await path.text(), 'empty variation');
  const turn = ui.get('companion-analysis-turn');
  await ui.get('companion-opponent-start').tap();
  const seat = (side: string) => ui.get('companion-opponent-seat-' + side);
  return { s, ui, path, root, turn, seat, original, position };
}

type Practice = Awaited<ReturnType<typeof openPractice>>;

async function cancelSwitch(
  { s, ui, path, root, turn, seat }: Practice,
  names: readonly string[]
) {
  const sides = ['white', 'black', 'red', 'blue'];
  for (const [index, side] of sides.entries()) {
    if (index >= names.length) await seat(side).expect.hidden();
    else
      expect(await seat(side).attribute('aria-pressed')).toBe(
        String(index === 0)
      );
  }
  await turn.expect.text(names[0] + ' to move');
  await seat(names.length === 4 ? 'red' : 'black').tap();
  await ui.get('companion-analysis-recorded').expect.hidden();
  await seat('white').tap();
  await s.advanceTime(2_000);
  await path.expect.text(root);
  await turn.expect.text(names[0] + ' to move');
  await ui.get('companion-analysis-recorded').expect.visible();
}

async function awaitOpening(
  { s, ui, path, seat, turn }: Practice,
  names: readonly string[]
) {
  const chosen = seat(names.length === 4 ? 'blue' : 'black');
  await chosen.key('enter');
  expect(await chosen.attribute('aria-pressed')).toBe('true');
  expect(await seat('white').attribute('aria-pressed')).toBe('false');
  for (const [index, name] of names.slice(0, -1).entries()) {
    await ui.get('companion-analysis-legal').expect.hidden();
    await s.advanceTime(500);
    const step = ui.get('companion-analysis-step-' + (index + 1));
    expect(await step.attribute('aria-label')).toContain(name);
    expect(await step.attribute('aria-current')).toBe('step');
  }
  await turn.expect.text(names.at(-1) + ' to move');
  const line = present(await path.text(), 'computer opening');
  expect(line.split(' · ')).toHaveLength(names.length - 1);
  await s.advanceTime(2_000);
  await path.expect.text(line);
  return line;
}

async function playAndRewind(
  { s, ui, path, turn, root }: Practice,
  line: string,
  names: readonly string[]
) {
  await ui.get('companion-analysis-legal').tap();
  const move = ui.get('companion-analysis-choice');
  const label = present(await move.text(), 'legal move');
  await move.tap();
  const step = ui.get('companion-analysis-step-' + names.length);
  expect(await step.attribute('aria-label')).toContain(
    present(names.at(-1), 'chosen seat')
  );
  await ui.get('companion-opponent-stop').tap();
  await ui.get('companion-opponent-start').expect.visible();
  await s.advanceTime(2_000);
  await path.expect.text(line + ' · ' + label);
  await ui.get('companion-analysis-undo').tap();
  await path.expect.text(line);
  await turn.expect.text(names.at(-1) + ' to move');
  await ui.get('companion-analysis-reset').tap();
  await path.expect.text(root);
  await turn.expect.text(names[0] + ' to move');
}

for (const [id, names] of cases) {
  test(id +
    ' hands control to the chosen seat and cancels computer turns on switch or stop', async () => {
    await using s = await openConformanceHarness();
    const practice = await openPractice(s, id);
    await cancelSwitch(practice, names);
    const opening = await awaitOpening(practice, names);
    await playAndRewind(practice, opening, names);
    await practice.ui.get('companion-analysis-close').tap();
    expect(await practice.position()).toBe(practice.original);
  }, 120_000);
}

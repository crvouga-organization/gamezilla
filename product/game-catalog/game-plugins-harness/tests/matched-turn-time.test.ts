import { expect, test } from 'bun:test';
import { gameHistoryReviewPosition } from '@product/game-session-harness/game-session-history';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import {
  openConformanceHarness,
  turnConformanceGameOf,
} from './conformance-world';
import { openReplay } from './open-replay';
import { present } from './present-value';
import { finishBlitz } from './timed-chess-match';

function clock(ms: number) {
  const seconds = ((ms % 60_000) / 1_000).toFixed(3).padStart(6, '0');
  return `${Math.floor(ms / 60_000)}:${seconds}`;
}

async function checkReplay(
  s: OpenHarness,
  actor: 'alice' | 'bob',
  turns: Awaited<ReturnType<typeof finishBlitz>>
) {
  const ui = await openReplay(s, actor);
  await ui.get('game-history-board').expect.visible();
  const timing = ui.get('game-history-move-clock');
  const { presentation } = turnConformanceGameOf(
    { id: 'chess' },
    'replay'
  ).client;
  const check = async (turn: (typeof turns)[number]) => {
    expect(await s.read(gameHistoryReviewPosition, actor)).toBe(turn.position);
    if (!turn.time) return timing.expect.hidden();
    const { side, spent, remaining } = turn.time;
    await timing.expect.text(
      `${presentation.sideLabel(side)} · Spent ${clock(spent)} · After move ${clock(remaining)}`
    );
  };
  await check(present(turns.at(-1), 'final position'));
  await ui.get('game-history-review-first').tap();
  await timing.expect.hidden();
  for (const turn of turns) {
    await ui.get('game-history-review-forward').tap();
    await check(turn);
  }
  const side = actor === 'alice' ? 'white' : 'black';
  const ply = actor === 'alice' ? 3 : 4;
  const turn = present(turns[ply - 1], 'longest move');
  const time = present(turn.time, 'longest time');
  const jump = ui.get('game-history-longest-' + side);
  await ui.get('game-history-longest').tap();
  await jump.expect.text(
    `${presentation.sideLabel(side)} · Move ${ply} · ${clock(time.spent)}`
  );
  await jump.tap();
  await check(turn);
  await ui.get('game-history-review-clock').expect.hidden();
}

test('rated Chess replay preserves both opening clocks and later thinking time', async () => {
  await using s = await openConformanceHarness({ mode: 'fast' });
  const turns = await finishBlitz(s, 'matched-turn-time');
  await checkReplay(s, 'alice', turns);
  await checkReplay(s, 'bob', turns);
}, 120_000);

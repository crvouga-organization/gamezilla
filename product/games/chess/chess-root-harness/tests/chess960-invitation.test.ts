import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { chooseChessRules } from '@product/chess-root-harness/chess960-actions';
import { chess960Start } from '@product/chess-rules-shared/chess960-position';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { actorPage } from '@product/test-world-harness/actor-page';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { openHarness } from './open-chess-harness';
import { customSpace } from './steps/game-session-world';

const SUMMARY = 'game-session-option-rules-summary';

test('a Chess960 invitation keeps the chosen rules while the table opens', async () => {
  await using s = await openHarness({ mode: 'fast', seed: 960 });
  await customSpace({ s, memo: new Map() }, 'alice', ['bob']);
  await s.apply(chooseChessRules, 'alice', 'chess960');
  await s.apply(chooseChessRules, 'alice', 'standard');
  await s.apply(chooseChessRules, 'alice', 'chess960');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('friend-time-3+2').tap();
  const before = await alice.get(SUMMARY).text();
  await alice.get('game-session-board').expect.hidden();
  const page = await s.read(actorPage, 'alice');
  const summaries = new Set<string>();
  const observer = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.target.parentElement?.getAttribute('data-testid') === SUMMARY)
        summaries.add(change.oldValue ?? '');
      for (const node of change.addedNodes) {
        if (!(node instanceof Element)) continue;
        const selector = '[data-testid="' + SUMMARY + '"]';
        const inserted = node.matches(selector) ? node : node.querySelector(selector);
        if (inserted?.textContent) summaries.add(inserted.textContent);
      }
    }
    const summary = page.querySelector('[data-testid="' + SUMMARY + '"]');
    if (summary?.textContent) summaries.add(summary.textContent);
  });
  observer.observe(page, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
  try {
    await s.read((world) => world.harness.setDeviceDataDelay('alice', 100));
    await alice.get('game-session-create').tap();
    await alice.get('game-session-time').expect.visible();
    await alice.get('game-session-black-choices').tap();
    await alice.get('game-session-black-invitable').tap();
    await alice.get('game-session-black-invited').expect.visible();
  } finally {
    await s.read((world) => world.harness.setDeviceDataDelay('alice', 0));
    observer.disconnect();
  }
  const host = present(await s.read(readGameSessionScreen, 'alice'), 'host');
  const guest = present(await s.read(readGameSessionScreen, 'bob'), 'guest');
  expect(guest.current?.black.kind).toBe('invitation');
  expect(chess960Start(host.position)).not.toBeNull();
  expect(guest.position).toBe(host.position);
  expect([...summaries]).toEqual([before]);
}, 30_000);

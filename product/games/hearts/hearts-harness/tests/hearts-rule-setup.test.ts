import { expect, test } from 'bun:test';
import {
  openGameChoice,
  pickGame,
} from '@product/game-session-harness/game-navigation';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { startSpace } from '@product/spaces-harness/space-actions';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-hearts-harness';

const tap = scenarioAction({
  name: 'chooseHeartsRule',
  act: async (s, control: string) =>
    (await actorUi(s, 'alice')).get(control).tap(),
});

async function openTable(s: Awaited<ReturnType<typeof openHarness>>) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  await s.apply(pickGame, 'alice', 'hearts');
  await s.apply(openGameChoice, 'alice', 'vs-bot');
  return s.read((world) => actorUi(world, 'alice'));
}

async function startDeal(s: Awaited<ReturnType<typeof openHarness>>) {
  await s.apply(tap, 'game-session-start');
  const view = await s.until((world) => readGameSessionScreen(world, 'alice'), {
    pred: (state) => state?.current?.status === 'active',
  });
  return view?.position;
}

test('the default Hearts table starts on Classic without opening any settings', async () => {
  await using s = await openHarness();
  const ui = await openTable(s);
  await ui.get('game-session-option-jack').expect.hidden();
  await ui.get('game-session-option-target-value').expect.hidden();
  expect(await startDeal(s)).toBe(heartsRules.initial());
}, 30_000);

test('bot settings keep only the active Hearts rules and start the summarized deal', async () => {
  await using s = await openHarness();
  const ui = await openTable(s);
  const settings = ui.get('play-bots-settings');
  await settings.expect.text('Classic · 100', { exact: false });
  expect(await settings.text()).not.toContain('Off');
  await s.apply(tap, 'play-bots-settings');
  await s.apply(tap, 'game-session-option-format-quick');
  await ui.get('game-session-option-pass-count-value').expect.hidden();
  await s.apply(tap, 'game-session-custom-rules');
  await s.apply(tap, 'game-session-option-pass-count-decrease');
  await s.apply(tap, 'game-session-option-jack-on');
  await s.apply(tap, 'game-session-custom-rules');
  await s.apply(tap, 'play-bots-settings');
  await settings.expect.text('Pass 2 cards', { exact: false });
  expect(await settings.text()).toContain('Jack of diamonds −10');
  expect(await settings.text()).toContain('Quick · 50');
  expect(await startDeal(s)).toBe('hearts:1:pass:0,0,0,0:-::-:quick.p2.jd');
}, 30_000);

test('restoring Quick clears all changes before the first deal', async () => {
  await using s = await openHarness();
  const ui = await openTable(s);
  await s.apply(tap, 'play-bots-settings');
  await s.apply(tap, 'game-session-option-format-quick');
  await s.apply(tap, 'game-session-custom-rules');
  await s.apply(tap, 'game-session-option-target-increase');
  await s.apply(tap, 'game-session-option-jack-on');
  await s.apply(tap, 'game-session-custom-rules');
  await ui
    .get('game-session-rule-changes')
    .expect.text('Play to 51', { exact: false });
  await s.apply(tap, 'game-session-restore-preset');
  await ui.get('game-session-rule-changes').expect.hidden();
  await s.apply(tap, 'play-bots-settings');
  await ui
    .get('play-bots-settings')
    .expect.text('Quick · 50', { exact: false });
  expect(await startDeal(s)).toBe('hearts:1:pass:0,0,0,0:-::-:quick');
}, 30_000);

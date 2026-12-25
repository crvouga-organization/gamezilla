import { Given, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { pairOf } from './matched-game-world';
import { closeMultiplayerApp, reopenMultiplayerApp } from './multiplayer-app';
import { passMultiplayerDays } from './multiplayer-time';

const DAY_MS = 86_400_000;

export async function closeApp(w: HarnessWorld, actor: string) {
  await w.s.apply(closeMultiplayerApp, actor);
  const opponent = pairOf(w).find((person) => person !== actor);
  if (opponent !== undefined)
    w.memo.set(`multiplayer:viewer:${actor}`, opponent);
}

export async function reopenApp(w: HarnessWorld, actor: string) {
  w.memo.delete(`multiplayer:viewer:${actor}`);
  await w.s.apply(reopenMultiplayerApp, actor);
}

Given('{actor} has closed the app', closeApp);
Given(
  '{actor} closed the app {int} day(s) ago',
  async (w, actor: Actor, days: number) => {
    await w.s.apply(closeMultiplayerApp, actor);
    await w.s.apply(passMultiplayerDays, days * DAY_MS);
  }
);
When('{actor} reopens the app', reopenApp);

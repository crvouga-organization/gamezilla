import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { giveShareSheet } from '@product/test-world-harness/device-probes';
import type { ProductHarness } from '@product/test-world-harness/harness';

const WAIT_MS = 15_000;
const POLL_MS = 100;

function deviceOf(s: ProductHarness, actorId: string) {
  const actor = s.actors.get(actorId);
  if (actor === undefined) throw new Error(`${actorId} has no device`);
  return actor.device;
}

type SharedText = { readonly text: string; readonly via: 'copy' | 'sheet' };

export async function readSharedTexts(
  s: ProductHarness,
  actorId: string
): Promise<readonly SharedText[]> {
  const device = deviceOf(s, actorId);
  const copies = await device.clipboardWrites();
  const sheets = await device.sharedLinks();
  return [
    ...copies.map((text) => ({ text, via: 'copy' as const })),
    ...sheets.map(({ path, text }) => ({
      text: `${text ?? ''}\n${path}`,
      via: 'sheet' as const,
    })),
  ];
}

export const addShareSheet = scenarioAction({
  name: 'addShareSheet',
  act: async (s, actorId: string) => {
    if (s.actors.has(actorId))
      throw new Error(`${actorId}'s app already looked for a share sheet`);
    giveShareSheet(await s.harness.client(actorId));
  },
});

export const shareGameResult = scenarioAction({
  name: 'shareGameResult',
  act: async (s, actorId: string) => {
    const before = (await readSharedTexts(s, actorId)).length;
    const ui = await actorUi(s, actorId);
    await ui.get('share-result').tap({ timeoutMs: WAIT_MS });
    await pollUntil(
      s,
      async () =>
        (await readSharedTexts(s, actorId)).length > before ? true : null,
      { maxMs: WAIT_MS, stepMs: POLL_MS, description: 'game result shared' }
    );
  },
});

export async function readResultDialog(
  s: ProductHarness,
  actorId: string
): Promise<{ readonly shown: boolean; readonly offersShare: boolean }> {
  const ui = await actorUi(s, actorId);
  return {
    shown: await ui.get('game-result-close').isVisible(),
    offersShare: await ui.get('share-result').isVisible(),
  };
}

export async function hasOpenedApp(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return Promise.resolve(s.actors.has(actorId));
}

export const playSharedGame = scenarioAction({
  name: 'playSharedGame',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    const board = ui.get('shared-final-position');
    await board.expect.visible({ timeoutMs: WAIT_MS });
    await ui.get('play-shared-game').tap({ timeoutMs: WAIT_MS });
    await board.expect.hidden({ timeoutMs: WAIT_MS });
  },
});

export async function readAddress(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return (await s.actors.get(actorId)?.currentPath()) ?? null;
}

export const leaveUnavailableResult = scenarioAction({
  name: 'leaveUnavailableResult',
  act: async (s, actorId: string) => {
    const home = (await actorUi(s, actorId)).get('result-link-home');
    await home.tap({ timeoutMs: WAIT_MS });
    await home.expect.hidden({ timeoutMs: WAIT_MS });
  },
});

export const openResultLink = scenarioAction({
  name: 'openResultLink',
  act: async (s, actorId: string, path: string) => {
    await ensureActor(s, actorId);
    const actor = s.actors.get(actorId);
    if (actor === undefined) throw new Error(`${actorId} has no device`);
    await actor.openLink(path);
    await s.session.waitForIdle();
  },
});

export const SHARED_RESULT_ACTIONS = [
  addShareSheet,
  shareGameResult,
  openResultLink,
  playSharedGame,
  leaveUnavailableResult,
];
